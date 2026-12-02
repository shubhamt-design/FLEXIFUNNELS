"""Fetch approved WhatsApp templates and normalise them to one shape.

Sources (pick with --source):

  meta     Meta Graph API, /{WABA_ID}/message_templates. The system of record:
           category (UTILITY/MARKETING/AUTHENTICATION) and status come straight
           from WhatsApp. Needs WABA_ID + META_ACCESS_TOKEN.
  aisensy  AiSensy's own API. Endpoint path is configurable because AiSensy does
           not publish one; set AISENSY_TEMPLATES_URL when you have it.
  file     A JSON file you already have: a Meta response, an AiSensy response,
           or a list of normalised templates. Use this with the browser route
           (aisensy_login_fetch.js) or a dashboard export.

Every source returns the same record:
  {name, language, category, status, header, body, footer, buttons[], raw}
"""

from __future__ import annotations

import json
import os
import ssl
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

GRAPH_VERSION = os.environ.get("META_GRAPH_VERSION", "v21.0")
CA_BUNDLE = "/root/.ccr/ca-bundle.crt"


def _ssl_context() -> ssl.SSLContext:
    if os.path.exists(CA_BUNDLE):
        return ssl.create_default_context(cafile=CA_BUNDLE)
    return ssl.create_default_context()


def _get_json(url: str, headers: dict[str, str] | None = None, timeout: int = 45) -> Any:
    req = urllib.request.Request(url, headers=headers or {}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_ssl_context()) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:500]
        raise SystemExit(f"HTTP {exc.code} from {url}\n{detail}") from exc


# --------------------------------------------------------------------------- #
# Normalisation
# --------------------------------------------------------------------------- #

def _from_meta_components(components: list[dict[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {"header": "", "body": "", "footer": "", "buttons": []}
    for comp in components or []:
        ctype = str(comp.get("type", "")).upper()
        if ctype == "HEADER":
            out["header"] = comp.get("text") or str(comp.get("format", ""))
        elif ctype == "BODY":
            out["body"] = comp.get("text", "")
        elif ctype == "FOOTER":
            out["footer"] = comp.get("text", "")
        elif ctype == "BUTTONS":
            for btn in comp.get("buttons", []) or []:
                out["buttons"].append(
                    {
                        "type": str(btn.get("type", "")).upper(),
                        "text": btn.get("text", ""),
                        "url": btn.get("url", ""),
                        "phone_number": btn.get("phone_number", ""),
                    }
                )
        elif ctype == "CAROUSEL":
            for card in comp.get("cards", []) or []:
                nested = _from_meta_components(card.get("components", []))
                out["body"] = (out["body"] + "\n" + nested["body"]).strip()
                out["buttons"].extend(nested["buttons"])
    return out


def _aisensy_buttons(rec: dict[str, Any]) -> list[dict[str, Any]]:
    """AiSensy keeps buttons in `buttons` on account templates, and in
    callToAction / quickReplies on older and catalogue ones, each with its own
    spelling of text and target."""
    buttons: list[dict[str, Any]] = []

    for btn in rec.get("buttons") or []:
        if not isinstance(btn, dict):
            continue
        phone = btn.get("phone_number") or btn.get("phoneNumber") or ""
        url = btn.get("url") or ""
        example = btn.get("example")
        if not url and isinstance(example, list) and example:
            url = str(example[0])
        buttons.append(
            {
                "type": str(btn.get("type") or ("PHONE_NUMBER" if phone else "URL")).upper(),
                "text": btn.get("text") or btn.get("buttonText") or btn.get("title") or "",
                "url": url,
                "phone_number": phone,
            }
        )
    if buttons:
        return buttons

    cta = rec.get("callToAction") or []
    if isinstance(cta, dict):
        cta = [cta]
    for btn in cta:
        if not isinstance(btn, dict):
            continue
        phone = btn.get("phoneNumber") or btn.get("phone_number") or btn.get("phone") or ""
        url = btn.get("url") or btn.get("link") or btn.get("websiteUrl") or ""
        buttons.append(
            {
                "type": str(btn.get("type") or btn.get("actionType") or ("PHONE_NUMBER" if phone else "URL")).upper(),
                "text": btn.get("text") or btn.get("buttonText") or btn.get("title") or btn.get("label") or "",
                "url": url,
                "phone_number": phone,
            }
        )

    replies = rec.get("quickReplies") or []
    if isinstance(replies, dict):
        replies = [replies]
    for btn in replies:
        if isinstance(btn, str):
            buttons.append({"type": "QUICK_REPLY", "text": btn, "url": "", "phone_number": ""})
        elif isinstance(btn, dict):
            buttons.append(
                {
                    "type": "QUICK_REPLY",
                    "text": btn.get("text") or btn.get("buttonText") or btn.get("title") or btn.get("label") or "",
                    "url": "",
                    "phone_number": "",
                }
            )
    return buttons


def _is_aisensy_shape(rec: dict[str, Any]) -> bool:
    return any(k in rec for k in ("sampleMessage", "templateLanguage", "callToAction", "quickReplies"))


def _from_aisensy(rec: dict[str, Any]) -> dict[str, Any]:
    """AiSensy's own dashboard shape, as served by get-templates-by-status."""
    # The account's list carries a status; AiSensy's Explore catalogue does
    # not. Never assume approval: a record without one is UNKNOWN, and the
    # default APPROVED filter in run.py leaves it out.
    status = str(rec.get("status") or rec.get("templateStatus") or "UNKNOWN").upper()
    header = ""
    fmt = str(rec.get("format") or "").upper()
    if fmt and fmt not in ("TEXT", "NONE"):
        header = fmt  # IMAGE / VIDEO / DOCUMENT header, no text of its own
    # bannerText is a display field (an upper-cased copy of the body on account
    # templates); reading it as the header double-counted every body phrase.
    header = rec.get("headerText") or header

    return {
        "name": rec.get("name") or rec.get("previewName") or rec.get("label") or "",
        "language": rec.get("templateLanguage") or rec.get("language") or "",
        "category": str(rec.get("category") or "").upper(),
        "status": status,
        "header": header,
        "body": rec.get("sampleMessage") or rec.get("body") or "",
        "footer": rec.get("footerText") or rec.get("footer") or "",
        "buttons": _aisensy_buttons(rec),
        "raw": rec,
    }


def normalise(rec: dict[str, Any]) -> dict[str, Any]:
    """Accept a Meta template, an AiSensy template, or an already-normal one."""
    if _is_aisensy_shape(rec):
        return _from_aisensy(rec)

    if "header" in rec and "body" in rec and "buttons" in rec and "components" not in rec:
        norm = {k: rec.get(k, "") for k in ("name", "language", "category", "status", "header", "body", "footer")}
        norm["buttons"] = rec.get("buttons") or []
        norm["raw"] = rec.get("raw", rec)
        return norm

    parts = _from_meta_components(rec.get("components") or rec.get("component") or [])

    # AiSensy flattens some templates; fall back to its own field names.
    if not parts["body"]:
        parts["body"] = rec.get("body") or rec.get("bodyText") or rec.get("templateBody") or ""
    if not parts["header"]:
        parts["header"] = rec.get("header") or rec.get("headerText") or ""
    if not parts["footer"]:
        parts["footer"] = rec.get("footer") or rec.get("footerText") or ""
    if not parts["buttons"]:
        for btn in rec.get("buttons") or []:
            parts["buttons"].append(
                {
                    "type": str(btn.get("type", btn.get("buttonType", ""))).upper(),
                    "text": btn.get("text", btn.get("buttonText", "")),
                    "url": btn.get("url", btn.get("buttonUrl", "")),
                    "phone_number": btn.get("phone_number", btn.get("phoneNumber", "")),
                }
            )

    return {
        "name": rec.get("name") or rec.get("templateName") or rec.get("elementName") or "",
        "language": rec.get("language") or rec.get("languageCode") or rec.get("languageCode ") or "",
        "category": str(rec.get("category") or rec.get("templateCategory") or "").upper(),
        "status": str(rec.get("status") or rec.get("templateStatus") or "").upper(),
        "header": parts["header"],
        "body": parts["body"],
        "footer": parts["footer"],
        "buttons": parts["buttons"],
        "raw": rec,
    }


def _records_from_payload(payload: Any) -> list[dict[str, Any]]:
    """Dig the template list out of whatever shape the source returned."""
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for key in ("data", "templates", "result", "results", "records", "items", "waTemplates"):
            val = payload.get(key)
            if isinstance(val, list):
                return val
            if isinstance(val, dict):
                nested = _records_from_payload(val)
                if nested:
                    return nested
    return []


# --------------------------------------------------------------------------- #
# Sources
# --------------------------------------------------------------------------- #

def from_meta() -> list[dict[str, Any]]:
    waba = os.environ.get("WABA_ID")
    token = os.environ.get("META_ACCESS_TOKEN")
    if not waba or not token:
        raise SystemExit("set WABA_ID and META_ACCESS_TOKEN for --source meta")

    fields = "name,language,category,status,components,quality_score"
    url = (
        f"https://graph.facebook.com/{GRAPH_VERSION}/{waba}/message_templates"
        f"?limit=100&fields={urllib.parse.quote(fields)}"
    )
    out: list[dict[str, Any]] = []
    while url:
        payload = _get_json(url, {"Authorization": f"Bearer {token}"})
        out.extend(payload.get("data", []))
        url = (payload.get("paging") or {}).get("next")
    return out


def from_aisensy() -> list[dict[str, Any]]:
    """AiSensy's API. The proxy injects the AiSensy credential for *.aisensy.com,
    so no key is pasted here. Override the path when you know the right one."""
    url = os.environ.get(
        "AISENSY_TEMPLATES_URL",
        "https://backend.aisensy.com/direct-apis/t1/templates",
    )
    headers = {"Content-Type": "application/json"}
    key = os.environ.get("AISENSY_API_KEY")
    if key:
        headers["Authorization"] = f"Bearer {key}"
    return _records_from_payload(_get_json(url, headers))


def from_file(path: str) -> list[dict[str, Any]]:
    with open(path, encoding="utf-8") as fh:
        return _records_from_payload(json.load(fh))


def fetch(source: str, path: str | None = None) -> list[dict[str, Any]]:
    if source == "meta":
        raw = from_meta()
    elif source == "aisensy":
        raw = from_aisensy()
    elif source == "file":
        if not path:
            raise SystemExit("--source file needs --path")
        raw = from_file(path)
    else:
        raise SystemExit(f"unknown source: {source}")
    return [normalise(r) for r in raw]

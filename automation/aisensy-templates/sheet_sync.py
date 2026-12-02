#!/usr/bin/env python3
"""Push the sorted templates into one Google Sheet that keeps its link.

One-time setup, after pasting apps-script/TemplateSync.gs into the sheet and
deploying it as a web app:

  python sheet_sync.py setup "https://script.google.com/macros/s/.../exec"

That makes up a secret, saves it with the URL in .sheet-sync.json (git-ignored,
treat it as a credential) and checks the sheet answers. From then on run.py
pushes every run automatically. To push the last run again by hand:

  python sheet_sync.py push
"""

from __future__ import annotations

import json
import os
import secrets
import ssl
import sys
import urllib.error
import urllib.request
from datetime import datetime
from typing import Any

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(HERE, ".sheet-sync.json")


def load_config() -> dict[str, str] | None:
    url = os.environ.get("SHEET_SYNC_URL")
    secret = os.environ.get("SHEET_SYNC_SECRET")
    if url and secret:
        return {"url": url, "secret": secret}
    if os.path.exists(CONFIG):
        with open(CONFIG, encoding="utf-8") as fh:
            return json.load(fh)
    return None


def _post(url: str, payload: dict[str, Any], timeout: int = 300) -> dict[str, Any]:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST",
                                 headers={"Content-Type": "application/json"})
    ctx = ssl.create_default_context()
    ca = "/root/.ccr/ca-bundle.crt"
    if os.path.exists(ca):
        ctx = ssl.create_default_context(cafile=ca)
    # Apps Script runs doPost, then answers with a redirect to fetch the
    # reply; urllib follows it with a GET, which is what Google expects.
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            text = resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        raise SystemExit(f"sheet sync: HTTP {exc.code} from the web app") from exc
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        hint = "sign-in page" if "accounts.google" in text or "<html" in text.lower() else "non-JSON reply"
        raise SystemExit(
            f"sheet sync: got a {hint} instead of the script's answer. Check the deployment's "
            "'Who has access' is set to Anyone and that you copied the /exec URL."
        )


def push(rows: list[dict[str, Any]], taxonomy: dict[str, Any], note: str, cfg: dict[str, str] | None = None) -> dict[str, Any]:
    import workbook

    cfg = cfg or load_config()
    if not cfg:
        raise SystemExit("sheet sync is not set up; run: python sheet_sync.py setup \"<web app URL>\"")
    payload = workbook.layout(rows, taxonomy)
    payload.update({
        "secret": cfg["secret"],
        "note": note,
        "generatedAt": datetime.now().strftime("%d %b %Y, %H:%M"),
    })
    res = _post(cfg["url"], payload)
    if not res.get("ok"):
        raise SystemExit(f"sheet sync failed: {res.get('error', res)}")
    return res


def setup(url: str) -> None:
    url = url.strip()
    if "script.google.com" not in url or not url.endswith("/exec"):
        raise SystemExit("that doesn't look like a web app URL; it should start with "
                         "https://script.google.com/macros/s/ and end with /exec")
    existing = load_config()
    secret = existing["secret"] if existing and existing.get("url") == url else secrets.token_urlsafe(24)
    res = _post(url, {"secret": secret, "ping": True}, timeout=60)
    if not res.get("ok"):
        if res.get("error") == "wrong secret":
            raise SystemExit("the sheet already has a different secret. In the Apps Script editor run "
                             "resetSecret, then run this setup again.")
        raise SystemExit(f"setup failed: {res.get('error', res)}")
    with open(CONFIG, "w", encoding="utf-8") as fh:
        json.dump({"url": url, "secret": secret}, fh, indent=2)
    print(f"connected to \"{res.get('name')}\"")
    print(f"  {res.get('sheet')}")
    print(f"saved to {os.path.basename(CONFIG)}. run.py will now update this sheet on every run.")


def push_last() -> None:
    import classify

    path = os.path.join(HERE, "out", "templates.json")
    if not os.path.exists(path):
        raise SystemExit("no out/templates.json yet; run run.py first")
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    rows = data["templates"]
    for r in rows:
        r["needs_review"] = r.get("needs_review") in (True, "True", "true", 1)
    res = push(rows, classify.load_taxonomy(), f"From AiSensy, {data['filter']['category']}/{data['filter']['status']}.")
    print(f"sheet updated: {res.get('rows')} templates\n  {res.get('sheet')}")


if __name__ == "__main__":
    sys.path.insert(0, HERE)
    if len(sys.argv) >= 3 and sys.argv[1] == "setup":
        setup(sys.argv[2])
    elif len(sys.argv) == 2 and sys.argv[1] == "push":
        push_last()
    else:
        print(__doc__)
        sys.exit(2)

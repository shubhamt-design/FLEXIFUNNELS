"""Rule-based classifier for approved WhatsApp templates.

Reads taxonomy.json, scores a normalised template against every category and
returns the best fit with the evidence that produced it. No network, no model
call: the same template always lands in the same bucket, so a human can argue
with the rules instead of with a black box.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any

# {{1}} in a raw template, [x] / [Name] in AiSensy's sample-filled copy.
PLACEHOLDER = re.compile(r"\{\{\s*\w+\s*\}\}|\[[^\]]{0,40}\]")

TAXONOMY_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "taxonomy.json")

# How much a hit counts for, per field. A phrase in a button is worth more than
# the same phrase buried in the body: the CTA is what the template is *for*.
FIELD_WEIGHTS = {
    "name": 1.6,
    "header": 1.3,
    "body": 1.0,
    "footer": 0.6,
    "cta": 2.0,
    "url": 1.4,
}


def load_taxonomy(path: str = TAXONOMY_PATH) -> dict[str, Any]:
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def _haystacks(tpl: dict[str, Any]) -> dict[str, str]:
    """Flatten a normalised template into one lowercase string per field."""
    buttons = tpl.get("buttons") or []
    cta_text = " | ".join(str(b.get("text", "")) for b in buttons)
    urls = " ".join(
        [str(b.get("url", "")) for b in buttons]
        + [str(b.get("phone_number", "")) for b in buttons]
    )
    return {
        "name": str(tpl.get("name", "")).lower(),
        "header": str(tpl.get("header", "")).lower(),
        "body": str(tpl.get("body", "")).lower(),
        "footer": str(tpl.get("footer", "")).lower(),
        "cta": cta_text.lower(),
        "url": urls.lower(),
    }


def score_template(tpl: dict[str, Any], taxonomy: dict[str, Any]) -> list[dict[str, Any]]:
    """Score one template against every category, best first."""
    hay = _haystacks(tpl)
    results = []
    for cat in taxonomy["categories"]:
        total = 0.0
        evidence: list[str] = []
        for field, mult in FIELD_WEIGHTS.items():
            # 'name'/'body'/'cta'/'url' lists in the taxonomy drive those fields;
            # header and footer reuse the body phrase list.
            phrases = cat.get(field if field in cat else "body", [])
            text = hay.get(field, "")
            if not text:
                continue
            for phrase, weight in phrases:
                if phrase in text:
                    total += weight * mult
                    evidence.append(f"{field}:'{phrase}'")
        results.append(
            {
                "category": cat["id"],
                "label": cat["label"],
                "score": round(total, 2),
                "evidence": evidence,
            }
        )
    results.sort(key=lambda r: -r["score"])
    return results


def classify(tpl: dict[str, Any], taxonomy: dict[str, Any]) -> dict[str, Any]:
    ranked = score_template(tpl, taxonomy)
    best, second = ranked[0], ranked[1]
    min_score = float(taxonomy.get("min_score", 3.0))
    margin = float(taxonomy.get("ambiguous_margin", 1.5))

    if best["score"] < min_score:
        # A body that is mostly placeholders ("Hello [x], [x] [x] [x]") has no
        # meaning until send time. File it as generic rather than unsorted, so
        # "uncategorized" is left for templates that could be sorted but weren't.
        placeholders = len(PLACEHOLDER.findall(str(tpl.get("body", ""))))
        if placeholders >= int(taxonomy.get("generic_min_placeholders", 4)) and any(
            c["id"] == "generic" for c in taxonomy["categories"]
        ):
            return {
                "category": "generic",
                "label": "Generic (variable-filled)",
                "score": best["score"],
                "runner_up": best["category"],
                "runner_up_score": best["score"],
                "needs_review": False,
                "review_reason": f"{placeholders} placeholders, no stage wording",
                "evidence": best["evidence"][:8],
            }
        decision, review, why = "uncategorized", True, "no rule scored high enough"
    elif best["score"] - second["score"] < margin:
        decision, review, why = best["category"], True, f"close call with {second['category']}"
    else:
        decision, review, why = best["category"], False, ""

    return {
        "category": decision,
        "label": best["label"] if decision != "uncategorized" else "Uncategorized",
        "score": best["score"],
        "runner_up": second["category"],
        "runner_up_score": second["score"],
        "needs_review": review,
        "review_reason": why,
        "evidence": best["evidence"][:8],
    }

"""Compare this run's kept templates with the previous run's.

Reports templates that are newly in the set (for example newly approved
UTILITY), and templates that left it, with what each one is now: a different
category (Meta moved it to MARKETING), a different status (paused, rejected),
or gone from AiSensy altogether.
"""

from __future__ import annotations

import csv
import json
import os
from typing import Any


def _key(name: Any, language: Any) -> tuple[str, str]:
    return (str(name or "").strip().lower(), str(language or "").strip().lower())


def load_previous(out_dir: str) -> list[dict[str, Any]] | None:
    path = os.path.join(out_dir, "templates.json")
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh).get("templates") or []
    except (OSError, ValueError):
        return None


def compare(previous: list[dict[str, Any]], kept: list[dict[str, Any]],
            fetched: list[dict[str, Any]], wanted_cat: str) -> list[dict[str, Any]]:
    prev = {_key(r["name"], r.get("language")): r for r in previous}
    now = {_key(r["name"], r.get("language")): r for r in kept}
    everything = {_key(t.get("name"), t.get("language")): t for t in fetched}

    changes: list[dict[str, Any]] = []
    for k, r in now.items():
        if k not in prev:
            changes.append({"change": "new", "now": f"{r.get('wa_category', '')}/{r.get('status', '')}",
                            "name": r["name"], "language": r.get("language", ""),
                            "bucket": r.get("bucket", ""), "body": r.get("body", "")})
    for k, r in prev.items():
        if k in now:
            continue
        t = everything.get(k)
        if t is None:
            what, now_as = "removed", "not in AiSensy"
        elif str(t.get("category", "")).upper() != wanted_cat and wanted_cat != "ALL":
            what, now_as = "category changed", f"{t.get('category', '')}/{t.get('status', '')}"
        else:
            what, now_as = "status changed", f"{t.get('category', '')}/{t.get('status', '')}"
        changes.append({"change": what, "now": now_as, "name": r["name"], "language": r.get("language", ""),
                        "bucket": r.get("bucket", ""), "body": r.get("body", "")})
    order = {"new": 0, "category changed": 1, "status changed": 2, "removed": 3}
    changes.sort(key=lambda c: (order[c["change"]], c["bucket"], c["name"]))
    return changes


def write(changes: list[dict[str, Any]], out_dir: str) -> str:
    path = os.path.join(out_dir, "changes.csv")
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["change", "now", "name", "language", "bucket", "body"])
        w.writeheader()
        w.writerows(changes)
    return path


def summary(changes: list[dict[str, Any]]) -> list[str]:
    from collections import Counter

    if not changes:
        return ["no changes since the last run"]
    lines = []
    by = Counter(c["change"] for c in changes)
    for what in ("new", "category changed", "status changed", "removed"):
        if by[what]:
            per_bucket = Counter(c["bucket"] for c in changes if c["change"] == what)
            detail = ", ".join(f"{b} {n}" for b, n in per_bucket.most_common())
            lines.append(f"{what:17} {by[what]:>4}   ({detail})")
    now_as = Counter(c["now"] for c in changes if c["change"] != "new")
    if now_as:
        lines.append("left the set as:  " + ", ".join(f"{k} {n}" for k, n in now_as.most_common()))
    return lines

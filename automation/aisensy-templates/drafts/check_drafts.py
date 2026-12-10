#!/usr/bin/env python3
"""Check UTILITY template drafts before submitting them in AiSensy.

  python drafts/check_drafts.py drafts/registration_reminder.json
  python drafts/check_drafts.py --text "Hi {{1}}, your registration for {{2}} is confirmed."

Two kinds of finding:
  ERROR  breaks a WhatsApp template rule, so the template will be rejected
  WARN   promotional wording that Meta tends to move from UTILITY to MARKETING

Passing this check does not guarantee approval or the UTILITY category;
Meta decides both. It catches the common, avoidable reasons.
"""

from __future__ import annotations

import json
import re
import sys

VAR = re.compile(r"\{\{\s*(\d+)\s*\}\}")
NAME = re.compile(r"^[a-z0-9_]{1,512}$")
EMOJI = re.compile("[\U0001F300-\U0001FAFF☀-➿⭐✅]")

# Wording that sells rather than informs. Utility messages report facts about
# something the person already signed up for; these phrases go beyond that.
PROMO = [
    "free", "offer", "discount", "% off", "earn", "income", "profit", "₹", "lakh", "crore", "$",
    "what you'll learn", "what you will learn", "you'll learn", "you will learn", "learn how",
    "secret", "exclusive", "limited", "hurry", "last chance", "don't miss", "dont miss",
    "closes soon", "entry closes", "waitlist", "sneak peek", "bonus", "guarantee", "excited",
    "amazing", "special", "grab", "unlock", "scale your", "grow your", "10x", "success",
    "transform", "opportunity", "deal", "sale", "buy", "enrol now", "enroll now", "register now",
    "seats are filling", "only a few", "spots left", "blueprint", "roadmap", "strategy",
]


def promo_hits(body: str) -> list[str]:
    low = body.lower()
    low = re.sub(r"feel free", " ", low)          # "feel free to reply" is not an offer
    low = re.sub(r"\$\s*[a-z_]+", " ", low)        # $FirstName-style placeholders
    hits = []
    for p in PROMO:
        if p == "$":
            if re.search(r"\$\s*\d", low):
                hits.append(p)
        elif p[0].isalnum():
            if re.search(r"\b" + re.escape(p) + r"\b", low):
                hits.append(p)
        elif p in low:
            hits.append(p)
    return hits


def check(t: dict) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    body = t.get("body", "")
    name = t.get("name", "")
    if name and not NAME.match(name):
        out.append(("ERROR", "name may use only lowercase letters, numbers and underscores"))
    if len(body) > 1024:
        out.append(("ERROR", f"body is {len(body)} characters; the limit is 1024"))
    nums = [int(n) for n in VAR.findall(body)]
    if nums and sorted(set(nums)) != list(range(1, max(nums) + 1)):
        out.append(("ERROR", f"variables must run {{{{1}}}}, {{{{2}}}}, ... with no gaps; found {sorted(set(nums))}"))
    stripped = body.strip()
    if VAR.match(stripped):
        out.append(("ERROR", "body starts with a variable"))
    if re.search(r"\{\{\s*\d+\s*\}\}[\s.!?]*$", stripped):
        out.append(("ERROR", "body ends with a variable"))
    if re.search(r"\}\}[\s,;:]*\{\{", body):
        out.append(("ERROR", "two variables with nothing but spaces or punctuation between them"))
    words = len(VAR.sub(" ", body).split())
    if nums and words < 3 * len(set(nums)):
        out.append(("ERROR", f"{len(set(nums))} variables for {words} words of fixed text; Meta rejects templates that are mostly variables"))
    samples = t.get("samples")
    if samples is not None and nums and len(samples) != max(nums):
        out.append(("ERROR", f"{max(nums)} variables but {len(samples)} sample values"))
    for b in t.get("buttons", []):
        if len(b.get("text", "")) > 25:
            out.append(("ERROR", f"button \"{b['text']}\" is over 25 characters"))

    hits = promo_hits(body)
    if hits:
        out.append(("WARN", "promotional wording: " + ", ".join(hits)))
    if len(EMOJI.findall(body)) > 1:
        out.append(("WARN", f"{len(EMOJI.findall(body))} emoji; keep utility messages plain"))
    if body.count("!") > 1:
        out.append(("WARN", f"{body.count('!')} exclamation marks"))
    return out


def main(argv: list[str]) -> int:
    if len(argv) >= 2 and argv[0] == "--text":
        items = [{"name": "", "body": " ".join(argv[1:])}]
    elif argv:
        with open(argv[0], encoding="utf-8") as fh:
            items = json.load(fh)
    else:
        print(__doc__)
        return 2
    errors = warns = 0
    for t in items:
        found = check(t)
        errors += sum(k == "ERROR" for k, _ in found)
        warns += sum(k == "WARN" for k, _ in found)
        print(f"{'ok  ' if not found else 'FIX '} {t.get('name') or '(text)'}")
        for kind, msg in found:
            print(f"     {kind}: {msg}")
    print(f"\n{len(items)} checked: {errors} errors, {warns} warnings")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

#!/usr/bin/env python3
"""Print the templates the sorter was unsure about, one compact line each.

  python review.py              uncategorized + needs-review rows
  python review.py --all        every row
  python review.py --bucket reminder

Reads out/templates.json. Shows name, chosen bucket (and runner-up), the
CTA, and the start of the body: enough to judge the call, short enough to
paste.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

ap = argparse.ArgumentParser()
ap.add_argument("--all", action="store_true")
ap.add_argument("--bucket")
ap.add_argument("--file", default=os.path.join("out", "templates.json"))
ap.add_argument("--width", type=int, default=140, help="body characters to show")
args = ap.parse_args()

try:
    rows = json.load(open(args.file, encoding="utf-8"))["templates"]
except FileNotFoundError:
    sys.exit(f"{args.file} not found; run run.py first")

if args.bucket:
    rows = [r for r in rows if r["bucket"] == args.bucket]
elif not args.all:
    rows = [r for r in rows if r["bucket"] == "uncategorized" or r["needs_review"]]

rows.sort(key=lambda r: (r["bucket"] != "uncategorized", r["bucket"], r["name"]))
print(f"{len(rows)} templates\n")
for r in rows:
    body = " ".join(str(r["body"]).split())[: args.width]
    flag = "UNCAT" if r["bucket"] == "uncategorized" else f"{r['bucket']} ({r['score']}) vs {r['runner_up']} ({r['runner_up_score']})"
    print(f"- {r['name']}  [{flag}]")
    if r["cta_text"]:
        print(f"    CTA: {r['cta_text']}")
    print(f"    {body}")

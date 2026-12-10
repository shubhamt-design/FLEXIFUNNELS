#!/usr/bin/env python3
"""Collect approved templates, sort them into categories, write the library.

  python3 run.py --source meta
  python3 run.py --source file --path templates_raw.json
  python3 run.py --source file --path sample_templates.json --category ALL

Outputs (in --out, default ./out):
  templates.json  every template with its category, score and evidence
  templates.csv   the same, flat, for a spreadsheet
  library.md      a human-readable library grouped by category
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import os
from collections import defaultdict

import classify
import fetch_templates


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", required=True, choices=["meta", "aisensy", "file"])
    ap.add_argument("--path", help="JSON file for --source file")
    ap.add_argument("--category", default="UTILITY",
                    help="template category to keep: UTILITY (default), MARKETING, AUTHENTICATION or ALL")
    ap.add_argument("--status", default="APPROVED", help="template status to keep, or ALL")
    ap.add_argument("--out", default="out", help="output directory")
    ap.add_argument("--no-sync", action="store_true",
                    help="don't update the Google Sheet even if sheet_sync.py is set up")
    args = ap.parse_args()

    taxonomy = classify.load_taxonomy()
    templates = fetch_templates.fetch(args.source, args.path)
    total = len(templates)

    wanted_cat = args.category.upper()
    wanted_status = args.status.upper()
    kept = [
        t for t in templates
        if (wanted_cat == "ALL" or t.get("category", "").upper() == wanted_cat)
        and (wanted_status == "ALL" or t.get("status", "").upper() == wanted_status)
    ]

    rows = []
    for tpl in kept:
        verdict = classify.classify(tpl, taxonomy)
        buttons = tpl.get("buttons") or []
        rows.append(
            {
                "name": tpl.get("name", ""),
                "language": tpl.get("language", ""),
                "wa_category": tpl.get("category", ""),
                "status": tpl.get("status", ""),
                "bucket": verdict["category"],
                "bucket_label": verdict["label"],
                "score": verdict["score"],
                "runner_up": verdict["runner_up"],
                "runner_up_score": verdict["runner_up_score"],
                "needs_review": verdict["needs_review"],
                "review_reason": verdict["review_reason"],
                "evidence": "; ".join(verdict["evidence"]),
                "cta_text": " | ".join(str(b.get("text", "")) for b in buttons),
                "cta_type": " | ".join(str(b.get("type", "")) for b in buttons),
                "cta_target": " | ".join(
                    str(b.get("url") or b.get("phone_number") or "") for b in buttons
                ),
                "header": tpl.get("header", ""),
                "body": tpl.get("body", ""),
                "footer": tpl.get("footer", ""),
            }
        )

    rows.sort(key=lambda r: (r["bucket"], r["name"]))
    os.makedirs(args.out, exist_ok=True)

    # Compare with the previous run before overwriting it.
    import changes as changelog

    previous = changelog.load_previous(args.out)
    diff = changelog.compare(previous, rows, templates, wanted_cat) if previous is not None else None
    if diff is not None:
        changelog.write(diff, args.out)
        prev_path = os.path.join(args.out, "templates.previous.json")
        os.replace(os.path.join(args.out, "templates.json"), prev_path)
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    with open(os.path.join(args.out, "templates.json"), "w", encoding="utf-8") as fh:
        json.dump({"generated_at": stamp, "source": args.source,
                   "filter": {"category": wanted_cat, "status": wanted_status},
                   "fetched": total, "kept": len(rows), "templates": rows},
                  fh, indent=2, ensure_ascii=False)

    with open(os.path.join(args.out, "templates.csv"), "w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()) if rows else ["name"])
        writer.writeheader()
        writer.writerows(rows)

    grouped: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        grouped[row["bucket"]].append(row)

    order = [c["id"] for c in taxonomy["categories"]] + ["uncategorized"]
    with open(os.path.join(args.out, "library.md"), "w", encoding="utf-8") as fh:
        fh.write(f"# Approved {wanted_cat} template library\n\n")
        fh.write(f"Generated {stamp} from `{args.source}`. "
                 f"{len(rows)} of {total} templates matched "
                 f"{wanted_cat}/{wanted_status}.\n\n")
        review = [r for r in rows if r["needs_review"]]
        fh.write("| Category | Templates |\n|---|---|\n")
        for cid in order:
            if grouped.get(cid):
                label = next((c["label"] for c in taxonomy["categories"] if c["id"] == cid), "Uncategorized")
                fh.write(f"| {label} | {len(grouped[cid])} |\n")
        fh.write(f"\n**{len(review)} need a human look** "
                 "(weak match or a close call between two categories).\n\n")
        for cid in order:
            bucket = grouped.get(cid)
            if not bucket:
                continue
            cat = next((c for c in taxonomy["categories"] if c["id"] == cid), None)
            fh.write(f"\n## {cat['label'] if cat else 'Uncategorized'}\n\n")
            if cat:
                fh.write(f"_{cat['description']}_\n\n")
            for row in bucket:
                flag = "  ⚠️ review" if row["needs_review"] else ""
                fh.write(f"### `{row['name']}` ({row['language']}){flag}\n\n")
                if row["cta_text"]:
                    fh.write(f"- **CTA:** {row['cta_text']} → {row['cta_target']}\n")
                fh.write(f"- **Score:** {row['score']} (next: {row['runner_up']} {row['runner_up_score']})\n")
                if row["evidence"]:
                    fh.write(f"- **Matched:** {row['evidence']}\n")
                if row["review_reason"]:
                    fh.write(f"- **Review:** {row['review_reason']}\n")
                body = row["body"].strip().replace("\n", "\n  ")
                fh.write(f"- **Body:**\n\n  {body}\n\n")

    xlsx_path = os.path.join(args.out, "templates.xlsx")
    try:
        import workbook

        workbook.write(rows, taxonomy, xlsx_path, f"From AiSensy via {args.source}, {wanted_cat}/{wanted_status}")
        wrote_xlsx = True
    except ImportError:
        wrote_xlsx = False

    synced = None
    if not args.no_sync:
        import sheet_sync

        if sheet_sync.load_config():
            synced = sheet_sync.push(rows, taxonomy, f"From AiSensy, {wanted_cat}/{wanted_status}.")

    print(f"fetched {total}, kept {len(rows)} ({wanted_cat}/{wanted_status})")
    for cid in order:
        if grouped.get(cid):
            print(f"  {cid:<22} {len(grouped[cid])}")
    print(f"  {'needs review':<22} {sum(1 for r in rows if r['needs_review'])}")
    print(f"wrote {args.out}/templates.json, templates.csv, library.md")
    if diff is not None:
        print("\nsince the last run:")
        for line in changelog.summary(diff):
            print(f"  {line}")
        if diff:
            print(f"  details: {args.out}/changes.csv")
    if wrote_xlsx:
        print(f"wrote {xlsx_path}: one tab per category; drop it into Google Drive to open as a Google Sheet")
    else:
        print("skipped templates.xlsx: run 'pip install openpyxl' to get the spreadsheet")
    if synced:
        print(f"Google Sheet updated: {synced.get('rows')} templates\n  {synced.get('sheet')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

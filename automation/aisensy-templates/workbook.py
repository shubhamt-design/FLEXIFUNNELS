"""Write the sorted templates as a workbook: a Summary tab, one tab per
category, and an All templates tab. Upload it to Google Drive and it opens as
a Google Sheet with the same tabs.

Needs openpyxl (pip install openpyxl).
"""

from __future__ import annotations

import datetime as dt
import re
from typing import Any

# Funnel order, and the tab name each category gets.
TAB_ORDER = [
    ("registration", "Registration"),
    ("reminder", "Reminder"),
    ("live_joining", "Live and joining"),
    ("closing", "Closing"),
    ("connect_with_mentor", "Connect with mentor"),
    ("replay", "Replay"),
    ("payment_followup", "Payment follow-up"),
    ("renewal_expiry", "Renewal"),
    ("onboarding_access", "Onboarding"),
    ("feedback", "Feedback"),
    ("document_delivery", "Documents"),
    ("support_service", "Support"),
    ("generic", "Generic"),
    ("uncategorized", "Unsorted"),
]

HEADERS = ["Template name", "Message", "Buttons", "Language", "Check?", "Could also be"]
WIDTHS = [36, 95, 30, 14, 9, 22]
FONT = "Arial"


def _text(value: Any) -> str:
    return "" if value is None else str(value)


def _set(cell, value: str) -> None:
    cell.value = value
    if value.startswith(("=", "+", "-", "@")):
        cell.data_type = "s"  # keep as text, never a formula


def _message_key(body: str) -> str:
    """Group identical messages: placeholders blanked, spacing ignored."""
    return re.sub(r"\{\{\s*\w+\s*\}\}|\[[^\]]{0,40}\]", "[]", " ".join(str(body).lower().split()))


def _buttons(r: dict[str, Any]) -> str:
    texts = (r.get("cta_text") or "").split(" | ")
    targets = (r.get("cta_target") or "").split(" | ") + [""] * len(texts)
    return " | ".join(f"{t} ({u})" if u else t for t, u in zip(texts, targets) if t)


def layout(rows: list[dict[str, Any]], taxonomy: dict[str, Any]) -> dict[str, Any]:
    """The tabs, in order, as plain rows. Shared by the .xlsx file and the
    Google Sheet sync so the two always match."""
    labels = {c["id"]: c["label"] for c in taxonomy["categories"]}
    labels["uncategorized"] = "Uncategorized"
    descriptions = {c["id"]: c["description"] for c in taxonomy["categories"]}
    descriptions["uncategorized"] = "No rule matched. Sort these by hand, or add their wording to taxonomy.json."

    def row(r: dict[str, Any], with_category: bool) -> list[str]:
        review = bool(r.get("needs_review"))
        return ([labels.get(r["bucket"], r["bucket"])] if with_category else []) + [
            _text(r["name"]),
            _text(r["body"]).strip(),
            _buttons(r),
            _text(r.get("language")),
            "Yes" if review else "",
            labels.get(r.get("runner_up"), "") if review else "",
        ]

    order = lambda r: (_message_key(r["body"]), r["name"])  # noqa: E731  same text side by side
    by_bucket: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        by_bucket.setdefault(r["bucket"], []).append(r)

    tabs = []
    for bucket, title in TAB_ORDER:
        items = by_bucket.get(bucket)
        if not items:
            continue
        tabs.append({
            "title": title, "bucket": bucket, "label": labels.get(bucket, bucket),
            "description": descriptions.get(bucket, ""), "headers": HEADERS, "widths": WIDTHS,
            "rows": [row(r, False) for r in sorted(items, key=order)],
        })
    tabs.append({
        "title": "All templates", "bucket": "", "label": "All templates", "description": "",
        "headers": ["Category"] + HEADERS, "widths": [22] + WIDTHS,
        "rows": [row(r, True) for r in sorted(rows, key=lambda r: (r["bucket"],) + order(r))],
    })
    return {"tabs": tabs, "allTitle": "All templates"}


def write(rows: list[dict[str, Any]], taxonomy: dict[str, Any], path: str, source_note: str) -> dict[str, int]:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    labels = {c["id"]: c["label"] for c in taxonomy["categories"]}
    labels["uncategorized"] = "Uncategorized"
    descriptions = {c["id"]: c["description"] for c in taxonomy["categories"]}
    descriptions["uncategorized"] = "No rule matched. Sort these by hand, or add their wording to taxonomy.json."

    header_font = Font(name=FONT, bold=True, color="FFFFFF")
    header_fill = PatternFill("solid", fgColor="1F3864")
    body_font = Font(name=FONT, size=10)
    wrap_top = Alignment(wrap_text=True, vertical="top")
    top = Alignment(vertical="top")

    by_bucket: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        by_bucket.setdefault(r["bucket"], []).append(r)

    wb = Workbook()
    summary = wb.active
    summary.title = "Summary"

    def fill_tab(ws, items: list[dict[str, Any]], with_category: bool = False) -> None:
        headers = (["Category"] if with_category else []) + HEADERS
        widths = ([22] if with_category else []) + WIDTHS
        for i, h in enumerate(headers, 1):
            c = ws.cell(row=1, column=i, value=h)
            c.font, c.fill = header_font, header_fill
            ws.column_dimensions[get_column_letter(i)].width = widths[i - 1]
        # Same message next to each other, then by name.
        items = sorted(items, key=lambda r: (_message_key(r["body"]), r["name"]))
        for n, r in enumerate(items, 2):
            buttons = " | ".join(
                f"{t} ({u})" if u else t
                for t, u in zip(
                    (r.get("cta_text") or "").split(" | "),
                    ((r.get("cta_target") or "").split(" | ") + [""] * 20),
                )
                if t
            )
            values = ([labels.get(r["bucket"], r["bucket"])] if with_category else []) + [
                _text(r["name"]),
                _text(r["body"]).strip(),
                buttons,
                _text(r.get("language")),
                "Yes" if r.get("needs_review") else "",
                labels.get(r.get("runner_up"), "") if r.get("needs_review") else "",
            ]
            for i, v in enumerate(values, 1):
                c = ws.cell(row=n, column=i)
                _set(c, v)
                c.font = body_font
                c.alignment = wrap_top if headers[i - 1] in ("Message", "Buttons") else top
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{max(len(items) + 1, 2)}"

    made: list[tuple[str, str]] = []
    for bucket, tab in TAB_ORDER:
        items = by_bucket.get(bucket)
        if not items:
            continue
        fill_tab(wb.create_sheet(tab), items)
        made.append((bucket, tab))

    fill_tab(wb.create_sheet("All templates"), rows, with_category=True)

    # Summary: counts are formulas over the tabs, so they follow any edits.
    stamp = dt.datetime.now().strftime("%d %b %Y")
    summary["A1"] = "Approved UTILITY WhatsApp templates by funnel stage"
    summary["A1"].font = Font(name=FONT, bold=True, size=13)
    summary["A2"] = f"{source_note}, {stamp}. Rows marked Check? = Yes were a close call between two categories."
    summary["A2"].font = Font(name=FONT, italic=True, size=9, color="595959")
    heads = ["Category", "Used for", "Templates", "To check"]
    for i, h in enumerate(heads, 1):
        c = summary.cell(row=4, column=i, value=h)
        c.font, c.fill = header_font, header_fill
    for n, (bucket, tab) in enumerate(made, 5):
        q = "'" + tab.replace("'", "''") + "'"
        summary.cell(row=n, column=1, value=labels.get(bucket, bucket))
        summary.cell(row=n, column=2, value=descriptions.get(bucket, ""))
        # Whole-column ranges: valid in both Excel files and Google Sheets
        # (A2:A is Sheets-only and breaks on import). Minus 1 for the header.
        summary.cell(row=n, column=3, value=f"=COUNTA({q}!A:A)-1")
        summary.cell(row=n, column=4, value=f'=COUNTIF({q}!E:E,"Yes")')
        for i in range(1, 5):
            summary.cell(row=n, column=i).font = body_font
            summary.cell(row=n, column=i).alignment = wrap_top if i == 2 else top
    last = 4 + len(made)
    t = last + 1
    summary.cell(row=t, column=1, value="Total").font = Font(name=FONT, bold=True, size=10)
    summary.cell(row=t, column=3, value=f"=SUM(C5:C{last})").font = Font(name=FONT, bold=True, size=10)
    summary.cell(row=t, column=4, value=f"=SUM(D5:D{last})").font = Font(name=FONT, bold=True, size=10)
    for col, w in zip("ABCD", (24, 70, 12, 10)):
        summary.column_dimensions[col].width = w
    summary.freeze_panes = "A5"

    wb.save(path)
    return {tab: len(by_bucket[b]) for b, tab in made}

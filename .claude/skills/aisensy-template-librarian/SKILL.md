---
name: aisensy-template-librarian
description: Collect the approved WhatsApp templates from AiSensy and file each one into a funnel stage (registration, reminder, live joining, closing, connect with mentor, replay, payment follow-up, onboarding, feedback, renewal, document delivery, support) from its body copy and CTA. Use when asked to pull, audit, categorise or inventory AiSensy or WhatsApp templates, or to find which template to use for a funnel stage.
---

# AiSensy template librarian

Everything lives in `automation/aisensy-templates/`. Read its
[`PLAYBOOK.md`](../../../automation/aisensy-templates/PLAYBOOK.md) and follow
it; [`README.md`](../../../automation/aisensy-templates/README.md) explains the
scoring and the three ways in.

## Quick paths

Refresh the library:

```bash
cd automation/aisensy-templates
# Meta token available:
python3 run.py --source meta
# otherwise, browser login:
node aisensy_login_fetch.js && python3 run.py --source file --path templates_raw.json
```

Answer a question about the library without re-fetching: read
`automation/aisensy-templates/out/library.md` or `out/templates.csv`. Say when
it was generated — the timestamp is at the top of both.

"Which template do I send for X?": grep `out/templates.csv` for the bucket,
then give the template name, its CTA and its body. Don't invent a template
name — if no approved template fits the stage, say so; that gap is worth
reporting.

## Rules

- **Read-only in AiSensy.** Never create, edit, submit or pause a template.
- Credentials come from the environment (`AISENSY_EMAIL`/`AISENSY_PASSWORD`, or
  `WABA_ID`/`META_ACCESS_TOKEN`). Never ask for one in chat, never write one to
  a file, never commit `templates_raw.json` or a login screenshot.
- To change how something is categorised, edit `taxonomy.json` and rerun —
  never hand-edit the files in `out/`.
- Report the ⚠️ review entries and the uncategorized ones. A silent
  categorisation of a borderline template is worse than a flagged one.
- If login hits an OTP or captcha, stop and hand it to a person with the
  `--headed` instruction. Don't retry in a loop.

# AiSensy template librarian

Collects the **approved** WhatsApp templates from AiSensy and files each one
into a funnel stage — registration, reminder, live joining, closing, connect
with mentor, and so on — judged from the body copy **and** the CTA button.

Output, in `out/`:

| File | What it is |
|---|---|
| `templates.xlsx` | **The spreadsheet.** A Summary tab, one tab per category, and an All templates tab. Drop it into Google Drive and it opens as a Google Sheet. Needs `pip install openpyxl`. |
| `library.md` | The library, grouped by category, with each template's CTA, body and the phrases that decided it |
| `templates.csv` | One row per template, for a spreadsheet |
| `templates.json` | The same with full scores and evidence, for anything downstream |

## Categories

Defined in [`taxonomy.json`](taxonomy.json) — twelve buckets, editable without
touching code:

`registration` · `reminder` · `live_joining` · `closing` ·
`connect_with_mentor` · `replay` · `payment_followup` · `onboarding_access` ·
`feedback` · `renewal_expiry` · `document_delivery` · `support_service`

Plus `generic`: a template that matches no stage and is mostly placeholders
(`Hello [x], [x] [x] [x]`), whose meaning is decided by the variables at send
time. Anything else that matches nothing lands in `uncategorized`, and a close
call between two buckets is flagged `needs_review` (the "Check?" column in the
spreadsheet). The classifier never guesses silently.

The phrase lists were tuned on the account's own 1,003 approved UTILITY
templates, which use neutral wording ("This is a confirmation that your entry
for [x] has been successfully recorded", "Your scheduled session for today has
begun"). On that set: 0 uncategorized, 12 generic, 74 close calls.

## When the login check won't work in the script's browser

AiSensy's login can show Google's "I'm not a robot" check, which often
refuses to work in a browser a script controls. The tool doesn't try to get
past it. Instead, log in normally in your own Chrome and export from there:

1. In Chrome, log in to AiSensy yourself and open **Manage → Template Message**.
2. Press **F12**, open **Console** (Chrome may ask you to type
   `allow pasting` first), paste all of [`browser_export.js`](browser_export.js)
   and press Enter.
3. When it says so, click the **All** tab on the page. It pages through every
   template with your session and downloads `aisensy-templates-<date>.json`.
4. Then:
   ```bash
   ./refresh.sh --from-downloads
   ```
   which picks the newest export from your Downloads folder, sorts it,
   updates the sheet and prints what changed.

## Keeping a Google Sheet up to date

One Google Sheet, same link every time: whichever sheet `TemplateSync.gs` is
installed in. `python sheet_sync.py setup` prints its name and link, and so
does every update. Each run rewrites its Summary, category and All templates tabs. Tabs you add
yourself are left alone, and the **Notes** column on every tab is carried over
to the same template on the next update.

**One-time setup**

1. In the sheet: **Extensions → Apps Script**. Replace everything in the
   editor with [`apps-script/TemplateSync.gs`](apps-script/TemplateSync.gs)
   and save.
2. **Deploy → New deployment**, type **Web app**, *Execute as* **Me**,
   *Who has access* **Anyone** (not "Anyone within flexifunnels.com", which
   makes the laptop sign in and fail with HTTP 401). Authorise it, then copy
   the web app URL. It should look like
   `https://script.google.com/macros/s/…/exec`; a URL with
   `/a/macros/flexifunnels.com/` in it is the company-only kind.
3. On your laptop, in this folder:
   ```bash
   python sheet_sync.py setup "PASTE_THE_WEB_APP_URL"
   ```
   This makes up a secret, saves it with the URL in `.sheet-sync.json`
   (git-ignored; treat it as a password) and checks the sheet answers. The
   sheet accepts only the first secret it receives. To replace it, run
   `resetSecret` in the Apps Script editor and run setup again.

**Every time after that**

```bash
./refresh.sh
```

That collects from AiSensy, sorts, writes `out/`, and updates the sheet. It
reuses the saved AiSensy session. When that has expired (AiSensy logs you out
after a few days), run `./refresh.sh --login`: a browser window opens on the
AiSensy login page and you log in by hand, including the "I'm not a robot"
check and the OTP. The script doesn't touch the page; it waits for the
dashboard, saves the new session and carries on. `python run.py ... --no-sync` skips the sheet; `python sheet_sync.py push`
re-sends the last run without collecting again.

## What changed since the last run

Every run compares itself with the previous one and prints, for example:

```
since the last run:
  new                 42   (registration 12, reminder 30)
  category changed    37   (reminder 25, registration 12)
  left the set as:  MARKETING/APPROVED 37
```

`out/changes.csv` lists each one with its message. **Category changed** with
`MARKETING/...` means Meta reclassified a template you had as UTILITY; read
those bodies to see what wording it treats as promotional.

## Writing new UTILITY templates

`drafts/registration_reminder.json` holds 24 drafts (10 registration, 14
reminder) in the account's proven plain style, also on the sheet's
**Template drafts** tab with a Status column for tracking submissions.

Check any draft before submitting it in AiSensy:

```bash
python drafts/check_drafts.py drafts/registration_reminder.json
python drafts/check_drafts.py --text "Hi {{1}}, your registration for {{2}} is confirmed."
```

ERROR means WhatsApp will reject it (variable at the start or end, variables
back to back, gaps in numbering, too many variables for the text, button
over 25 characters). WARN flags wording Meta tends to move to MARKETING:
outcomes ("what you'll learn"), money (₹, lakh, $49), "free", "special",
scarcity ("closes soon", "spots left"), more than one emoji or exclamation
mark. Passing does not guarantee UTILITY; Meta decides that.

## How a template gets its category

Each category carries weighted phrases for four fields. A hit scores
`phrase weight × field weight`, and the highest total wins:

| Field | Weight | Why |
|---|---|---|
| Button text (CTA) | ×2.0 | "Join Now" vs "Book a Call" is the clearest signal of intent |
| Template name | ×1.6 | Your naming already encodes the stage (`workshop_reminder_1hr`) |
| Button URL | ×1.4 | `zoom.us` means live, `calendly.com` means mentor call, `/checkout` means closing |
| Header | ×1.3 | |
| Body | ×1.0 | |
| Footer | ×0.6 | |

Phrases cover English and the Hinglish that shows up in Indian webinar funnels
("aaj raat", "band ho jayega", "shuru ho gaya"). To tune a bucket, add a phrase
to `taxonomy.json` and rerun — no code change, and the same input always gives
the same output, so a disagreement is a conversation about a phrase list.

## Getting the templates out of AiSensy

Three routes. Use whichever you have credentials for.

### 1. Browser login (what AiSensy gives every account)

```bash
cd automation/aisensy-templates
export AISENSY_EMAIL='…' AISENSY_PASSWORD='…'
node aisensy_login_fetch.js --headed --state .aisensy-session.json
python3 run.py --source file --path templates_raw.json
```

It signs in at `app.aisensy.com`, finds the templates page, and keeps the JSON
the dashboard itself loads — it does not scrape the rendered table, so a
redesign of the page doesn't break it.

- It doesn't need to be told where the templates live. The page is
  `/projects/<projectId>/manage/template-message`, and the project id is read
  out of the dashboard URL after login rather than guessed. A few generic
  paths are tried after that in case an account is laid out differently. It
  stops at the first address that yields templates and prints which one
  worked. AiSensy serves its 404 page with a 200 status, so the script judges
  a page by whether templates came back, not by the status code.
- `--state .aisensy-session.json` saves the signed-in session and reuses it on
  the next run, so an OTP is a once-per-expiry chore rather than every run.
  **That file is a credential** — it's git-ignored; keep it that way.
- `--headed` shows the browser. Use it on the first run: if the login asks for
  an OTP, the script says so and waits five minutes for you to type the code
  in that window, ticking every 30s so you know it's still alive. Give it
  longer with `--otp-wait 600`. Headless, it fails fast and tells you to rerun
  headed. The login field is labelled "Username / Email" — a username is fine.

**The first run needs a human.** Nobody has run this against a live AiSensy
account yet. Confirmed against the real page: the login form
(`input[name=email]`, `input[name=password]`, and a submit button whose label
is a plain "Continue", not "Continue with Google"). Not yet confirmed: which
candidate URL is the templates page, and the exact JSON the dashboard returns
for it — the normaliser handles both the Meta `components` shape and flat
AiSensy field names, but a third shape would need a line adding. If nothing is
captured it writes `no-templates.png` and exits non-zero.

### 2. Meta Cloud API (the system of record, if you have the token)

```bash
WABA_ID=… META_ACCESS_TOKEN=… python3 run.py --source meta
```

The most reliable route: `category` (UTILITY / MARKETING / AUTHENTICATION) and
`status` come from WhatsApp itself rather than from a dashboard rendering.
Needs a WhatsApp Business Account ID and a token with
`whatsapp_business_management`.

### 3. AiSensy API

```bash
AISENSY_TEMPLATES_URL='https://…' python3 run.py --source aisensy
```

AiSensy publishes no template-listing endpoint — its
[API reference](https://wiki.aisensy.com/en/articles/11501889-api-reference-docs)
documents only campaign sending. Every `backend.aisensy.com/direct-apis/t1/*`
path answers `Invalid Token!` with the credential this workspace holds, so this
route is wired up but unproven. If AiSensy support gives you the path, set
`AISENSY_TEMPLATES_URL` and it works with no other change.

## Try it without any credentials

```bash
python3 run.py --source file --path sample_templates.json --category ALL
```

Fifteen realistic templates covering every bucket. Useful for checking a
taxonomy edit before you run against the real account.

## Options

`run.py`:

```
--source   meta | aisensy | file
--path     JSON file, with --source file
--category UTILITY (default) | MARKETING | AUTHENTICATION | ALL
--status   APPROVED (default) | ALL
--out      output directory (default out/)
```

`aisensy_login_fetch.js`:

```
--headed       show the browser (needed if login asks for an OTP)
--state <file> save and reuse the signed-in session
--otp-wait <s> seconds to wait for a hand-typed OTP (default 300)
--url <url>    skip discovery, use this templates page
--out <file>   output path (default templates_raw.json)
--wait <ms>    idle time per page, for lazy loading (default 8000)
```

## Files

| File | Role |
|---|---|
| `run.py` | CLI: fetch → filter → classify → write the three outputs |
| `fetch_templates.py` | The three sources, and normalising Meta/AiSensy shapes into one record |
| `classify.py` | Scoring and the review flags |
| `workbook.py` | The tab layout, shared by the .xlsx file and the Google Sheet |
| `sheet_sync.py` | Sends each run to the Google Sheet |
| `apps-script/TemplateSync.gs` | Runs inside the Google Sheet and rewrites its tabs |
| `refresh.sh` | Collect, sort and update the sheet in one command |
| `browser_export.js` | Paste into Chrome's console to export from your own logged-in session |
| `changes.py` | Compares each run with the previous one (`out/changes.csv`) |
| `drafts/` | New template drafts and `check_drafts.py`, the pre-submission checker |
| `review.py` | Prints the close calls and unsorted ones, for tuning |
| `inspect_raw.js` | Summarises a capture by name, category and status |
| `taxonomy.json` | The categories and their phrases — **edit this one** |
| `aisensy_login_fetch.js` | Browser login, templates-page discovery, network capture |
| `sample_templates.json` | Fixture for testing |
| `example-output/` | What the three outputs look like, built from the fixture |
| `PLAYBOOK.md` | Steps for running this as a scheduled Claude routine |

`out/` is generated and git-ignored; don't hand-edit it. `example-output/`
holds the same three files built from `sample_templates.json`, so you can see
the shape before you run anything.

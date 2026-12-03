# Webinar Performance Dashboard

An Apps Script web app for the 10-Minute Business Build (FA) webinars. It reads
the sheets the team already fills in, so **nobody types any new data**.

| File | What it does |
|---|---|
| `Code.gs` | Backend: reads the three sheets, joins them into one row per webinar, checks the data, serves the page |
| `Index.html` | The dashboard: filters, key numbers, "needs attention", charts, slot planner, handler table, webinar table, CSV export, data checks |

## Where the numbers come from

| Source | Tab | Used for |
|---|---|---|
| [10 Mins Business Launch Workshop Checklist](https://docs.google.com/spreadsheets/d/1svlKM_pKnBr3K_k4eEYWlvjHbnpWtwWRx473_6DaU60/edit) | 10 Mins Webinar Showup Daily | **Official** registrants, attendees, ads leads, ads attendees, live leads (leads assigned), handler |
| [FA Webinar Tracker](https://docs.google.com/spreadsheets/d/1fBhofH_LPpJJWtYWk_Ll-CbEkGC3te9kMC-INToaPjA/edit) | Webinars | Evergreen / alternate, registration sources (ads, organic, reg team), stayed till the offer, minutes watched, reminders (on time, not sent, read, clicked, got in) |
| FA Webinar Tracker | Benchmarks | Floors and targets, value of one sale, live lead → sale ratio |
| [Webinar History Sheet](https://docs.google.com/spreadsheets/d/1mm1gDGITxgqOHHKr_sz_kGRA0_skORh6StMTG_wNrno/edit) | Summary | Which recording ran (Variant 3 / 4 / Faceless 2), and a cross-check of attendees and live leads |

Rows are matched on **date + morning/evening**. Only aggregate numbers are
read; no lead names, emails or phones reach the browser.

If the tracker or History Sheet can't be read, the dashboard still works from
the team sheet, uses the default targets in `Code.gs`, and shows a warning.

## Setup (once, about 10 minutes)

The account that deploys must be able to **open all three sheets** above.

1. Open your Apps Script project (or create one at script.google.com → New project).
2. **Code.gs**: select all, delete, paste the contents of `Code.gs` from this folder. Save (Ctrl+S).
3. **Index.html**: if it doesn't exist, click **+ → HTML** and name it `Index`.
   Select all, delete, paste the contents of `Index.html`. Save.
   (Open the file in a text editor to copy it, not in a browser. See the guide's
   "If Index.html opens as a dashboard instead of code".)
4. In the toolbar, choose the function **testRead** and click **Run**. Approve
   the permissions. Open **Execution log**: every source should say `OK`.
5. **Deploy → New deployment → ⚙ → Web app**
   - Description: `Webinar Performance Dashboard`
   - Execute as: **Me**
   - Who has access: **your organization** (or the most restrictive option that covers the team)
6. Click **Deploy**, then open the **Web app URL**. The badge at the top must say
   **Live data**. Share the URL only with the team.

After any code change: **Deploy → Manage deployments → ✏ → Version: New version → Deploy**.
Saving alone does not update the live link.

## Daily use

- After each webinar the team fills the team-sheet row **as they do today**.
  Nothing else to enter.
- Open the link. It refreshes itself every 10 minutes while open; **Refresh**
  reads the sheets right away (otherwise a read is reused for up to 5 minutes).
- Filters at the top (period, slot, handler, type, search) apply to everything
  on the page. They are remembered in your browser.
- **Type → FA webinars (in tracker)** is the default. Rows the tracker doesn't
  know (usually one-off events) are listed under Data checks.

### What each section answers

| Section | Question |
|---|---|
| Key numbers | How did we do, and is it better or worse than the period before? Colour = your targets. |
| Needs attention | Which webinars lost the most money, and which had reminder problems? |
| Registrations vs attendees, Show-up | Did people come? |
| Live lead % by webinar | Did attendees raise their hand? Lines = floor, base, good. |
| Reminders by webinar | Did people read the reminder, and did they get into Zoom after clicking? |
| Week by week | Is volume going up or down? (Complete weeks only.) |
| Slots and incentive planner | Which slot works best, and how many registrants do we need for an attendee target? |
| Live lead % by handler and slot | A fair comparison of handlers: compare within one slot. |
| Webinar breakdown | Every number per webinar; sort, export CSV. |
| Data checks | Rows with impossible or conflicting numbers, and which sheet to fix. |

## Settings in `Code.gs`

| Setting | Meaning |
|---|---|
| `CONFIG.TEAM / TRACKER / HISTORY` | Sheet IDs and tab names. Change these if a sheet or tab is renamed. |
| `CONFIG.ATTENDEE_TARGET` | Attendees per webinar the incentive asks for. Fill it in once the rules are final; until then type it in the planner. |
| `CONFIG.CACHE_SECONDS` | How long a read is reused (default 300). |
| `CONFIG.DEFAULT_TARGETS` | Used only if the tracker's Benchmarks tab can't be read. Change targets in the tracker, not here. |
| `EVENT_RE` | Words that mark a session as a one-off event (`faceless`, `affiliate`). |

Columns are found **by their heading**, not their position, so adding or moving
columns is fine. Renaming these headings breaks the read: Webinar Date,
Leads Assigned, Total Attendees, Total Registrants…, …Ads Leads…,
Total Ads Attendees….

## Limits

| What | Limit | This dashboard today |
|---|---|---|
| Time to load | Apps Script stops a run after 6 minutes | A few seconds (four sheet reads) |
| Freshness | Reads are reused for 5 minutes (`CACHE_SECONDS`) | Refresh reads the sheets at once; an open page reloads every 10 minutes |
| People opening it at once | 30 runs at the same time per deploying account | Most opens are served from the 5-minute reuse, so a whole team is fine |
| Sheet size | 10 million cells per Google Sheet | The team sheet uses about 67,000 |
| Webinars | No fixed cap; about 1 KB of data per webinar | 45 webinars ≈ 40 KB. 5 years at 5 a week ≈ 1.3 MB, still a few seconds |
| Charts | Readable up to about 100 webinars on one screen | Default view is the last 30 days; use Period for longer |

Nothing runs on a timer, so no daily trigger quota applies.

## Keeping the data clean

The Data checks panel flags these. Fixing them in the sheets fixes the dashboard.

- Type dates as `YYYY-MM-DD` (the dashboard reads the current styles, other tools may not).
- When a day has two sessions, put the time in the day label: `Saturday 11 AM`, `Sunday 7:30 PM`.
- Mark one-off events in the day label: `Saturday faceless`, `Affiliate encore`.
- Don't copy a row and forget to update attendees till pitch and community members.
- Agree which count of live leads is official (team sheet vs History Sheet).

## Troubleshooting

| Problem | Check |
|---|---|
| Badge says **DEMO** | You opened `Index.html` directly. Use the Web app URL. |
| Badge says **Not connected** | The deploying account can't open one of the sheets. Run `testRead` and read the log. |
| Yellow banner: "Could not read …" | That sheet or tab was renamed, moved or unshared. Update `CONFIG` or the sharing. |
| A webinar is missing | Its date couldn't be read (see Data checks), or Type is "FA webinars" and the tracker doesn't have it yet. |
| Old version still showing | Deploy a **new version** (see Setup). |
| Export CSV doesn't download | Use **Copy as CSV** and paste into a sheet. |
| Teammates can't open it | Deployment access, and they must be signed in with a work account. |

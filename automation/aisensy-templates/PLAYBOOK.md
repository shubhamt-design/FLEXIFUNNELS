# Playbook: refresh the template library

Steps for a scheduled Claude routine, or for a person doing it by hand. One
run takes a couple of minutes and changes nothing in AiSensy — it only reads.

## Inputs

Secrets the run needs, in the environment (never in the repo):

- Browser route: `AISENSY_EMAIL`, `AISENSY_PASSWORD`
- Meta route: `WABA_ID`, `META_ACCESS_TOKEN`

## Steps

1. `cd automation/aisensy-templates`
2. Pull the templates:
   - Meta token available → `python3 run.py --source meta --out out`
   - otherwise → `node aisensy_login_fetch.js --state .aisensy-session.json`
     then `python3 run.py --source file --path templates_raw.json --out out`
3. Read the counts the run prints. Compare with the previous run
   (`git diff --stat out/`):
   - a bucket that dropped to zero usually means a template was renamed or
     paused, not that the classifier broke;
   - a jump in `uncategorized` means new templates arrived with wording the
     taxonomy doesn't know yet.
4. Open `out/library.md` and look only at the entries marked ⚠️ review. For
   each one, either accept the bucket or add the deciding phrase to the right
   category in `taxonomy.json` and rerun step 2. Repeat until the review list
   is templates you genuinely consider borderline.
5. Commit any `taxonomy.json` change on the working branch. `out/` is
   git-ignored by default — if you want run-to-run diffs, commit it with
   `git add -f out/`, having checked it holds no personal data you don't want
   in the repo.
6. Report: how many approved templates, the per-bucket counts, what moved
   since the last run, and anything still uncategorized with its body copy —
   that list is the brief for which templates to get approved next.

## Guardrails

- Read-only. Never create, edit, submit or delete a template in AiSensy.
- Never commit a credential, a `templates_raw.json` that holds one, or a
  login screenshot.
- `templates_raw.json`, `login-failed.png`, `no-templates.png` and
  `.aisensy-session.json` are working files. The session file is a
  credential — it is git-ignored, never commit it, and delete it if the
  machine it sits on is shared.
- If the login route hits an OTP, stop and hand it back to a person — rerun
  with `--headed` so they can finish the login. Do not retry in a loop.

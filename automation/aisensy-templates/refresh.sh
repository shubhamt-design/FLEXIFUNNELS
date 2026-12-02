#!/usr/bin/env bash
# Collect every template from AiSensy, sort them, and update the Google Sheet.
#   ./refresh.sh            (add --headed to watch, e.g. when the login needs an OTP)
set -e
cd "$(dirname "$0")"
PY=python
command -v "$PY" >/dev/null 2>&1 || PY=python3
node aisensy_login_fetch.js --state .aisensy-session.json "$@"
"$PY" run.py --source file --path templates_raw.json

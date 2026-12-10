#!/usr/bin/env bash
# Collect every template from AiSensy, sort them, and update the Google Sheet.
#
#   ./refresh.sh                   reuse the saved AiSensy session
#   ./refresh.sh --login           log in by hand in a browser window first
#   ./refresh.sh --from-downloads  use the newest file saved by browser_export.js
#                                  (when the login check won't work in the
#                                  script's browser: export from your own Chrome)
set -e
cd "$(dirname "$0")"
PY=python
command -v "$PY" >/dev/null 2>&1 || PY=python3

if [ "$1" = "--from-downloads" ]; then
  DL="${2:-$HOME/Downloads}"
  FILE=$(ls -t "$DL"/aisensy-templates-*.json 2>/dev/null | head -1 || true)
  if [ -z "$FILE" ]; then
    echo "no aisensy-templates-*.json in $DL"
    echo "run browser_export.js in Chrome on the AiSensy templates page first, or pass the folder: ./refresh.sh --from-downloads /path/to/folder"
    exit 1
  fi
  echo "using $FILE"
  cp "$FILE" templates_raw.json
else
  node aisensy_login_fetch.js --state .aisensy-session.json "$@"
fi
"$PY" run.py --source file --path templates_raw.json

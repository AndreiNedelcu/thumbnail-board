#!/bin/bash
# What launchd runs every few minutes (com.thumbnailboard.pipeline.plist.template). It replaces auto_tag_tick.sh.
#
# launchd never starts it again while it is still running.
#
# TB_ENV      a private file (chmod 600) with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
# TB_PYTHON   the Python with pipeline/requirements.txt installed
# TB_DATA     where the pipeline keeps what it has worked out (default .local/pipeline)
# TB_IMAGES   optional: a folder with the pictures already on this Mac, <hash>.jpg
set -euo pipefail
cd "$(dirname "$0")/.."

TB_ENV="${TB_ENV:-.env.migration}"
TB_PYTHON="${TB_PYTHON:-.local/pipeline/venv/bin/python}"
LOG="${TB_LOG:-$HOME/Library/Logs/thumbnail-board-pipeline.log}"

# Only the two values it needs, without running the file or passing on the rest.
for name in SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY; do
  value="$(sed -n "s/^${name}=//p" "$TB_ENV" | tail -1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/")"
  export "$name=$value"
done

export HF_HUB_DISABLE_PROGRESS_BARS=1 TOKENIZERS_PARALLELISM=false
# The log never grows for ever: the last run that went over 1 MB leaves the end of it.
if [ -f "$LOG" ] && [ "$(stat -f %z "$LOG")" -gt 1000000 ]; then tail -c 200000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
failed=0
nice -n 10 "$TB_PYTHON" pipeline/run.py "$@" >> "$LOG" 2>&1 || failed=1
# The inbox puts its candidates in order with the same vectors (tools/v2-inbox-rank.py, of the inbox).
if [ -f tools/v2-inbox-rank.py ]; then nice -n 10 "$TB_PYTHON" tools/v2-inbox-rank.py >> "$LOG" 2>&1 || failed=1; fi
# The light copies of the pictures that came in by the extension or the inbox (tools/v2-images.py, of capture).
if [ -f tools/v2-images.py ]; then nice -n 10 "$TB_PYTHON" tools/v2-images.py upload >> "$LOG" 2>&1 || failed=1; fi
exit $failed

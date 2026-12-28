#!/bin/sh
# Makes the three Trevo training videos from the real screens, on a throwaway copy of the local site:
#   docs/training/Trevo-1-A-day-in-Trevo.mp4, Trevo-2-Settings.mp4, Trevo-3-Reports-and-tax.mp4
# The copy gets two months of history first (bills, refunds, supplier bills), so every report has numbers.
# Every chapter checks its own result; a video is only built when all its chapters passed (build.py).
# Afterwards the copy is tested: the paisa audit, a monkey test of every role, and the audit again.
# The real site is only read (copied). The copy is deleted at the end.
#   sh docs/training/video/make_video.sh          needs ffmpeg (brew install ffmpeg) and the bench running
set -eu
cd "$(dirname "$0")"
ROOT=../../..
C=trevo-v16-bench-1
PY="docker exec -i -w /home/frappe/frappe-bench/sites $C ../env/bin/python -W ignore -"
# KEEP=1 keeps the copy afterwards, to record single chapters again:  CHAPTERS=1-06-move-merge VIDEO=1 node record.mjs
sh $ROOT/e2e/drop_copy.sh e2e >/dev/null 2>&1 || true
sh $ROOT/e2e/make_copy.sh | tail -1
[ "${KEEP:-}" = 1 ] || trap 'sh ../../../e2e/drop_copy.sh e2e >/dev/null' EXIT
docker exec -w /home/frappe/frappe-bench $C bash -lc "bench --site trevo-e2e.localhost migrate --skip-search-index >/dev/null 2>&1"
$PY < $ROOT/e2e/setup_copy.py > $ROOT/e2e/creds.json 2>/dev/null
echo "--- two months of history"
docker exec -i -e SITE=trevo-e2e.localhost -e DAYS=60 -e NO_TODAY=1 -w /home/frappe/frappe-bench/sites $C ../env/bin/python -W ignore - < $ROOT/e2e/demo_year.py 2>&1 | grep -v Warning | tail -3
$PY < prep_copy.py 2>&1 | tail -1
[ "${ONLY_COPY:-}" = 1 ] && { echo "copy ready, nothing recorded"; exit 0; }
echo "--- recording"
node record.mjs
echo "--- building"
python3 build.py 1 2 3
echo "--- the copy after the videos: paisa audit, monkey test, audit again"
$PY trevo-e2e.localhost < $ROOT/e2e/checks/books_ird_audit.py 2>&1 | tail -3
for who in manager cashier waiter kitchen; do
  echo "--- monkey: $who"; (cd $ROOT/e2e && E2E_BASE_URL=http://trevo-e2e.localhost:8050 node monkey.mjs 90 11 $who 2>&1 | tail -6)
done
$PY trevo-e2e.localhost < $ROOT/e2e/checks/books_ird_audit.py 2>&1 | tail -3

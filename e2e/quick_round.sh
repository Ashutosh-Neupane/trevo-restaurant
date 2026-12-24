#!/bin/sh
# A FAST check while you work (about 4-6 minutes). The full proof before a push is still: sh e2e/full_round.sh
#   sh e2e/quick_round.sh                 Python tests only, on the existing copy
#   sh e2e/quick_round.sh owner receipt   ...and the browser specs whose file name contains those words
# Makes trevo-e2e.localhost once (10 minutes) and keeps a snapshot of it clean; every run restores that snapshot first (about 1 minute),
# so earlier browser tests or money tests cannot leave data that makes a test fail for no reason.
# Never touches the real site. Python code changes need no restart for the Python tests; browser tests need the server
# restarted if you changed server code, and the frontend rebuilt with `npm run build` (not bare vite).
cd "$(dirname "$0")/.." || exit 1
C=trevo-v16-bench-1
SITE=trevo-e2e.localhost
BENCH="docker exec -w /home/frappe/frappe-bench $C bash -lc"

SNAP=/tmp/e2e-clean
DBR=$(docker exec trevo-v16-db-1 printenv MARIADB_ROOT_PASSWORD)
have_snapshot() { docker exec $C sh -c "ls $SNAP/*database.sql.gz >/dev/null 2>&1"; }

if ! curl -s -o /dev/null -m 5 -w '%{http_code}' http://$SITE:8050/api/method/ping | grep -q 200 || ! have_snapshot; then
  echo "no clean copy yet: making one (about 10 minutes, once)"
  sh e2e/drop_copy.sh >/dev/null 2>&1
  sh e2e/make_copy.sh | tail -1
  $BENCH "bench --site $SITE migrate --skip-search-index" >/dev/null 2>&1
  docker exec -i -w /home/frappe/frappe-bench/sites $C ../env/bin/python -W ignore - < e2e/setup_copy.py > e2e/creds.json 2>/dev/null
  $BENCH "bench --site $SITE set-config allow_tests true" >/dev/null 2>&1
  docker exec $C sh -c "rm -rf $SNAP"
  $BENCH "bench --site $SITE backup --backup-path $SNAP" >/dev/null 2>&1   # the clean copy, kept as a snapshot
fi
# Every run starts from the clean snapshot (the browser tests, a monkey or a money test leave data behind), then migrates
# so the copy has your latest code. About 1 minute.
echo "=== resetting the copy to the clean snapshot"
docker exec -w /home/frappe/frappe-bench -e DBR="$DBR" $C bash -lc 'F=$(ls -t '$SNAP'/*database.sql.gz | head -1); bench --site '$SITE' --force restore "$F" --db-root-password "$DBR"' >/dev/null 2>&1
$BENCH "bench --site $SITE migrate --skip-search-index" >/dev/null 2>&1
$BENCH "bench --site $SITE set-config allow_tests true" >/dev/null 2>&1
$BENCH "bench --site $SITE clear-cache" >/dev/null 2>&1
# the snapshot carries the staff passwords of the day it was made: set the test logins again so creds.json matches
docker exec -i -w /home/frappe/frappe-bench/sites $C ../env/bin/python -W ignore - < e2e/setup_copy.py > e2e/creds.json 2>/dev/null

echo "=== PYTHON TESTS (one after another: they share one database, so running them side by side gives false failures)"
# files with their own __main__ run as plain Python (4 at a time); the others need Frappe's test runner (one by one)
PLAIN=$(grep -l "__main__" trevo/trevo/api/test_*.py | grep -v test_trevo_refunds | sed 's#.*/##; s#\.py$##')
RUNNER=$( (grep -L "__main__" trevo/trevo/api/test_*.py; echo trevo/trevo/api/test_trevo_refunds.py) | grep -v test_support | sed 's#.*/##; s#\.py$##')
echo "$PLAIN" | xargs -P 1 -n 1 -I{} sh e2e/_quick_module.sh {} $SITE | sort
# Frappe's runner: after the plain ones (they warm the cache), one retry because a cold cache can fail a test that mocks metadata
# the tax-office app has its own tests (a pretend IRD answers; nothing is sent)
sh -c "docker exec -w /home/frappe/frappe-bench/sites trevo-v16-bench-1 ../env/bin/python -W ignore -m trevo_compliance.api.test_cbms $SITE 2>&1 | grep -E '^Ran |^OK|^FAILED' | tr '\\n' ' '" | sed 's/^/test_cbms (trevo_compliance)   /'
for m in $RUNNER; do
  for try in 1 2; do
    res=$($BENCH "bench --site $SITE run-tests --lightmode --skip-before-tests --module trevo.trevo.api.$m 2>&1" | grep -E "^Ran |^OK|^FAILED" | tr '\n' ' ')
    case "$res" in *FAILED*) [ $try = 1 ] && continue ;; esac
    break
  done
  printf "%-34s %s\n" $m "$res"
done

if [ "$#" -gt 0 ]; then
  echo "=== BROWSER SPECS: $*"
  FILES=""
  for w in "$@"; do FILES="$FILES $(ls e2e/tests | grep -i "$w" | sed 's#^#tests/#')"; done
  [ -z "$FILES" ] && { echo "no spec matches"; exit 1; }
  (cd e2e && E2E_BASE_URL=http://$SITE:8050 npx playwright test $FILES --reporter=line 2>&1 | tail -8)
fi

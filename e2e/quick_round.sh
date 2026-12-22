#!/bin/sh
# A FAST check while you work (about 3-6 minutes). The full proof before a push is still: sh e2e/full_round.sh
#   sh e2e/quick_round.sh                 Python tests only, 4 at a time, on the existing copy
#   sh e2e/quick_round.sh owner receipt   ...and the browser specs whose file name contains those words
# Reuses trevo-e2e.localhost if it exists (made by full_round.sh / make_copy.sh); makes it only when missing.
# Never touches the real site. Python code changes need no restart for the Python tests; browser tests need the server
# restarted if you changed server code, and the frontend rebuilt with `npm run build` (not bare vite).
cd "$(dirname "$0")/.." || exit 1
C=trevo-v16-bench-1
SITE=trevo-e2e.localhost
BENCH="docker exec -w /home/frappe/frappe-bench $C bash -lc"

if ! curl -s -o /dev/null -m 5 -w '%{http_code}' http://$SITE:8050/api/method/ping | grep -q 200; then
  echo "no copy yet: making one (about 10 minutes, once)"
  sh e2e/make_copy.sh | tail -1
  $BENCH "bench --site $SITE migrate --skip-search-index" >/dev/null 2>&1
  docker exec -i -w /home/frappe/frappe-bench/sites $C ../env/bin/python -W ignore - < e2e/setup_copy.py > e2e/creds.json 2>/dev/null
  $BENCH "bench --site $SITE set-config allow_tests true" >/dev/null 2>&1
fi
$BENCH "bench --site $SITE clear-cache" >/dev/null 2>&1

echo "=== PYTHON TESTS (4 at a time)"
# files with their own __main__ run as plain Python (4 at a time); the others need Frappe's test runner (one by one)
PLAIN=$(grep -l "__main__" trevo/trevo/api/test_*.py | sed 's#.*/##; s#\.py$##')
RUNNER=$(grep -L "__main__" trevo/trevo/api/test_*.py | grep -v test_support | sed 's#.*/##; s#\.py$##')
echo "$PLAIN" | xargs -P 4 -I{} sh -c '
  out=$(docker exec -w /home/frappe/frappe-bench/sites '$C' ../env/bin/python -W ignore -m trevo.trevo.api.{} '$SITE' 2>&1 | grep -E "^Ran |^OK|^FAILED|^FAIL:|^ERROR:" | tr "\n" " ")
  printf "%-34s %s\n" {} "$out"' | sort
for m in $RUNNER; do
  printf "%-34s " $m
  $BENCH "bench --site $SITE run-tests --lightmode --skip-before-tests --module trevo.trevo.api.$m 2>&1" | grep -E "^Ran |^OK|^FAILED" | tr '\n' ' '; echo
done

if [ "$#" -gt 0 ]; then
  echo "=== BROWSER SPECS: $*"
  FILES=""
  for w in "$@"; do FILES="$FILES $(ls e2e/tests | grep -i "$w" | sed 's#^#tests/#')"; done
  [ -z "$FILES" ] && { echo "no spec matches"; exit 1; }
  (cd e2e && E2E_BASE_URL=http://$SITE:8050 npx playwright test $FILES --reporter=line 2>&1 | tail -8)
fi

#!/bin/sh
# The whole proof, on a throwaway copy of the real site, then the copy is deleted.
#   sh e2e/full_round.sh            (about 25 minutes; keep the Mac awake)
# Needs: the bench containers running. Never touches the real site except to read it for the copy.
cd "$(dirname "$0")/.." || exit 1
C=trevo-v16-bench-1
BENCH="docker exec -w /home/frappe/frappe-bench $C bash -lc"
SITES="docker exec -w /home/frappe/frappe-bench/sites $C ../env/bin/python -W ignore"

if ! sh e2e/make_copy.sh | tail -1 | grep -q "copy created"; then
  echo "Could not make the copy (does trevo-e2e.localhost already exist? run: sh e2e/drop_copy.sh)"; exit 1
fi
trap 'sh e2e/drop_copy.sh' EXIT

$BENCH "bench --site trevo-e2e.localhost migrate --skip-search-index" >/dev/null 2>&1
docker exec -i -w /home/frappe/frappe-bench/sites $C ../env/bin/python -W ignore - < e2e/setup_copy.py > e2e/creds.json 2>/dev/null
$BENCH "bench --site trevo-e2e.localhost set-config allow_tests true" >/dev/null 2>&1

echo "=== JOURNEY, first while the copy is a fresh day (every step of the three training videos, checked on screen, with frozen-page checks)"
docker exec -i -w /home/frappe/frappe-bench/sites $C ../env/bin/python -W ignore - < docs/training/video/prep_copy.py 2>&1 | tail -1
(cd docs/training/video && JOURNEY=1 node record.mjs 2>&1 | grep -E "^(FAIL|journey)")

echo "=== PYTHON TESTS"
for t in trevo_counter_items self_ordering trevo_dashboard trevo_kitchen_flow trevo_kot_display trevo_kot_reprint trevo_refunds trevo_service_line trevo_waiter_print; do
  printf "%-22s" $t
  $BENCH "bench --site trevo-e2e.localhost run-tests --lightmode --skip-before-tests --module trevo.trevo.api.test_$t 2>&1" | grep -E "^Ran |^OK|^FAILED" | tr '\n' ' '; echo
done
# these use a rolled-back transaction and run as plain Python
for t in trevo_closing_posts trevo_cancel trevo_split_vat trevo_guest_orders trevo_readiness trevo_menu_import trevo_fonepay trevo_stock trevo_pnl trevo_loyalty_offers trevo_multi_branch trevo_branches trevo_phone trevo_discount trevo_receipt_header trevo_security trevo_accounts trevo_branch_stock trevo_reports trevo_receipt trevo_pan trevo_books_access trevo_print trevo_stations; do
  printf "%-22s" $t
  $SITES -m trevo.trevo.api.test_$t trevo-e2e.localhost 2>&1 | grep -E "^Ran |^OK|^FAILED" | tr '\n' ' '; echo
done

echo "=== BROWSER SUITE"
(cd e2e && E2E_BASE_URL=http://trevo-e2e.localhost:8050 npx playwright test --reporter=line > /tmp/round-browser.log 2>&1; grep -E "^\s+[0-9]+ (passed|failed|flaky)|^\s+tests/.*›|Error:" /tmp/round-browser.log | head -30)

echo "=== MONEY, LOAD AND ATTACK TESTS (real HTTP, throwaway copy)"
E2E=http://trevo-e2e.localhost:8050
python3 e2e/money/money_fuzz.py 60 3 $E2E 2>&1 | tail -6
python3 e2e/money/concurrency.py 8 6 $E2E 2>&1 | tail -12
python3 e2e/security/attacks.py $E2E 2>&1 | grep -E "^HOLE|^HOLES"
$SITES -m trevo.trevo.api.test_trevo_security trevo-e2e.localhost 2>&1 | grep -E "^Ran |^OK|^FAILED"
echo "--- tax office (IRD): our own tests (a pretend IRD answers; nothing is sent)"
$SITES -m trevo_compliance.api.test_cbms trevo-e2e.localhost 2>&1 | grep -E "^Ran |^OK|^FAILED"
echo "--- every bill on the copy, to the paisa: bill, books, paper, IRD message, IRD registers"
docker exec -i -w /home/frappe/frappe-bench/sites $C ../env/bin/python -W ignore - trevo-e2e.localhost < e2e/checks/books_ird_audit.py 2>&1 | tail -25
# Sending to the IRD test server is NOT part of every round (the owner wants at most 1-2 test bills sent at a time).
# Run it on purpose:  IRD_SEND=1 sh e2e/full_round.sh   (one bill, login A)
if [ "$IRD_SEND" = 1 ]; then docker exec -i -w /home/frappe/frappe-bench/sites trevo-v16-bench-1 ../env/bin/python -W ignore - A 1 < e2e/ird/ird_send.py 2>&1 | grep -E "^login|RESULT"; fi

echo "=== MONKEY (random clicks and typing, 60 s for each person on each screen size; also finds frozen screens)"
for who in manager waiter cashier kitchen; do
  for size in phone tablet desk; do
    (cd e2e && MONKEY_SIZE=$size E2E_BASE_URL=http://trevo-e2e.localhost:8050 node monkey.mjs 60 7 $who 2>&1 | grep -v "^\s*at \|^    '" | tail -10)
  done
done

echo "=== AFTER THE MONKEY: every bill still matches to the paisa"
docker exec -i -w /home/frappe/frappe-bench/sites $C ../env/bin/python -W ignore - trevo-e2e.localhost < e2e/checks/books_ird_audit.py 2>&1 | tail -2

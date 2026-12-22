#!/bin/sh
# Helper of quick_round.sh: runs ONE plain-Python test module and prints one line. sh e2e/_quick_module.sh test_x trevo-e2e.localhost
out=$(docker exec -w /home/frappe/frappe-bench/sites trevo-v16-bench-1 ../env/bin/python -W ignore -m trevo.trevo.api.$1 $2 2>&1 | grep -E "^Ran |^OK|^FAILED|^FAIL:|^ERROR:|Traceback" | tr "\n" " ")
printf "%-34s %s\n" "$1" "$out"

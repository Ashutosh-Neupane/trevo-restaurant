#!/bin/sh
# Installs the app on a brand-new throwaway site the way INSTALLATION.md says, to prove a new customer can.
# sh fresh_install.sh        -> makes trevo-fresh.localhost (drops an old one first)
# sh fresh_install.sh drop   -> removes it again
set -eu
SITE=trevo-fresh.localhost
export DBR="$(docker exec trevo-v16-db-1 printenv MARIADB_ROOT_PASSWORD)"
docker exec -e DBR -w /home/frappe/frappe-bench trevo-v16-bench-1 bash -lc \
  "bench drop-site $SITE --force --no-backup --db-root-password \"\$DBR\" >/dev/null 2>&1 || true"
[ "${1:-}" = "drop" ] && { echo "dropped $SITE"; exit 0; }
docker exec -e DBR -w /home/frappe/frappe-bench trevo-v16-bench-1 bash -lc \
  "bench new-site $SITE --db-root-password \"\$DBR\" --admin-password admin --mariadb-user-host-login-scope='%' --no-mariadb-socket \
   && bench --site $SITE install-app erpnext && bench --site $SITE install-app hrms && bench --site $SITE install-app trevo \
   && bench --site $SITE migrate --skip-search-index && echo FRESH-INSTALL-DONE"

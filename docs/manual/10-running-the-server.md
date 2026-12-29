# 10. Running the server

For the technician. Commands that change things are marked **(changes the real site)**. Always read the rule in 10.4
before you restart anything.

## 10.1 What runs where (today's development machine)

Trevo runs as a Docker stack named `trevo-v16`, defined in `~/Desktop/School_saas/trevo_v16/docker-compose.yml`
(outside this repository). The image is `frappe/erpnext:v16.55.0`.

| Container | Job |
|---|---|
| `trevo-v16-bench-1` | The **web server** (Frappe). On start it runs `init.sh`: installs the mounted apps, migrates **every** site, builds assets, then serves. |
| `trevo-v16-worker-1` | Background jobs: Sales Invoice after payment, stock deductions, Fonepay re-checks, emails |
| `trevo-v16-scheduler-1` | The timed jobs of chapter 9.4 (every minute, 10 minutes, hourly, daily) |
| `trevo-v16-websocket-1` | The realtime server (Socket.IO): live kitchen and waiter messages |
| `trevo-v16-proxy-1` | nginx on **port 8050**. Picks the site from the host name and sends realtime to the websocket container. |
| `trevo-v16-db-1` | MariaDB 11.4 |
| `trevo-v16-redis-1` | Redis: cache, job queues, realtime |

This repository is mounted into the containers as `apps/trevo`, so editing a file here changes it in the container.

**Sites** (separate databases on the same bench):

| Site | Address | What it is |
|---|---|---|
| `ury.localhost` | `http://ury.localhost:8050` | **The real site.** The name is old on purpose: renaming a site is risky. It runs the `trevo` app. |
| `trevo-e2e.localhost` | `http://trevo-e2e.localhost:8050` | A **throwaway test copy** of the real site. Made and deleted by the test scripts. |
| `trevo-demo.localhost` | `http://trevo-demo.localhost:8050` | A kept copy with a made-up year of sales, used for the pictures in the training PDF |
| `rms`, `trevo`, `trevo-qa`, `ury-report-demo` (`.localhost`) | same port | **Old experiments** from earlier work (an older RMS app, ERPNext demo companies, a report test). Nothing uses them. They can be deleted when you agree; they are not touched by anything. |

**In plain words, which site do I use?** Only **`ury.localhost`**: it is your cafe group (Nepal Street, Cafe Lakeside, Cafe Patan). Open the
demo site only to show someone reports with lots of numbers. The `trevo-e2e` copy exists only while tests run: never type anything there you
want to keep. A site is a separate database, so what happens on one never shows on another.

The apps on the real site: frappe 16.56, erpnext 16.55, hrms 16.54, trevo 3.0.0-beta.1, trevo_compliance 0.0.1.

## 10.2 The two kinds of change

| You changed | What to do so it shows |
|---|---|
| A React file (`pos/`, `frontend/`, `self-order/`, `packages/`) | Rebuild that app (10.5). Reload the page. No restart. |
| A Python file | **Restart the web container** (10.4). The web server keeps the old Python in memory. |
| A DocType JSON, a patch or a custom field | Migrate the site (10.6), then restart. |

**Why a Python change needs a restart:** the web server is started with `no_reload`, so it never re-reads a file that
changed. A new module is not even imported until restart. Symptom: you fixed a bug, the screen still shows the old
behaviour. Restart first, then test.

**How long a restart takes:** the container rebuilds some apps when it starts (one of them, the help desk, may print a failed
build; the site still starts). Allow **10 to 14 minutes** and wait until `/api/method/ping` answers 200 before testing.

## 10.3 Backups

A backup has three files: the database, the public files, the private files.

```sh
# make one (safe: it only reads)
docker exec -w /home/frappe/frappe-bench trevo-v16-bench-1 \
  bash -lc "bench --site ury.localhost backup --with-files"
```

They are written to `sites/ury.localhost/private/backups/` inside the container's `sites` volume.

- **Make a backup before every restart, migrate, update or cleanup** of the real site.
- A backup that lives only on the same machine is not a backup. Copy it somewhere else (another computer, a cloud
  drive) at least daily. Ready to open? warns when the newest backup is over 2 days old.
- **Test a restore** on a copy at least once, so you know it works before you need it:

```sh
bench --site <a-test-site> restore <database.sql.gz> --with-public-files <files.tar> --with-private-files <private-files.tar>
```

## 10.4 Restart, with the safe order **(changes the real site)**

1. Check nobody is taking an order. (A restart takes the POS down for several minutes.)
2. Make a backup (10.3).
3. `docker restart trevo-v16-bench-1`
4. Wait. The container migrates all sites and builds before it serves. Poll
   `http://ury.localhost:8050/api/method/ping` until it answers `{"message":"pong"}` (usually 3 to 5 minutes).
5. Open `/pos` and `/trevo`. Check *Ready to open?* shows no new red line.
6. The worker and scheduler containers pick up Python changes when *they* restart. If you changed background-job code,
   restart them too: `docker restart trevo-v16-worker-1 trevo-v16-scheduler-1`.

A stack that will not start: one site with a broken database login used to make the web container restart forever.
`init.sh` now warns and goes on ("WARNING: migrate failed for ..."). Read `docker logs trevo-v16-bench-1`.

## 10.5 Building the screens

The built files are **not in git**, so build them again after a fresh clone or when they are missing.

```sh
# inside the bench container, in apps/trevo
npm ci                       # once, and after package-lock.json changes
yarn build                   # builds pos, frontend and self-order (writes trevo/public/pos, trevo, order)
bench build --app trevo      # copies assets into the site
```

Each app can be built alone: `cd pos && yarn build`. A build runs the TypeScript check first. If it prints errors, the
build fails: fix them, do not skip them. Keep the main bundle under about 2 MiB.

Phones may keep an old copy through the **service worker**. After a deploy, reload twice, or close and reopen the app.

## 10.6 Migrate and clear cache

```sh
bench --site ury.localhost migrate --skip-search-index   # tables, patches, custom fields  (changes the real site)
bench --site ury.localhost clear-cache
```

Migrating a *test copy*: the copy script does not migrate, so run migrate on the copy yourself before testing.

## 10.7 Test copies and the demo

| Command (from the repo root) | Does |
|---|---|
| `sh e2e/make_copy.sh` | Reads the real site and makes `trevo-e2e.localhost`. Stops if it already exists. |
| `sh e2e/drop_copy.sh` | Deletes the copy and its database |
| `sh e2e/make_demo.sh` | Makes the kept `trevo-demo.localhost` with a year of sales (`e2e/demo_year.py`) |

Details and the whole test round are in chapter 11.

## 10.8 Updating Frappe and ERPNext

They ship monthly fixes for version 16 and promise almost no breaking changes. The safe way:

1. Backup the real site.
2. Update on a **test copy**, migrate, run **all** tests (chapter 11).
3. Only then update the real site.

It takes about half a day, mostly waiting. Do not update the day before a busy weekend.

## 10.9 Making phones happy: https

Installing the app on a phone, the camera and offline use need a **secure address** (https). A plain
`http://192.168.x.x` address on the Wi-Fi does not qualify, `localhost` does.

Options for a restaurant:

1. A real **domain name** with a certificate (for example from Let's Encrypt by DNS), pointed at the server's address on
   the Wi-Fi. Phones then use `https://trevo.yourrestaurant.com`.
2. A local certificate installed on every phone (more work, no internet needed for it).

Settings → Install the app warns when the address is not secure.

## 10.10 A real restaurant: where to run the server (recommended, not built)

A cloud server works, but if the internet is cut, the kitchen stops. Recommended for a real restaurant:

1. A small always-on computer **in the restaurant**, wired to the router, running this stack. Phones, the kitchen screen
   and printers connect to it over the Wi-Fi. No internet needed to take orders, cook and bill.
2. A **name with https** pointing at it (10.9).
3. A **backup copied to the cloud** (database every hour, files nightly). One direction only: the restaurant server is the
   single truth, so two copies can never disagree.
4. Fonepay confirmations and tax-office sending wait for the internet and retry by themselves.
5. A **UPS** (battery) for short power cuts.
6. A written, practised way to restore the last backup on another computer if the main one dies.

If the server dies, no phone can save the day. The phone's outbox only covers short Wi-Fi drops (chapter 4.8).

## 10.11 Watching it

| Where | What it tells you |
|---|---|
| **Ready to open?** | Backups, https, background jobs, missing setup |
| **Dashboard → needs attention** | Late payments, long tables, kitchen errors, unclosed sessions |
| `/desk` → **Error Log** | Python errors on the server |
| `/desk` → **Trevo KOT Error Log** | Tickets that could not be made or printed |
| `/desk` → **Trevo Fonepay Log** | Every Fonepay request and answer (secrets removed) |
| `/desk` → **Scheduled Job Log**, **RQ Job** | Whether the timed and background jobs run |
| `docker logs <container>` | The server's own output |

## 10.12 Uninstall and clean-up

Removing the app runs `uninstall.py`, which removes Trevo's custom fields. **Do not do this on a real site.** Use a copy.

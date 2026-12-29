# Trevo Installation

While Trevo may work on existing ERPNext instance, it is recommended that you setup Trevo on a new  frappe site created for Trevo.

> :information_source: Note :
> Node.js 22.12 or newer is required. Node.js 24 is recommended


- Install ERPNext using the [official installation guide](https://github.com/frappe/bench#installation).

**To Install ERPNext to your bench:**

```sh
	bench get-app --branch version-16 erpnext https://github.com/frappe/erpnext.git
```
**To Install Frappe HR to your bench:**

Frappe HR is a dependency for employee management reports in Trevo

```sh
	bench get-app --branch version-16 hrms https://github.com/frappe/hrms.git
```

**Install the Trevo app to your bench:**

```sh
	bench get-app https://github.com/Ashutosh-Neupane/trevo-restaurant.git --branch main
```

The repository is called `trevo-restaurant` and the app inside it is called `trevo`. Bench clones it into `apps/trevo-restaurant` and installs it as the app `trevo` (`bench --site sitename install-app trevo`). The repository is public, so no login is needed.

Do not use the old address `.../rms.git`: on a bench that already has another app called `rms`, bench would ask to overwrite that app.

**Build the Trevo screens (POS, manager app, guest ordering):**

These screens are written in React. They are not stored in git, so they are built once after the app is added, and again after every update:

```sh
	cd apps/trevo
	npm ci          # installs the exact versions in package-lock.json
	yarn build      # builds pos, frontend and self-order
```
**Create New site :**

```sh
	bench new-site sitename
```
**Install ERPNext to the site :**

```sh
	bench --site sitename install-app erpnext
```
**Install Frappe HR to the site :**

```sh
	bench --site sitename install-app hrms
```

**Install Trevo app to the site :**

```sh
	bench --site sitename install-app trevo
```

**Build the site :**

```sh
	bench --site sitename build
```

**Migrate the site :**

```sh
	bench --site sitename migrate
```

# KindBite: integrating the updated frontend with the backend

## 1. Summary

The updated design (`KindBite_3_.html`) kept all its data in the browser (`localStorage`). It now runs against your
Node.js/Express + MySQL backend. Its `KBAdmin.api` functions keep their names and call new, admin-only API routes.
The existing donor, NGO and volunteer backend was kept and extended, not rewritten.

## 2. Frontend files

| File | Change |
|---|---|
| `frontend/index.html` | The updated design's markup (plus the phone-alert privacy sentence it had dropped). Compared with your previous page, the only difference is the added `admin.js` script |
| `frontend/style.css` | The updated design's styles, plus your earlier small block for the phone-alert box |
| `frontend/app.js` | Your backend-connected script, extended: removed listings, "Report a problem" button, suspended/rejected NGO banners, pickup date, admin buttons, clearer "account deactivated" message |
| `frontend/admin.js` | **New.** The design's admin dashboard and report screens. The screen code is carried over; its browser-storage service layer is replaced by API calls |
| `intro-gate.js`, `intro.js`, `scroll-effects.js`, `ui-helpers.js`, `sw.js`, manifest, icons | Unchanged (the last three scripts are byte-identical to the new design) |

The design file's inline scripts and styles are split into files because your Content-Security-Policy blocks inline
scripts. That policy was not loosened.

## 3. Backend files

**New:** `controllers/adminActions.controller.js`, `controllers/report.controller.js`, `routes/report.routes.js`,
`models/adminQueries.js`, `models/reports.js`, `models/donationNotes.js`, `models/deliveryEvents.js`,
`models/demo.js`, `utils/adminLabels.js`, `utils/adminSerializers.js`, `scripts/smoke-admin.js`, `package-lock.json`.

**Modified:** `config/database.js`, `config/env.js`, `controllers/{admin,auth,donation}.controller.js`,
`middleware/auth.js`, `models/{audit,donations,notifications,pushSubscriptions,sessions,users}.js`,
`routes/{admin.routes,index}.js`, `utils/{push,pushMessages,serializers,validators}.js`,
`db/{migrate,schemaCheck}.js`, `scripts/seed-dev.js`, `database/{schema,sample-data}.sql`, `package.json`
(adds `smoke:admin`), `.env.example`, `README.md`, `DEPLOYMENT.md`.

## 4. Database migration

One new file, `database/migrations/003_admin_dashboard.sql`. It is safe to re-run.

* New tables: `reports`, `report_notes`, `donation_notes`, `delivery_events`.
* New columns: on `users` (NGO decisions, deactivation, demo flag), on `donations` (removal, pickup date), on
  `audit_log` (target, reason, details).
* Two existing columns are made wider without losing data: `users.status` also allows `rejected` and `suspended`;
  `notifications.message` grows from 300 to 1000 characters.

Nothing is dropped, and no existing value is changed. This was checked by upgrading a database filled by your previous
version and comparing its rows before and after. **Back up your database before upgrading anyway.**

## 5. Existing features preserved

Registration and login, login throttling, idle logout, roles, listing/requesting/accepting, handover codes,
withdrawing, NGO verification, profile phone and address, records, in-app notifications, Web Push, service worker and
PWA files, security headers and CSRF checks, the original admin API addresses, and the original smoke test
(all 134 checks still pass, unchanged).

## 6. New functionality

* All 23 `KBAdmin.api` operations, checked on the server (role, confirmation, reason, current state) and audited.
* "Report a problem" for donors, NGOs and volunteers, and "Your reports".
* Rules for suspended/rejected NGOs, deactivated accounts, removed listings and unassigned volunteers.
* In-app notifications and phone alerts for the admin actions and reports.
* A pickup **date** field. You asked for dates and times; the design and database only had times.

## 7. Behaviour you should know about

* **Reset demo data** is off unless `DEMO_RESET=true` and `NODE_ENV` is not `production`. It only replaces donations and
  notifications of the demo accounts. The design's version replaced everything, so its dialog text was corrected.
* **A MySQL 8 login problem is fixed.** The previous code failed to connect on a fresh MySQL 8 account without TLS
  (`caching_sha2_password`). Public-key retrieval is now allowed automatically for a database on the same computer only.
* The design shows **every account's phone number to the admin** on the Users screen. Admins still never see handover codes.
* While a listing is removed, nobody sees its phone numbers or code.
* The old "Platform overview" table and pending-NGO list are replaced by the new Overview and NGOs screens. The old
  activity view is now the Audit log tab (admin actions) plus a "System activity" panel with "Show older entries"
  (up to 500).
* `POST /api/admin/ngos/:id/verify` still accepts an empty body, as before. The other sensitive actions require
  `{"confirmed": true}`.
* New food listings still send an in-app notification only (no phone alert), as before.
* Ordinary lists show at most 300 rows; search to find older items.

## 8. Test results (Node 22)

Main runs on MySQL 8.0.46.

| Test | Result |
|---|---|
| `npm run smoke` (original) on your original code, then on the new code | 134/134 both |
| `npm run smoke:admin` | 139/139; 144/144 with `DEMO_RESET=true` (with only one admin account, one check is skipped) |
| Upgrade: database filled by the previous version, then migrated | existing values unchanged; old accounts sign in; both suites pass |
| Clean install from the zip; manual import of `database/schema.sql` | works |
| **MariaDB 10.11**: clean install and upgrade | both suites pass, existing values unchanged |
| Headless Chromium journey on a new database (all roles, all admin actions) | 89/89 |
| Extra browser checks (filters, paging, keyboard, tablet width, other buttons) | 34/34 |
| Hostile text in every free-text field | 16/16, nothing injected |
| Web Push recipients and contents (local stand-in push service) | 20/20 |

The browser and push tests used temporary helpers that are not part of the project.

## 9. Not verified, and known limits

* Not tested: real phones, Safari, Firefox, the real push services (Google, Mozilla, Apple) and a public HTTPS
  deployment. Test phone alerts by deploying on HTTPS (`DEPLOYMENT.md`), tapping "Turn on alerts" and "Send a test alert".
* MySQL 8.4, the older MariaDB 10.4 that XAMPP ships, and Node 18/20 were not tested.
* Listings do not expire by themselves, even with a pickup date.
* An admin account cannot be deactivated from the dashboard.
* "Food safety information" is the confirmation tick box in the design; there is no free-text safety field.
* A deactivated account's open session ends at its next request (within about 30 seconds on an open page).

## 10. Install, run and test

You need Node.js 18 or newer and MySQL 8.

**Upgrading your existing project:** back up the database, copy your `.env` into this folder, then:

```bash
npm ci
npm run db:migrate
npm start
```

**Fresh install.** In MySQL:

```sql
CREATE DATABASE kindbite CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'kindbite_user'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
GRANT ALL PRIVILEGES ON kindbite.* TO 'kindbite_user'@'localhost';
FLUSH PRIVILEGES;
```

Then in the project folder:

```bash
npm ci
cp .env.example .env        # Windows: copy .env.example .env
# edit .env: DATABASE_URL, NODE_ENV=development
npm run vapid:generate      # paste the lines it prints into .env (phone alerts)
npm run db:migrate
npm run admin:create        # your own admin account
npm run seed:dev            # optional demo accounts: bakery / hope / dan / admin, password Demo@2026
npm start                   # then open http://localhost:3000
```

**Test** (development database only, because test accounts are left behind), with the server running:

```bash
npm run smoke
npm run smoke:admin
```

Both need an admin login. The demo admin is used by default. Otherwise set `SMOKE_ADMIN_USER` and `SMOKE_ADMIN_PASS`.

To try it by hand: list food as a donor, request it as an NGO, accept it as a volunteer, type the NGO's 4-digit code,
then sign in as admin and look at the Audit log.

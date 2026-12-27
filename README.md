# KindBite: Community Food Redistribution Platform

KindBite connects **donors** (restaurants, hotels, bakeries) with **NGOs** and **volunteers**, so surplus
food reaches people instead of the bin. This project is the complete platform:

* **Frontend**: your updated KindBite design (plain HTML, CSS and JavaScript), including the admin dashboard
* **Backend**: Node.js + Express
* **Database**: MySQL 8 (everyone sees the same real data, from any phone or computer)
* **Phone alerts**: Web Push, so alerts appear on phones even when KindBite is closed

> New to backend development? Read this file from the top. Every step is explained in plain words.
> When you are ready to put the site online, follow **[DEPLOYMENT.md](DEPLOYMENT.md)**.

---

## 1. How the pieces fit together

```
  Phone / computer                      Your server (Node.js + Express)                MySQL 8
 ┌───────────────────┐   https  ┌─────────────────────────────────────────┐        ┌──────────────┐
 │ frontend/         │ ───────► │ backend/  (checks who you are, what you │ ─────► │ users        │
 │  index.html       │ ◄─────── │ may do, and the rules of each delivery) │ ◄───── │ donations    │
 │  app.js, admin.js │   JSON   └───────────────┬─────────────────────────┘        │ notifications│
 └───────────────────┘                          │ after saving, sends phone alerts │ audit_log …  │
          ▲                                     ▼                                   └──────────────┘
          └──────────── Web Push (Google / Mozilla / Apple push service) ◄─────────┘
```

The browser never decides anything important. It only **shows** what the server sends. Every rule
(who can request food, who can see a phone number, whether a handover code is right) is checked on the
server, so nobody can bypass it by editing the web page.

## 2. What is in the folder

```
kindbite/
├── frontend/                 Your website (served by the backend)
│   ├── index.html            The page (your markup)
│   ├── style.css             Your design (plus a few small lines at the end for the phone-alert box)
│   ├── app.js                The app logic, talking to the backend instead of localStorage
│   ├── admin.js              The admin dashboard and "Report a problem" (window.KBAdmin)
│   ├── intro-gate.js, intro.js, scroll-effects.js, ui-helpers.js     Your original animations
│   ├── sw.js                 The "service worker": shows phone alerts when the site is closed
│   ├── manifest.webmanifest  Lets phones "Add to Home Screen" (needed for iPhone alerts)
│   └── icons/                App icon, home-screen icon and the alert badge
├── backend/
│   ├── server.js             Starts everything (npm start runs this)
│   ├── app.js                Builds the Express app, security headers, routes
│   ├── config/               env.js (settings) and database.js (MySQL connection)
│   ├── routes/               Which web address goes to which function
│   ├── controllers/          The logic of each feature (donations, auth, admin, push ...)
│   ├── models/               ALL the SQL (one file per table)
│   ├── middleware/           Login check, role check, security headers, rate limits, errors
│   ├── db/                   Migration runner, structure checker, first-admin setup
│   └── utils/                Validation, privacy rules (serializers.js), phone alerts (push.js) ...
├── database/
│   ├── schema.sql            The complete database structure in one file
│   ├── migrations/           001 core tables, 002 push subscriptions, 003 admin dashboard (safe, never delete anything)
│   └── sample-data.sql       DEMO data for testing only
├── scripts/                  migrate, create-admin, seed-dev, generate-vapid-keys, smoke-test, smoke-admin
├── package.json   .env.example   .gitignore   README.md   DEPLOYMENT.md
```

## 3. Run it on your own computer

### What you need
* **Node.js 18 or newer** (https://nodejs.org: choose "LTS"). Check with `node -v`.
* **MySQL 8** running on your computer (MySQL Installer, XAMPP/MariaDB also works for testing, or a free cloud MySQL).

### Step by step
1. **Create an empty database and a user** (in MySQL Workbench, phpMyAdmin or the `mysql` command):
   ```sql
   CREATE DATABASE kindbite CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'kindbite_user'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
   GRANT ALL PRIVILEGES ON kindbite.* TO 'kindbite_user'@'localhost';
   FLUSH PRIVILEGES;
   ```
2. **Install the project's packages** (open a terminal in the `kindbite` folder):
   ```bash
   npm install
   ```
   This creates a `node_modules` folder and a `package-lock.json` file. **Commit `package-lock.json` to GitHub**
   (it makes your hosting install exactly the same versions you tested).
3. **Create your settings file**: copy `.env.example` to `.env` (Windows: `copy .env.example .env`) and edit it.
   At minimum set `DATABASE_URL` to your database, for example
   `mysql://kindbite_user:choose-a-strong-password@127.0.0.1:3306/kindbite`.
4. **Create the tables** (safe to run as many times as you like):
   ```bash
   npm run db:migrate
   ```
5. **Create your administrator** (the website can never create admins; this is the secure way):
   ```bash
   npm run admin:create
   ```
6. *(Optional)* **Phone alerts**: `npm run vapid:generate`, then paste the three lines it prints into `.env`.
   See [section 5](#5-phone-alerts-web-push).
7. *(Optional, testing only)* **Demo data**: `npm run seed:dev` creates demo accounts
   (`bakery`, `hope`, `dan`, `admin`; password `Demo@2026`). Set `DEMO_MODE=true` in `.env` to show the hint on the login page.
   It refuses to run when `NODE_ENV=production`, so demo accounts can never reach your live site.
   To also get the admin's **Reset demo data** button (Records tab) for presentations, set `DEMO_RESET=true`.
8. **Start the server**:
   ```bash
   npm start
   ```
   Open http://localhost:3000. (When you edit code, `npm run dev` restarts automatically.)
9. **Check that everything works**: with the server running, open a second terminal and run `npm run smoke`
   (the donor, NGO and volunteer workflow, 134 checks) and then `npm run smoke:admin` (the admin dashboard, reports
   and account controls, about 140 checks). Both print a tick or a cross for every rule. `smoke:admin` needs an admin
   login: it uses the demo admin, or set `SMOKE_ADMIN_USER` and `SMOKE_ADMIN_PASS`.
   Use them on your own computer/test database only, because they leave test accounts behind.

> The server also runs the migrations by itself every time it starts (`AUTO_MIGRATE=true`).
> They only *add* things. They never delete or reset anything.

## 4. The workflow and who can see what

```
Donor lists food ──► NGO requests it ──► Volunteer accepts the pickup ──► Volunteer enters the NGO's code ──► Delivered
   (Available)          (Requested)               (Assigned)                                                  (Delivered)
```

Every step is validated on the server. Duplicate requests, two volunteers accepting the same pickup at the
same moment, and wrong people completing a delivery are all refused (each change is one guarded database update).
Donors choose a pickup **date** and time window.

**What the admin can do** (Admin tab: Overview, NGOs, Users, Donations, Deliveries, Reports, Audit log):

* NGOs: verify, reject, suspend, reactivate. Accounts: deactivate (signs them out at once) and reactivate.
* Listings: remove (with a reason, the record is kept), restore, add an internal note.
* Deliveries: unassign a volunteer (they cannot take that delivery again and the NGO gets a new code) or cancel it.
* Reports ("Report a problem" from donors, NGOs and volunteers): investigate, add notes, resolve.
* Every action asks for confirmation where it matters, needs a reason where it matters, and is written to the audit log.
  All of this is checked again on the server (`backend/controllers/adminActions.controller.js`).

| Information | Who can see it | When |
|---|---|---|
| Volunteer's phone | Admin, that donation's donor, that donation's NGO | only while the delivery is **assigned** |
| Donor's phone | Admin, the requesting NGO, the **assigned** volunteer | only while **requested / assigned** (the volunteer only after accepting) |
| NGO full address | Admin, the NGO, the assigned volunteer | volunteers browsing open pickups see only **area + city** |
| Handover code (4 digits) | Only the NGO that requested | until the delivery is done; then erased. **Admins never see it** |
| Every account's phone number | Admin | on the admin's **Users** screen, so people can be contacted |
| Admin notes, delivery history, other people's reports | Admin only | always |

While an admin has **removed** a listing, nobody sees phone numbers or the code for it, and it cannot be requested,
accepted or completed.

This is decided in **`backend/utils/serializers.js`**: what the server does not send, the browser never has.

**Handover code:** made with the operating system's secure random generator, compared in constant time, and
**locked for 15 minutes after 5 wrong tries**, so nobody can try all 10,000 codes.

## 5. Phone alerts (Web Push)

Alerts appear on a phone or computer **even when KindBite is closed**. The bell and its list inside the app
work exactly as before; phone alerts are an addition.

### How it works, in simple steps
1. A person opens the bell and taps **Turn on alerts**. The browser asks permission and gives the page a private
   *alert address* (a "push subscription").
2. The page sends it to the server, which saves it **encrypted** in MySQL (table `push_subscriptions`), tied to that account.
3. When something happens (for example an NGO requests food), the server first saves the change, then sends a short
   message to exactly the right people. The phone's push service (Google, Mozilla or Apple) wakes the browser,
   which runs `frontend/sw.js` and shows the alert. Tapping it opens KindBite on the right page.

### Which event alerts whom

| Event | Phone alert goes to | In the bell too |
|---|---|---|
| An NGO **requests a donor's food** | that donation's **donor** and every **volunteer** (a pickup is waiting) | yes |
| A volunteer **accepts the pickup** | that donation's **donor** and the **requesting NGO** | yes |
| The **delivery is completed** | that donation's **donor** and the **NGO** | yes |
| An NGO **registers** and needs verification | every **admin** | yes |
| An admin **verifies, rejects, suspends or reactivates** an NGO | **that NGO** | yes |
| An admin **deactivates or reactivates** an account | that person | yes (seen once they can sign in) |
| An admin **removes or restores** a listing | the donor, plus the NGO and volunteer on it | yes |
| An admin **unassigns a volunteer** | that volunteer, the NGO, the donor; the other volunteers hear the pickup is open again | yes |
| An admin **cancels** a delivery | the NGO, the volunteer (if any) and the donor | yes |
| Someone sends a **report** | every admin | yes |
| A report is **taken up or resolved** | the person who sent it | yes |
| A donor lists new food | nobody (only the in-app bell, for NGOs) | yes |

Recipients are worked out **by the server from the donation's own donor and NGO**, never from anything the
browser sends. Nobody else receives these alerts.

### Privacy: lock-screen safe
Alerts show on lock screens, so they only say *what* happened (for example "Hope Kitchen requested your Vegetable
biryani"). They **never contain phone numbers, handover codes, street addresses, usernames or passwords**, and the
reason an admin typed is only in the app, never in an alert.
The exact wording of every alert is in `backend/utils/pushMessages.js`.

### Setting it up
```bash
npm run vapid:generate
```
Paste the three lines into `.env` (or your hosting's environment variables):
```
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...        <- SECRET. Never put this in GitHub or in the frontend.
VAPID_SUBJECT=mailto:your-real-email@example.com
```
* Create the keys **once**. If you change them later, everybody has to turn alerts on again.
* If the keys are missing or wrong the rest of KindBite works normally and the bell shows
  "Alerts are not set up on this server yet". The startup log explains why.
* **Phone alerts need `https://`** on the live site (`http://localhost` is fine for testing).

### Devices and browsers
* **Android (Chrome, Edge, Firefox, Samsung Internet), Windows/macOS/Linux (Chrome, Edge, Firefox)**: works in the browser.
* **iPhone / iPad (iOS 16.4 or newer)**: Apple only allows alerts for sites added to the Home Screen. In Safari tap
  *Share → Add to Home Screen*, open KindBite **from the Home Screen icon**, then turn alerts on in the bell.
  KindBite shows exactly this tip when it detects an iPhone.
* Old browsers and insecure pages show a friendly note instead of a broken button. If a person **blocks** notifications,
  the bell explains how to allow them and offers **Check again**.

### What happens to alerts when someone logs out
* **Press "Log out"**: alerts stop on that device (so a shared phone stops showing your news).
* **Logged out automatically after 10 idle minutes**: alerts **stay on**. That is the whole point: you are away from the
  app, and you should still hear about pickups.
* If another person logs in on the same phone, the first person's alerts are cancelled on it.

### How subscriptions are stored securely
* The alert address and its two keys are encrypted with AES-256-GCM before they reach MySQL; a stolen copy of the
  database reveals none of them, and an edited row is detected and discarded.
  (The encryption key is derived from `VAPID_PRIVATE_KEY`, so there is no extra secret to manage.)
* The server only sends to the real push services of browsers (Google, Mozilla, Apple, Microsoft). A malicious user cannot
  make your server call another website (this attack is called SSRF).
* A device belongs to one account; at most 10 devices per account; dead devices are removed automatically.
* Sending happens **after** the database change is saved, in the background, and can never break a delivery.

### Try it on your phone
1. Deploy over https (see DEPLOYMENT.md), open the site on your phone, log in.
2. Tap the bell → **Turn on alerts** → allow. Then tap **Send a test alert**.
3. Close the browser. Have another account (for example on your laptop) request food from your donor account.
   The alert should appear on the phone within a few seconds.

## 6. Security in plain words

| Protection | How it is done |
|---|---|
| Passwords | salted **bcrypt** hashes (never stored or logged in plain text) |
| Login | random token in an **HttpOnly, SameSite=Strict** cookie (Secure on https). Only a hash of the token is stored in MySQL |
| Sessions | end after **10 idle minutes** (counted on the server) or 12 hours at most. Automatic refreshes do not count as activity |
| Guessing passwords | counted before checking: 5 tries = 30 s wait, then 5 min, 15 min, 1 h. Unknown usernames look the same as wrong passwords |
| Roles | every protected address checks login **and** role; blocked attempts are written to the audit log |
| Admin actions | checked on the server: role, confirmation, written reason and the current state (the row is locked, so two people cannot collide) |
| Switched-off accounts | cannot sign in; a session that is still open ends at its next request |
| Admins | can only be created with `npm run admin:create` (or the one-time `ADMIN_*` settings), never from the website |
| SQL injection | every query uses `?` placeholders; user text is never pasted into SQL |
| XSS | the Content-Security-Policy only allows your own scripts; all text is escaped on screen |
| CSRF | SameSite cookie + `Sec-Fetch-Site` check + JSON-only requests |
| Headers | **Helmet** (CSP, HSTS, no-sniff, no framing, no `X-Powered-By`) |
| CORS | off (same website only) unless you list addresses in `CORS_ORIGINS` |
| Errors | users get a short safe message; details go only to the server log |
| Secrets | only in environment variables; `.env` is in `.gitignore` |
| Demo accounts | exist only if you load the sample data, and the hint shows only when `NODE_ENV` is not production |

**Please remember:** passwords travel from the browser to the server, so the live site **must use https://**.

## 7. The API (for the curious)

All answers are JSON: `{ "ok": true, ... }` or `{ "ok": false, "error": { "code", "message" } }`.

| Address | Who | What |
|---|---|---|
| `GET /api/health`, `GET /api/config` | anyone | server and database status; public settings |
| `POST /api/auth/register`, `/login`, `/logout` | anyone | create account (donor / ngo / volunteer), log in, log out |
| `GET /api/auth/session`, `/me`; `POST /api/auth/ping` | logged in | who am I; keep the session alive |
| `PUT /api/profile/phone`, `/location` | donor+volunteer / NGO | update contact number / organisation location |
| `POST /api/donations` | donor | list food |
| `GET /api/donations/available?q=` | NGO | browse + search |
| `GET /api/donations/open-pickups` | volunteer | requests waiting for a volunteer |
| `GET /api/donations/mine` | donor, NGO, volunteer | my listings / requests / deliveries |
| `POST /api/donations/:id/request` | verified NGO | request food (creates the handover code) |
| `POST /api/donations/:id/accept` | volunteer | accept a pickup |
| `POST /api/donations/:id/complete` `{code}` | assigned volunteer | finish with the NGO's code |
| `POST /api/donations/:id/withdraw` | donor | withdraw an available listing |
| `GET /api/records`, `GET /api/stats` | logged in | records table; dashboard numbers |
| `GET /api/notifications`, `POST /api/notifications/read` | logged in | the bell |
| `GET /api/push/config`; `POST /api/push/subscribe`, `/unsubscribe`, `/test` | logged in | phone alerts |
| `POST /api/reports`, `GET /api/reports/mine` | donor, NGO, volunteer | "Report a problem" and your own reports |
| `GET /api/admin/overview`, `/ngos`, `/users`, `/donations`, `/donations/:id`, `/deliveries`, `/reports`, `/audit` | admin | dashboard screens (with search and filters) |
| `GET /api/admin/ngos/pending`, `/audit-log` | admin | pending NGOs; every log line (kept from the first version) |
| `POST /api/admin/ngos/:id/verify`, `/reject`, `/suspend`, `/reactivate` | admin | NGO applications |
| `POST /api/admin/users/:id/deactivate`, `/reactivate` | admin | accounts |
| `POST /api/admin/donations/:id/remove`, `/restore`, `/note` | admin | listings |
| `POST /api/admin/deliveries/:id/reassign`, `/cancel` | admin | deliveries |
| `POST /api/admin/reports/:id/start`, `/note`, `/resolve` | admin | reports |
| `POST /api/admin/system/reset-demo` | admin | demo data only; refused unless `DEMO_RESET=true` outside production |

Sensitive admin actions must send `{ "confirmed": true }` and, where the screen asks for one, a `reason`. (`verify`
also still accepts an empty body, as it always did.)

## 8. The database

| Table | Purpose |
|---|---|
| `users` | donors, NGOs, volunteers, admins (unique username and name; NGO address columns; `status` active / pending / verified / rejected / suspended; who decided, when and why; deactivation) |
| `donations` | listings and their status `available → requested → assigned → delivered`; pickup date and times; "withdrawn" (by the donor) and "removed" (by an admin) keep the record |
| `notifications` | the bell: one row per person, so it follows them to any device |
| `audit_log` | platform activity, and every admin action with its target, reason and details |
| `reports`, `report_notes` | "Report a problem" and the admin's notes on it |
| `donation_notes` | internal admin notes on a listing |
| `delivery_events` | when an admin unassigned a volunteer or cancelled a delivery |
| `sessions` | login sessions (token hash, last activity, expiry) |
| `push_subscriptions` | phone-alert devices, **encrypted**, one owner each |
| `schema_migrations` | which migration files have been applied |

All tables are InnoDB, `utf8mb4`, have primary keys, foreign keys, indexes and timestamps. Times are stored in UTC.

**Upgrading an existing KindBite database:** just start the new version (or run `npm run db:migrate`). Migration 003
only *adds* tables and columns (and allows two more NGO statuses and longer notification messages). Existing rows are
not touched. Make a backup first anyway: it is a good habit.

**Nothing in this project drops, truncates or resets a table.** Rows are only deleted automatically for finished login
sessions and dead phone-alert devices, and by **Reset demo data**, which removes demo-account donations and their
notifications and is switched off unless you set `DEMO_RESET=true` on a development computer.

## 9. How your updated design was connected

The page looks and behaves like your updated design. Only the data moved from the browser to the server.

| In the design file (browser only) | Now |
|---|---|
| Accounts, donations, reports, audit log and notifications in `localStorage` | MySQL, through `/api/...` |
| `KBAdmin.api` changed the data in the browser | the same function names call the server, which checks every rule again |
| Passwords hashed in the browser | hashed on the server with bcrypt |
| Admin rules enforced by the page | enforced by the server (the page only shows the dialogs) |
| "Reset demo data" replaced **all** donations | only demo accounts' donations, and only when `DEMO_RESET=true` (the dialog says so) |
| Inline `<script>` and `<style>` in one file | split into files, because the security policy only allows your own script files |

**Added (small, in your style):** a **Pickup date** field on the donor form; the phone-alert box in the bell panel; an
automatic refresh every 30 seconds; `sw.js`, the manifest and icons. The only settings kept in `localStorage` are harmless
preferences (sound, "intro seen", phone-alert hints). **No app data is stored in the browser.**

## 10. Settings (environment variables)

See **`.env.example`**: every setting is explained there. The important ones:

| Variable | Meaning |
|---|---|
| `NODE_ENV` | `production` on the live site (also the default if missing), `development` on your computer |
| `PORT` | the host gives you the port. The app always listens on `0.0.0.0` (a hosting platform's own `HOST` variable is deliberately ignored; `BIND_HOST` exists but you should not need it) |
| `DATABASE_URL` | `mysql://USER:PASSWORD@HOST:3306/DATABASE`. Alternatively `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`. `DB_SSL=true` for encrypted connections |
| `TRUST_PROXY` | `1` behind a hosting proxy (default in production), `0` on your computer |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | phone alerts (optional) |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | create the first admin on first start, then delete `ADMIN_PASSWORD` |
| `AUTO_MIGRATE` | `true` = create/update tables on start (safe) |
| `DEMO_MODE`, `DEMO_RESET` | development only: show the demo-account hint; allow the admin's "Reset demo data" |
| `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` | only for a MySQL on **another** computer without TLS (on your own computer it is automatic) |

## 11. Testing

With the server running:

```bash
npm run smoke          # donor, NGO and volunteer workflow, privacy and security rules (134 checks)
npm run smoke:admin    # admin dashboard, reports, account controls, pickup dates, demo reset (about 140 checks)
```

Both use real HTTP requests and your real database, create accounts whose names start with `smk`, and print a tick or a
cross for each rule. `smoke:admin` tests the real demo reset when the server runs with `DEMO_RESET=true`, and checks
that it is refused otherwise.

**What was verified when the updated design was integrated** (MySQL 8.0.46, Node 22, packages installed from npm;
the two scripts also on MariaDB 10.11):

* both scripts above, on a new database and on a database created and filled by the previous version of this project
  (the upgrade changed no existing value);
* every screen and button driven in a real headless Chromium: donor, NGO, volunteer, all seven admin sections and
  their dialogs, phone and tablet widths, keyboard use, hostile text in every free-text field, no script errors and no
  Content-Security-Policy violations;
* Web Push messages decrypted by a stand-in push service on the same computer: the right people, and no reasons, codes,
  addresses or phone numbers in them.

**Not verified:** real phones, Safari and Firefox, the real push services (Google, Mozilla, Apple), and a deployment on a
public HTTPS host. Please test those yourself, using section 6 and `DEPLOYMENT.md`.

## 12. Troubleshooting

| You see | Usually means |
|---|---|
| `No database is configured` | `DATABASE_URL` is missing. Check `.env` |
| `Could not connect to MySQL: ECONNREFUSED` | MySQL is not running, or the host/port is wrong |
| `Access denied for user` | wrong user or password in `DATABASE_URL` (special characters in the password must be percent-encoded, e.g. `@` becomes `%40`) |
| `Table "users" exists but is missing column(s)` | an older KindBite database: run `npm run db:migrate` (your data is kept). Otherwise the database holds another project's tables: use an empty one |
| `caching_sha2_password authentication requires either a TLS/SSL connection` | MySQL 8 on another computer without TLS: set `DB_SSL=true` (best) or `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` |
| "Demo reset is switched off on this server" | that is the default. For a demo: `DEMO_RESET=true` in `.env`, not in production, then restart |
| Login works but you are logged out at once | the site is on `http://` while `COOKIE_SECURE=true`; or behind a proxy with `TRUST_PROXY=0` |
| `Too many attempts. Try again in N seconds` | the login limit (5 wrong passwords). Wait and retry |
| The bell says "Alerts are not set up on this server yet" | `VAPID_*` keys missing or wrong: read the startup log line starting `[push]` |
| Alerts blocked | the person denied notifications for the site in the browser settings |
| No alert on iPhone | add KindBite to the Home Screen and open it from there (iOS 16.4+) |
| A test alert says "not registered" | tap **Turn on alerts** again on that device |

## 13. Ideas for later
* An "expired listing" time limit (a listing stays available until someone requests it or it is withdrawn/removed).
* An NGO contact number (the design only collects donor and volunteer numbers).
* Email or SMS as a backup to phone alerts; per-person choice of alerts.

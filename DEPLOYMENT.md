# Deploying KindBite (GitHub + EthioDeploy): preparation guide

This guide prepares you to put KindBite online. **Nothing has been deployed.** The project was prepared
without access to your GitHub or EthioDeploy accounts, and no passwords or database credentials were requested.
You will do the actual upload and deployment yourself; the steps below tell you exactly what to prepare and check.

> The exact buttons and menu names in EthioDeploy may differ from the words used here. Look for the equivalent
> ("Environment variables", "Start command", "Logs", "Database"). If something does not match, ask for help with
> a screenshot of that screen.

---

## 0. Checklist before you start

- [ ] On your own computer these four commands work: `npm install`, `npm run db:migrate`, `npm start`, `npm run smoke`
- [ ] You have a GitHub account and have created an **empty, private** repository (for example `kindbite`)
- [ ] Your EthioDeploy account has a **Node.js** app and the **MySQL 8** add-on you already provisioned
- [ ] You know the MySQL connection details (EthioDeploy shows them, or gives a `DATABASE_URL`)
- [ ] You ran `npm run vapid:generate` and saved the three lines somewhere private (only if you want phone alerts)
- [ ] The live site will use **https://** (needed for secure login cookies and for phone alerts)

---

## 1. Which files go to GitHub

The project has 70 files in total (about 429 KB).

**Upload everything in this list:**

```
frontend/        backend/        database/        scripts/
package.json     package-lock.json     .env.example     .gitignore     README.md     DEPLOYMENT.md
```

> `package-lock.json` appears the first time you run `npm install` on your computer. Upload it too: it makes the
> server install exactly the versions you tested.

**Never upload:**

| Do NOT upload | Why |
|---|---|
| `.env` | holds your database password and the VAPID private key. (`.gitignore` already blocks it) |
| `node_modules/` | huge, and the server re-creates it. (`.gitignore` already blocks it) |
| any note or screenshot containing a password | GitHub history is forever |

### Upload with Git (recommended)
Create the empty repository on GitHub first, then in a terminal inside the `kindbite` folder:

```bash
git init
git add .
git status                      # CHECK: the list must NOT contain ".env" or "node_modules"
git commit -m "KindBite: MySQL backend and phone alerts"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/kindbite.git
git push -u origin main
```

### Or upload through the GitHub website
"Add file → Upload files" accepts many files at once; drag the **contents** of the `kindbite` folder (not the folder
itself). The website may limit a single upload to 100 files, so upload `frontend` and `backend` in separate batches.
Do not upload `.env` or `node_modules`.

> **If you ever upload a secret by mistake:** change that secret immediately (new database password, new VAPID keys).
> Deleting the file afterwards is not enough, because GitHub keeps the history.

---

## 2. Environment variables

Add these in the EthioDeploy dashboard (the place for **Environment Variables / Settings**). There is **no `.env` file on the server**.

| Name | Value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | **Required.** Turns on secure behaviour and removes every demo feature |
| `DATABASE_URL` | `mysql://USER:PASSWORD@HOST:3306/DATABASE` | From your MySQL add-on. If it gives separate values instead, use `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` |
| `PORT` | *(usually provided automatically)* | Do not set it unless EthioDeploy tells you to |
| `TRUST_PROXY` | `1` | The platform sits in front of your app. Default in production, but set it explicitly |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | your choice (10+ characters, letter + number) | **First start only**, see section 6. Then delete `ADMIN_PASSWORD` |
| `ADMIN_NAME` | e.g. `Platform Admin` | optional |
| `VAPID_PUBLIC_KEY` | from `npm run vapid:generate` | phone alerts |
| `VAPID_PRIVATE_KEY` | from `npm run vapid:generate` | phone alerts. **SECRET** |
| `VAPID_SUBJECT` | `mailto:your-real-email@example.com` | phone alerts |
| `DB_SSL` | `true` | only if your MySQL provider requires encrypted connections |

Leave these **unset** in production: `DEMO_MODE`, `COOKIE_SECURE` (it detects https by itself), `CORS_ORIGINS`.
Special characters in the database password (`@ : / # ?`) must be percent-encoded inside `DATABASE_URL`
(for example `@` becomes `%40`).

---

## 3. How the app connects to MySQL

* It reads **`DATABASE_URL`** (or the separate `DB_*` values). Nothing is hard-coded and nothing points at `localhost`.
* It opens a **pool** of up to 10 connections (`DB_POOL_SIZE`) and reuses them.
* If MySQL is not ready yet when the app starts, it retries for about 30 seconds before giving up with a clear message.
* Times are stored in UTC; text is `utf8mb4`.
* It **reuses your existing MySQL add-on**. No second database service is needed.

---

## 4. Preparing the database safely

Use the MySQL add-on you already have. The database can be empty.

**Option A. Automatic (simplest).** With `AUTO_MIGRATE=true` (the default) the app creates the tables the first time it starts.

**Option B. Manual.** From a console that can reach the live database, with the same `DATABASE_URL` set:
```bash
npm run db:migrate        # creates / updates the tables
npm run db:check          # only reports; changes nothing
```
or import `database/schema.sql` with phpMyAdmin or MySQL Workbench.

**Why this is safe**
* The migrations only **add** things (new tables and columns; 003 also allows two more NGO statuses and longer
  notification messages). Nothing is dropped, truncated, reset or deleted, and existing rows are not changed.
* Each migration file runs once and is recorded in the `schema_migrations` table, so restarts and redeploys change nothing.
* **Your records survive restarts and redeploys.** Data lives in MySQL, not on the app server.
* If the database already contains tables called `users`, `donations`, ... that were made by something else, KindBite
  **does not touch them**. It stops at startup and lists exactly which columns are missing. Use an empty database.
* Before big changes, make a backup (a MySQL dump from phpMyAdmin or your provider's backup tool).

---

## 5. Build and start commands

| Setting | Value |
|---|---|
| Node.js version | 18 or newer (20 or 22 is better) |
| Install / build command | `npm install` (or `npm ci`, because `package-lock.json` is included) |
| **Start command** | `npm start` (this runs `node backend/server.js`) |
| Port | the app listens on `0.0.0.0` and on the `PORT` the platform provides |

---

## 6. Create the first administrator

Admins can **never** register on the website. Choose one way:

**Way 1. Environment variables (no terminal needed).** Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` (and `ADMIN_NAME`).
On the first start, if no admin exists, one is created. **Then delete `ADMIN_PASSWORD` from the settings** and restart.
(It is ignored once an admin exists, but a password should not sit in settings forever.)

**Way 2. Terminal.** If EthioDeploy gives you a console: `npm run admin:create` (asks for a username and a hidden password).
To reset a forgotten admin password: `npm run admin:create -- --reset-password`.

---

## 7. Reading the logs

Open the **Logs** (or "Runtime logs" / "Console") page of your EthioDeploy app. **A healthy start looks like this:**

```
[kindbite] starting in production mode
[db] connected to MySQL
[db] applying 001_initial_schema.sql ...           <- only the very first time
[db] applying 002_push_subscriptions.sql ...       <- only the very first time
[db] applying 003_admin_dashboard.sql ...          <- once (also when upgrading an older KindBite)
[db] 3 migration(s) applied.                       <- later starts: "database is up to date."
[push] Phone alerts are ON (VAPID keys loaded).    <- or "OFF" with the reason
[kindbite] listening on http://0.0.0.0:PORT
```

| Log line | Meaning and fix |
|---|---|
| `No database is configured` | `DATABASE_URL` is missing or empty |
| `DATABASE_URL is not a valid address` | wrong format, or a password with special characters that is not percent-encoded |
| `cannot reach MySQL yet (ECONNREFUSED)` / `Could not connect to MySQL` | wrong host or port, or the add-on is not running |
| `Access denied for user` | wrong database user or password |
| `Table "users" exists but is missing column(s)` | an older KindBite database: run `npm run db:migrate` (your data is kept). Otherwise it holds another project's tables; use an empty database |
| `[push] Phone alerts are OFF. ...` | the VAPID keys are missing or wrong; the message says which |
| `[admin] ADMIN_USERNAME / ADMIN_PASSWORD were not used: ...` | the password is too weak (10+ characters, letter + number) or the name is taken |
| `[push] delivery to fcm.googleapis.com failed (403)` | the VAPID keys were changed after people subscribed. They must turn alerts on again |

Logs never contain passwords, handover codes, alert addresses or keys.

---

## 8. Test the live website

Replace `YOUR-SITE` with your address.

1. **Health:** open `https://YOUR-SITE/api/health`. You should see `{"ok":true,"status":"up","database":"up", ...}`.
2. **Padlock:** the address bar shows https. The page looks exactly like on your computer. Press F12, open *Console*: no red errors.
3. **No demo accounts:** the login page has **no** "Demo accounts" line, and `bakery / Demo@2026` does not log in.
   There is no "Reset demo data" button (it cannot be switched on in production).
4. **Admin:** log in with the admin you created.
5. **Full workflow, on three different devices** (for example laptop, phone, a friend's phone):
   * register a donor, an NGO and a volunteer; verify the NGO as admin
   * donor lists food → NGO requests it → volunteer accepts → volunteer enters the NGO's 4-digit code → "Delivered"
   * check the bell on **another device** shows the same notifications
   * check the volunteer sees only the NGO's **area and city** before accepting and the full address after
6. **Data survives a restart:** restart or redeploy the app in EthioDeploy. Log in again. Everything is still there.
7. **Secrets are not exposed:** `https://YOUR-SITE/.env` and `https://YOUR-SITE/backend/server.js` both show "Not found".
8. **Login limit:** five wrong passwords in a row for one username make the sixth say "Too many attempts".

> You *can* run `BASE_URL=https://YOUR-SITE npm run smoke` against the live site, but it leaves test accounts and
> donations behind. Prefer to run it against a separate test deployment.

---

## 9. Phone alerts on the live site

1. Make sure the three `VAPID_*` variables are set and the log says `Phone alerts are ON`.
2. On your phone open `https://YOUR-SITE`, log in, tap the **bell**, tap **Turn on alerts**, press **Allow**.
3. Tap **Send a test alert**. It should appear within seconds.
4. Close the browser completely. From another device, make an NGO request food from your donor account.
   The phone should show "Your food was requested".

**iPhone / iPad (iOS 16.4 or newer):** open the site in Safari → *Share* → **Add to Home Screen** → open KindBite
from the **Home Screen icon** → bell → Turn on alerts. In a normal Safari tab, Apple does not allow alerts.

If it does not work, check in this order: https is used → the log says alerts are ON → the person did not block
notifications in the browser settings → the same VAPID keys were used the whole time.

---

## 10. Updating the site later

* Change code → `git push` → redeploy in EthioDeploy. New migrations run automatically at start.
* Change an environment variable → restart the app.
* **Do not change the VAPID keys** unless you must; if you do, everyone has to turn alerts on again.
* Before a big update, back up the database.
* `package-lock.json` should always be committed.

---

## 11. Quick troubleshooting

| Problem | Try this |
|---|---|
| Blank page or "Cannot GET /" | the start command must be `npm start`, and the log must say `listening` |
| 502 / 503 from the platform | the app crashed at start; read the log (section 7) |
| Login works but you are logged out on the next click | set `TRUST_PROXY=1`; make sure the site is opened through https |
| "Too many attempts" for everybody at once | `TRUST_PROXY` is wrong, so everyone looks like one visitor. Set it to `1` |
| Cannot register a user: "already taken" | usernames **and** display names must be unique (case-insensitive) |
| An NGO cannot request food | an admin has not verified it, or rejected or suspended it (Admin → NGOs) |
| The volunteer's code is refused 5 times | the delivery locks for 15 minutes; wait, then enter the right code |

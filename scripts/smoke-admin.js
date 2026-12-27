'use strict';
/**
 * End-to-end check of the ADMIN dashboard, "Report a problem" and the account controls of a RUNNING server,
 * using real HTTP requests and your real database.
 *
 *   1. Start the server in one terminal:   npm start
 *   2. Run this in a second terminal:      npm run smoke:admin
 *
 * Same rules as smoke-test.js: it creates throw-away accounts (names start with "smk"), so use a development
 * database only. It needs an admin login:  SMOKE_ADMIN_USER / SMOKE_ADMIN_PASS  (default: the demo admin).
 *
 * "Reset demo data": when the server runs with DEMO_RESET=true (development only) the real reset is tested too and
 * checks that your non-demo data is untouched; otherwise it checks that the reset is refused.
 */
const BASE = (process.env.BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`).replace(/\/$/, '');
const ADMIN_USER = process.env.SMOKE_ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.SMOKE_ADMIN_PASS || 'Demo@2026';
const RUN = Math.random().toString(36).slice(2, 7);
const PASSWORD = 'Smoke-Test-123';

let passed = 0;
let failed = 0;
let skipped = 0;
const failures = [];

const section = (title) => console.log(`\n${title}`);
function check(condition, label, detail) {
  if (condition) {
    passed += 1;
    console.log(`  ✅ ${label}`);
  } else {
    failed += 1;
    failures.push(label);
    console.log(`  ❌ ${label}${detail ? '   -> ' + detail : ''}`);
  }
}
const skip = (label) => {
  skipped += 1;
  console.log(`  ⏭️  SKIPPED: ${label}`);
};
const describe = (r) => `HTTP ${r.status} ${r.json && r.json.error ? r.json.error.code + ': ' + r.json.error.message : JSON.stringify(r.json).slice(0, 200)}`;
const expectStatus = (r, status, label) => check(r.status === status, label, r.status === status ? '' : `expected ${status}, got ${describe(r)}`);
const expectError = (r, status, code, label) =>
  check(r.status === status && r.json && r.json.error && r.json.error.code === code, label, `expected ${status} ${code}, got ${describe(r)}`);

class Client {
  constructor(name) {
    this.name = name;
    this.jar = {};
  }
  async call(method, url, body) {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['Content-Type'] = 'application/json';
    const cookie = Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(BASE + url, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body === undefined ? {} : body), redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i).trim();
      const v = pair.slice(i + 1).trim();
      if (!v || /expires=thu, 01 jan 1970/i.test(c)) delete this.jar[k];
      else this.jar[k] = v;
    }
    let json = null;
    try {
      json = await res.json();
    } catch (e) {
      /* not JSON */
    }
    return { status: res.status, json };
  }
  get(url) { return this.call('GET', url); }
  post(url, body) { return this.call('POST', url, body); }
}

const NGO_LOCATION = { address: '9 Admin Test Road', area: 'Testville', city: 'Kochi', pin: '682001' };
const FOOD = (label) => ({ food: `Adm ${label} ${RUN}`, portions: 30, pickupLocation: '5 Admin Street', availableFrom: '10:00', availableUntil: '12:00', foodSafetyConfirmed: true });

async function makeUser(role, tag, extra = {}) {
  const client = new Client(tag);
  const body = { username: `smk_a${tag}_${RUN}`, name: `Smoke A${tag} ${RUN}`, role, password: PASSWORD, ...extra };
  const r = await client.post('/api/auth/register', body);
  if (r.status !== 201) throw new Error(`could not register ${tag}: ${describe(r)}`);
  client.id = r.json.user.id;
  client.username = body.username;
  client.fullName = body.name;
  return client;
}
const login = async (username, password = PASSWORD) => {
  const c = new Client(username);
  const r = await c.post('/api/auth/login', { username, password });
  return { c, r };
};
const notes = async (client) => (await client.get('/api/notifications?limit=50')).json.notifications || [];
const hasNote = async (client, kind, pattern) => (await notes(client)).some((n) => n.kind === kind && (!pattern || pattern.test(n.message)));
const findIn = async (client, url, id) => ((await client.get(url)).json.donations || []).find((d) => d.id === id);
const donate = async (donor, label) => {
  const r = await donor.post('/api/donations', FOOD(label));
  if (r.status !== 201) throw new Error('donation failed: ' + describe(r));
  return r.json.donation;
};
const request = (ngo, d) => ngo.post(`/api/donations/${d.id}/request`);
const accept = (vol, d) => vol.post(`/api/donations/${d.id}/accept`);
const codeFor = async (ngo, id) => (await findIn(ngo, '/api/donations/mine', id) || {}).handoverCode;

/** True if any object key or string value anywhere in the data matches. Used to prove secrets are never sent. */
function deepHas(value, keyPattern) {
  if (Array.isArray(value)) return value.some((v) => deepHas(v, keyPattern));
  if (value && typeof value === 'object') return Object.entries(value).some(([k, v]) => keyPattern.test(k) || deepHas(v, keyPattern));
  return false;
}

async function main() {
  console.log(`KindBite ADMIN smoke test against ${BASE}  (run id: ${RUN})`);
  const anon = new Client('visitor');
  let r = await anon.get('/api/health');
  if (r.status !== 200) {
    console.log(`\nCannot reach the server at ${BASE}. Start it first with:  npm start\n`);
    process.exit(2);
  }

  const adminLogin = await login(ADMIN_USER, ADMIN_PASS);
  if (adminLogin.r.status !== 200) {
    console.log(`\nCannot sign in as admin "${ADMIN_USER}" (${describe(adminLogin.r)}). Set SMOKE_ADMIN_USER / SMOKE_ADMIN_PASS.\n`);
    process.exit(2);
  }
  const admin = adminLogin.c;
  const adminUser = adminLogin.r.json.user;

  const donor = await makeUser('donor', 'd', { phone: '+15550201111' });
  const donor2 = await makeUser('donor', 'e', { phone: '+15550201112' });
  const ngo = await makeUser('ngo', 'n', { location: NGO_LOCATION });
  const ngo2 = await makeUser('ngo', 'o', { location: { ...NGO_LOCATION, address: '10 Other Road' } });
  const vol = await makeUser('volunteer', 'v', { phone: '+15550203333' });
  const vol2 = await makeUser('volunteer', 'w', { phone: '+15550204444' });

  /* ------------------------------------------------------------------------------------------- */
  section('1. Only admins can use the admin API');
  const reads = ['overview', 'ngos', 'ngos/pending', 'users', 'donations', 'donations/1', 'deliveries', 'reports', 'audit', 'audit-log'];
  const writes = [`ngos/${ngo.id}/verify`, `ngos/${ngo.id}/reject`, `ngos/${ngo.id}/suspend`, `ngos/${ngo.id}/reactivate`, `users/${donor.id}/deactivate`,
    `users/${donor.id}/reactivate`, 'donations/1/remove', 'donations/1/restore', 'donations/1/note', 'deliveries/1/reassign', 'deliveries/1/cancel',
    'reports/1/start', 'reports/1/note', 'reports/1/resolve', 'system/reset-demo'];
  for (const [who, client, status] of [['a visitor', anon, 401], ['a donor', donor, 403], ['an NGO', ngo, 403], ['a volunteer', vol, 403]]) {
    let ok = true;
    let bad = '';
    for (const url of reads) {
      const x = await client.get('/api/admin/' + url);
      if (x.status !== status) { ok = false; bad = `GET ${url}: ${x.status}`; break; }
    }
    for (const url of writes) {
      if (!ok) break;
      const x = await client.post('/api/admin/' + url, { confirmed: true, reason: 'trying to break in', category: 'unsafe', outcome: 'none', note: 'x y z' });
      if (x.status !== status) { ok = false; bad = `POST ${url}: ${x.status}`; }
    }
    check(ok, `${who} gets ${status} on all ${reads.length + writes.length} admin addresses`, bad);
  }
  expectStatus(await anon.post('/api/reports', { kind: 'other', text: 'a visitor report' }), 401, 'a visitor cannot send a report');
  expectStatus(await admin.post('/api/reports', { kind: 'other', text: 'an admin report' }), 403, 'an admin cannot send a "report a problem" (admins review them)');

  /* ------------------------------------------------------------------------------------------- */
  section('2. Dashboard data');
  r = await admin.get('/api/admin/overview');
  expectStatus(r, 200, 'overview loads');
  const c = r.json.counts;
  check(c && c.total >= 7 && c.ngoPending >= 2 && c.donors >= 2 && c.volunteers >= 2, 'overview counts the new accounts', JSON.stringify(c));
  check(r.json.users && typeof r.json.users.ngosPending === 'number' && r.json.donations && 'withdrawn' in r.json.donations, 'the original overview fields are still returned');
  r = await admin.get('/api/admin/ngos?status=pending&q=' + encodeURIComponent('smoke an'));
  expectStatus(r, 200, 'NGO list loads with a status filter and search');
  check(r.json.items.some((u) => u.id === String(ngo.id) && u.status === 'pending' && u.loc && u.loc.city === 'Kochi'), 'the new NGO is listed as pending with its address');
  check(typeof r.json.counts.pending === 'number' && r.json.counts.all >= 2, 'NGO status counts are returned');
  r = await admin.get('/api/admin/users?role=volunteer&q=' + RUN);
  check(r.status === 200 && r.json.items.length === 2 && r.json.items.every((u) => u.role === 'volunteer') && r.json.total >= 7, 'user list filters by role and search', describe(r));
  r = await admin.get("/api/admin/users?q=" + encodeURIComponent("' OR 1=1 -- "));
  check(r.status === 200 && r.json.items.length === 0, 'a SQL-injection style search finds nothing (treated as plain text)', describe(r));
  r = await admin.get('/api/admin/users?q=%25%25%25');
  check(r.status === 200 && r.json.items.length === 0, '"%" typed in a search box is plain text, not a wildcard', describe(r));
  expectStatus(await admin.get('/api/admin/donations/abc'), 400, 'a nonsense donation id is refused politely');
  expectStatus(await admin.get('/api/admin/donations/999999999'), 404, 'an unknown donation id is "not found"');
  r = await admin.get('/api/admin/users');
  check(!deepHas(r.json, /password|hash/i), 'the user list never contains password data');

  /* ------------------------------------------------------------------------------------------- */
  section('2b. Pickup date');
  const day = (ahead) => new Date(Date.now() + ahead * 86400000).toISOString().slice(0, 10);
  r = await donor.post('/api/donations', { ...FOOD('dated'), availableDate: day(2) });
  check(r.status === 201 && r.json.donation.availableDate === day(2), 'a listing keeps the chosen pickup date', describe(r));
  r = await donor.post('/api/donations', FOOD('undated'));
  check(r.status === 201 && r.json.donation.availableDate === null, 'a listing without a date still works (older clients)', describe(r));
  expectStatus(await donor.post('/api/donations', { ...FOOD('past'), availableDate: day(-3) }), 400, 'a date in the past is refused');
  expectStatus(await donor.post('/api/donations', { ...FOOD('far'), availableDate: day(60) }), 400, 'a date more than a month ahead is refused');
  expectStatus(await donor.post('/api/donations', { ...FOOD('junk'), availableDate: '2027-02-30' }), 400, 'a date that does not exist is refused');
  r = await admin.get('/api/admin/donations?q=' + encodeURIComponent('Adm dated ' + RUN));
  check(r.json.items.length === 1 && r.json.items[0].date === day(2), 'the admin sees the date');

  /* ------------------------------------------------------------------------------------------- */
  section('3. NGO applications: reject, verify, suspend, reactivate');
  expectError(await admin.post(`/api/admin/ngos/${ngo.id}/reject`, { reason: 'Documents are missing' }), 400, 'CONFIRM_REQUIRED', 'rejecting without confirmation is refused');
  expectStatus(await admin.post(`/api/admin/ngos/${ngo.id}/reject`, { confirmed: true, reason: 'no' }), 400, 'a reason shorter than 5 characters is refused');
  expectStatus(await admin.post(`/api/admin/ngos/${ngo.id}/reject`, { confirmed: true, reason: 'x'.repeat(301) }), 400, 'a reason longer than 300 characters is refused');
  expectStatus(await admin.post(`/api/admin/ngos/${donor.id}/reject`, { confirmed: true, reason: 'not an NGO at all' }), 404, 'a donor cannot be rejected as an NGO');
  expectStatus(await admin.post(`/api/admin/ngos/${ngo.id}/reject`, { confirmed: true, reason: 'Registration papers are missing' }), 200, 'a pending application is rejected');
  r = await ngo.get('/api/auth/me');
  check(r.json.user.status === 'rejected' && r.json.user.rejection && /papers/.test(r.json.user.rejection.reason), 'the NGO sees that it was rejected, and why');
  check(await hasNote(ngo, 'ngo.rejected', /papers/), 'the NGO got a notification with the reason');
  expectError(await admin.post(`/api/admin/ngos/${ngo.id}/reject`, { confirmed: true, reason: 'second time' }), 409, 'STATE', 'it cannot be rejected twice');

  const listing = await donate(donor, 'first');
  r = await request(ngo, listing);
  check(r.status === 403 && /not approved/.test(r.json.error.message), 'a rejected NGO cannot request food', describe(r));
  expectStatus(await admin.post(`/api/admin/ngos/${ngo.id}/verify`, { confirmed: true, reason: 'Papers received' }), 200, 'a rejected application can be verified after all');
  check(await hasNote(ngo, 'ngo.verified', /Papers received/), 'the NGO got the verification notification with the note');
  expectError(await admin.post(`/api/admin/ngos/${ngo.id}/verify`), 409, 'ALREADY_VERIFIED', 'verifying twice is refused');
  expectStatus(await admin.post(`/api/admin/ngos/${ngo2.id}/verify`, {}), 200, 'the original verify call (no body) still works');
  expectError(await admin.post(`/api/admin/ngos/${ngo.id}/reactivate`, { confirmed: true }), 409, 'STATE', 'only a suspended NGO can be reactivated');

  // Suspension: its requests disappear from the volunteers until it is reactivated
  const forSuspension = await donate(donor, 'susp');
  expectStatus(await request(ngo, forSuspension), 200, 'the verified NGO requests a donation');
  r = await admin.post(`/api/admin/ngos/${ngo.id}/suspend`, { confirmed: true, reason: 'Two missed collections' });
  check(r.status === 200 && r.json.affected === 1 && /Deliveries/.test(r.json.message), 'suspending says how many requests need a decision', describe(r));
  check(!(await findIn(vol, '/api/donations/open-pickups', forSuspension.id)), 'volunteers no longer see the suspended NGO\'s request');
  expectStatus(await accept(vol, forSuspension), 409, 'and they cannot accept it');
  r = await request(ngo, listing);
  check(r.status === 403 && /suspended/.test(r.json.error.message), 'a suspended NGO cannot request food', describe(r));
  r = await ngo.get('/api/auth/session');
  check(r.json.user.status === 'suspended' && /missed/.test(r.json.user.suspension.reason), 'the NGO sees the suspension reason');
  r = await admin.get('/api/admin/deliveries?view=attention&q=' + encodeURIComponent('Adm susp'));
  check(r.json.items.some((d) => d.id === String(forSuspension.id) && d.flags.includes('NGO suspended')), 'the delivery is flagged "NGO suspended"');
  expectStatus(await admin.post(`/api/admin/ngos/${ngo.id}/reactivate`, { confirmed: true, reason: 'Resolved with a call' }), 200, 'the NGO is reactivated');
  check(Boolean(await findIn(vol, '/api/donations/open-pickups', forSuspension.id)), 'its request is visible to volunteers again');

  /* ------------------------------------------------------------------------------------------- */
  section('4. Unassigning a volunteer (reassign)');
  expectStatus(await accept(vol, forSuspension), 200, 'a volunteer accepts the pickup');
  const oldCode = await codeFor(ngo, forSuspension.id);
  check(/^\d{4}$/.test(oldCode || ''), 'the NGO has a 4-digit handover code');
  r = await admin.get('/api/admin/donations/' + forSuspension.id);
  check(!deepHas(r.json, /handover|code/i) && !JSON.stringify(r.json).includes(`"${oldCode}"`), 'the admin never receives the handover code');
  check(r.json.item.volPhone === '+15550203333' && r.json.item.donorPhone === '+15550201111' && /Kochi/.test(r.json.item.dest), 'the admin sees the phones and the NGO delivery address');
  expectError(await admin.post(`/api/admin/deliveries/${forSuspension.id}/reassign`, { reason: 'Volunteer not answering' }), 400, 'CONFIRM_REQUIRED', 'reassigning needs confirmation');
  expectStatus(await admin.post(`/api/admin/deliveries/${forSuspension.id}/reassign`, { confirmed: true, reason: 'Volunteer not answering' }), 200, 'the admin unassigns the volunteer');
  check(await hasNote(vol, 'delivery.reassigned', /cannot accept this delivery again/), 'the removed volunteer is told');
  check(await hasNote(ngo, 'delivery.reassigned', /new handover code/), 'the NGO is told there is a new code');
  check(await hasNote(donor, 'delivery.reassigned', /new volunteer/), 'the donor is told');
  check(await hasNote(vol2, 'pickup.reopened'), 'other volunteers hear that the pickup is open again');
  check(!(await hasNote(vol, 'pickup.reopened', new RegExp('Adm susp ' + RUN))), 'the removed volunteer does not get that alert');
  check(!(await findIn(vol, '/api/donations/open-pickups', forSuspension.id)), 'the removed volunteer no longer sees the pickup');
  expectError(await accept(vol, forSuspension), 403, 'VOLUNTEER_BARRED', 'and cannot accept it again');
  const newCode = await codeFor(ngo, forSuspension.id);
  check(/^\d{4}$/.test(newCode || ''), 'the NGO sees a handover code for the reopened pickup');
  expectStatus(await accept(vol2, forSuspension), 200, 'another volunteer accepts it');
  if (newCode !== oldCode) {
    r = await vol2.post(`/api/donations/${forSuspension.id}/complete`, { code: oldCode });
    expectStatus(r, 400, 'the old handover code no longer works');
  } else skip('old-code check (the new random code happened to equal the old one)');
  expectStatus(await vol2.post(`/api/donations/${forSuspension.id}/complete`, { code: newCode }), 200, 'the new code completes the delivery');
  expectError(await admin.post(`/api/admin/deliveries/${forSuspension.id}/reassign`, { confirmed: true, reason: 'too late now' }), 409, 'LOCKED', 'a completed delivery cannot be reassigned');
  expectError(await admin.post(`/api/admin/deliveries/${forSuspension.id}/cancel`, { confirmed: true, reason: 'too late now' }), 409, 'LOCKED', 'or cancelled');
  expectError(await admin.post(`/api/admin/donations/${forSuspension.id}/remove`, { confirmed: true, category: 'other', reason: 'too late now' }), 409, 'LOCKED', 'or removed');

  /* ------------------------------------------------------------------------------------------- */
  section('5. Cancelling a delivery');
  const toCancel = await donate(donor, 'cancel');
  expectError(await admin.post(`/api/admin/deliveries/${toCancel.id}/cancel`, { confirmed: true, reason: 'nothing to cancel' }), 409, 'STATE', 'an unrequested listing has no delivery to cancel');
  await request(ngo, toCancel);
  await accept(vol, toCancel);
  expectStatus(await admin.post(`/api/admin/deliveries/${toCancel.id}/cancel`, { confirmed: true, reason: 'The NGO kitchen is closed today' }), 200, 'the admin cancels an assigned delivery');
  const back = await findIn(ngo2, '/api/donations/available', toCancel.id);
  check(back && back.status === 'available' && !back.ngo, 'the donation is available again for every NGO');
  check(!(await findIn(ngo, '/api/donations/mine', toCancel.id)), 'it left the first NGO\'s requests (and its code is erased)');
  check(await hasNote(ngo, 'delivery.cancelled', /kitchen is closed/) && (await hasNote(vol, 'delivery.cancelled')) && (await hasNote(donor, 'delivery.cancelled', /available again/)), 'NGO, volunteer and donor are all told');
  r = await admin.get('/api/admin/donations/' + toCancel.id);
  check(r.json.item.hist.length === 1 && r.json.item.hist[0].act === 'cancel' && r.json.item.hist[0].vol === vol.fullName, 'the history keeps who was on the cancelled delivery');

  /* ------------------------------------------------------------------------------------------- */
  section('6. Removing and restoring a listing');
  const bad = await donate(donor, 'remove');
  expectError(await admin.post(`/api/admin/donations/${bad.id}/remove`, { confirmed: true, reason: 'Looks unsafe to eat' }), 400, 'VALIDATION_ERROR', 'a removal needs a reason category');
  expectStatus(await admin.post(`/api/admin/donations/${bad.id}/remove`, { confirmed: true, category: 'unsafe', reason: 'Looks unsafe to eat' }), 200, 'the admin removes the listing');
  check(!(await findIn(ngo, '/api/donations/available', bad.id)), 'NGOs no longer see it');
  expectStatus(await request(ngo, bad), 409, 'and cannot request it');
  const mineBad = await findIn(donor, '/api/donations/mine', bad.id);
  check(mineBad && mineBad.removed && /unsafe to eat/.test(mineBad.removed.reason), 'the donor still sees it, marked removed with the reason');
  expectStatus(await donor.post(`/api/donations/${bad.id}/withdraw`), 409, 'a removed listing cannot be withdrawn');
  expectError(await admin.post(`/api/admin/donations/${bad.id}/remove`, { confirmed: true, category: 'other', reason: 'again please' }), 409, 'STATE', 'it cannot be removed twice');
  r = await admin.get('/api/admin/donations?status=removed&q=' + encodeURIComponent('Adm remove ' + RUN));
  check(r.json.items.length === 1 && r.json.items[0].rm && r.json.items[0].rm.cat === 'unsafe', 'the Donations list can filter removed listings');
  expectStatus(await admin.post(`/api/admin/donations/${bad.id}/restore`, { confirmed: true, reason: 'Checked, it is fine' }), 200, 'the admin restores it');
  check(Boolean(await findIn(ngo, '/api/donations/available', bad.id)), 'it is available again');
  expectError(await admin.post(`/api/admin/donations/${bad.id}/restore`, { confirmed: true }), 409, 'STATE', 'restoring a live listing is refused');

  // Removing a delivery that already has a volunteer stops it
  await request(ngo, bad);
  await accept(vol, bad);
  const badCode = await codeFor(ngo, bad.id);
  expectStatus(await admin.post(`/api/admin/donations/${bad.id}/remove`, { confirmed: true, category: 'duplicate', reason: 'Posted twice by mistake' }), 200, 'an assigned delivery can be removed');
  expectError(await vol.post(`/api/donations/${bad.id}/complete`, { code: badCode }), 409, 'DELIVERY_STOPPED', 'the volunteer cannot complete a removed delivery');
  const stoppedForVol = await findIn(vol, '/api/donations/mine', bad.id);
  check(stoppedForVol && stoppedForVol.removed && !stoppedForVol.donorPhone && !stoppedForVol.destination, 'no phone number or address is shown for a stopped delivery');
  const stoppedForNgo = await findIn(ngo, '/api/donations/mine', bad.id);
  check(stoppedForNgo && stoppedForNgo.removed && !stoppedForNgo.handoverCode && !stoppedForNgo.volunteerPhone, 'the NGO sees it removed, without code or phone');
  expectStatus(await admin.post(`/api/admin/donations/${bad.id}/restore`, { confirmed: true }), 200, 'restoring brings the delivery back');
  expectStatus(await vol.post(`/api/donations/${bad.id}/complete`, { code: badCode }), 200, 'and the volunteer can complete it');

  /* ------------------------------------------------------------------------------------------- */
  section('7. Admin notes and donation details');
  expectStatus(await admin.post(`/api/admin/donations/${listing.id}/note`, { note: 'ok' }), 400, 'a note needs at least 3 characters');
  expectStatus(await admin.post(`/api/admin/donations/${listing.id}/note`, { note: `Called the donor ${RUN}` }), 200, 'the admin adds a note');
  r = await admin.get('/api/admin/donations/' + listing.id);
  check(r.json.item.notes.length === 1 && r.json.item.notes[0].byName === adminUser.name, 'the note is shown with the admin\'s name');
  const donorView = await donor.get('/api/donations/mine');
  check(!JSON.stringify(donorView.json).includes(`Called the donor ${RUN}`), 'the donor never sees admin notes');

  /* ------------------------------------------------------------------------------------------- */
  section('8. Deactivating and reactivating an account');
  const d2Listing = await donate(donor2, 'deact');
  expectError(await admin.post(`/api/admin/users/${adminUser.id}/deactivate`, { confirmed: true, reason: 'testing myself' }), 400, 'SELF', 'an admin cannot deactivate themselves');
  r = await admin.get('/api/admin/users?role=admin');
  const otherAdmin = r.json.items.find((u) => u.id !== String(adminUser.id));
  if (otherAdmin) expectError(await admin.post(`/api/admin/users/${otherAdmin.id}/deactivate`, { confirmed: true, reason: 'another admin' }), 400, 'ROLE', 'admin accounts cannot be deactivated from the dashboard');
  else skip('deactivating another admin (there is only one admin account here)');
  r = await admin.post(`/api/admin/users/${donor2.id}/deactivate`, { confirmed: true, reason: 'Repeated fake listings' });
  check(r.status === 200 && r.json.affected === 1, 'the donor is deactivated and the admin is told about the open listing', describe(r));
  expectError(await donor2.get('/api/donations/mine'), 401, 'ACCOUNT_DEACTIVATED', 'their open session stops working at once, and says why');
  const relog = await login(donor2.username);
  check(relog.r.status === 403 && relog.r.json.error.code === 'ACCOUNT_DEACTIVATED' && /fake listings/.test(relog.r.json.error.message), 'sign-in is refused with the reason', describe(relog.r));
  const wrong = await login(donor2.username, 'Wrong-Password-1');
  check(wrong.r.status === 401, 'a wrong password does not reveal that the account is deactivated', describe(wrong.r));
  check(!(await findIn(ngo, '/api/donations/available', d2Listing.id)), 'their listing is hidden from NGOs');
  expectStatus(await request(ngo, d2Listing), 409, 'and cannot be requested');
  expectStatus(await admin.post(`/api/admin/users/${donor2.id}/reactivate`, { confirmed: true, reason: 'Explained by phone' }), 200, 'the account is reactivated');
  const again = await login(donor2.username);
  expectStatus(again.r, 200, 'they can sign in again');
  donor2.jar = again.c.jar; // the old session was ended by the deactivation
  check(await hasNote(again.c, 'account.reactivated', /Welcome back/), 'and see the welcome-back notification');
  check(Boolean(await findIn(ngo, '/api/donations/available', d2Listing.id)), 'their listing is visible again');

  /* ------------------------------------------------------------------------------------------- */
  section('9. Report a problem');
  const reported = await donate(donor, 'report');
  await request(ngo, reported);
  expectStatus(await vol.post('/api/reports', { kind: 'bogus', text: 'something is wrong here' }), 400, 'the problem type must be one of the list');
  expectStatus(await vol.post('/api/reports', { kind: 'other', text: 'short' }), 400, 'the description needs 10 characters');
  expectStatus(await vol.post('/api/reports', { kind: 'other', text: 'x'.repeat(501) }), 400, 'and at most 500');
  expectStatus(await vol.post('/api/reports', { kind: 'other', text: 'no donation chosen here', about: 'ngo' }), 400, 'naming a person needs a donation');
  const hidden = await donate(donor2, 'hidden');
  await request(ngo2, hidden);
  expectStatus(await ngo.post('/api/reports', { kind: 'conduct', text: 'I should not see this one', did: hidden.id }), 400, 'you cannot report a donation you cannot see');
  expectStatus(await donor.post('/api/reports', { kind: 'conduct', text: 'reporting myself for fun', did: reported.id, about: 'donor' }), 400, 'you cannot report yourself');
  r = await donor.post('/api/reports', { kind: 'conduct', text: `The NGO was rude on the phone ${RUN}`, did: reported.id, about: 'ngo' });
  expectStatus(r, 201, 'a donor reports the NGO on their donation');
  const reportId = r.json.id;
  check((await notes(admin)).some((n) => n.kind === 'report.new' && n.message.includes('Rude or unsafe behaviour')), 'admins are notified of the new report');
  r = await admin.get('/api/admin/reports?status=unresolved&q=' + RUN);
  const rep = r.json.items.find((x) => x.id === String(reportId));
  check(rep && rep.status === 'open' && rep.about.name === ngo.fullName && rep.donationExists && rep.by.role === 'donor', 'the report shows who, about whom and which donation');
  expectStatus(await admin.post(`/api/admin/reports/${reportId}/start`), 200, 'the admin starts investigating');
  check(await hasNote(donor, 'report.started'), 'the reporter is told');
  expectError(await admin.post(`/api/admin/reports/${reportId}/start`), 409, 'STATE', 'it cannot be started twice');
  expectStatus(await admin.post(`/api/admin/reports/${reportId}/note`, { note: 'Spoke to both sides' }), 200, 'the admin adds a report note');
  expectStatus(await admin.post(`/api/admin/reports/${reportId}/resolve`, { confirmed: true, reason: 'Talked it through' }), 400, 'resolving needs an outcome');
  expectError(await admin.post(`/api/admin/reports/${reportId}/resolve`, { outcome: 'action', reason: 'Talked it through' }), 400, 'CONFIRM_REQUIRED', 'and confirmation');
  expectStatus(await admin.post(`/api/admin/reports/${reportId}/resolve`, { confirmed: true, outcome: 'action', reason: 'Warned the NGO politely' }), 200, 'the admin resolves it');
  check(await hasNote(donor, 'report.resolved', /action taken\). Warned the NGO politely/), 'the reporter gets the outcome');
  r = await donor.get('/api/reports/mine');
  check(r.json.reports.some((x) => x.id === reportId && x.status === 'resolved' && x.outcome === 'action' && !x.notes), 'the reporter sees the outcome (not the admin notes)');
  expectError(await admin.post(`/api/admin/reports/${reportId}/note`, { note: 'too late' }), 409, 'STATE', 'notes cannot be added after resolving');
  expectError(await admin.post(`/api/admin/reports/${reportId}/resolve`, { confirmed: true, outcome: 'none', reason: 'resolve again' }), 409, 'STATE', 'and it cannot be resolved twice');
  const sent = [];
  for (let i = 0; i < 5; i++) sent.push((await vol2.post('/api/reports', { kind: 'other', text: `Report number ${i} of five ${RUN}` })).status);
  check(sent.every((s) => s === 201), 'five open reports are accepted', sent.join(','));
  expectError(await vol2.post('/api/reports', { kind: 'other', text: 'and one too many today' }), 409, 'LIMIT', 'the sixth open report is refused');

  /* ------------------------------------------------------------------------------------------- */
  section('10. The audit log');
  r = await admin.get('/api/admin/audit?limit=500&q=' + RUN);
  const actions = new Set(r.json.items.map((e) => e.action));
  const expected = ['ngo.verify', 'ngo.reject', 'ngo.suspend', 'ngo.reactivate', 'delivery.reassign', 'delivery.cancel', 'donation.remove', 'donation.restore', 'donation.note', 'user.deactivate', 'user.reactivate', 'report.start', 'report.note', 'report.resolve'];
  const missing = expected.filter((a) => !actions.has(a));
  check(!missing.length, 'every admin action is in the audit log', 'missing: ' + missing.join(', '));
  const rm = r.json.items.find((e) => e.action === 'donation.remove');
  check(rm && rm.admin.name === adminUser.name && rm.target.type === 'donation' && rm.reason && rm.detail && rm.detail.category, 'entries record who, what, which record, why and details');
  r = await admin.get('/api/admin/audit?cat=report&limit=500');
  check(r.json.items.length > 0 && r.json.items.every((e) => e.action.startsWith('report.')), 'the log can be filtered by type');
  r = await admin.get('/api/admin/audit?limit=2');
  check(r.json.items.length === 2 && r.json.total > 2 && r.json.all >= r.json.total, 'the log pages with a limit and totals');
  check(r.json.system.length > 0 && r.json.system.some((l) => /Signed|Created|Blocked|request|accepted|listed/i.test(l.w)), 'platform activity is listed separately', JSON.stringify(r.json.system.slice(0, 3)));
  check(!r.json.items.some((e) => e.action.startsWith('login')), 'sign-ins are not mixed into the admin log');
  r = await admin.get('/api/admin/audit-log?limit=200');
  check(r.status === 200 && r.json.entries.some((e) => e.details.includes('Verified NGO')), 'the original audit-log address still works');

  /* ------------------------------------------------------------------------------------------- */
  section('11. Two admin actions at the same moment');
  const ngo3 = await makeUser('ngo', 'p', { location: NGO_LOCATION });
  const two = await Promise.all([admin.post(`/api/admin/ngos/${ngo3.id}/verify`, {}), admin.post(`/api/admin/ngos/${ngo3.id}/verify`, {})]);
  check(two.map((x) => x.status).sort().join() === '200,409', 'verifying twice at once: exactly one succeeds', two.map((x) => x.status).join());
  const race = await donate(donor, 'race');
  await request(ngo, race);
  await accept(vol2, race);
  const raceCode = await codeFor(ngo, race.id);
  const [done, moved] = await Promise.all([
    vol2.post(`/api/donations/${race.id}/complete`, { code: raceCode }),
    admin.post(`/api/admin/deliveries/${race.id}/reassign`, { confirmed: true, reason: 'Racing the volunteer' }),
  ]);
  r = await admin.get('/api/admin/donations/' + race.id);
  const completedWon = done.status === 200 && moved.status === 409 && r.json.item.s === 'delivered';
  const adminWon = moved.status === 200 && done.status !== 200 && r.json.item.s === 'requested';
  check(completedWon || adminWon, 'completing and reassigning at once: exactly one wins and the record is consistent', `complete ${done.status}, reassign ${moved.status}, status ${r.json.item.s}`);

  /* ------------------------------------------------------------------------------------------- */
  section('12. Reset demo data (protected)');
  const before = (await admin.get('/api/admin/donations?q=' + RUN)).json.items.length;
  const overview = (await admin.get('/api/admin/overview')).json;
  if (!overview.demoReset) {
    r = await admin.post('/api/admin/system/reset-demo', { confirmed: true });
    expectError(r, 403, 'DEMO_RESET_DISABLED', 'demo reset is refused when it is switched off (the default)');
    check((await admin.get('/api/admin/donations?q=' + RUN)).json.items.length === before, 'and nothing changed');
  } else {
    expectError(await admin.post('/api/admin/system/reset-demo', {}), 400, 'CONFIRM_REQUIRED', 'the reset needs confirmation');
    const usersBefore = (await admin.get('/api/admin/users')).json.total;
    const reportsBefore = (await admin.get('/api/admin/reports')).json.counts.all;
    r = await admin.post('/api/admin/system/reset-demo', { confirmed: true, reason: 'Smoke test run' });
    expectStatus(r, 200, 'the reset runs when DEMO_RESET=true on a development server');
    check((await admin.get('/api/admin/donations?q=' + RUN)).json.items.length === before, 'donations of real (non-demo) accounts are untouched');
    check((await admin.get('/api/admin/users')).json.total === usersBefore, 'no account was removed');
    check((await admin.get('/api/admin/reports')).json.counts.all === reportsBefore, 'reports are kept');
    check((await admin.get('/api/admin/audit?cat=system')).json.items.some((e) => e.action === 'system.reset'), 'the reset is recorded in the audit log');
    const demoDonor = await login('bakery', 'Demo@2026');
    if (demoDonor.r.status === 200) {
      const own = (await demoDonor.c.get('/api/donations/mine')).json.donations;
      check(own.length === 1 && own[0].status === 'available', 'the demo donor is back to its one available listing');
    } else skip('demo donor check (demo password changed)');
  }

  console.log(`\n${'='.repeat(60)}\nResult: ${passed} passed, ${failed} failed, ${skipped} skipped\n`);
  if (failed) {
    console.log('Failed checks:\n - ' + failures.join('\n - '));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('\nThe test stopped:', err.message);
  process.exit(1);
});

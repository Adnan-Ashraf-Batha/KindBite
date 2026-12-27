'use strict';
/**
 * End-to-end check of a RUNNING KindBite server, using real HTTP requests and your real database.
 *
 *   1. Start the server in one terminal:   npm start
 *   2. Run this in a second terminal:      npm run smoke
 *
 * It registers throw-away accounts (names start with "smk"), walks through the whole workflow
 * and prints a tick or a cross for every check. It needs an admin login to verify the test NGOs:
 *      SMOKE_ADMIN_USER=youradmin SMOKE_ADMIN_PASS=yourpassword npm run smoke
 * (after "npm run seed:dev" the demo admin works without any settings: admin / Demo@2026)
 *
 * IMPORTANT: use it on your own computer / a test database. It leaves its test accounts and
 * donations behind, so do not run it against your live (production) database.
 *
 * Optional:  BASE_URL=https://your-site.example npm run smoke
 */
const BASE = (process.env.BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`).replace(/\/$/, '');
const ADMIN_USER = process.env.SMOKE_ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.SMOKE_ADMIN_PASS || 'Demo@2026';
const RUN = Math.random().toString(36).slice(2, 7);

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
const describe = (r) => `HTTP ${r.status} ${r.json && r.json.error ? r.json.error.code + ': ' + r.json.error.message : ''}`;
const expectStatus = (r, status, label) => check(r.status === status, label, r.status === status ? '' : `expected ${status}, got ${describe(r)}`);

/** A tiny browser: remembers cookies between requests. */
class Client {
  constructor(name) {
    this.name = name;
    this.jar = {};
  }
  cookieHeader() {
    return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ');
  }
  async call(method, url, body, extraHeaders = {}) {
    const headers = { Accept: 'application/json', ...extraHeaders };
    if (method !== 'GET') headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    const cookie = this.cookieHeader();
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(BASE + url, {
      method,
      headers,
      body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body === undefined ? {} : body),
      redirect: 'manual',
    });
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : (res.headers.get('set-cookie') || '').split(/,(?=\s*[A-Za-z0-9_]+=)/).filter(Boolean);
    for (const c of setCookies) {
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
    return { status: res.status, json, headers: res.headers, setCookies };
  }
  get(url, h) { return this.call('GET', url, undefined, h); }
  post(url, body, h) { return this.call('POST', url, body, h); }
  put(url, body, h) { return this.call('PUT', url, body, h); }
}

const PASSWORD = 'Smoke-Test-123';
const NGO_LOCATION = { address: '9 Test Road', area: 'Testville', city: 'Kochi', pin: '682001' };
const FOOD = (label) => ({ food: `Smoke ${label} ${RUN}`, portions: 25, pickupLocation: '1 Donor Street', availableFrom: '10:00', availableUntil: '12:00', foodSafetyConfirmed: true });

async function register(client, role, tag, extra = {}) {
  const body = { username: `smk_${tag}_${RUN}`, name: `Smoke ${tag} ${RUN}`, role, password: PASSWORD, ...extra };
  const r = await client.post('/api/auth/register', body);
  return { r, body };
}

async function main() {
  console.log(`KindBite smoke test against ${BASE}  (run id: ${RUN})`);

  /* ------------------------------------------------------------------------------------------- */
  section('1. The server is up');
  const anon = new Client('visitor');
  let r = await anon.get('/api/health');
  if (r.status !== 200) {
    console.log(`\nCannot reach the server at ${BASE} (${describe(r)}). Start it first with:  npm start\n`);
    process.exit(2);
  }
  check(r.json && r.json.database === 'up', 'health check reports the database is up');
  r = await anon.get('/api/config');
  const pushOn = Boolean(r.json && r.json.push);
  check(r.status === 200 && typeof r.json.sessionIdleMinutes === 'number', 'public config is available');
  const index = await fetch(BASE + '/');
  check(index.status === 200 && (await index.text()).includes('KindBite'), 'the website itself is served');

  /* ------------------------------------------------------------------------------------------- */
  section('2. Registration rules (checked on the server)');
  r = await anon.post('/api/auth/register', { username: 'x', name: 'Valid Name', role: 'donor', password: PASSWORD, phone: '+15550101234' });
  expectStatus(r, 400, 'a username that is too short is refused');
  r = await anon.post('/api/auth/register', { username: `smk_pw_${RUN}`, name: `Smoke PW ${RUN}`, role: 'donor', password: 'short1', phone: '+15550101234' });
  expectStatus(r, 400, 'a weak password is refused');
  r = await anon.post('/api/auth/register', { username: `smk_ad_${RUN}`, name: `Smoke Admin ${RUN}`, role: 'admin', password: PASSWORD });
  expectStatus(r, 400, 'nobody can register as an admin from the website');
  r = await anon.post('/api/auth/register', { username: `smk_ng_${RUN}`, name: `Smoke NGO0 ${RUN}`, role: 'ngo', password: PASSWORD });
  expectStatus(r, 400, 'an NGO without an address is refused');
  r = await anon.post('/api/auth/register', { username: `smk_ph_${RUN}`, name: `Smoke Phone ${RUN}`, role: 'volunteer', password: PASSWORD, phone: 'abc' });
  expectStatus(r, 400, 'a volunteer needs a valid phone number');

  const donor = new Client('donor');
  const donor2 = new Client('donor2');
  const ngo = new Client('ngo');
  const ngo2 = new Client('ngo2');
  const vol = new Client('vol');
  const vol2 = new Client('vol2');
  const reg = {};
  reg.donor = await register(donor, 'donor', 'd', { phone: '+15550101234' });
  expectStatus(reg.donor.r, 201, 'a donor can register');
  check(reg.donor.r.json && reg.donor.r.json.user && !('password_hash' in reg.donor.r.json.user) && !('passwordHash' in reg.donor.r.json.user), 'the answer never contains a password hash');
  reg.donor2 = await register(donor2, 'donor', 'e', { phone: '+15550101235' });
  reg.ngo = await register(ngo, 'ngo', 'n', { location: NGO_LOCATION });
  expectStatus(reg.ngo.r, 201, 'an NGO can register');
  check(reg.ngo.r.json && reg.ngo.r.json.user.status === 'pending', 'a new NGO starts as "pending"');
  reg.ngo2 = await register(ngo2, 'ngo', 'o', { location: { ...NGO_LOCATION, address: '77 Other Road' } });
  reg.vol = await register(vol, 'volunteer', 'v', { phone: '+15550105678' });
  expectStatus(reg.vol.r, 201, 'a volunteer can register');
  reg.vol2 = await register(vol2, 'volunteer', 'w', { phone: '+15550109999' });
  r = await anon.post('/api/auth/register', reg.donor.body);
  expectStatus(r, 409, 'the same username cannot be registered twice');
  r = await anon.post('/api/auth/register', { ...reg.donor.body, username: `smk_dx_${RUN}`, name: reg.donor.body.name.toUpperCase() });
  expectStatus(r, 409, 'a name that differs only by capital letters is also taken (nobody can pose as someone else)');

  /* ------------------------------------------------------------------------------------------- */
  section('3. Login, logout and sessions');
  r = await donor.get('/api/auth/me');
  check(r.status === 200 && r.json.user.role === 'donor', 'after registering you are logged in (the cookie works)');
  r = await anon.get('/api/auth/session');
  check(r.status === 200 && r.json.user === null, 'the page can ask "am I logged in?" quietly (200 with no user when logged out)');
  r = await donor.get('/api/auth/session');
  check(r.status === 200 && r.json.user && r.json.user.role === 'donor', '...and gets the user when logged in');
  const sc = reg.donor.r.setCookies.join(' | ');
  check(/HttpOnly/i.test(sc), 'the login cookie is HttpOnly (JavaScript cannot read it)');
  check(/SameSite=Strict/i.test(sc), 'the login cookie is SameSite=Strict');
  r = await anon.post('/api/auth/login', { username: reg.donor.body.username, password: 'Wrong-Pass-999' });
  expectStatus(r, 401, 'a wrong password is refused');
  const wrongMsg = r.json && r.json.error && r.json.error.message;
  r = await anon.post('/api/auth/login', { username: `nobody_${RUN}`, password: 'Wrong-Pass-999' });
  check(r.status === 401 && r.json.error.message === wrongMsg, 'an unknown username gets the SAME message (nobody can find out which usernames exist)');
  const tmp = new Client('tmp');
  r = await tmp.post('/api/auth/login', { username: reg.donor.body.username, password: PASSWORD });
  expectStatus(r, 200, 'the right password logs in');
  r = await tmp.post('/api/auth/logout', {});
  expectStatus(r, 200, 'logout works');
  r = await tmp.get('/api/auth/me');
  expectStatus(r, 401, 'after logout the old session no longer works');

  const brute = new Client('brute');
  let lastBrute;
  for (let i = 0; i < 6; i += 1) lastBrute = await brute.post('/api/auth/login', { username: reg.donor2.body.username, password: 'Wrong-Pass-' + i });
  expectStatus(lastBrute, 429, 'after 5 wrong passwords the login is temporarily blocked');
  check(Boolean(lastBrute.headers.get('retry-after')), 'the block tells the browser how long to wait (Retry-After)');

  /* ------------------------------------------------------------------------------------------- */
  section('4. Who may do what (permissions)');
  r = await anon.get('/api/donations/mine');
  expectStatus(r, 401, 'logged-out visitors cannot read donations');
  r = await anon.get('/api/admin/audit-log');
  expectStatus(r, 401, 'logged-out visitors cannot read the audit log');
  r = await vol.post('/api/donations', FOOD('x'));
  expectStatus(r, 403, 'a volunteer cannot list food');
  r = await donor.get('/api/admin/ngos/pending');
  expectStatus(r, 403, 'a donor cannot see the admin pages');
  r = await ngo.post('/api/admin/ngos/1/verify', {});
  expectStatus(r, 403, 'an NGO cannot verify NGOs (not even itself)');
  r = await ngo.post('/api/donations/1/accept', {});
  expectStatus(r, 403, 'an NGO cannot accept pickups');
  r = await donor.put('/api/profile/location', { location: NGO_LOCATION });
  expectStatus(r, 403, 'only NGOs have an organisation location');

  section('5. Listing food (validation)');
  r = await donor.post('/api/donations', { ...FOOD('bad'), foodSafetyConfirmed: false });
  expectStatus(r, 400, 'the food-safety statement must be confirmed');
  r = await donor.post('/api/donations', { ...FOOD('bad'), availableFrom: '14:00', availableUntil: '13:00' });
  expectStatus(r, 400, 'the pickup window must end after it starts');
  r = await donor.post('/api/donations', { ...FOOD('bad'), portions: 0 });
  expectStatus(r, 400, '0 portions is refused');
  r = await donor.post('/api/donations', { ...FOOD('bad'), food: '<script>alert(1)</script>' });
  expectStatus(r, 400, 'HTML tags in the food name are refused');
  r = await donor.post('/api/donations', { ...FOOD('bad'), donor: 'Somebody Else', donorId: 1, status: 'delivered' });
  check(r.status === 201 && r.json.donation.donor === reg.donor.body.name && r.json.donation.status === 'available', 'the donor name and status come from the server, not from the form (nobody can fake them)');
  const donationA = (await donor.post('/api/donations', FOOD('A'))).json.donation;
  const donationB = (await donor.post('/api/donations', FOOD('B'))).json.donation;
  const donationC = (await donor.post('/api/donations', FOOD('C'))).json.donation;
  const donationW = (await donor.post('/api/donations', FOOD('W'))).json.donation;
  check(donationA && donationB && donationC && donationW, 'a donor can list food');

  /* ------------------------------------------------------------------------------------------- */
  section('6. NGO verification by an admin');
  r = await ngo.post(`/api/donations/${donationA.id}/request`, {});
  expectStatus(r, 403, 'an NGO that is not verified cannot request food');
  check(r.json && r.json.error.code === 'NGO_NOT_VERIFIED', 'and it is told why');
  const adminClient = new Client('admin');
  r = await adminClient.post('/api/auth/login', { username: ADMIN_USER, password: ADMIN_PASS });
  const haveAdmin = r.status === 200 && r.json.user.role === 'admin';
  if (!haveAdmin) {
    console.log(`  (admin login failed: ${describe(r)}. Set SMOKE_ADMIN_USER and SMOKE_ADMIN_PASS to test the rest.)`);
    skip('NGO verification, requests, pickups, deliveries, notifications and audit log (all need an admin to verify the test NGO)');
  } else {
    r = await adminClient.get('/api/admin/ngos/pending');
    check(r.status === 200 && r.json.ngos.some((n) => n.username === reg.ngo.body.username), 'the admin sees the new NGO waiting for verification');
    r = await adminClient.post(`/api/admin/ngos/${reg.ngo.r.json.user.id}/verify`, {});
    expectStatus(r, 200, 'the admin can verify the NGO');
    r = await adminClient.post(`/api/admin/ngos/${reg.ngo.r.json.user.id}/verify`, {});
    expectStatus(r, 409, 'verifying twice is refused');
    r = await adminClient.post(`/api/admin/ngos/${reg.donor.r.json.user.id}/verify`, {});
    expectStatus(r, 404, 'a donor cannot be "verified" as an NGO');
    r = await adminClient.post(`/api/admin/ngos/${reg.ngo2.r.json.user.id}/verify`, {});
    expectStatus(r, 200, 'the second test NGO is verified too');

    /* ----------------------------------------------------------------------------------------- */
    section('7. NGO browses and requests food');
    r = await ngo.get('/api/donations/available');
    check(r.status === 200 && r.json.donations.some((d) => d.id === donationA.id), 'the NGO sees available donations');
    check(r.json.donations.every((d) => !('donorPhone' in d) && !('handoverCode' in d)), 'available listings contain no phone numbers and no codes');
    r = await ngo.get(`/api/donations/available?q=${encodeURIComponent('smoke a ' + RUN)}`);
    check(r.status === 200 && r.json.donations.length === 1 && r.json.donations[0].id === donationA.id, 'searching by food name finds exactly that listing');
    r = await ngo.get(`/api/donations/available?q=${encodeURIComponent(reg.donor.body.name.toLowerCase())}`);
    check(r.status === 200 && r.json.donations.length >= 4, 'searching by donor name works');
    r = await ngo.get(`/api/donations/available?q=${encodeURIComponent("' OR 1=1 --")}`);
    check(r.status === 200 && r.json.donations.length === 0, 'a SQL-injection style search finds nothing and does not break anything');
    r = await ngo.get(`/api/donations/available?q=${encodeURIComponent('%')}`);
    check(r.status === 200 && r.json.donations.length === 0, 'a "%" in the search is treated as plain text, not as a wildcard');

    r = await ngo.post(`/api/donations/${donationA.id}/request`, {});
    expectStatus(r, 200, 'a verified NGO can request food');
    const code = r.json.donation.handoverCode;
    check(/^\d{4}$/.test(code || ''), 'the NGO receives a 4-digit handover code');
    r = await ngo.post(`/api/donations/${donationA.id}/request`, {});
    expectStatus(r, 409, 'requesting the same donation twice is refused');
    r = await ngo2.post(`/api/donations/${donationA.id}/request`, {});
    expectStatus(r, 409, 'a second NGO cannot take an already requested donation');
    r = await Promise.all([ngo.post(`/api/donations/${donationB.id}/request`, {}), ngo2.post(`/api/donations/${donationB.id}/request`, {})]);
    check(r.map((x) => x.status).sort().join() === '200,409', 'two NGOs requesting the same food at the same moment: exactly ONE wins', r.map((x) => x.status).join());
    const bOwner = r[0].status === 200 ? ngo : ngo2;
    r = await vol.get('/api/donations/open-pickups');
    const rowA = r.json && r.json.donations.find((d) => d.id === donationA.id);
    check(Boolean(rowA), 'volunteers see the open pickup');
    check(rowA && !('handoverCode' in rowA) && !('donorPhone' in rowA), 'volunteers do NOT see the handover code or the donor phone before accepting');
    check(rowA && rowA.destination && rowA.destination.partial === true && rowA.destination.text === 'Testville, Kochi', 'volunteers see only the NGO area and city before accepting');
    check(JSON.stringify(r.json).indexOf('9 Test Road') === -1, 'the NGO street address is not anywhere in what the volunteer receives');

    /* ----------------------------------------------------------------------------------------- */
    section('8. Volunteers accept pickups (race condition)');
    r = await Promise.all([vol.post(`/api/donations/${donationA.id}/accept`, {}), vol2.post(`/api/donations/${donationA.id}/accept`, {})]);
    check(r.map((x) => x.status).sort().join() === '200,409', 'two volunteers accepting at the same moment: exactly ONE gets the pickup', r.map((x) => x.status).join());
    const winner = r[0].status === 200 ? vol : vol2;
    const loser = winner === vol ? vol2 : vol;
    const winnerBody = (r[0].status === 200 ? r[0] : r[1]).json.donation;
    check(winnerBody.destination && winnerBody.destination.partial === false && winnerBody.destination.text.includes('9 Test Road'), 'the winner now gets the NGO full address');
    check(Boolean(winnerBody.donorPhone), 'and the donor phone number');
    check(!('handoverCode' in winnerBody), 'but never the handover code');
    r = await loser.get('/api/donations/open-pickups');
    check(!r.json.donations.some((d) => d.id === donationA.id), 'the pickup disappears for the other volunteers');
    r = await loser.get('/api/donations/mine');
    check(!r.json.donations.some((d) => d.id === donationA.id), 'and is not on their deliveries');

    section('9. Contact privacy while the delivery is active');
    r = await donor.get('/api/donations/mine');
    const dA = r.json.donations.find((d) => d.id === donationA.id);
    check(dA && dA.status === 'assigned' && Boolean(dA.volunteerPhone), 'the donor can see the assigned volunteer phone');
    check(dA && !('handoverCode' in dA) && !dA.destination, 'the donor sees no handover code and no NGO address');
    r = await ngo.get('/api/donations/mine');
    const nA = r.json.donations.find((d) => d.id === donationA.id);
    check(nA && nA.handoverCode === code, 'the NGO sees its own handover code');
    check(nA && Boolean(nA.donorPhone) && Boolean(nA.volunteerPhone), 'the NGO sees both phone numbers');
    r = await donor2.get('/api/records');
    check(r.status === 200 && !r.json.records.some((x) => x.id === donationA.id), 'another donor does not see this delivery in their records');
    r = await ngo2.get('/api/donations/mine');
    check(!r.json.donations.some((d) => d.id === donationA.id), 'another NGO does not see it either');

    /* ----------------------------------------------------------------------------------------- */
    section('10. Handover code');
    r = await loser.post(`/api/donations/${donationA.id}/complete`, { code });
    expectStatus(r, 403, 'a volunteer who is NOT assigned cannot complete it (even with the right code)');
    r = await donor.post(`/api/donations/${donationA.id}/complete`, { code });
    expectStatus(r, 403, 'a donor cannot complete a delivery');
    r = await winner.post(`/api/donations/${donationA.id}/complete`, { code: code === '0000' ? '1111' : '0000' });
    expectStatus(r, 400, 'a wrong code is refused');
    check(r.json && r.json.error.code === 'CODE_MISMATCH', 'with a clear message');
    r = await winner.post(`/api/donations/${donationA.id}/complete`, {});
    expectStatus(r, 400, 'an empty code is refused');
    r = await winner.post(`/api/donations/${donationA.id}/complete`, { code: ['1', '2', '3', '4'] });
    expectStatus(r, 400, 'a code sent in a strange format is refused (not a server error)');
    r = await winner.post(`/api/donations/${donationA.id}/complete`, { code });
    expectStatus(r, 200, 'the correct code completes the delivery');
    check(r.json && r.json.donation.status === 'delivered', 'the status is now "delivered"');
    r = await winner.post(`/api/donations/${donationA.id}/complete`, { code });
    expectStatus(r, 409, 'a finished delivery cannot be completed twice');
    r = await donor.get('/api/donations/mine');
    const dDone = r.json.donations.find((d) => d.id === donationA.id);
    check(dDone && !('volunteerPhone' in dDone) && !('donorPhone' in dDone), 'after delivery the phone numbers are hidden again');
    r = await winner.get('/api/records');
    check(r.json.records.some((x) => x.id === donationA.id && x.status === 'delivered'), 'the record shows "delivered"');
    r = await ngo.get('/api/donations/mine');
    const nDone = r.json.donations.find((d) => d.id === donationA.id);
    check(nDone && !('handoverCode' in nDone), 'the handover code is gone after delivery');

    section('11. Guessing the code is blocked');
    r = await bOwner.get('/api/donations/mine');
    const code2 = r.json.donations.find((d) => d.id === donationB.id).handoverCode;
    r = await vol.post(`/api/donations/${donationB.id}/accept`, {});
    expectStatus(r, 200, 'a volunteer accepts the second delivery');
    let last;
    for (let i = 0; i < 5; i += 1) last = await vol.post(`/api/donations/${donationB.id}/complete`, { code: String(1000 + i) === code2 ? '9999' : String(1000 + i) });
    check(last.status === 400 || last.status === 429, '5 wrong guesses in a row are all refused');
    r = await vol.post(`/api/donations/${donationB.id}/complete`, { code: code2 });
    expectStatus(r, 429, 'after 5 wrong guesses even the RIGHT code is refused for a while (nobody can try all 10,000 codes)');
    r = await bOwner.get('/api/notifications?limit=10');
    check(r.json.notifications.some((n) => n.kind === 'code.locked'), 'the NGO is told that wrong codes were entered');

    /* ----------------------------------------------------------------------------------------- */
    section('12. Notifications (saved in the database, same on every device)');
    r = await donor.get('/api/notifications?limit=20');
    const kinds = r.json.notifications.map((n) => n.kind);
    check(kinds.includes('request.created') && kinds.includes('pickup.accepted') && kinds.includes('delivery.completed'), 'the donor was told: requested, volunteer accepted, delivered');
    check(r.json.unread >= 3, 'the unread counter counts them');
    const phone2 = new Client('donor-on-another-phone');
    r = await phone2.post('/api/auth/login', { username: reg.donor.body.username, password: PASSWORD });
    r = await phone2.get('/api/notifications?limit=20');
    check(r.json.notifications.length >= 3, 'logging in on ANOTHER device shows the same notifications');
    r = await phone2.post('/api/notifications/read', {});
    r = await donor.get('/api/notifications');
    check(r.json.unread === 0, 'reading them on one device clears the badge on the other');
    r = await ngo.get('/api/notifications?limit=20');
    check(r.json.notifications.some((n) => n.kind === 'pickup.accepted') && r.json.notifications.some((n) => n.kind === 'delivery.completed'), 'the NGO was told when the volunteer accepted and when the food arrived');
    r = await loser.get('/api/notifications?limit=20');
    check(r.json.notifications.some((n) => n.kind === 'request.created'), 'volunteers were told that a pickup is needed');
    check(!r.json.notifications.some((n) => n.kind === 'delivery.completed'), 'a volunteer is not told about other people\'s deliveries');
    r = await donor2.get('/api/notifications?limit=50');
    check(!r.json.notifications.some((n) => /Smoke [ABC] /.test(n.message) && n.kind !== 'listing.created'), 'another donor does NOT receive this donor\'s notifications');

    /* ----------------------------------------------------------------------------------------- */
    section('13. Withdrawing a listing');
    r = await donor2.post(`/api/donations/${donationW.id}/withdraw`, {});
    expectStatus(r, 403, 'a donor cannot withdraw somebody else\'s listing');
    r = await donor.post(`/api/donations/${donationB.id}/withdraw`, {});
    expectStatus(r, 409, 'a requested donation cannot be withdrawn');
    r = await donor.post(`/api/donations/${donationW.id}/withdraw`, {});
    expectStatus(r, 200, 'a donor can withdraw their own available listing');
    r = await ngo.get('/api/donations/available');
    check(!r.json.donations.some((d) => d.id === donationW.id), 'a withdrawn listing disappears from the NGO list');
    r = await ngo.post(`/api/donations/${donationW.id}/request`, {});
    expectStatus(r, 404, 'and cannot be requested any more');

    /* ----------------------------------------------------------------------------------------- */
    section('14. Admin monitoring');
    r = await adminClient.get('/api/admin/audit-log?limit=100');
    const log = (r.json && r.json.entries) || [];
    check(r.status === 200 && log.some((e) => e.details.includes('Verified NGO')), 'the audit log records NGO verification');
    check(log.some((e) => e.action === 'donation.delivered'), 'the audit log records the delivery');
    check(log.some((e) => e.action === 'handover.wrong_code'), 'the audit log records wrong handover codes');
    check(log.some((e) => e.action === 'access.blocked'), 'the audit log records blocked attempts (403)');
    check(!JSON.stringify(log).includes(PASSWORD), 'no password appears in the audit log');
    r = await adminClient.get('/api/admin/overview');
    check(r.status === 200 && r.json.donations.delivered >= 1 && r.json.users.ngosVerified >= 2, 'the platform overview shows the activity');
    r = await adminClient.get('/api/records');
    check(r.status === 200 && r.json.records.some((x) => x.id === donationA.id), 'admins see all donation records');
    r = await donor.get('/api/stats');
    check(r.status === 200 && r.json.stats.portionsDelivered >= 25, 'the dashboard statistics count delivered portions');
  }

  /* --------------------------------------------------------------------------------------------- */
  section('15. Profile updates');
  r = await donor.put('/api/profile/phone', { phone: '12' });
  expectStatus(r, 400, 'an invalid phone number is refused');
  r = await donor.put('/api/profile/phone', { phone: '+1 (555) 010-7777' });
  check(r.status === 200 && r.json.user.phone === '+15550107777', 'a donor can update their phone number (spaces and brackets are cleaned)');
  r = await ngo.put('/api/profile/location', { location: { ...NGO_LOCATION, pin: '12' } });
  expectStatus(r, 400, 'an invalid PIN code is refused');
  r = await ngo.put('/api/profile/location', { location: { ...NGO_LOCATION, area: 'New Area' } });
  check(r.status === 200 && r.json.user.location.area === 'New Area', 'an NGO can update its location');

  section('16. Phone alerts (Web Push) settings');
  r = await anon.get('/api/push/config');
  expectStatus(r, 401, 'only logged-in users can read the alert settings');
  r = await donor.get('/api/push/config');
  check(r.status === 200 && typeof r.json.enabled === 'boolean', 'logged-in users can read the alert settings');
  if (pushOn) {
    check(/^[A-Za-z0-9_-]{87}$/.test(r.json.publicKey || ''), 'the server shares its PUBLIC key only (87 characters)');
    check(!JSON.stringify(r.json).includes('PRIVATE'), 'no private key is ever sent');
    r = await donor.post('/api/push/subscribe', { subscription: { endpoint: 'https://attacker.example.com/steal', keys: { p256dh: 'x', auth: 'y' } } });
    expectStatus(r, 400, 'an alert address on an unknown website is refused (protects the server from being tricked into calling other sites)');
    r = await donor.post('/api/push/subscribe', { subscription: { endpoint: 'http://169.254.169.254/latest/meta-data/', keys: { p256dh: 'x', auth: 'y' } } });
    expectStatus(r, 400, 'an internal network address is refused');
    r = await donor.post('/api/push/test', {});
    check(r.status === 200 && r.json.sent === 0, 'a test alert with no registered device reaches 0 devices');
  } else {
    skip('push checks (phone alerts are not configured on this server: run npm run vapid:generate)');
  }

  section('17. Security headers and request checks');
  const home = await fetch(BASE + '/');
  const csp = home.headers.get('content-security-policy') || '';
  check(/script-src 'self'/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp), 'the Content-Security-Policy only allows our own scripts');
  check(home.headers.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options: nosniff');
  check(/DENY|SAMEORIGIN/.test(home.headers.get('x-frame-options') || ''), 'the page cannot be embedded in other websites');
  check(!home.headers.get('x-powered-by'), 'the server does not announce "Express"');
  r = await donor.get('/api/auth/me');
  check(/no-store/.test(r.headers.get('cache-control') || ''), 'API answers are marked "no-store" (private)');
  r = await anon.post('/api/auth/login', { username: 'abc', password: 'x' }, { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' });
  expectStatus(r, 403, 'a request that comes from another website is blocked (CSRF protection)');
  r = await anon.call('POST', '/api/auth/login', 'username=abc&password=x', { 'Content-Type': 'application/x-www-form-urlencoded' });
  expectStatus(r, 415, 'form-style requests are refused (only JSON is accepted)');
  r = await anon.call('POST', '/api/auth/login', '{"username": ', {});
  expectStatus(r, 400, 'broken JSON gets a polite 400, not a crash');
  r = await anon.post('/api/auth/login', { username: 'a'.repeat(30000), password: 'x' });
  expectStatus(r, 413, 'an oversized request is refused');
  r = await anon.post('/api/auth/login', { username: "admin' OR '1'='1", password: "' OR '1'='1" });
  check(r.status === 400 || r.status === 401, 'a SQL-injection style login is simply refused', describe(r));
  r = await anon.get('/api/nothing-here');
  check(r.status === 404 && r.json && r.json.ok === false, 'unknown API addresses return a clean JSON 404');
  const dot = await fetch(BASE + '/.env');
  check(dot.status === 404, 'files such as /.env are not served');

  /* --------------------------------------------------------------------------------------------- */
  console.log('\n' + '='.repeat(60));
  console.log(`Result: ${passed} passed, ${failed} failed, ${skipped} skipped`);
  if (failed) {
    console.log('\nFailed checks:');
    failures.forEach((f) => console.log('  - ' + f));
  }
  console.log('');
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('\nThe smoke test could not finish: ' + (err && err.stack ? err.stack : err));
  process.exit(2);
});

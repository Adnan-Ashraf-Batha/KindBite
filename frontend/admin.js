'use strict';
/* =====================================================================================
   KindBite admin dashboard, plus "Report a problem" for donors, NGOs and volunteers.

   window.KBAdmin.api is the service layer: every function calls the backend and returns
   { ok: true, ... } or { ok: false, code, error }. EVERY rule (who may do it, confirmation,
   written reasons, which state allows it) is enforced by the server; the screens only ask.
   Nothing here is stored in the browser. Loaded after app.js.
   ===================================================================================== */
(function () {

const H = 36e5;
const MANAGED = ['donor', 'ngo', 'volunteer'];                 // the roles an admin can deactivate
const CATS = { unsafe: 'Unsafe food', duplicate: 'Duplicate listing', inappropriate: 'Inappropriate listing', other: 'Other' };
const KINDS = { unsafe: 'Unsafe or spoiled food', noshow: 'No-show or very late', conduct: 'Rude or unsafe behaviour', wrong: 'Wrong or misleading details', duplicate: 'Duplicate listing', other: 'Something else' };
const OUTCOMES = { action: 'Action taken', none: 'No action needed', invalid: 'Report not valid' };
const STALE = { requested: 2 * H, assigned: 3 * H };         // deliveries that wait longer than this are flagged
const LABEL = {
  'ngo.verify': 'Verified NGO', 'ngo.reject': 'Rejected NGO application', 'ngo.suspend': 'Suspended NGO', 'ngo.reactivate': 'Reactivated NGO',
  'user.deactivate': 'Deactivated account', 'user.reactivate': 'Reactivated account',
  'donation.remove': 'Removed listing', 'donation.restore': 'Restored listing', 'donation.note': 'Added donation note',
  'delivery.reassign': 'Unassigned volunteer', 'delivery.cancel': 'Cancelled delivery',
  'report.start': 'Started investigation', 'report.note': 'Added report note', 'report.resolve': 'Resolved report',
  'system.reset': 'Reset demo data', 'system.migrate': 'Upgraded stored data'
};
const GROUP = { ngo: 'NGOs', user: 'Accounts', donation: 'Donations', delivery: 'Deliveries', report: 'Reports', system: 'System' };

/* ---------- small helpers ---------- */

const clean = x => String(x == null ? '' : x).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
const plural = (n, w) => n + ' ' + (n === 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's');   // delivery -> deliveries

/* ===================== SERVICE LAYER (the backend "API endpoints") ===================== */
const ERR = { AUTH_REQUIRED: 'auth', SESSION_EXPIRED: 'session', FORBIDDEN: 'forbidden', DEMO_RESET_DISABLED: 'forbidden', VALIDATION_ERROR: 'invalid',
  CONFIRM_REQUIRED: 'confirm', NOT_FOUND: 'missing', STATE: 'state', ALREADY_VERIFIED: 'state', NO_DEMO_DATA: 'state', LOCKED: 'locked', ROLE: 'role', SELF: 'self', LIMIT: 'limit' };
const TIME_KEYS = new Set(['at', 'since', 'tq', 'ta', 'td']);
/* the server sends ISO dates; the screens work in milliseconds (0 = no time) */
function revive(v, k) {
  if (Array.isArray(v)) return v.map(x => revive(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([key, val]) => [key, revive(val, key)]));
  return TIME_KEYS.has(k) ? (v ? Date.parse(v) : 0) : v;
}
async function send(method, url, body, opts) {
  try {
    return revive(await api(method, url, body, opts));          // api() and session handling come from app.js
  } catch (e) {
    return { ok: false, code: ERR[e.code] || (e.status === 401 ? 'auth' : e.status === 403 ? 'forbidden' : 'error'), error: e.message, handled: Boolean(e.handled) };
  }
}
const query = o => { const p = new URLSearchParams(); Object.entries(o).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p.set(k, v); }); const s = p.toString(); return s ? '?' + s : ''; };
const enc = id => encodeURIComponent(String(id));
const get = (url, opts) => send('GET', url, null, opts);
const post = (url, body) => send('POST', url, body || {});

const overview = opts => get('/api/admin/overview', opts);
const listNgos = (f = {}, opts) => get('/api/admin/ngos' + query({ status: f.status, q: f.q }), opts);
const listUsers = (f = {}, opts) => get('/api/admin/users' + query({ role: f.role, status: f.status, q: f.q }), opts);
const listDonations = (f = {}, opts) => get('/api/admin/donations' + query({ status: f.status, q: f.q }), opts);
const listDeliveries = (f = {}, opts) => get('/api/admin/deliveries' + query({ view: f.view, q: f.q }), opts);
const getDonation = (id, opts) => get('/api/admin/donations/' + enc(id), opts);
const listReports = (f = {}, opts) => get('/api/admin/reports' + query({ status: f.status, q: f.q }), opts);
const listAudit = (f = {}, opts) => get('/api/admin/audit' + query({ cat: f.cat, q: f.q, limit: f.limit, system: f.system }), opts);

const verifyNgo = (id, o) => post('/api/admin/ngos/' + enc(id) + '/verify', o);
const rejectNgo = (id, o) => post('/api/admin/ngos/' + enc(id) + '/reject', o);
const suspendNgo = (id, o) => post('/api/admin/ngos/' + enc(id) + '/suspend', o);
const reactivateNgo = (id, o) => post('/api/admin/ngos/' + enc(id) + '/reactivate', o);
const deactivateUser = (id, o) => post('/api/admin/users/' + enc(id) + '/deactivate', o);
const reactivateUser = (id, o) => post('/api/admin/users/' + enc(id) + '/reactivate', o);
const removeDonation = (id, o) => post('/api/admin/donations/' + enc(id) + '/remove', o);
const restoreDonation = (id, o) => post('/api/admin/donations/' + enc(id) + '/restore', o);
const noteDonation = (id, o) => post('/api/admin/donations/' + enc(id) + '/note', o);
const reassignDelivery = (id, o) => post('/api/admin/deliveries/' + enc(id) + '/reassign', o);
const cancelDelivery = (id, o) => post('/api/admin/deliveries/' + enc(id) + '/cancel', o);
const startReport = (id, o) => post('/api/admin/reports/' + enc(id) + '/start', o);
const noteReport = (id, o) => post('/api/admin/reports/' + enc(id) + '/note', o);
const resolveReport = (id, o) => post('/api/admin/reports/' + enc(id) + '/resolve', o);
const resetDemo = o => post('/api/admin/system/reset-demo', o);
const fileReport = o => post('/api/reports', o);                 // donors, NGOs and volunteers

/* ===================== SCREEN STATE ===================== */
const view = { counts: null, body: {}, source: {}, seq: 0 };
/* items from the lists on screen, so a button can say what it is about ("Suspend Hope Kitchen?") */
const cache = { users: new Map(), donations: new Map(), names: new Map() };
const acct = id => cache.users.get(String(id));
const onAdminPage = () => Boolean(S.me && S.me.role === 'admin');
const agoMs = t => { const m = Math.round((Date.now() + S.skew - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
/* after an admin action: app.js reloads your own details, the top numbers and notifications, then the open section */
const reload = () => refresh();

/* ===================== THE DASHBOARD (screens) =====================
   Everything below only draws things and calls the service functions above (which call the server). */
const DEF = { ngo: { status: 'pending', q: '' }, users: { role: '', status: '', q: '' }, don: { status: '', q: '' }, del: { view: '', q: '' }, rep: { status: 'unresolved', q: '' }, aud: { cat: '', q: '', n: 40, sys: 30 } };
const UI = { tab: 'overview', f: JSON.parse(JSON.stringify(DEF)) };
const SECTIONS = [['overview', 'Overview'], ['ngo', 'NGOs'], ['users', 'Users'], ['don', 'Donations'], ['del', 'Deliveries'], ['rep', 'Reports'], ['aud', 'Audit log']];
const ROLE = { donor: 'Donor', ngo: 'NGO', volunteer: 'Volunteer', admin: 'Admin' };
const STAT = { pending: 'Pending', verified: 'Verified', rejected: 'Rejected', suspended: 'Suspended', deactivated: 'Deactivated', active: 'Active', open: 'Open', investigating: 'Investigating', resolved: 'Resolved' };
const DSTAT = d => d.rm ? 'Stopped by admin' : { available: 'Available', requested: 'Waiting for a volunteer', assigned: 'Volunteer assigned', delivered: 'Delivered' }[d.s] || d.s;
const T = x => esc(x == null ? '' : x);
const when = t => t ? new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const chip = (cls, t) => '<span class="chip ' + cls + '">' + T(t) + '</span>';
const ab = (cmd, label, cls) => '<button type="button" class="btn ' + (cls || '') + '" data-a="adm" data-id="' + T(cmd) + '">' + T(label) + '</button>';
const empty = t => '<p class="empty">' + T(t) + '</p>';
const opt = (v, l, cur) => '<option value="' + T(v) + '"' + (v === cur ? ' selected' : '') + '>' + T(l) + '</option>';
const deny = m => '<section class="panel"><h2>Admin dashboard</h2><p class="empty">' + T(m) + '</p></section>';
const dstatChip = d => d.rm ? chip('st-removed', 'Removed') : chip(d.s, LB[d.s]);
const flagList = d => d.flags.length ? '<ul class="flg">' + d.flags.map(x => '<li>' + T(x) + '</li>').join('') + '</ul>' : '';

/* ---------- the page ---------- */
function navHtml() {
  const c = view.counts || {}, badge = { ngo: c.ngoPending, del: c.problems, rep: c.reportsOpen };
  return '<div class="adm-nav" role="group" aria-label="Admin sections">' + SECTIONS.map(s => '<button type="button" class="adm-t" data-a="adm" data-id="tab:' + s[0] + '" aria-pressed="' + (UI.tab === s[0]) + '">' + s[1] + (badge[s[0]] ? '<i class="n" title="' + badge[s[0]] + ' to look at">' + badge[s[0]] + '</i>' : '') + '</button>').join('') + '</div>';
}
function shell() {
  queueMicrotask(syncInputs);
  return '<div class="adm"><div class="adm-hd"><h2>Admin dashboard</h2><p class="m">Every action is checked again by the system before it runs, and recorded in the audit log.</p></div>'
    + navHtml()
    + '<div id="adm-body">' + (view.body[UI.tab] || empty('Loading…')) + '</div></div>';
}
const res = (r, fn) => r.ok ? fn(r) : empty(r.error);

/* ---------- Overview ---------- */
function drawOverview(o) {
  if (!o.ok) return empty(o.error);
  const c = o.counts, tile = (n, label, sub, cmd, hot) => '<button type="button" class="adm-tile' + (hot ? ' hot' : '') + '" data-a="adm" data-id="' + cmd + '"><b>' + n + '</b>' + label + (sub ? '<small>' + sub + '</small>' : '') + '</button>';
  const todo = [];
  if (c.ngoPending) todo.push([plural(c.ngoPending, 'NGO application') + ' waiting for review', 'go:ngo:status=pending', 'Review']);
  if (c.reportsOpen) todo.push([plural(c.reportsOpen, 'new report'), 'go:rep:status=open', 'Open']);
  if (c.problems) todo.push([plural(c.problems, 'delivery') + ' needing attention', 'go:del:view=attention', 'Check']);
  return '<div class="adm-tiles">'
    + tile(c.total, 'Total users', c.admins + (c.admins === 1 ? ' admin' : ' admins') + ' included', 'go:users')
    + tile(c.ngoVerified, 'Verified NGOs', c.ngoSuspended ? c.ngoSuspended + ' suspended' : '', 'go:ngo:status=verified')
    + tile(c.ngoPending, 'Pending NGOs', 'awaiting review', 'go:ngo:status=pending', c.ngoPending > 0)
    + tile(c.donors, 'Donors', '', 'go:users:role=donor')
    + tile(c.volunteers, 'Volunteers', '', 'go:users:role=volunteer')
    + tile(c.activeDonations, 'Active donations', 'listed or in progress', 'go:don:status=active')
    + tile(c.delivered, 'Completed deliveries', '', 'go:del:view=delivered')
    + tile(c.reportsOpen + c.reportsInv, 'Reported issues', c.reportsOpen + ' open, ' + c.reportsInv + ' investigating', 'go:rep:status=unresolved', c.reportsOpen > 0)
    + '</div><h2>Needs attention</h2>'
    + (todo.length ? '<ul class="adm-todo">' + todo.map(t => '<li><span>' + T(t[0]) + '</span>' + ab(t[1], t[2]) + '</li>').join('') + '</ul>' : empty('Nothing needs attention right now.'))
    + '<h2>Recent admin activity</h2>'
    + (o.recent.length ? '<ul class="au-list">' + o.recent.map(auRow).join('') + '</ul>' : empty('No admin actions have been recorded yet.'))
    + '<div class="acts">' + ab('tab:aud', 'Open the audit log', 'ghost') + '</div>';
}

/* ---------- NGOs ---------- */
async function secNgo(opts) {
  const f = UI.f.ngo, r = await listNgos(f, opts), c = r.ok ? r.counts : {};
  const chips = [['', 'All', c.all], ['pending', 'Pending', c.pending], ['verified', 'Verified', c.verified], ['rejected', 'Rejected', c.rejected], ['suspended', 'Suspended', c.suspended], ['deactivated', 'Deactivated', c.deactivated]];
  return '<div class="adm-chips" role="group" aria-label="Filter NGOs by status">' + chips.map(x => '<button type="button" class="adm-chip" data-a="adm" data-id="f:ngo:status=' + x[0] + '" aria-pressed="' + (f.status === x[0]) + '">' + x[1] + ' <span>' + (x[2] || 0) + '</span></button>').join('') + '</div>'
    + '<div class="adm-bar"><label>Search NGOs<input type="search" id="adm-in-ngo-q" data-f="ngo.q" value="' + T(f.q) + '" placeholder="Name, username, city or PIN" autocomplete="off"></label></div>'
    + '<div id="adm-res">' + drawNgo(r) + '</div>';
}
const resNgo = async opts => drawNgo(await listNgos(UI.f.ngo, opts));
function drawNgo(data) {
  const f = UI.f.ngo;
  return res(data, r => r.items.length ? '<div class="adm-list">' + r.items.map(ngoCard).join('') + '</div>' : empty(f.status === 'pending' && !f.q ? 'No NGOs are waiting for verification.' : 'No NGOs match.'));
}
function ngoCard(u) {
  cache.users.set(u.id, u);
  const notes = [];
  if (u.status === 'rejected' && u.rej) notes.push('Rejected ' + when(u.rej.at) + ' by ' + T(u.rej.byName) + ': “' + T(u.rej.reason) + '”');
  if (u.status === 'suspended' && u.sus) notes.push('Suspended ' + when(u.sus.at) + ' by ' + T(u.sus.byName) + ': “' + T(u.sus.reason) + '”');
  if (u.status === 'verified' && u.vr) notes.push('Verified ' + when(u.vr.at) + ' by ' + T(u.vr.byName) + (u.vr.note ? ': “' + T(u.vr.note) + '”' : ''));
  if (u.off) notes.push('Account deactivated ' + when(u.off.at) + ': “' + T(u.off.reason) + '”. Reactivate it under Users.');
  const acts = u.off ? '' : u.status === 'pending' ? btn('approve', u.id, 'Verify NGO', 'pri') + ab('ngo.reject:' + u.id, 'Reject…')
    : u.status === 'rejected' ? ab('ngo.verify:' + u.id, 'Verify after all', 'pri')
    : u.status === 'verified' ? ab('ngo.suspend:' + u.id, 'Suspend…')
    : u.status === 'suspended' ? ab('ngo.reactivate:' + u.id, 'Reactivate', 'pri') : '';
  return '<article class="card ar"><div class="row"><div><h3>' + T(u.name) + '</h3><p class="m ar-sub">Username: ' + T(u.user) + (u.since ? ' · registered ' + when(u.since) : '') + '</p></div>' + chip('st-' + u.status, STAT[u.status]) + '</div>'
    + '<p class="m">Location: ' + (u.loc ? T(addrTxt(u.loc)) : 'not provided') + '</p>'
    + (u.open ? '<p class="m">' + plural(u.open, 'active request') + '</p>' : '')
    + notes.map(n => '<p class="ar-note">' + n + '</p>').join('')
    + (acts ? '<div class="acts">' + acts + '</div>' : '') + '</article>';
}

/* ---------- Users ---------- */
async function secUsers(opts) {
  const f = UI.f.users;
  return '<div class="adm-bar adm-bar3"><label>Search users<input type="search" id="adm-in-users-q" data-f="users.q" value="' + T(f.q) + '" placeholder="Name, username or phone" autocomplete="off"></label>'
    + '<label>Role<select id="adm-in-users-role" data-f="users.role">' + opt('', 'All roles', f.role) + opt('donor', 'Donors', f.role) + opt('ngo', 'NGOs', f.role) + opt('volunteer', 'Volunteers', f.role) + opt('admin', 'Admins', f.role) + '</select></label>'
    + '<label>Status<select id="adm-in-users-status" data-f="users.status">' + opt('', 'All statuses', f.status) + opt('active', 'Active', f.status) + opt('pending', 'Pending', f.status) + opt('rejected', 'Rejected', f.status) + opt('suspended', 'Suspended', f.status) + opt('deactivated', 'Deactivated', f.status) + '</select></label></div>'
    + '<div id="adm-res">' + await resUsers(opts) + '</div>';
}
async function resUsers(opts) {
  return res(await listUsers(UI.f.users, opts), r => '<p class="m adm-count">Showing ' + r.items.length + ' of ' + r.total + (r.total === 1 ? ' account' : ' accounts') + '</p>' + (r.items.length ? '<div class="adm-list">' + r.items.map(userCard).join('') + '</div>' : empty('No accounts match.')));
}
function userCard(u) {
  cache.users.set(u.id, u);
  const acts = u.role === 'admin' ? '' : u.off ? ab('user.reactivate:' + u.id, 'Reactivate account', 'pri') : ab('user.deactivate:' + u.id, 'Deactivate…');
  return '<article class="card ar"><div class="row"><div><h3>' + T(u.name) + '</h3><p class="m ar-sub">Username: ' + T(u.user) + (u.phone ? ' · ' + T(u.phone) : '') + '</p></div><div class="ar-chips">' + chip('rolechip', ROLE[u.role]) + chip('st-' + u.status, STAT[u.status]) + '</div></div>'
    + (u.open ? '<p class="m">' + plural(u.open, 'open donation') + '</p>' : '')
    + (u.off ? '<p class="ar-note">Deactivated ' + when(u.off.at) + ' by ' + T(u.off.byName) + ': “' + T(u.off.reason) + '”</p>' : '')
    + (acts ? '<div class="acts">' + acts + '</div>' : '') + '</article>';
}

/* ---------- Donations ---------- */
async function secDon(opts) {
  const f = UI.f.don;
  return '<div class="adm-bar adm-bar2"><label>Search donations<input type="search" id="adm-in-don-q" data-f="don.q" value="' + T(f.q) + '" placeholder="Food, donor, NGO, volunteer or place" autocomplete="off"></label>'
    + '<label>Status<select id="adm-in-don-status" data-f="don.status">' + opt('', 'All donations', f.status) + opt('active', 'Active (not delivered)', f.status) + opt('available', 'Available', f.status) + opt('requested', 'Requested', f.status) + opt('assigned', 'Volunteer assigned', f.status) + opt('delivered', 'Delivered', f.status) + opt('removed', 'Removed', f.status) + '</select></label></div>'
    + '<div id="adm-res">' + await resDon(opts) + '</div>';
}
async function resDon(opts) {
  return res(await listDonations(UI.f.don, opts), r => '<p class="m adm-count">Showing ' + r.items.length + ' of ' + r.total + (r.total === 1 ? ' donation' : ' donations') + '</p>' + (r.items.length ? '<div class="adm-list">' + r.items.map(donCard).join('') + '</div>' : empty('No donations match.')));
}
function donCard(d) {
  cache.donations.set(d.id, d);
  const acts = ab('view:' + d.id, 'Details', 'ghost') + (d.rm ? ab('don.restore:' + d.id, 'Restore listing', 'pri') : d.s !== 'delivered' ? ab('don.remove:' + d.id, 'Remove…') : '') + ab('don.note:' + d.id, 'Add note', 'ghost');
  return '<article class="card ar"><div class="row"><h3>' + T(d.food) + '</h3>' + dstatChip(d) + '</div>'
    + '<p><b>' + T(d.qty) + '</b> portions from ' + T(d.donor) + '</p><p class="m">Pickup at ' + T(d.loc) + ', ' + T(windowText(d.date, d.from, d.until)) + '</p>'
    + (d.ngo ? '<p class="m">For ' + T(d.ngo) + (d.vol ? ', carried by ' + T(d.vol) : '') + '</p>' : '')
    + flagList(d)
    + (d.rm ? '<p class="ar-note">Removed ' + when(d.rm.at) + ' by ' + T(d.rm.byName) + ' (' + T(CATS[d.rm.cat]) + '): “' + T(d.rm.reason) + '”</p>' : '')
    + (d.s === 'delivered' ? '<p class="m">A completed delivery is a locked record. You can add a note to it.</p>' : '')
    + '<div class="acts">' + acts + '</div></article>';
}

/* ---------- Deliveries ---------- */
async function secDel(opts) {
  const f = UI.f.del, r = await listDeliveries(f, opts), c = r.ok ? r.counts : {};
  const chips = [['', 'All', c.all], ['attention', 'Needs attention', c.attention], ['requested', 'Waiting for a volunteer', c.requested], ['assigned', 'Volunteer assigned', c.assigned], ['delivered', 'Delivered', c.delivered], ['stopped', 'Stopped', c.stopped]];
  return '<div class="adm-chips" role="group" aria-label="Filter deliveries">' + chips.map(x => '<button type="button" class="adm-chip" data-a="adm" data-id="f:del:view=' + x[0] + '" aria-pressed="' + (f.view === x[0]) + '">' + x[1] + ' <span>' + (x[2] || 0) + '</span></button>').join('') + '</div>'
    + '<div class="adm-bar"><label>Search deliveries<input type="search" id="adm-in-del-q" data-f="del.q" value="' + T(f.q) + '" placeholder="Food, donor, NGO or volunteer" autocomplete="off"></label></div>'
    + '<p class="m adm-count">A delivery needs attention when a person on it is deactivated or suspended, it has an open report, a request has waited over ' + STALE.requested / H + ' hours for a volunteer, or a pickup has been assigned over ' + STALE.assigned / H + ' hours without delivery.</p>'
    + '<div id="adm-res">' + drawDel(r) + '</div>';
}
const resDel = async opts => drawDel(await listDeliveries(UI.f.del, opts));
function drawDel(data) {
  return res(data, r => r.items.length ? '<div class="adm-list">' + r.items.map(delCard).join('') + '</div>' : empty('No deliveries match.'));
}
function delCard(d) {
  cache.donations.set(d.id, d);
  const live = !d.rm && (d.s === 'requested' || d.s === 'assigned');
  const acts = ab('view:' + d.id, 'Details', 'ghost') + (!d.rm && d.s === 'assigned' ? ab('del.reassign:' + d.id, 'Unassign volunteer…') : '') + (live ? ab('del.cancel:' + d.id, 'Cancel delivery…') : '') + ab('don.note:' + d.id, 'Add note', 'ghost');
  const times = [d.tq && 'Requested ' + when(d.tq), d.ta && 'Accepted ' + when(d.ta), d.td && 'Delivered ' + when(d.td)].filter(Boolean).join(' · ');
  return '<article class="card ar"><div class="row"><h3>' + T(d.food) + '</h3>' + chip(d.rm ? 'st-removed' : d.s, DSTAT(d)) + '</div>'
    + '<dl class="ar-dl"><div><dt>Donor</dt><dd>' + T(d.donor) + '</dd></div><div><dt>NGO</dt><dd>' + T(d.ngo || 'None') + '</dd></div><div><dt>Volunteer</dt><dd>' + T(d.vol || 'Not assigned') + '</dd></div><div><dt>Portions</dt><dd>' + T(d.qty) + '</dd></div></dl>'
    + (times ? '<p class="m">' + T(times) + '</p>' : '')
    + flagList(d)
    + (d.rm ? '<p class="ar-note">Removed ' + when(d.rm.at) + ' by ' + T(d.rm.byName) + ': “' + T(d.rm.reason) + '”</p>' : '')
    + (d.s === 'delivered' && !d.rm ? '<p class="m">Completed. This record is locked; you can add a note or review a report about it.</p>' : '')
    + '<div class="acts">' + acts + '</div></article>';
}

/* ---------- Reports ---------- */
async function secRep(opts) {
  const f = UI.f.rep, r = await listReports(f, opts), c = r.ok ? r.counts : {};
  const chips = [['unresolved', 'Unresolved', c.unresolved], ['open', 'Open', c.open], ['investigating', 'Investigating', c.investigating], ['resolved', 'Resolved', c.resolved], ['', 'All', c.all]];
  return '<div class="adm-chips" role="group" aria-label="Filter reports">' + chips.map(x => '<button type="button" class="adm-chip" data-a="adm" data-id="f:rep:status=' + x[0] + '" aria-pressed="' + (f.status === x[0]) + '">' + x[1] + ' <span>' + (x[2] || 0) + '</span></button>').join('') + '</div>'
    + '<div class="adm-bar"><label>Search reports<input type="search" id="adm-in-rep-q" data-f="rep.q" value="' + T(f.q) + '" placeholder="Person, donation or words in the report" autocomplete="off"></label></div>'
    + '<div id="adm-res">' + drawRep(r) + '</div>';
}
const resRep = async opts => drawRep(await listReports(UI.f.rep, opts));
function drawRep(data) {
  return res(data, r => r.items.length ? '<div class="adm-list">' + r.items.map(repCard).join('') + '</div>' : empty(UI.f.rep.status === 'unresolved' && !UI.f.rep.q ? 'No reports are waiting. New complaints from donors, NGOs and volunteers appear here.' : 'No reports match.'));
}
function repCard(r) {
  cache.names.set(r.by.id, r.by.name);
  if (r.about) cache.names.set(r.about.id, r.about.name);
  const acts = r.status === 'open' ? ab('rep.start:' + r.id, 'Start investigation', 'pri') + ab('rep.note:' + r.id, 'Add note', 'ghost') + ab('rep.resolve:' + r.id, 'Resolve…')
    : r.status === 'investigating' ? ab('rep.resolve:' + r.id, 'Resolve…', 'pri') + ab('rep.note:' + r.id, 'Add note', 'ghost') : '';
  const links = ab('user:' + r.by.id, 'Reporter’s account', 'ghost') + (r.about ? ab('user:' + r.about.id, 'Reported account', 'ghost') : '') + (r.did && r.donationExists ? ab('view:' + r.did, 'View donation', 'ghost') : '');
  return '<article class="card ar"><div class="row"><div><h3>' + T(KINDS[r.kind]) + '</h3><p class="m ar-sub">From ' + T(r.by.name) + ' (' + ROLE[r.by.role] + ') · ' + when(r.at) + '</p></div>' + chip('st-' + r.status, STAT[r.status]) + '</div>'
    + (r.dl ? '<p class="m">About donation: ' + T(r.dl) + '</p>' : '') + (r.about ? '<p class="m">About: ' + T(r.about.name) + ' (' + ROLE[r.about.role] + ')</p>' : '')
    + '<p class="ar-quote">' + T(r.text) + '</p>'
    + (r.inv ? '<p class="m">Investigating: ' + T(r.inv.byName) + ' since ' + when(r.inv.at) + '</p>' : '')
    + (r.notes.length ? '<ul class="ar-notes">' + r.notes.map(n => '<li><b>' + T(n.byName) + '</b> · ' + when(n.at) + '<br>' + T(n.text) + '</li>').join('') + '</ul>' : '')
    + (r.res ? '<p class="ar-note ok">Resolved ' + when(r.res.at) + ' by ' + T(r.res.byName) + ' (' + T(OUTCOMES[r.res.outcome]) + '): ' + T(r.res.text) + '</p>' : '')
    + '<div class="acts">' + acts + links + '</div></article>';
}

/* ---------- Audit log ---------- */
const TYPE = { user: 'Account', donation: 'Donation', report: 'Report', system: 'System' };
function auRow(e) {
  return '<li class="au"><span class="au-w" data-k="When" title="' + T(new Date(e.at).toISOString()) + '">' + when(e.at) + '</span><span data-k="Admin">' + T(e.admin.name) + '</span><span data-k="Action"><b>' + T(LABEL[e.action] || e.action) + '</b></span>'
    + '<span data-k="Affected">' + T(e.target.label) + ' <small>' + T(TYPE[e.target.type] || '') + '</small></span><span class="au-r" data-k="Reason">' + (e.reason ? T(e.reason) : '<i>None given</i>') + '</span></li>';
}
const AU_HEAD = '<li class="au au-hd" aria-hidden="true"><span>When</span><span>Admin</span><span>Action</span><span>Affected</span><span>Reason</span></li>';
async function secAud(opts) {
  const f = UI.f.aud, data = await listAudit({ cat: f.cat, q: f.q, limit: f.n, system: f.sys }, opts);
  return '<div class="adm-bar adm-bar2"><label>Search the log<input type="search" id="adm-in-aud-q" data-f="aud.q" value="' + T(f.q) + '" placeholder="Admin, action, account, donation or reason" autocomplete="off"></label>'
    + '<label>Type<select id="adm-in-aud-cat" data-f="aud.cat">' + opt('', 'All actions', f.cat) + Object.keys(GROUP).map(k => opt(k, GROUP[k], f.cat)).join('') + '</select></label></div>'
    + '<div id="adm-res">' + drawAud(data) + '</div>'
    + '<details class="panel adm-sys"><summary>System activity (sign-ins, blocked attempts, notifications)</summary><div class="tw"><table><tr><th>When</th><th>Who</th><th>What</th></tr>'
    + ((data.ok && data.system) || []).map(l => '<tr><td>' + agoMs(l.at) + '</td><td>' + T(l.u) + '</td><td style="white-space:normal">' + T(l.w) + '</td></tr>').join('') + '</table></div>'
    + (data.ok && data.system.length < Math.min(data.systemTotal, 500) ? '<div class="acts">' + ab('more:sys', 'Show older entries', 'ghost') + '</div>' : '') + '</details>';
}
const resAud = async opts => { const f = UI.f.aud; return drawAud(await listAudit({ cat: f.cat, q: f.q, limit: f.n }, opts)); };
function drawAud(data) {
  return res(data, r => '<p class="m adm-count">Showing ' + r.items.length + ' of ' + r.total + (r.total === 1 ? ' entry' : ' entries') + '. Entries cannot be edited or deleted.</p>'
    + (r.items.length ? '<ul class="au-list">' + AU_HEAD + r.items.map(auRow).join('') + '</ul>' + (r.total > r.items.length ? '<div class="acts">' + ab('more', 'Show more', 'ghost') + '</div>' : '') : empty(r.all ? 'No admin actions match.' : 'No admin actions have been recorded yet.')));
}

const SEC = { overview: async opts => drawOverview(await overview(opts)), ngo: secNgo, users: secUsers, don: secDon, del: secDel, rep: secRep, aud: secAud };
const RES = { ngo: resNgo, users: resUsers, don: resDon, del: resDel, rep: resRep, aud: resAud };

/* ---------- the confirmation dialog (one shared <dialog>) ---------- */
let dlg = null, opener = null, spec = null, busy = false;
function dialog() {
  if (dlg) return dlg;
  dlg = document.createElement('dialog'); dlg.className = 'adm-dlg'; dlg.setAttribute('aria-labelledby', 'adm-dt');
  dlg.addEventListener('close', () => { if (dlg.open) return; dlg.innerHTML = ''; spec = null; const o = opener; opener = null; if (o) refocus(o); });
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-x="cancel"]')) dlg.close(); });
  dlg.addEventListener('submit', onSubmit);
  document.body.appendChild(dlg);
  return dlg;
}
function refocus(o) {
  const el = [...document.querySelectorAll('[data-a]')].find(b => b.dataset.a === o.a && b.dataset.id === o.id) || document.querySelector('.adm-t[aria-pressed="true"]') || document.querySelector('.tab[aria-pressed="true"]');
  if (el && el.focus) el.focus({ preventScroll: true });
}
function fieldHtml(f) {
  const id = 'adm-f-' + f.id, tag = f.required ? ' <em>(required)</em>' : f.optional ? ' <em>(optional)</em>' : '';
  if (f.type === 'select') return '<label for="' + id + '">' + T(f.label) + tag + '<select id="' + id + '" data-fid="' + f.id + '">' + f.options.map(o => '<option value="' + T(o[0]) + '">' + T(o[1]) + '</option>').join('') + '</select></label>';
  return '<label for="' + id + '">' + T(f.label) + tag + '<textarea id="' + id + '" data-fid="' + f.id + '" rows="' + (f.rows || 3) + '" maxlength="' + (f.max || 300) + '" autocomplete="off"></textarea></label>' + (f.hint ? '<p class="m adm-hint">' + T(f.hint) + '</p>' : '');
}
/* spec: {title, body (trusted html), fields, confirm (label, or none for a read-only dialog), call(values) -> result} */
function ask(sp) {
  const el = dialog(), ae = document.activeElement;
  if (!el.open) opener = ae && ae.dataset && ae.dataset.a ? { a: ae.dataset.a, id: ae.dataset.id } : null;
  spec = sp;
  el.innerHTML = '<form class="adm-box" novalidate aria-labelledby="adm-dt"><h2 id="adm-dt">' + T(sp.title) + '</h2><div class="adm-body">' + (sp.body || '') + '</div>'
    + (sp.fields || []).map(fieldHtml).join('') + '<p class="adm-err" role="alert" hidden></p>'
    + '<div class="acts adm-acts"><button type="button" class="btn ghost" data-x="cancel">' + (sp.confirm ? 'Cancel' : 'Close') + '</button>' + (sp.confirm ? '<button type="submit" class="btn pri">' + T(sp.confirm) + '</button>' : '') + '</div></form>';
  if (!el.open) { if (typeof el.showModal === 'function') el.showModal(); else el.setAttribute('open', ''); }
}
async function onSubmit(e) {
  e.preventDefault();
  if (!spec || !spec.call || busy) return;
  const err = dlg.querySelector('.adm-err'), v = {};
  let bad = null;
  (spec.fields || []).forEach(f => { const el = dlg.querySelector('[data-fid="' + f.id + '"]'); v[f.id] = el ? el.value : ''; if (!bad && f.required && !clean(v[f.id])) bad = f; });
  if (bad) { err.textContent = bad.type === 'select' ? 'Choose an option for: ' + bad.label.toLowerCase() + '.' : 'Please fill in: ' + bad.label.toLowerCase() + '.'; err.hidden = false; dlg.querySelector('[data-fid="' + bad.id + '"]').focus(); return; }
  const asked = spec, button = dlg.querySelector('button[type="submit"]');
  busy = true; if (button) button.disabled = true; err.hidden = true;
  let r;
  try { r = await asked.call(v); } finally { busy = false; if (button) button.disabled = false; }
  const open = spec === asked;               // false if the admin closed the dialog while the request was running
  if (r && r.ok) { if (open) dlg.close(); say(r.message || 'Done.'); reload(); return; }
  if (r && (r.code === 'auth' || r.code === 'session' || r.code === 'forbidden')) { if (open) dlg.close(); if (!r.handled) say(r.error); reload(); return; }
  if (!open) { say((r && r.error) || 'Nothing was changed.'); return; }
  err.textContent = (r && r.error) || 'Nothing was changed.'; err.hidden = false;
  if (r && (r.code === 'state' || r.code === 'missing' || r.code === 'locked')) reload();   // someone else changed it: refresh the lists behind
}

/* ---------- what each button asks, and the service function it finally calls ---------- */
const rsn = hint => ({ id: 'reason', label: 'Reason', required: true, max: 300, hint: hint || 'The people affected are told this reason, and it is kept in the audit log.' });
const optNote = label => ({ id: 'reason', label: label || 'Note', optional: true, max: 300, hint: 'Optional. It is sent to the people affected and kept in the audit log.' });
const gonePage = m => { say(m); reload(); };
const finish = r => { if (!r.handled) say(r.ok ? r.message : r.error); reload(); };
const FLOW = {
  'ngo.verify'(id) { const u = acct(id); if (!u || u.role !== 'ngo') return gonePage('That NGO no longer exists.');
    ask({ title: 'Verify ' + u.name + '?', body: '<p>' + T(u.name) + ' will be able to request food donations and will be notified.</p>' + (u.loc ? '<p class="m">Location on file: ' + T(addrTxt(u.loc)) + '</p>' : '') + '<p class="m">Check their registration documents before you confirm.</p>', fields: [optNote('Note for the NGO')], confirm: 'Verify NGO', call: v => verifyNgo(id, { confirmed: true, reason: v.reason }) }); },
  'ngo.reject'(id) { const u = acct(id); if (!u || u.role !== 'ngo') return gonePage('That NGO no longer exists.');
    ask({ title: 'Reject ' + u.name + '’s application?', body: '<p>They will not be able to request food. The reason is sent to them and recorded in the audit log. You can still verify them later if you change your mind.</p>', fields: [rsn()], confirm: 'Reject application', call: v => rejectNgo(id, { confirmed: true, reason: v.reason }) }); },
  'ngo.suspend'(id) { const u = acct(id); if (!u || u.role !== 'ngo') return gonePage('That NGO no longer exists.'); const n = u.open || 0;
    ask({ title: 'Suspend ' + u.name + '?', body: '<p>They can still sign in and browse, but cannot request food until you reactivate them. They are notified.</p>' + (n ? '<p class="adm-warn"><b>' + plural(n, 'request') + ' in progress.</b> ' + (n === 1 ? 'It is not changed. Review it' : 'These are not changed. Review them') + ' under Deliveries.</p>' : ''), fields: [rsn()], confirm: 'Suspend NGO', call: v => suspendNgo(id, { confirmed: true, reason: v.reason }) }); },
  'ngo.reactivate'(id) { const u = acct(id); if (!u || u.role !== 'ngo') return gonePage('That NGO no longer exists.');
    ask({ title: 'Reactivate ' + u.name + '?', body: '<p>' + T(u.name) + ' will be verified again and can request food. They are notified.</p>', fields: [optNote()], confirm: 'Reactivate NGO', call: v => reactivateNgo(id, { confirmed: true, reason: v.reason }) }); },
  'user.deactivate'(id) { const u = acct(id); if (!u) return gonePage('That account no longer exists.'); const n = u.open || 0;
    ask({ title: 'Deactivate ' + u.name + '’s account?', body: '<p>They will not be able to sign in. Nothing is deleted, and you can reactivate the account at any time.</p>' + (u.role === 'donor' ? '<p class="m">Their open listings are hidden from NGOs while the account is deactivated.</p>' : '') + (n ? '<p class="adm-warn"><b>' + plural(n, 'open donation') + (n === 1 ? ' involves this account.</b> It is not cancelled automatically. Review it' : ' involve this account.</b> They are not cancelled automatically. Review them') + ' under Deliveries.</p>' : ''), fields: [rsn()], confirm: 'Deactivate account', call: v => deactivateUser(id, { confirmed: true, reason: v.reason }) }); },
  'user.reactivate'(id) { const u = acct(id); if (!u) return gonePage('That account no longer exists.');
    ask({ title: 'Reactivate ' + u.name + '’s account?', body: '<p>They will be able to sign in again, and are notified.</p>', fields: [optNote()], confirm: 'Reactivate account', call: v => reactivateUser(id, { confirmed: true, reason: v.reason }) }); },
  'don.remove'(id) { const d = cache.donations.get(String(id)); if (!d) return gonePage('That donation no longer exists.');
    ask({ title: 'Remove “' + d.food + '”?', body: '<p>The listing is hidden from NGOs and volunteers and marked <b>Removed</b>. The record is kept, and the donor is notified.</p>' + (d.s !== 'available' ? '<p class="adm-warn"><b>This delivery is in progress.</b> The NGO' + (d.vol ? ' and the volunteer' : '') + ' will be told it is cancelled.</p>' : ''),
      fields: [{ id: 'category', type: 'select', label: 'Why is it being removed?', required: true, options: [['', 'Choose…']].concat(Object.keys(CATS).map(k => [k, CATS[k]])) }, rsn()], confirm: 'Remove listing', call: v => removeDonation(id, { confirmed: true, category: v.category, reason: v.reason }) }); },
  'don.restore'(id) { const d = cache.donations.get(String(id)); if (!d) return gonePage('That donation no longer exists.');
    ask({ title: 'Restore “' + d.food + '”?', body: '<p>The listing becomes active again and the donor is notified.</p>', fields: [optNote()], confirm: 'Restore listing', call: v => restoreDonation(id, { confirmed: true, reason: v.reason }) }); },
  'don.note'(id) { const d = cache.donations.get(String(id)); if (!d) return gonePage('That donation no longer exists.');
    ask({ title: 'Add a note to “' + d.food + '”', body: '<p class="m">Only admins can see notes. A note is added to the record and never changes it' + (d.s === 'delivered' ? ', so it is safe to add to a completed delivery' : '') + '.</p>', fields: [{ id: 'note', label: 'Note', required: true, max: 400, rows: 4 }], confirm: 'Add note', call: v => noteDonation(id, { note: v.note }) }); },
  'del.reassign'(id) { const d = cache.donations.get(String(id)); if (!d) return gonePage('That donation no longer exists.');
    ask({ title: 'Unassign ' + (d.vol || 'the volunteer') + '?', body: '<p>' + T(d.vol || 'The volunteer') + ' is told they were removed. The pickup goes back to open pickups for other volunteers, with a <b>new handover code</b>. They cannot accept this delivery again. The NGO and donor are told a new volunteer is being found.</p>', fields: [rsn()], confirm: 'Unassign volunteer', call: v => reassignDelivery(id, { confirmed: true, reason: v.reason }) }); },
  'del.cancel'(id) { const d = cache.donations.get(String(id)); if (!d) return gonePage('That donation no longer exists.');
    ask({ title: 'Cancel this delivery?', body: '<p>The NGO' + (d.vol ? ', the volunteer' : '') + ' and the donor are told. The donation returns to <b>Available</b> so another NGO can request it. If the food is unsafe, remove the listing instead.</p>', fields: [rsn()], confirm: 'Cancel delivery', call: v => cancelDelivery(id, { confirmed: true, reason: v.reason }) }); },
  'rep.start'(id) { startReport(id, {}).then(finish); },
  'rep.note'(id) { ask({ title: 'Add an investigation note', body: '<p class="m">Only admins can see notes.</p>', fields: [{ id: 'note', label: 'Note', required: true, max: 400, rows: 4 }], confirm: 'Add note', call: v => noteReport(id, { note: v.note }) }); },
  'rep.resolve'(id) { ask({ title: 'Resolve this report?', body: '<p>The person who sent it is told the outcome and what you did.</p>',
      fields: [{ id: 'outcome', type: 'select', label: 'Outcome', required: true, options: [['', 'Choose…']].concat(Object.keys(OUTCOMES).map(k => [k, OUTCOMES[k]])) }, { id: 'reason', label: 'What you found and did', required: true, max: 400, rows: 4, hint: 'This is sent to the person who reported it.' }], confirm: 'Resolve report', call: v => resolveReport(id, { confirmed: true, outcome: v.outcome, reason: v.reason }) }); },
  'system.reset'() { ask({ title: 'Reset demo data?', body: '<p class="adm-warn"><b>This replaces the demo accounts’ donations and notifications with the three demo donations, and cannot be undone.</b></p><p>Real accounts’ donations are never touched. Accounts, reports and the audit log are kept. The reset is recorded in the audit log.</p>', fields: [optNote()], confirm: 'Reset demo data', call: v => resetDemo({ confirmed: true, reason: v.reason }) }); }
};

async function details(id) {
  const r = await getDonation(id); if (!r.ok) return finish(r);
  if (!onAdminPage()) return;                       // signed out while it was loading
  cache.donations.set(r.item.id, r.item);
  const i = r.item, row = (k, v) => v ? '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>' : '', tel = p => p ? ' · <a href="tel:' + T(p) + '">' + T(p) + '</a>' : '';
  const times = [['Listed', i.at], ['Requested', i.tq], ['Volunteer accepted', i.ta], ['Delivered', i.td]].filter(x => x[1]).map(x => x[0] + ' ' + when(x[1])).join(' · ');
  ask({ title: i.food, body: '<div class="adm-chips-row">' + dstatChip(i) + '</div><dl class="adm-dl">'
    + row('Portions', T(i.qty)) + row('Donor', T(i.donor) + tel(i.donorPhone)) + row('Pickup', T(i.loc) + ', ' + T(windowText(i.date, i.from, i.until)))
    + row('NGO', i.ngo ? T(i.ngo) + (i.ngoStatus ? ' · ' + T(STAT[i.ngoStatus] || i.ngoStatus) : '') : '') + row('Deliver to', i.dest ? T(i.dest) : (i.ngo ? 'No delivery address on file' : ''))
    + row('Volunteer', i.vol ? T(i.vol) + tel(i.volPhone) : '') + row('Timeline', times ? T(times) : 'Times were not recorded for this donation')
    + row('Needs attention', i.flags.length ? i.flags.map(T).join(', ') : '')
    + row('Removed', i.rm ? T(when(i.rm.at) + ' by ' + i.rm.byName + ' (' + CATS[i.rm.cat] + '): ' + i.rm.reason) : '')
    + row('History', i.hist.length ? '<ul class="ar-notes">' + i.hist.map(h => '<li><b>' + T(h.act === 'cancel' ? 'Cancelled' : 'Volunteer unassigned') + '</b> · ' + when(h.at) + ' by ' + T(h.byName) + (h.vol ? ' (' + T(h.vol) + ')' : '') + '<br>' + T(h.reason) + '</li>').join('') + '</ul>' : '')
    + row('Admin notes', i.notes.length ? '<ul class="ar-notes">' + i.notes.map(n => '<li><b>' + T(n.byName) + '</b> · ' + when(n.at) + '<br>' + T(n.text) + '</li>').join('') + '</ul>' : '')
    + row('Reports', i.reports.length ? i.reports.map(x => T(KINDS[x.kind]) + ' (' + T(STAT[x.status]) + ')').join(', ') : '')
    + '</dl><p class="m">The handover code is only for the NGO and its volunteer, so it is not shown here.</p>' });
  opener = { a: 'adm', id: 'view:' + id };            // the fetch took the focus off that button
}

/* ---------- button commands ---------- */
const CMD = Object.assign({
  tab(a) { if (SEC[a]) { UI.tab = a; render(); load(); } },
  go(a) { const p = a.split(':'), t = p[0]; if (!SEC[t]) return; UI.tab = t; UI.f[t] = Object.assign({}, DEF[t]); view.body[t] = null;
    (p[1] || '').split('&').filter(Boolean).forEach(kv => { const x = kv.split('='); if (x[0] in DEF[t]) UI.f[t][x[0]] = x.slice(1).join('='); }); render(); load(); },
  f(a) { const p = a.split(':'), t = p[0], kv = (p[1] || '').split('='); if (!(t in DEF) || !(kv[0] in DEF[t])) return; UI.f[t][kv[0]] = kv.slice(1).join('='); if (t === 'aud') UI.f.aud.n = 40;
    document.querySelectorAll('.adm-chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === 'f:' + a))); paintRes(); },
  more(a) {
    if (a === 'sys') { UI.f.aud.sys = Math.min(500, UI.f.aud.sys + 30); load({ keep: true }); return; }
    UI.f.aud.n += 40; paintRes();
  },
  view(id) { details(id); },
  user(id) { const u = acct(id), name = u ? u.user : cache.names.get(String(id)); if (!name) return gonePage('That account no longer exists.'); UI.tab = 'users'; UI.f.users = Object.assign({}, DEF.users, { q: name }); view.body.users = null; render(); load(); }
}, FLOW);

let resSeq = 0;
async function paintRes() {
  const tab = UI.tab, my = ++resSeq;
  if (!RES[tab]) return;
  const html = await RES[tab]();
  const el = document.getElementById('adm-res');
  if (my !== resSeq || tab !== UI.tab || !el) return;     // a newer search replaced this one
  el.innerHTML = html;
  const body = document.getElementById('adm-body');
  if (body) view.body[tab] = body.innerHTML;
}

/* the one entry point for admin buttons: the app's own click handler passes data-a="adm" (admin-only in the app's guard) here */
function ui(cmd) {
  if (!onAdminPage()) { say(S.me ? 'Your account cannot do that.' : 'Log in first.'); return; }
  const m = /^([a-z.]+)(?::([\s\S]*))?$/.exec(String(cmd == null ? '' : cmd));
  if (m && CMD[m[1]]) CMD[m[1]](m[2] || '');
}
function setFilter(path, value) {
  const p = String(path).split('.'), t = p[0], k = p[1];
  if (!(t in DEF) || !(k in DEF[t]) || typeof value !== 'string') return false;
  value = value.slice(0, 80);
  // nothing changed (a search box fires "change" again when it loses focus): do not redraw, or the redraw would swallow the click that caused the blur
  if (UI.f[t][k] === value) return false;
  UI.f[t][k] = value; if (t === 'aud') UI.f.aud.n = 40; return true;
}
let typing = null;
const onFilter = e => {
  const el = e.target;
  if (!el || !el.dataset || !el.dataset.f || !onAdminPage()) return;
  if (!setFilter(el.dataset.f, el.value)) return;
  clearTimeout(typing);
  if (el.tagName === 'SELECT') paintRes(); else typing = setTimeout(paintRes, 250);   // wait until typing pauses
};
document.addEventListener('input', onFilter);
document.addEventListener('change', onFilter);


/* ===================== LOADING A SECTION ===================== */
function syncInputs() {
  document.querySelectorAll('#adm-body [data-f]').forEach(el => {
    const [t, k] = el.dataset.f.split('.');
    if (UI.f[t] && k in UI.f[t] && el.value !== UI.f[t][k]) el.value = UI.f[t][k];
  });
}
function paintNav() {
  const el = document.querySelector('.adm-nav');
  if (!el) return;
  const a = document.activeElement, focused = a && el.contains(a) ? a.dataset.id : null;
  el.outerHTML = navHtml();
  if (focused) { const b = document.querySelector('.adm-nav [data-id="' + focused + '"]'); if (b) b.focus({ preventScroll: true }); }
}
/* Fetches fresh data for the open section and draws it. background = an automatic refresh (keeps your typing). */
async function load({ background = false, keep = false } = {}) {
  if (!onAdminPage() || S.role !== 'admin') return;
  const tab = UI.tab, my = ++view.seq, opts = { background };
  const head = overview(opts);
  const [o, html] = await Promise.all([head, tab === 'overview' ? head.then(drawOverview) : SEC[tab](opts)]);
  if (my !== view.seq || tab !== UI.tab || !onAdminPage() || S.role !== 'admin' || o.handled) return;
  if (o.ok) { view.counts = o.counts; S.demoReset = Boolean(o.demoReset); paintNav(); }
  const body = document.getElementById('adm-body');
  if (!body) return;
  if (background && (!o.ok || (view.source[tab] === html && view.body[tab]))) return;   // nothing new (or a passing hiccup)
  view.source[tab] = html;
  view.body[tab] = html;
  if (background || keep) keepForm(() => { body.innerHTML = html; });   // keeps typed text and open panels
  else body.innerHTML = html;
  syncInputs();
}
/* signing out (or the session ending) forgets everything the dashboard showed */
function reset() {
  view.counts = null; view.body = {}; view.source = {}; view.seq += 1; resSeq += 1;
  UI.tab = 'overview'; UI.f = JSON.parse(JSON.stringify(DEF));
  cache.users.clear(); cache.donations.clear(); cache.names.clear();
  if (dlg && dlg.open) dlg.close();
}

/* ===================== small pieces the app's own screens call ===================== */

/* "Report a problem" button on a donation card (donors, NGOs and volunteers only) */
function rptBtn(d) {
  const u = S.me;
  if (!u || !MANAGED.includes(u.role)) return '';
  if (u.role === 'donor' && !d.ngo) return '';          // nobody else is on a listing that no NGO has requested yet
  return '<button type="button" class="btn ghost rp" data-a="rpt" data-id="' + T(d.id) + '">Report a problem</button>';
}
async function reportUi(did) {
  const u = S.me;
  if (!u) { say('Log in first.'); return; }
  if (!MANAGED.includes(u.role)) { say('Your account cannot do that.'); return; }
  let d = null;
  if (did) {
    d = [...S.list.mine, ...S.list.available, ...S.list.open].find(x => String(x.id) === String(did));
    if (!d) { say('You can only report a donation that you can see.'); return; }
  }
  const people = d ? [['donor', d.donor], ['ngo', d.ngo], ['volunteer', d.volunteer]].filter(x => x[1] && x[0] !== u.role) : [];
  const fields = [{ id: 'kind', type: 'select', label: 'What is the problem?', required: true, options: [['', 'Choose…']].concat(Object.keys(KINDS).map(k => [k, KINDS[k]])) }];
  if (people.length) fields.push({ id: 'about', type: 'select', label: 'Who is it about?', options: [['', 'No one in particular']].concat(people.map(x => [x[0], x[1] + ' (' + ROLE[x[0]] + ')'])) });
  // a general report can still point at a donation the person took part in (including a finished one, which has no card to report from)
  let mine = [];
  if (!d) {
    const r = await get('/api/donations/mine');
    if (!r.ok) { if (!r.handled) say(r.error); return; }
    mine = r.donations.slice(0, 30);
  }
  if (mine.length) {
    fields.push({ id: 'did', type: 'select', label: 'Which donation is it about?', optional: true, options: [['', 'None, or not sure']].concat(mine.map(x => [x.id, x.food + ' (' + x.donor + ') · ' + (x.removed ? 'Removed' : LB[x.status])])) });
    fields.push({ id: 'about', type: 'select', label: 'Who is it about?', optional: true, options: [['', 'No one in particular']].concat([['donor', 'The donor'], ['ngo', 'The NGO'], ['volunteer', 'The volunteer']].filter(x => x[0] !== u.role)) });
  }
  fields.push({ id: 'text', label: 'What happened?', required: true, max: 500, rows: 4, hint: 'Only admins can read this. Please do not include phone numbers or addresses.' });
  ask({ title: 'Report a problem', body: d ? '<p class="m">About: ' + T(d.food + ' (' + d.donor + ')') + '</p>' : '<p class="m">Tell an admin about a problem with a donation, a person or the app.</p>', fields, confirm: 'Send report', call: v => fileReport({ kind: v.kind, did: d ? d.id : (v.did || ''), about: v.about || '', text: v.text }) });
  opener = { a: 'rpt', id: did ? String(did) : '' };      // give the focus back to the button after closing
}
/* "Your reports" panel at the bottom of the Records page of donors, NGOs and volunteers */
function myReports() {
  const mine = S.reports || [];
  const st = { open: 'Waiting', investigating: 'Being looked at', resolved: 'Resolved' };
  return '<section class="panel"><h2>Your reports</h2><p class="m">Tell an admin if something goes wrong. You are notified when a report has been looked at.</p>'
    + (mine.length ? mine.map(r => '<div class="rep-mine"><div class="row"><b>' + T(KINDS[r.kind]) + '</b>' + chip('st-' + r.status, st[r.status]) + '</div>' + (r.donationLabel ? '<p class="m">About ' + T(r.donationLabel) + '</p>' : '') + '<p>' + T(r.text) + '</p>' + (r.outcome ? '<p class="ar-note ok">' + T(OUTCOMES[r.outcome]) + ': ' + T(r.resolution) + '</p>' : '') + '</div>').join('') : '<p class="empty">You have not sent any reports.</p>')
    + '<div class="acts"><button type="button" class="btn" data-a="rpt" data-id="">Report a problem</button></div></section>';
}
/* what a suspended or rejected NGO sees instead of the "pending verification" line; pending NGOs keep the app's original wording */
function ngoBanner(u) {
  if (u.status === 'suspended') return "<p class='empty'><b>Your organisation is suspended.</b>" + (u.suspension ? ' Reason: ' + T(u.suspension.reason) + '.' : '') + ' You can still browse donations, but you cannot request food until an admin reactivates your organisation.</p>';
  if (u.status === 'rejected') return "<p class='empty'><b>Your application was not approved.</b>" + (u.rejection ? ' Reason: ' + T(u.rejection.reason) + '.' : '') + ' You can still browse donations, but you cannot request food. Please contact support if you think this is a mistake.</p>';
  return '';
}

/* ===================== wire it into the app ===================== */
V.admin = function () { return onAdminPage() ? shell() : deny('Only an admin account can open this page.'); };
const records0 = V.records;
V.records = function () { return records0.call(V) + (S.me && MANAGED.includes(S.me.role) ? myReports() : ''); };

const service = Object.freeze({ overview, listNgos, listUsers, listDonations, listDeliveries, getDonation, listReports, listAudit,
  verifyNgo, rejectNgo, suspendNgo, reactivateNgo, deactivateUser, reactivateUser, removeDonation, restoreDonation, noteDonation,
  reassignDelivery, cancelDelivery, startReport, noteReport, resolveReport, resetDemo });
Object.defineProperty(window, 'KBAdmin', { value: Object.freeze({ api: service, ui, reportUi, rptBtn, ngoBanner, fileReport, load, reset }), writable: false, configurable: false });

// app.js may have drawn its first screen before this file ran (for example when a signed-in admin reloads the page)
if (S.me) { render(); if (S.role === 'admin') load(); }
})();

'use strict';
/** Everything the admin dashboard READS. (What it changes is in adminActions.controller.js.) All routes are admin-only. */
const V = require('../utils/validators');
const users = require('../models/users');
const donations = require('../models/donations');
const donationNotes = require('../models/donationNotes');
const deliveryEvents = require('../models/deliveryEvents');
const reports = require('../models/reports');
const audit = require('../models/audit');
const queries = require('../models/adminQueries');
const push = require('../utils/push');
const config = require('../config/env');
const { toIso } = require('../utils/time');
const { serializeAudit } = require('../utils/serializers');
const S = require('../utils/adminSerializers');
const { badRequest, notFound } = require('../utils/errors');

const LIST_CAP = 300;
/** A filter value from the address bar, only if it is one of the allowed words. */
const pick = (value, allowed) => {
  const v = V.filterWord(value);
  return allowed.includes(v) ? v : '';
};
const search = (value) => V.searchText(value).trim();

/** GET /api/admin/ngos/pending (kept from the first version) */
exports.pendingNgos = async (req, res) => {
  const rows = await users.listPendingNgos();
  res.json({
    ok: true,
    ngos: rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      username: r.username,
      location: r.address_line ? { address: r.address_line, area: r.area, city: r.city, pin: r.pin_code } : null,
      createdAt: toIso(r.created_at),
    })),
  });
};

/** GET /api/admin/audit-log?limit=15 : every line of the log, newest first (kept from the first version). */
exports.auditLog = async (req, res) => {
  const limit = V.limit(req.query.limit, 15, 200);
  const [rows, total] = await Promise.all([audit.list(limit), audit.count()]);
  res.json({ ok: true, entries: rows.map(serializeAudit), total });
};

/** GET /api/admin/overview : platform activity at a glance. */
exports.overview = async (req, res) => {
  const [userRows, byStatus, withdrawn, removed, byRole, ngo, deactivated, tiles, deliveryRows, reportCounts, recent] = await Promise.all([
    users.countsByRoleStatus(),
    donations.countsByStatus(),
    donations.withdrawnCount(),
    donations.removedCount(),
    queries.countByRole(),
    queries.ngoCountsByStatus(),
    queries.deactivatedCount(),
    queries.donationTileCounts(),
    queries.deliveryRows(),
    reports.counts(),
    audit.recentAdmin(6),
  ]);

  // The original shape ("users" / "donations"), still returned for anything that used it.
  const u = { donors: 0, ngosVerified: 0, ngosPending: 0, volunteers: 0, admins: 0 };
  userRows.forEach((r) => {
    const n = Number(r.n);
    if (r.role === 'donor') u.donors += n;
    else if (r.role === 'volunteer') u.volunteers += n;
    else if (r.role === 'admin') u.admins += n;
    else if (r.role === 'ngo') {
      if (r.status === 'verified') u.ngosVerified += n;
      else if (r.status === 'pending') u.ngosPending += n;
    }
  });

  const now = Date.now();
  const counts = {
    total: byRole.donor + byRole.ngo + byRole.volunteer + byRole.admin,
    admins: byRole.admin,
    donors: byRole.donor,
    volunteers: byRole.volunteer,
    ngos: byRole.ngo,
    ngoVerified: ngo.verified,
    ngoPending: ngo.pending,
    ngoSuspended: ngo.suspended,
    ngoRejected: ngo.rejected,
    deactivated,
    activeDonations: tiles.active,
    delivered: tiles.delivered,
    deliveries: deliveryRows.filter(S.isDelivery).length,
    problems: deliveryRows.filter((r) => S.isDelivery(r) && S.flagsFor(r, now).length).length,
    reportsOpen: reportCounts.open,
    reportsInv: reportCounts.investigating,
    reportsAll: reportCounts.all,
  };

  res.json({
    ok: true,
    counts,
    recent: recent.map(S.adminAuditEntry),
    users: u,
    donations: { ...byStatus, withdrawn, removed },
    pushReady: push.isReady(),
    demoReset: config.demoReset,
  });
};

/** GET /api/admin/ngos?status=&q= */
exports.listNgos = async (req, res) => {
  const status = pick(req.query.status, ['pending', 'verified', 'rejected', 'suspended', 'deactivated']);
  const [rows, counts] = await Promise.all([
    queries.userRows({ role: 'ngo', status, q: search(req.query.q), limit: LIST_CAP, ngoSearch: true }),
    queries.ngoCountsByStatus(),
  ]);
  const rank = { pending: 0, suspended: 1, rejected: 2, verified: 3, deactivated: 4 };
  const items = rows.map(S.adminUser).sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name));
  const all = Object.values(counts).reduce((sum, n) => sum + n, 0);
  res.json({ ok: true, items, counts: { all, ...counts } });
};

/** GET /api/admin/users?role=&status=&q= */
exports.listUsers = async (req, res) => {
  const role = pick(req.query.role, ['donor', 'ngo', 'volunteer', 'admin']);
  const status = pick(req.query.status, ['active', 'pending', 'verified', 'rejected', 'suspended', 'deactivated']);
  const [rows, total] = await Promise.all([
    queries.userRows({ role, status, q: search(req.query.q), limit: LIST_CAP }),
    queries.userTotal(),
  ]);
  res.json({ ok: true, items: rows.map(S.adminUser), total });
};

/** GET /api/admin/donations?status=&q= */
exports.listDonations = async (req, res) => {
  const status = pick(req.query.status, ['active', 'available', 'requested', 'assigned', 'delivered', 'removed']);
  const [rows, total] = await Promise.all([queries.donationRows({ status, q: search(req.query.q), limit: LIST_CAP }), queries.donationTotal()]);
  const now = Date.now();
  res.json({ ok: true, items: rows.map((r) => S.adminDonation(r, now)), total });
};

/** GET /api/admin/deliveries?view=attention|requested|assigned|delivered|stopped&q= */
exports.listDeliveries = async (req, res) => {
  const view = pick(req.query.view, ['attention', 'requested', 'assigned', 'delivered', 'stopped']);
  const q = search(req.query.q).toLowerCase();
  const rows = (await queries.deliveryRows()).filter(S.isDelivery);
  const now = Date.now();
  const all = rows.map((r) => S.adminDonation(r, now));
  const counts = {
    all: all.length,
    attention: all.filter((d) => d.flags.length).length,
    requested: all.filter((d) => !d.rm && d.s === 'requested').length,
    assigned: all.filter((d) => !d.rm && d.s === 'assigned').length,
    delivered: all.filter((d) => !d.rm && d.s === 'delivered').length,
    stopped: all.filter((d) => d.rm).length,
  };
  const matches = (d) => !q || [d.food, d.donor, d.ngo, d.vol].some((t) => String(t || '').toLowerCase().includes(q));
  const inView = (d) => (!view ? true : view === 'attention' ? d.flags.length > 0 : view === 'stopped' ? Boolean(d.rm) : !d.rm && d.s === view);
  res.json({ ok: true, items: all.filter((d) => inView(d) && matches(d)).slice(0, LIST_CAP), counts });
};

/** GET /api/admin/donations/:id : one donation in full (notes, history, reports, phone numbers). */
exports.getDonation = async (req, res) => {
  if (!/^[1-9]\d{0,17}$/.test(String(req.params.id))) throw badRequest('Choose a donation first.');
  const id = Number(req.params.id);
  const row = await queries.donationRow(id);
  if (!row) throw notFound('That donation no longer exists.');
  const [notes, events, related] = await Promise.all([donationNotes.forDonations([id]), deliveryEvents.forDonations([id]), reports.forDonations([id])]);
  res.json({ ok: true, item: S.adminDonationDetail(row, { notes: notes[id], events: events[id], reports: related[id] }) });
};

/** GET /api/admin/reports?status=open|investigating|resolved|unresolved&q= */
exports.listReports = async (req, res) => {
  const status = pick(req.query.status, ['open', 'investigating', 'resolved', 'unresolved']);
  const [rows, counts] = await Promise.all([reports.listAdmin({ status, q: search(req.query.q) }), reports.counts()]);
  const notes = await reports.notesFor(rows.map((r) => r.id));
  res.json({ ok: true, items: rows.map((r) => S.adminReport(r, notes[r.id])), counts });
};

/** GET /api/admin/audit?cat=&q=&limit=&system= : the dashboard's audit log (admin actions) plus platform activity. */
exports.listAudit = async (req, res) => {
  const cat = V.filterWord(req.query.cat);
  const limit = V.limit(req.query.limit, 40, 500);
  const systemLimit = V.limit(req.query.system, 30, 500);
  const [{ items, total, all }, system, systemTotal] = await Promise.all([
    audit.listAdmin({ cat, q: search(req.query.q), limit }),
    audit.listSystem(systemLimit),
    audit.countSystem(),
  ]);
  res.json({ ok: true, items: items.map(S.adminAuditEntry), total, all, system: system.map(S.systemLine), systemTotal });
};

'use strict';
/** "Report a problem": donors, NGOs and volunteers tell the admins about a donation, a person or the app. */
const V = require('../utils/validators');
const db = require('../config/database');
const users = require('../models/users');
const reports = require('../models/reports');
const audit = require('../models/audit');
const notifications = require('../models/notifications');
const push = require('../utils/push');
const { toIso } = require('../utils/time');
const { KINDS } = require('../utils/adminLabels');
const { badRequest, conflict } = require('../utils/errors');

/** May this person see (and therefore report) this donation? Their own ones, plus what they can browse. */
function canSee(user, d) {
  const gone = Boolean(d.removed_at) || Boolean(d.donor_off) || (d.ngo_id != null && (Boolean(d.ngo_off) || d.ngo_status !== 'verified'));
  if (user.role === 'donor') return Number(d.donor_id) === user.id;
  if (user.role === 'ngo') return Number(d.ngo_id) === user.id || (d.status === 'available' && !gone);
  return Number(d.volunteer_id) === user.id || (d.status === 'requested' && !gone);
}

/** POST /api/reports { kind, text, did?, about? }  (about = 'donor' | 'ngo' | 'volunteer' on the chosen donation) */
exports.create = async (req, res) => {
  const user = req.user;
  const body = req.body || {};
  const kind = V.oneOf(body.kind, KINDS);
  if (!kind) throw badRequest('Choose what the problem is about.');
  const text = V.writtenText(body, 'text', 10, 500, 'a description');
  const did = body.did === undefined || body.did === null || body.did === '' ? '' : String(body.did);
  const aboutRole = typeof body.about === 'string' ? body.about : '';

  const alerts = [];
  let id;
  await db.withTransaction(async (conn) => {
    // Lock the reporter so two reports sent at once are counted one after the other (the limit cannot be raced past).
    await users.lockById(user.id, conn);

    let d = null;
    if (did) {
      d = /^[1-9]\d{0,17}$/.test(did) ? await reports.donationToReport(Number(did), conn) : null;
      if (!d || !canSee(user, d)) throw badRequest('You can only report a donation that you can see.');
    }
    let about = null;
    if (aboutRole) {
      if (!d) throw badRequest('Choose a donation first to report someone on it.');
      const party = {
        donor: [d.donor_id, d.donor_name],
        ngo: [d.ngo_id, d.ngo_name],
        volunteer: [d.volunteer_id, d.volunteer_name],
      }[aboutRole];
      if (!party || party[0] == null || Number(party[0]) === user.id) throw badRequest('Choose someone else who is involved in this donation.');
      about = { id: Number(party[0]), name: party[1], role: aboutRole };
    }
    if ((await reports.openCountFor(user.id, conn)) >= reports.MAX_OPEN_PER_PERSON) {
      throw conflict('You already have 5 reports waiting for an admin. Please wait for a reply before sending more.', 'LIMIT');
    }

    id = await reports.insert(
      { reporter: user, kind, body: text, donationId: d ? d.id : null, donationLabel: d ? `${d.food} (${d.donor_name})` : null, about },
      conn
    );
    const admins = await users.activeAdminIds(conn);
    await notifications.toUsers(conn, admins, {
      kind: 'report.new',
      message: `New report from ${user.name} (${user.role}): ${KINDS[kind]}${d ? ` about "${d.food}"` : ''}.`,
      donationId: d ? d.id : null,
    });
    if (admins.length) {
      alerts.push({ userIds: admins, ...push.messages.reportForAdmin({ id, reporterName: user.name, reporterRole: user.role, kindLabel: KINDS[kind] }) });
    }
    await audit.log({ user, action: 'report.created', details: `Sent a report: ${KINDS[kind]}` }, conn);
  });
  push.dispatch(alerts);
  res.status(201).json({ ok: true, message: 'Report sent. An admin will review it.', id });
};

/** GET /api/reports/mine : the reports this person sent, newest first, with the outcome once resolved. */
exports.mine = async (req, res) => {
  const rows = await reports.listForReporter(req.user.id, 30);
  res.json({
    ok: true,
    reports: rows.map((r) => ({
      id: Number(r.id),
      kind: r.kind,
      status: r.status,
      text: r.body,
      donationLabel: r.donation_label || '',
      about: r.about_name || '',
      outcome: r.status === 'resolved' ? r.outcome : null,
      resolution: r.status === 'resolved' ? r.resolution : null,
      createdAt: toIso(r.created_at),
    })),
  });
};

'use strict';
/**
 * The JSON the admin dashboard receives. These are "view models": shaped exactly the way the dashboard screens
 * draw them, so the browser does no reshaping. Ids are text; times are ISO strings (the browser turns them into dates).
 *
 * ONE RULE HERE: the handover code is never included, for anyone but the NGO that owns the delivery (utils/serializers.js).
 */
const { toIso, fromSql, shortTime } = require('./time');
const { STALE } = require('./adminLabels');

const sid = (v) => (v == null ? '' : String(v));
const stamp = (at, by, byName) => ({ at: toIso(at), by: sid(by), byName: byName || 'Admin' });
const ms = (v) => {
  const d = fromSql(v);
  return d ? d.getTime() : 0;
};

/** "7 Hall Road, Indiranagar, Bengaluru 560038" (what an admin sees as an NGO's delivery address). */
const addressText = (l) => [l.address, [l.area, l.city].filter(Boolean).join(', ')].filter(Boolean).join(', ') + (l.pin ? ' ' + l.pin : '');

/** An account as the Users and NGOs screens show it. Never includes the password hash. */
function adminUser(row) {
  const isNgo = row.role === 'ngo';
  return {
    id: sid(row.id),
    user: row.username,
    name: row.name,
    role: row.role,
    status: row.display_status,
    phone: row.phone || '',
    loc: isNgo && row.address_line ? { address: row.address_line, area: row.area, city: row.city, pin: row.pin_code } : null,
    since: toIso(row.created_at),
    vr: isNgo && row.verified_at ? { ...stamp(row.verified_at, row.verified_by, row.verified_by_name), note: row.verification_note || '' } : null,
    rej: row.rejected_at ? { ...stamp(row.rejected_at, row.rejected_by, row.rejected_by_name), reason: row.rejection_reason || '' } : null,
    sus: row.suspended_at ? { ...stamp(row.suspended_at, row.suspended_by, row.suspended_by_name), reason: row.suspension_reason || '' } : null,
    off: row.deactivated_at ? { ...stamp(row.deactivated_at, row.deactivated_by, row.deactivated_by_name), reason: row.deactivation_reason || '' } : null,
    open: Number(row.open_n || 0),
  };
}

/** Why a delivery needs an admin's attention (empty list = nothing wrong). */
function flagsFor(r, now = Date.now()) {
  const f = [];
  if (r.removed_at) return f;
  if (r.status !== 'delivered') {
    if (r.donor_off) f.push('Donor account deactivated');
    if (r.ngo_id) {
      if (r.ngo_off) f.push('NGO account deactivated');
      else if (r.ngo_status !== 'verified') f.push('NGO ' + r.ngo_status);
    }
    if (r.volunteer_id && r.volunteer_off) f.push('Volunteer account deactivated');
    const t = r.status === 'requested' ? ms(r.requested_at) : r.status === 'assigned' ? ms(r.assigned_at) : 0;
    if (t && now - t > STALE[r.status]) {
      f.push(r.status === 'requested' ? `Waiting for a volunteer over ${STALE.requested / 3600000} h` : `Not delivered after ${STALE.assigned / 3600000} h`);
    }
  }
  if (Number(r.open_reports)) f.push('Open report');
  return f;
}

/** A delivery is anything past "available", or a listing removed after an NGO asked for it. */
const isDelivery = (r) => r.status !== 'available' || Boolean(r.removed_at && r.ngo_id);

/** A donation as the Donations and Deliveries screens show it. */
function adminDonation(row, now = Date.now()) {
  return {
    id: sid(row.id),
    food: row.food,
    qty: Number(row.portions),
    donor: row.donor_name,
    donorId: sid(row.donor_id),
    loc: row.pickup_location,
    date: row.available_date ? String(row.available_date).slice(0, 10) : '',
    from: shortTime(row.available_from),
    until: shortTime(row.available_until),
    s: row.status,
    ngo: row.ngo_name || '',
    ngoId: sid(row.ngo_id),
    vol: row.volunteer_name || '',
    volId: sid(row.volunteer_id),
    rm: row.removed_at ? { ...stamp(row.removed_at, row.removed_by, row.removed_by_name), cat: row.removal_category, reason: row.removal_reason || '' } : null,
    flags: flagsFor(row, now),
    at: toIso(row.created_at),
    tq: toIso(row.requested_at),
    ta: toIso(row.assigned_at),
    td: toIso(row.delivered_at),
    notes: [],
    hist: [],
    reports: [],
  };
}

/** One donation in full: adds the people's phone numbers, the NGO's delivery address, the notes, history and reports. */
function adminDonationDetail(row, { notes = [], events = [], reports = [] }, now = Date.now()) {
  const item = adminDonation(row, now);
  item.notes = notes.map((n) => ({ ...stamp(n.created_at, n.admin_id, n.admin_name), text: n.note }));
  item.hist = events.map((e) => ({
    ...stamp(e.created_at, e.admin_id, e.admin_name),
    act: e.act,
    reason: e.reason,
    ngo: e.ngo_name || '',
    vol: e.volunteer_name || '',
  }));
  item.reports = reports.map((r) => ({ id: sid(r.id), status: r.status, kind: r.kind }));
  const ngoLoc = row.ngo_address ? { address: row.ngo_address, area: row.ngo_area, city: row.ngo_city, pin: row.ngo_pin } : null;
  return Object.assign(item, {
    donorPhone: row.donor_phone || '',
    volPhone: row.volunteer_phone || '',
    ngoStatus: row.ngo_id ? (row.ngo_off ? 'deactivated' : row.ngo_status) : '',
    dest: ngoLoc ? addressText(ngoLoc) : '',
  });
}

/** A report as the Reports screen shows it. `notes` are that report's admin notes. */
function adminReport(row, notes = []) {
  return {
    id: sid(row.id),
    at: toIso(row.created_at),
    by: { id: sid(row.reporter_id), name: row.reporter_name, role: row.reporter_role },
    kind: row.kind,
    text: row.body,
    did: sid(row.donation_id),
    dl: row.donation_label || '',
    about: row.about_name ? { id: sid(row.about_user_id), name: row.about_name, role: row.about_role } : null,
    status: row.status,
    notes: notes.map((n) => ({ ...stamp(n.created_at, n.admin_id, n.admin_name), text: n.note })),
    inv: row.investigating_at ? stamp(row.investigating_at, row.investigating_by, row.investigating_by_name) : undefined,
    res: row.resolved_at ? { ...stamp(row.resolved_at, row.resolved_by, row.resolved_by_name), outcome: row.outcome, text: row.resolution || '' } : undefined,
    donationExists: Boolean(Number(row.donation_exists)),
  };
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return undefined;
  }
}

/** One line of the admin audit log. */
function adminAuditEntry(row) {
  // Lines written by the very first "Verify NGO" button have no structure; show them in the same shape.
  const legacy = row.action === 'ngo.verified' && !row.target_type;
  const entry = {
    id: sid(row.id),
    at: toIso(row.created_at),
    admin: { id: sid(row.user_id), name: row.actor_name },
    action: legacy ? 'ngo.verify' : row.action,
    target: legacy
      ? { type: 'user', id: '', label: String(row.details || '').replace(/^Verified NGO\s*/i, '') }
      : { type: row.target_type || '', id: row.target_id || '', label: row.target_label || '' },
    reason: row.reason || '',
  };
  const detail = row.detail ? safeJson(row.detail) : undefined;
  if (detail) entry.detail = detail;
  return entry;
}

/** A platform activity line, in the shape of the "System activity" panel. */
const systemLine = (row) => ({ at: toIso(row.created_at), u: row.actor_name, w: row.details });

module.exports = { adminUser, adminDonation, adminDonationDetail, adminReport, adminAuditEntry, systemLine, flagsFor, isDelivery, addressText };

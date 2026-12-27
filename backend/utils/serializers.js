'use strict';
/**
 * Turns database rows into the JSON the browser receives.
 *
 * THIS FILE ENFORCES THE PRIVACY RULES. A phone number, address or handover code is only added
 * to the JSON when the person asking is allowed to see it. Nothing is hidden in the browser:
 * what the server does not send, the browser never has.
 *
 *  - Volunteer phone : admin, that donation's donor, that donation's NGO  - only while "assigned"
 *  - Donor phone     : admin, the requesting NGO, the assigned volunteer  - only while requested/assigned
 *                      (the volunteer only after accepting, i.e. "assigned")
 *  - NGO full address: admin, the NGO itself, the assigned volunteer (while "assigned")
 *  - NGO area + city : volunteers browsing open pickups ("requested")
 *  - Handover code   : only the NGO that requested it, until the delivery is done
 *  - Removed by admin: no phone numbers or code for anyone while a listing stays removed
 * (The admin dashboard has its own shapes in adminSerializers.js; admins see phone numbers, never the handover code.)
 */
const { toIso, shortTime } = require('./time');

function serializeUser(row) {
  const user = {
    id: Number(row.id),
    username: row.username,
    name: row.name,
    role: row.role,
    status: row.status,
    phone: row.phone || null,
    createdAt: toIso(row.created_at),
  };
  if (row.role === 'ngo') {
    user.location = row.address_line
      ? { address: row.address_line, area: row.area, city: row.city, pin: row.pin_code }
      : null;
    // An NGO is told why an admin suspended it or did not approve it (it sees the same reason in its notifications).
    if (row.status === 'suspended' && row.suspended_at) user.suspension = { reason: row.suspension_reason || '', at: toIso(row.suspended_at) };
    if (row.status === 'rejected' && row.rejected_at) user.rejection = { reason: row.rejection_reason || '', at: toIso(row.rejected_at) };
  }
  return user;
}

const areaText = (area, city) => [area, city].filter(Boolean).join(', ');

function destinationFor(row, viewer, rel) {
  if (!row.ngo_id || row.status === 'available') return null;
  if (row.removed_at && viewer.role === 'volunteer') return null; // an admin stopped this delivery
  const full = viewer.role === 'admin' || rel.isNgo || (viewer.role === 'volunteer' && row.status === 'assigned' && rel.isVolunteer);
  const partial = viewer.role === 'volunteer' && row.status === 'requested';
  if (!full && !partial) return null;
  const hasAddress = Boolean(row.ngo_address);
  const area = areaText(row.ngo_area, row.ngo_city);
  const fullText = [row.ngo_address, area].filter(Boolean).join(', ') + (row.ngo_pin ? ' ' + row.ngo_pin : '');
  return {
    text: hasAddress ? (full ? fullText : area) : 'No delivery address has been added yet.',
    partial: partial && hasAddress,
    hasAddress,
  };
}

/** `row` comes from models/donations.js (donation joined with donor, NGO and volunteer). */
function serializeDonation(row, viewer) {
  const me = Number(viewer.id);
  const rel = {
    isAdmin: viewer.role === 'admin',
    isDonor: Number(row.donor_id) === me,
    isNgo: row.ngo_id != null && Number(row.ngo_id) === me,
    isVolunteer: row.volunteer_id != null && Number(row.volunteer_id) === me,
  };
  const d = {
    id: Number(row.id),
    food: row.food,
    portions: Number(row.portions),
    donor: row.donor_name,
    pickupLocation: row.pickup_location,
    availableDate: row.available_date ? String(row.available_date).slice(0, 10) : null,
    availableFrom: shortTime(row.available_from),
    availableUntil: shortTime(row.available_until),
    status: row.status,
    ngo: row.ngo_name || null,
    volunteer: row.volunteer_name || null,
    createdAt: toIso(row.created_at),
  };
  d.destination = destinationFor(row, viewer, rel);
  if (row.removed_at) {
    // An admin removed this listing: the people on it are told why, and the delivery is stopped, so no phone numbers
    // or handover code are shown while it stays removed.
    d.removed = { reason: row.removal_reason || '', category: row.removal_category || 'other' };
    return d;
  }
  if (row.status === 'assigned' && row.volunteer_phone && (rel.isAdmin || rel.isDonor || rel.isNgo)) {
    d.volunteerPhone = row.volunteer_phone;
  }
  const active = row.status === 'requested' || row.status === 'assigned';
  if (active && row.donor_phone && (rel.isAdmin || rel.isNgo || (row.status === 'assigned' && rel.isVolunteer))) {
    d.donorPhone = row.donor_phone;
  }
  if (rel.isNgo && row.status !== 'delivered' && row.handover_code) d.handoverCode = row.handover_code;
  return d;
}

/** The records table shows names only: no phones, addresses or codes. */
function serializeRecord(row) {
  return {
    id: Number(row.id),
    food: row.food,
    donor: row.donor_name,
    ngo: row.ngo_name || null,
    volunteer: row.volunteer_name || null,
    portions: Number(row.portions),
    status: row.status,
    removed: Boolean(row.removed_at),
  };
}

function serializeNotification(row) {
  return {
    id: Number(row.id),
    kind: row.kind,
    message: row.message,
    read: Boolean(Number(row.is_read)),
    donationId: row.donation_id == null ? null : Number(row.donation_id),
    createdAt: toIso(row.created_at),
  };
}

function serializeAudit(row) {
  return { id: Number(row.id), at: toIso(row.created_at), who: row.actor_name, action: row.action, details: row.details };
}

module.exports = { serializeUser, serializeDonation, serializeRecord, serializeNotification, serializeAudit };

'use strict';
/**
 * The donation workflow:
 *   Donor lists food -> NGO requests it -> Volunteer accepts the pickup -> Volunteer enters the
 *   NGO's handover code -> Delivered.
 *
 * Every change runs inside ONE database transaction: the status change, the in-app notifications
 * and the audit entry all succeed together or not at all. Phone alerts (push) are sent only AFTER
 * the transaction has been committed, so nobody is told about something that did not happen.
 */
const V = require('../utils/validators');
const config = require('../config/env');
const db = require('../config/database');
const donations = require('../models/donations');
const notifications = require('../models/notifications');
const audit = require('../models/audit');
const push = require('../utils/push');
const { newHandoverCode, safeEqual } = require('../utils/crypto');
const { addSecondsSql, fromSql } = require('../utils/time');
const { serializeDonation, serializeRecord } = require('../utils/serializers');
const { badRequest, forbidden, notFound, conflict, tooMany } = require('../utils/errors');

const LIST_LIMIT = 100;
const RECORD_LIMIT = 200;
const hhmm = (t) => String(t).slice(0, 5);
const asDonation = (row, viewer) => serializeDonation(row, viewer);

/** "27 Dec, " for a chosen pickup day, '' when none was given. */
const onDay = (iso) => (iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) + ', ' : '');

/** POST /api/donations  (donors) */
exports.create = async (req, res) => {
  const v = V.donation(req.body);
  const id = await db.withTransaction(async (conn) => {
    const newId = await donations.insert(req.user.id, v, conn);
    // In-app notification for every NGO (no phone alert for new listings).
    await notifications.toRole(conn, 'ngo', {
      kind: 'listing.created',
      donationId: newId,
      message: `New surplus: ${v.portions} portions of ${v.food} at ${v.pickupLocation}, ${onDay(v.availableDate)}${hhmm(v.availableFrom)}–${hhmm(v.availableUntil)}.`,
    });
    await audit.log(
      { user: req.user, action: 'donation.created', details: `Listed ${v.portions} portions of ${v.food} at ${v.pickupLocation}, ${onDay(v.availableDate)}${hhmm(v.availableFrom)}–${hhmm(v.availableUntil)}.` },
      conn
    );
    return newId;
  });
  res.status(201).json({ ok: true, donation: asDonation(await donations.findById(id), req.user) });
};

/** GET /api/donations/available?q=  (NGOs) */
exports.available = async (req, res) => {
  const rows = await donations.listAvailable({ q: V.searchText(req.query.q), limit: LIST_LIMIT });
  res.json({ ok: true, donations: rows.map((r) => asDonation(r, req.user)) });
};

/** GET /api/donations/open-pickups  (volunteers) */
exports.openPickups = async (req, res) => {
  const rows = await donations.listOpenPickups(LIST_LIMIT, req.user.id);
  res.json({ ok: true, donations: rows.map((r) => asDonation(r, req.user)) });
};

/** GET /api/donations/mine : a donor's listings, an NGO's requests, or a volunteer's deliveries */
exports.mine = async (req, res) => {
  const rows = await donations.listForUser(req.user, LIST_LIMIT);
  res.json({ ok: true, donations: rows.map((r) => asDonation(r, req.user)) });
};

/** GET /api/records : the records table (admins see everything, everybody else sees their own) */
exports.records = async (req, res) => {
  const [rows, counts] = await Promise.all([donations.listForUser(req.user, RECORD_LIMIT), donations.countForUser(req.user)]);
  res.json({ ok: true, records: rows.map(serializeRecord), total: counts.total, delivered: counts.delivered });
};

/** POST /api/donations/:id/request  (verified NGOs) */
exports.request = async (req, res) => {
  const id = V.id(req.params.id);
  const ngo = req.user;
  if (ngo.status !== 'verified') {
    throw forbidden(
      ngo.status === 'suspended'
        ? 'Your organisation is suspended, so you cannot request food. Check your notifications for the reason.'
        : ngo.status === 'rejected'
          ? 'Your application was not approved, so you cannot request food. Check your notifications for the reason.'
          : 'An admin must verify your organisation before you can request food.',
      'NGO_NOT_VERIFIED'
    );
  }
  if (!ngo.address_line) {
    throw badRequest('Add your organisation location first (the card at the top of this page), so volunteers know where to deliver.', 'LOCATION_REQUIRED');
  }
  const code = newHandoverCode(); // secure random 4 digits; only this NGO will ever see it
  const pushJobs = [];

  await db.withTransaction(async (conn) => {
    if (!(await donations.markRequested({ id, ngoId: ngo.id, code }, conn))) {
      const existing = await donations.findById(id, conn);
      throw existing ? conflict('That donation is no longer available.', 'NOT_AVAILABLE') : notFound('That donation was not found.');
    }
    const d = await donations.findById(id, conn);
    const message = `${ngo.name} requested ${d.food}. A volunteer is needed at ${d.pickup_location}.`;
    await notifications.toUsers(conn, [d.donor_id], { kind: 'request.created', donationId: id, message }); // the donor
    await notifications.toRole(conn, 'volunteer', { kind: 'request.created', donationId: id, message }); // all volunteers
    await audit.log({ user: ngo, action: 'donation.requested', details: `${ngo.name} requested ${d.food}.` }, conn);

    // Phone alerts: the donor whose food was requested, and volunteers who can collect it.
    const info = { id, food: d.food, portions: Number(d.portions), ngoName: ngo.name };
    pushJobs.push({ userIds: [d.donor_id], ...push.messages.requestedForDonor(info) });
    pushJobs.push({ role: 'volunteer', ...push.messages.pickupNeeded(info) });
  });

  push.dispatch(pushJobs);
  res.json({ ok: true, donation: asDonation(await donations.findById(id), req.user) });
};

/** POST /api/donations/:id/accept  (volunteers) - only ONE volunteer can win */
exports.accept = async (req, res) => {
  const id = V.id(req.params.id);
  const vol = req.user;
  const pushJobs = [];

  await db.withTransaction(async (conn) => {
    // Lock the donation first: two volunteers pressing "Accept" at once are handled one after the other.
    const seen = await donations.lockWithParties(id, vol.id, conn);
    if (!seen) throw notFound('That donation was not found.');
    const gone = Boolean(seen.removed_at) || seen.donor_off || (seen.ngo_id != null && (seen.ngo_off || seen.ngo_status !== 'verified'));
    if (seen.status !== 'requested' || seen.volunteer_id != null || gone) throw conflict('That pickup is no longer open.', 'PICKUP_TAKEN');
    if (seen.barred) throw forbidden('An admin removed you from this delivery, so you cannot accept it again.', 'VOLUNTEER_BARRED');
    if (!(await donations.markAssigned({ id, volunteerId: vol.id }, conn))) {
      const existing = await donations.findById(id, conn);
      throw existing ? conflict('That pickup is no longer open.', 'PICKUP_TAKEN') : notFound('That donation was not found.');
    }
    const d = await donations.findById(id, conn);
    const message = `${vol.name} will collect ${d.food} from ${d.donor_name} for ${d.ngo_name}.`;
    await notifications.toUsers(conn, [d.donor_id, d.ngo_id], { kind: 'pickup.accepted', donationId: id, message });
    await audit.log({ user: vol, action: 'donation.assigned', details: message }, conn);

    const info = { id, food: d.food, portions: Number(d.portions), donorName: d.donor_name, ngoName: d.ngo_name, volunteerName: vol.name };
    pushJobs.push({ userIds: [d.donor_id], ...push.messages.acceptedForDonor(info) });
    pushJobs.push({ userIds: [d.ngo_id], ...push.messages.acceptedForNgo(info) });
  });

  push.dispatch(pushJobs);
  res.json({ ok: true, donation: asDonation(await donations.findById(id), req.user) });
};

/**
 * POST /api/donations/:id/complete { code }  (the assigned volunteer only)
 * The code is checked HERE on the server. After too many wrong codes the delivery is locked for a while,
 * so nobody can guess the 4 digits by trying them all.
 */
exports.complete = async (req, res) => {
  const id = V.id(req.params.id);
  const code = V.handoverCode((req.body || {}).code);
  const vol = req.user;
  const pushJobs = [];

  const outcome = await db.withTransaction(async (conn) => {
    const d = await donations.lockForCompletion(id, conn); // locks this row until we finish
    if (!d) return { error: notFound('That donation was not found.') };
    if (d.volunteer_id == null || Number(d.volunteer_id) !== Number(vol.id)) {
      return { error: forbidden('Only the assigned volunteer can complete this delivery.') };
    }
    if (d.removed_at) return { error: conflict('This delivery was stopped by an admin.', 'DELIVERY_STOPPED') };
    if (d.status === 'delivered') return { error: conflict('This delivery is already completed.', 'ALREADY_DELIVERED') };
    if (d.status !== 'assigned') return { error: forbidden('Only the assigned volunteer can complete this delivery.') };

    const lockedUntil = fromSql(d.code_locked_until);
    if (lockedUntil && lockedUntil > new Date()) {
      const seconds = Math.ceil((lockedUntil - new Date()) / 1000);
      const minutes = Math.ceil(seconds / 60);
      return { error: tooMany(`Too many wrong codes. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, seconds) };
    }

    if (!code || !d.handover_code || !safeEqual(code, d.handover_code)) {
      const attempts = Number(d.code_failed_attempts) + 1;
      const lock = attempts >= config.handover.maxAttempts;
      await donations.saveCodeAttempts(
        { id, attempts: lock ? 0 : attempts, lockedUntil: lock ? addSecondsSql(config.handover.lockMinutes * 60) : null },
        conn
      );
      await audit.log(
        {
          user: vol,
          action: 'handover.wrong_code',
          details: `Wrong handover code for donation #${id}` + (lock ? `. Delivery locked for ${config.handover.lockMinutes} minutes.` : '.'),
        },
        conn
      );
      if (lock) {
        await notifications.toUsers(conn, [d.ngo_id], {
          kind: 'code.locked',
          donationId: id,
          message: `A wrong handover code was entered ${config.handover.maxAttempts} times. Delivery is locked for ${config.handover.lockMinutes} minutes.`,
        });
      }
      // Returned (not thrown) so that the attempt counter above is SAVED.
      return { error: badRequest('That code does not match. Ask the NGO for the 4-digit handover code.', 'CODE_MISMATCH') };
    }

    if (!(await donations.markDelivered({ id, volunteerId: vol.id }, conn))) {
      return { error: conflict('This delivery can no longer be completed.', 'STATE_CHANGED') };
    }
    const full = await donations.findById(id, conn);
    const message = `${full.portions} portions of ${full.food} were delivered to ${full.ngo_name}.`;
    await notifications.toUsers(conn, [full.donor_id, full.ngo_id], { kind: 'delivery.completed', donationId: id, message });
    await audit.log({ user: vol, action: 'donation.delivered', details: message }, conn);

    const info = { id, food: full.food, portions: Number(full.portions), donorName: full.donor_name, ngoName: full.ngo_name, volunteerName: vol.name };
    pushJobs.push({ userIds: [full.donor_id], ...push.messages.deliveredForDonor(info) });
    pushJobs.push({ userIds: [full.ngo_id], ...push.messages.deliveredForNgo(info) });
    return { ok: true };
  });

  if (outcome.error) throw outcome.error;
  push.dispatch(pushJobs);
  res.json({ ok: true, donation: asDonation(await donations.findById(id), req.user) });
};

/** POST /api/donations/:id/withdraw  (the donor, while the listing is still available) */
exports.withdraw = async (req, res) => {
  const id = V.id(req.params.id);
  await db.withTransaction(async (conn) => {
    const d = await donations.findById(id, conn);
    if (!d) throw notFound('That donation was not found.');
    if (Number(d.donor_id) !== Number(req.user.id)) throw forbidden('You can only withdraw your own listings.');
    if (d.status !== 'available' || d.removed_at) throw conflict('Only available donations can be withdrawn.', 'NOT_WITHDRAWABLE');
    if (!(await donations.markWithdrawn({ id, donorId: req.user.id }, conn))) {
      throw conflict('Only available donations can be withdrawn.', 'NOT_WITHDRAWABLE');
    }
    await audit.log({ user: req.user, action: 'donation.withdrawn', details: `Withdrew listing: ${d.food}` }, conn);
  });
  res.json({ ok: true });
};

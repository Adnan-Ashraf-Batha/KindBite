'use strict';
/**
 * Everything an admin can CHANGE from the dashboard. The routes are admin-only (routes/admin.routes.js).
 * The screens show confirmation dialogs, but every rule is enforced HERE: the server never trusts the browser.
 *
 * Every action:
 *   1. locks the row it is about to change, so two admins (or a volunteer and an admin) cannot collide,
 *   2. checks the CURRENT state, the confirmation and the written reason,
 *   3. changes the data, writes the audit line and the in-app notifications in ONE transaction,
 *   4. sends phone alerts only after the transaction succeeded.
 */
const V = require('../utils/validators');
const db = require('../config/database');
const config = require('../config/env');
const users = require('../models/users');
const sessions = require('../models/sessions');
const donations = require('../models/donations');
const donationNotes = require('../models/donationNotes');
const deliveryEvents = require('../models/deliveryEvents');
const reports = require('../models/reports');
const demo = require('../models/demo');
const audit = require('../models/audit');
const notifications = require('../models/notifications');
const queries = require('../models/adminQueries');
const push = require('../utils/push');
const { newHandoverCode } = require('../utils/crypto');
const { CATS, KINDS, OUTCOMES, MANAGED_ROLES } = require('../utils/adminLabels');
const { AppError, badRequest, forbidden, notFound, conflict } = require('../utils/errors');

/* ------------------------------------------------------------------ helpers */

function idOf(raw, message) {
  if (!/^[1-9]\d{0,17}$/.test(String(raw))) throw badRequest(message);
  return Number(raw);
}

const stale = () => conflict('That changed while you were looking at it. Refresh the page and try again.', 'STATE');
const plural = (n, word) => `${n} ${n === 1 ? word : /[^aeiou]y$/.test(word) ? word.slice(0, -1) + 'ies' : word + 's'}`;
/** Ends a sentence: keeps the admin's own punctuation, otherwise adds a full stop. */
const stop = (text) => (/[.!?…]$/.test(text) ? text : text + '.');

async function targetAccount(conn, rawId, role = null) {
  const id = idOf(rawId, 'Choose an account first.');
  const u = await users.lockById(id, conn);
  if (!u) throw notFound('That account no longer exists.');
  if (role && u.role !== role) throw new AppError(404, 'ROLE', 'That account is not an NGO.');
  return u;
}

/** Locks a donation and returns it with the names and states of the people on it. */
async function targetDonation(conn, rawId) {
  const id = idOf(rawId, 'Choose a donation first.');
  if (!(await donations.lockForCompletion(id, conn))) throw notFound('That donation no longer exists.');
  return queries.donationRow(id, conn);
}

async function targetReport(conn, rawId) {
  const id = idOf(rawId, 'Choose a report first.');
  const r = await reports.lockById(id, conn);
  if (!r) throw notFound('That report no longer exists.');
  return r;
}

const userTarget = (u) => ({ type: 'user', id: u.id, label: u.name });
const donationTarget = (d) => ({ type: 'donation', id: d.id, label: `${d.food} (${d.donor_name})` });
const reportTarget = (r) => ({ type: 'report', id: r.id, label: `${KINDS[r.kind]} (from ${r.reporter_name})` });

const tell = (conn, userIds, kind, message, donationId = null) => notifications.toUsers(conn, userIds, { kind, message, donationId });

/** Runs `work` in one transaction, then sends the phone alerts it queued. */
async function act(res, work) {
  const alerts = [];
  const out = await db.withTransaction((conn) => work(conn, alerts));
  push.dispatch(alerts);
  res.json({ ok: true, ...out });
}

/* ------------------------------------------------------------------ NGO applications */

/** POST /api/admin/ngos/:id/verify { reason? } : pending or rejected -> verified. */
exports.verifyNgo = async (req, res) =>
  act(res, async (conn, alerts) => {
    const u = await targetAccount(conn, req.params.id, 'ngo');
    if (u.deactivated_at) throw conflict(`${u.name} is deactivated. Reactivate the account first.`, 'STATE');
    if (u.status !== 'pending' && u.status !== 'rejected') {
      throw conflict(u.status === 'verified' ? `${u.name} is already verified.` : 'Only a pending or rejected application can be verified.', u.status === 'verified' ? 'ALREADY_VERIFIED' : 'STATE');
    }
    const note = V.writtenText(req.body, 'reason', 0, 300, 'a note');
    if (!(await users.verifyNgo({ ngoId: u.id, adminId: req.user.id, note }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'ngo.verify', target: userTarget(u), reason: note, detail: { from: u.status } }, conn);
    await tell(conn, [u.id], 'ngo.verified', `Your organisation ${u.name} has been verified. You can now request food donations.${note ? ' Note from the admin: ' + note : ''}`);
    alerts.push({ userIds: [u.id], ...push.messages.ngoVerified({ id: u.id }) });
    return { message: `${u.name} is now verified.`, ngo: { id: Number(u.id), name: u.name } };
  });

/** POST /api/admin/ngos/:id/reject { confirmed, reason } : pending -> rejected. */
exports.rejectNgo = async (req, res) =>
  act(res, async (conn, alerts) => {
    V.confirmed(req.body);
    const u = await targetAccount(conn, req.params.id, 'ngo');
    if (u.deactivated_at) throw conflict(`${u.name} is deactivated. Reactivate the account first.`, 'STATE');
    if (u.status !== 'pending') throw conflict('Only a pending application can be rejected. To stop a verified NGO, suspend it.', 'STATE');
    const reason = V.writtenText(req.body, 'reason', 5, 300, 'a reason');
    if (!(await users.rejectNgo({ ngoId: u.id, adminId: req.user.id, reason }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'ngo.reject', target: userTarget(u), reason }, conn);
    await tell(conn, [u.id], 'ngo.rejected', `Your application for ${u.name} was not approved. Reason: ${reason}`);
    alerts.push({ userIds: [u.id], ...push.messages.ngoRejected({ id: u.id }) });
    return { message: `${u.name} was rejected and has been told why.` };
  });

/** POST /api/admin/ngos/:id/suspend { confirmed, reason } : verified -> suspended. */
exports.suspendNgo = async (req, res) =>
  act(res, async (conn, alerts) => {
    V.confirmed(req.body);
    const u = await targetAccount(conn, req.params.id, 'ngo');
    if (u.deactivated_at) throw conflict(`${u.name} is deactivated. Reactivate the account first.`, 'STATE');
    if (u.status !== 'verified') throw conflict('Only a verified NGO can be suspended.', 'STATE');
    const reason = V.writtenText(req.body, 'reason', 5, 300, 'a reason');
    const n = await users.involvedCount(u, conn);
    if (!(await users.suspendNgo({ ngoId: u.id, adminId: req.user.id, reason }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'ngo.suspend', target: userTarget(u), reason, detail: { activeRequests: n } }, conn);
    await tell(conn, [u.id], 'ngo.suspended', `Your organisation ${u.name} has been suspended. You cannot request food until an admin reactivates it. Reason: ${reason}`);
    alerts.push({ userIds: [u.id], ...push.messages.ngoSuspended({ id: u.id }) });
    return {
      message: `${u.name} is suspended.${n ? ` ${plural(n, 'active request')}${n === 1 ? ' still needs' : ' still need'} a decision under Deliveries.` : ''}`,
      affected: n,
    };
  });

/** POST /api/admin/ngos/:id/reactivate { confirmed, reason? } : suspended -> verified. */
exports.reactivateNgo = async (req, res) =>
  act(res, async (conn, alerts) => {
    V.confirmed(req.body);
    const u = await targetAccount(conn, req.params.id, 'ngo');
    if (u.deactivated_at) throw conflict(`${u.name} is deactivated. Reactivate the account first.`, 'STATE');
    if (u.status !== 'suspended') throw conflict('Only a suspended NGO can be reactivated.', 'STATE');
    const note = V.writtenText(req.body, 'reason', 0, 300, 'a note');
    if (!(await users.reactivateNgo({ ngoId: u.id }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'ngo.reactivate', target: userTarget(u), reason: note }, conn);
    await tell(conn, [u.id], 'ngo.reactivated', `Your organisation ${u.name} has been reactivated. You can request food again.${note ? ' Note from the admin: ' + note : ''}`);
    alerts.push({ userIds: [u.id], ...push.messages.ngoReactivated({ id: u.id }) });
    return { message: `${u.name} is verified again.` };
  });

/* ------------------------------------------------------------------ accounts */

/** POST /api/admin/users/:id/deactivate { confirmed, reason } : the account can no longer sign in. Nothing is deleted. */
exports.deactivateUser = async (req, res) =>
  act(res, async (conn, alerts) => {
    V.confirmed(req.body);
    const u = await targetAccount(conn, req.params.id);
    if (Number(u.id) === req.user.id) throw badRequest('You cannot deactivate your own account.', 'SELF');
    if (!MANAGED_ROLES.includes(u.role)) throw badRequest('Admin accounts cannot be deactivated here.', 'ROLE');
    if (u.deactivated_at) throw conflict(`${u.name} is already deactivated.`, 'STATE');
    const reason = V.writtenText(req.body, 'reason', 5, 300, 'a reason');
    const n = await users.involvedCount(u, conn);
    if (!(await users.deactivate({ userId: u.id, adminId: req.user.id, reason }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'user.deactivate', target: userTarget(u), reason, detail: { role: u.role, openDonations: n } }, conn);
    await tell(conn, [u.id], 'account.deactivated', `Your account has been deactivated. Reason: ${stop(reason)} You can sign in again if an admin reactivates it.`);
    alerts.push({ userIds: [u.id], ...push.messages.accountDeactivated({ id: u.id }) });
    return {
      message: `${u.name}'s account is deactivated.${n ? ` ${plural(n, 'open donation')}${n === 1 ? ' involves' : ' involve'} this account; review ${n === 1 ? 'it' : 'them'} under Deliveries.` : ''}`,
      affected: n,
    };
  });

/** POST /api/admin/users/:id/reactivate { confirmed, reason? } */
exports.reactivateUser = async (req, res) =>
  act(res, async (conn, alerts) => {
    V.confirmed(req.body);
    const u = await targetAccount(conn, req.params.id);
    if (!MANAGED_ROLES.includes(u.role)) throw badRequest('Admin accounts cannot be changed here.', 'ROLE');
    if (!u.deactivated_at) throw conflict(`${u.name} is not deactivated.`, 'STATE');
    const note = V.writtenText(req.body, 'reason', 0, 300, 'a note');
    if (!(await users.reactivateAccount({ userId: u.id }, conn))) throw stale();
    await sessions.destroyAllForUser(u.id, conn); // a session left over from before must not come back to life
    await audit.logAdmin({ admin: req.user, action: 'user.reactivate', target: userTarget(u), reason: note, detail: { role: u.role } }, conn);
    await tell(conn, [u.id], 'account.reactivated', `Your account has been reactivated. Welcome back.${note ? ' Note from the admin: ' + note : ''}`);
    alerts.push({ userIds: [u.id], ...push.messages.accountReactivated({ id: u.id }) });
    return { message: `${u.name}'s account is active again.` };
  });

/* ------------------------------------------------------------------ donations */

/** POST /api/admin/donations/:id/remove { confirmed, category, reason } : hidden, but the record is kept. */
exports.removeDonation = async (req, res) =>
  act(res, async (conn, alerts) => {
    V.confirmed(req.body);
    const d = await targetDonation(conn, req.params.id);
    if (d.removed_at) throw conflict('This listing is already removed.', 'STATE');
    if (d.status === 'delivered') {
      throw conflict('A completed delivery is a permanent record and cannot be removed. Add a note, or review a report about it.', 'LOCKED');
    }
    const category = V.oneOf(req.body && req.body.category, CATS);
    if (!category) throw badRequest('Choose why the listing is being removed.');
    const reason = V.writtenText(req.body, 'reason', 5, 300, 'a reason');
    if (!(await donations.markRemoved({ id: d.id, adminId: req.user.id, category, reason }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'donation.remove', target: donationTarget(d), reason, detail: { category, was: d.status } }, conn);

    const ngoId = d.status !== 'available' ? d.ngo_id : null;
    const volId = d.status === 'assigned' ? d.volunteer_id : null;
    await tell(conn, [d.donor_id], 'donation.removed', `Your listing "${d.food}" was removed by an admin (${CATS[category].toLowerCase()}). Reason: ${stop(reason)} The record is kept.`, d.id);
    await tell(conn, [ngoId], 'donation.removed', `The donation "${d.food}" that you requested was removed by an admin, so the delivery is cancelled. Reason: ${reason}`, d.id);
    await tell(conn, [volId], 'donation.removed', `The delivery of "${d.food}" was cancelled because an admin removed the listing. Reason: ${reason}`, d.id);

    const info = { food: d.food, id: Number(d.id) };
    alerts.push({ userIds: [d.donor_id], ...push.messages.listingRemovedForDonor(info) });
    if (ngoId) alerts.push({ userIds: [ngoId], ...push.messages.listingRemovedForNgo(info) });
    if (volId) alerts.push({ userIds: [volId], ...push.messages.listingRemovedForVolunteer(info) });
    return { message: 'Listing removed. The record is kept.' };
  });

/** POST /api/admin/donations/:id/restore { confirmed, reason? } */
exports.restoreDonation = async (req, res) =>
  act(res, async (conn, alerts) => {
    V.confirmed(req.body);
    const d = await targetDonation(conn, req.params.id);
    if (!d.removed_at) throw conflict('This listing is not removed.', 'STATE');
    const note = V.writtenText(req.body, 'reason', 0, 300, 'a note');
    if (!(await donations.markRestored({ id: d.id }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'donation.restore', target: donationTarget(d), reason: note, detail: { removedFor: d.removal_category } }, conn);

    await tell(conn, [d.donor_id], 'donation.restored', `Your listing "${d.food}" was restored by an admin and is active again.${note ? ' Note from the admin: ' + note : ''}`, d.id);
    await tell(conn, [d.ngo_id], 'donation.restored', `The delivery of "${d.food}" that you requested is active again.`, d.id);
    await tell(conn, [d.volunteer_id], 'donation.restored', `The delivery of "${d.food}" is active again.`, d.id);

    const info = { food: d.food, id: Number(d.id) };
    alerts.push({ userIds: [d.donor_id], ...push.messages.listingRestoredForDonor(info) });
    if (d.ngo_id) alerts.push({ userIds: [d.ngo_id], ...push.messages.listingRestoredForNgo(info) });
    if (d.volunteer_id) alerts.push({ userIds: [d.volunteer_id], ...push.messages.listingRestoredForVolunteer(info) });
    return { message: 'Listing restored.' };
  });

/** POST /api/admin/donations/:id/note { note } : internal, only admins ever see it. */
exports.noteDonation = async (req, res) =>
  act(res, async (conn) => {
    const d = await targetDonation(conn, req.params.id);
    const note = V.writtenText(req.body, 'note', 3, 400, 'a note');
    await donationNotes.add({ donationId: d.id, admin: req.user, note }, conn);
    await audit.logAdmin({ admin: req.user, action: 'donation.note', target: donationTarget(d), reason: note }, conn);
    return { message: 'Note added.' };
  });

/* ------------------------------------------------------------------ deliveries */

function assertDeliveryCanChange(d) {
  if (d.removed_at) throw conflict('This donation was removed, so there is no delivery to change.', 'STATE');
  if (d.status === 'delivered') throw conflict('A completed delivery is a permanent record and cannot be changed.', 'LOCKED');
}

/** POST /api/admin/deliveries/:id/reassign { confirmed, reason } : takes the volunteer off; the pickup opens again. */
exports.reassignDelivery = async (req, res) =>
  act(res, async (conn, alerts) => {
    V.confirmed(req.body);
    const d = await targetDonation(conn, req.params.id);
    assertDeliveryCanChange(d);
    if (d.status !== 'assigned') throw conflict('Only a delivery that has a volunteer assigned can be reassigned.', 'STATE');
    const reason = V.writtenText(req.body, 'reason', 5, 300, 'a reason');
    const prevId = d.volunteer_id;
    const prevName = d.volunteer_name;

    await deliveryEvents.add({ donationId: d.id, act: 'reassign', admin: req.user, reason, ngoName: d.ngo_name, volunteerId: prevId, volunteerName: prevName }, conn);
    if (!(await donations.reopenPickup({ id: d.id, code: newHandoverCode() }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'delivery.reassign', target: donationTarget(d), reason, detail: { volunteer: prevName } }, conn);

    await tell(conn, [prevId], 'delivery.reassigned', `An admin removed you from the delivery of "${d.food}". Reason: ${stop(reason)} You cannot accept this delivery again.`, d.id);
    await tell(conn, [d.ngo_id], 'delivery.reassigned', `The volunteer for "${d.food}" was changed by an admin. The pickup is open to other volunteers again, and there is a new handover code on your card.`, d.id);
    await tell(conn, [d.donor_id], 'delivery.reassigned', `The volunteer for "${d.food}" was changed by an admin. A new volunteer is being found.`, d.id);

    const info = { food: d.food, id: Number(d.id), portions: Number(d.portions), ngoName: d.ngo_name };
    if (prevId) alerts.push({ userIds: [prevId], ...push.messages.volunteerUnassigned(info) });
    alerts.push({ userIds: [d.ngo_id], ...push.messages.reassignedForNgo(info) });
    alerts.push({ userIds: [d.donor_id], ...push.messages.reassignedForDonor(info) });
    // Other volunteers hear that the pickup is open again, but only if it is actually visible to them.
    if (!d.donor_off && !d.ngo_off && d.ngo_status === 'verified') {
      await notifications.toRole(conn, 'volunteer', {
        kind: 'pickup.reopened',
        message: `A pickup is open again: ${d.food} (${d.portions} portions) for ${d.ngo_name} at ${d.pickup_location}.`,
        donationId: d.id,
      }, [prevId]);
      alerts.push({ role: 'volunteer', exceptUserIds: [prevId], ...push.messages.pickupNeeded(info) });
    }
    return { message: `${prevName || 'The volunteer'} was removed. The pickup is open to other volunteers again.` };
  });

/** POST /api/admin/deliveries/:id/cancel { confirmed, reason } : the donation becomes available again. */
exports.cancelDelivery = async (req, res) =>
  act(res, async (conn, alerts) => {
    V.confirmed(req.body);
    const d = await targetDonation(conn, req.params.id);
    assertDeliveryCanChange(d);
    if (d.status !== 'requested' && d.status !== 'assigned') throw conflict('Only a delivery that has been requested can be cancelled.', 'STATE');
    const reason = V.writtenText(req.body, 'reason', 5, 300, 'a reason');

    await deliveryEvents.add({ donationId: d.id, act: 'cancel', admin: req.user, reason, ngoName: d.ngo_name, volunteerId: d.volunteer_id, volunteerName: d.volunteer_name }, conn);
    if (!(await donations.cancelRequest({ id: d.id }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'delivery.cancel', target: donationTarget(d), reason, detail: { ngo: d.ngo_name, volunteer: d.volunteer_name || '', was: d.status } }, conn);

    await tell(conn, [d.ngo_id], 'delivery.cancelled', `The delivery of "${d.food}" was cancelled by an admin. Reason: ${reason}`, d.id);
    await tell(conn, [d.volunteer_id], 'delivery.cancelled', `The delivery of "${d.food}" was cancelled by an admin. Reason: ${reason}`, d.id);
    await tell(conn, [d.donor_id], 'delivery.cancelled', `The request for "${d.food}" was cancelled by an admin and the listing is available again. Reason: ${reason}`, d.id);

    const info = { food: d.food, id: Number(d.id) };
    if (d.ngo_id) alerts.push({ userIds: [d.ngo_id], ...push.messages.cancelledForNgo(info) });
    if (d.volunteer_id) alerts.push({ userIds: [d.volunteer_id], ...push.messages.cancelledForVolunteer(info) });
    alerts.push({ userIds: [d.donor_id], ...push.messages.cancelledForDonor(info) });
    return { message: 'Delivery cancelled. The donation is available again.' };
  });

/* ------------------------------------------------------------------ reports */

const reportAlertInfo = (r) => ({ id: Number(r.id), tab: r.reporter_role });

/** POST /api/admin/reports/:id/start : open -> investigating. */
exports.startReport = async (req, res) =>
  act(res, async (conn, alerts) => {
    const r = await targetReport(conn, req.params.id);
    if (r.status !== 'open') throw conflict('Only an open report can be taken for investigation.', 'STATE');
    if (!(await reports.start({ id: r.id, admin: req.user }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'report.start', target: reportTarget(r) }, conn);
    await tell(conn, [r.reporter_id], 'report.started', `An admin is now looking into your report${r.donation_label ? ` about "${r.donation_label}"` : ''}.`);
    if (r.reporter_id) alerts.push({ userIds: [r.reporter_id], ...push.messages.reportStarted(reportAlertInfo(r)) });
    return { message: 'Investigation started. The person who reported it has been told.' };
  });

/** POST /api/admin/reports/:id/note { note } */
exports.noteReport = async (req, res) =>
  act(res, async (conn) => {
    const r = await targetReport(conn, req.params.id);
    if (r.status === 'resolved') throw conflict('This report is resolved. Notes can no longer be added.', 'STATE');
    const note = V.writtenText(req.body, 'note', 3, 400, 'a note');
    await reports.addNote({ id: r.id, admin: req.user, note }, conn);
    await audit.logAdmin({ admin: req.user, action: 'report.note', target: reportTarget(r), reason: note }, conn);
    return { message: 'Note added.' };
  });

/** POST /api/admin/reports/:id/resolve { confirmed, outcome, reason } */
exports.resolveReport = async (req, res) =>
  act(res, async (conn, alerts) => {
    V.confirmed(req.body);
    const r = await targetReport(conn, req.params.id);
    if (r.status === 'resolved') throw conflict('This report is already resolved.', 'STATE');
    const outcome = V.oneOf(req.body && req.body.outcome, OUTCOMES);
    if (!outcome) throw badRequest('Choose the outcome.');
    const resolution = V.writtenText(req.body, 'reason', 5, 400, 'what you found and did');
    if (!(await reports.resolve({ id: r.id, admin: req.user, outcome, resolution }, conn))) throw stale();
    await audit.logAdmin({ admin: req.user, action: 'report.resolve', target: reportTarget(r), reason: resolution, detail: { outcome } }, conn);
    await tell(conn, [r.reporter_id], 'report.resolved', `Your report${r.donation_label ? ` about "${r.donation_label}"` : ''} was resolved (${OUTCOMES[outcome].toLowerCase()}). ${resolution}`);
    if (r.reporter_id) alerts.push({ userIds: [r.reporter_id], ...push.messages.reportResolved(reportAlertInfo(r)) });
    return { message: 'Report resolved. The person who reported it has been told.' };
  });

/* ------------------------------------------------------------------ demo data */

/** POST /api/admin/system/reset-demo { confirmed, reason? } : development demos only. See models/demo.js. */
exports.resetDemo = async (req, res) => {
  if (!config.demoReset) {
    await audit.logSafe({ user: req.user, action: 'access.blocked', details: `Blocked: demo reset is switched off (${req.user.name})` });
    throw forbidden('Demo reset is switched off on this server. It can only be switched on with DEMO_RESET=true on a development database, never in production.', 'DEMO_RESET_DISABLED');
  }
  V.confirmed(req.body);
  const note = V.writtenText(req.body, 'reason', 0, 300, 'a note');
  return act(res, async (conn) => {
    const counts = await demo.reset(conn);
    await audit.logAdmin({ admin: req.user, action: 'system.reset', target: { type: 'system', id: 'demo', label: 'Demo data' }, reason: note, detail: counts }, conn);
    return { message: 'Demo data restored.', counts };
  });
};

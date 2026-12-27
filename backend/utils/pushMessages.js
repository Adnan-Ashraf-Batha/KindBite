'use strict';
/**
 * The text of every phone alert, in ONE place so it is easy to review.
 *
 * PRIVACY RULE: alerts appear on lock screens, so they never contain phone numbers,
 * handover codes or street addresses. They only say WHAT happened. The details are inside the app.
 *
 * Each function returns { title, body, tab, kind, tag, urgency, ttl }:
 *   tab     - which KindBite page opens when the alert is tapped
 *   tag     - a new alert about the same donation replaces the older one instead of piling up
 *   urgency - "high" wakes a sleeping phone sooner (used for time-sensitive pickups)
 *   ttl     - seconds the push service may keep the alert if the phone is switched off
 */
const HOUR = 3600;

module.exports = {
  /** An NGO requested a donor's food -> tells the DONOR. */
  requestedForDonor: (d) => ({
    title: 'Your food was requested',
    body: `${d.ngoName} requested your ${d.food}. A volunteer will be asked to collect it.`,
    tab: 'donor',
    kind: 'request.created',
    tag: `kb-d${d.id}`,
    urgency: 'high',
    ttl: 12 * HOUR,
  }),

  /** The same event -> tells VOLUNTEERS that a pickup is waiting. */
  pickupNeeded: (d) => ({
    title: 'New pickup needed',
    body: `${d.food} (${d.portions} portions) for ${d.ngoName}. Open KindBite to accept it.`,
    tab: 'volunteer',
    kind: 'pickup.open',
    tag: `kb-open-d${d.id}`,
    urgency: 'high',
    ttl: 2 * HOUR,
  }),

  /** A volunteer accepted the pickup -> tells the DONOR. */
  acceptedForDonor: (d) => ({
    title: 'A volunteer is on the way',
    body: `${d.volunteerName} will collect your ${d.food} for ${d.ngoName}.`,
    tab: 'donor',
    kind: 'pickup.accepted',
    tag: `kb-d${d.id}`,
    urgency: 'high',
    ttl: 12 * HOUR,
  }),

  /** A volunteer accepted the pickup -> tells the NGO. */
  acceptedForNgo: (d) => ({
    title: 'A volunteer accepted your request',
    body: `${d.volunteerName} will deliver ${d.food} from ${d.donorName}. Keep your handover code ready.`,
    tab: 'ngo',
    kind: 'pickup.accepted',
    tag: `kb-d${d.id}`,
    urgency: 'high',
    ttl: 12 * HOUR,
  }),

  /** The delivery was completed -> tells the DONOR. */
  deliveredForDonor: (d) => ({
    title: 'Delivery complete',
    body: `${d.portions} portions of ${d.food} reached ${d.ngoName}. Thank you for sharing!`,
    tab: 'donor',
    kind: 'delivery.completed',
    tag: `kb-d${d.id}`,
    urgency: 'normal',
    ttl: 24 * HOUR,
  }),

  /** The delivery was completed -> tells the NGO. */
  deliveredForNgo: (d) => ({
    title: 'Food delivered',
    body: `${d.portions} portions of ${d.food} from ${d.donorName} were delivered to you.`,
    tab: 'ngo',
    kind: 'delivery.completed',
    tag: `kb-d${d.id}`,
    urgency: 'normal',
    ttl: 24 * HOUR,
  }),

  /** A new NGO registered -> tells ADMINS it needs verification. */
  ngoNeedsVerification: (n) => ({
    title: 'NGO waiting for verification',
    body: `${n.name} has registered and needs to be verified before it can request food.`,
    tab: 'admin',
    kind: 'ngo.pending',
    tag: `kb-ngo${n.id}`,
    urgency: 'normal',
    ttl: 24 * HOUR,
  }),

  /** An admin verified the NGO -> tells that NGO. */
  ngoVerified: (n) => ({
    title: 'Your organisation is verified',
    body: 'You can now request food on KindBite.',
    tab: 'ngo',
    kind: 'ngo.verified',
    tag: `kb-ngo${n.id}`,
    urgency: 'normal',
    ttl: 24 * HOUR,
  }),

  /* ---------------------------------------------------------------- admin decisions
     The written reason an admin gives is NOT in the alert (a lock screen is public). It is in the app. */

  ngoRejected: (n) => ({
    title: 'Application not approved',
    body: 'Your organisation was not approved. Open KindBite to read why.',
    tab: 'ngo', kind: 'ngo.rejected', tag: `kb-ngo${n.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),
  ngoSuspended: (n) => ({
    title: 'Your organisation was suspended',
    body: 'You cannot request food until an admin reactivates it. Open KindBite for details.',
    tab: 'ngo', kind: 'ngo.suspended', tag: `kb-ngo${n.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),
  ngoReactivated: (n) => ({
    title: 'Your organisation is active again',
    body: 'You can request food on KindBite again.',
    tab: 'ngo', kind: 'ngo.reactivated', tag: `kb-ngo${n.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),
  accountDeactivated: (u) => ({
    title: 'Your account was deactivated',
    body: 'An admin switched off your KindBite account. Contact support if you think this is a mistake.',
    tab: null, kind: 'account.deactivated', tag: `kb-acct${u.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),
  accountReactivated: (u) => ({
    title: 'Your account is active again',
    body: 'You can sign in to KindBite again.',
    tab: null, kind: 'account.reactivated', tag: `kb-acct${u.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),

  /** An admin removed a listing -> the donor, the NGO that asked for it, and the volunteer on it. */
  listingRemovedForDonor: (d) => ({
    title: 'Your listing was removed',
    body: `An admin removed your ${d.food} listing. Open KindBite to read why.`,
    tab: 'donor', kind: 'listing.removed', tag: `kb-d${d.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),
  listingRemovedForNgo: (d) => ({
    title: 'A delivery was stopped',
    body: `An admin removed ${d.food}, which you requested, so the delivery is cancelled.`,
    tab: 'ngo', kind: 'listing.removed', tag: `kb-d${d.id}`, urgency: 'high', ttl: 12 * HOUR,
  }),
  listingRemovedForVolunteer: (d) => ({
    title: 'A delivery was cancelled',
    body: `An admin removed the listing for ${d.food}, so you do not need to collect it.`,
    tab: 'volunteer', kind: 'listing.removed', tag: `kb-d${d.id}`, urgency: 'high', ttl: 12 * HOUR,
  }),
  listingRestoredForDonor: (d) => ({
    title: 'Your listing is back',
    body: `An admin restored your ${d.food} listing.`,
    tab: 'donor', kind: 'listing.restored', tag: `kb-d${d.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),
  listingRestoredForNgo: (d) => ({
    title: 'Your delivery is active again',
    body: `The delivery of ${d.food} that you requested is active again.`,
    tab: 'ngo', kind: 'listing.restored', tag: `kb-d${d.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),
  listingRestoredForVolunteer: (d) => ({
    title: 'Your delivery is active again',
    body: `The delivery of ${d.food} is active again.`,
    tab: 'volunteer', kind: 'listing.restored', tag: `kb-d${d.id}`, urgency: 'high', ttl: 12 * HOUR,
  }),

  /** An admin took a volunteer off a delivery -> the volunteer, the NGO, the donor. */
  volunteerUnassigned: (d) => ({
    title: 'You were removed from a delivery',
    body: `An admin unassigned you from ${d.food}. Open KindBite to read why.`,
    tab: 'volunteer', kind: 'delivery.reassigned', tag: `kb-d${d.id}`, urgency: 'high', ttl: 12 * HOUR,
  }),
  reassignedForNgo: (d) => ({
    title: 'The volunteer was changed',
    body: `An admin changed the volunteer for ${d.food}. You have a new handover code.`,
    tab: 'ngo', kind: 'delivery.reassigned', tag: `kb-d${d.id}`, urgency: 'high', ttl: 12 * HOUR,
  }),
  reassignedForDonor: (d) => ({
    title: 'The volunteer was changed',
    body: `A new volunteer is being found for your ${d.food}.`,
    tab: 'donor', kind: 'delivery.reassigned', tag: `kb-d${d.id}`, urgency: 'normal', ttl: 12 * HOUR,
  }),

  /** An admin cancelled a delivery -> the NGO, the volunteer (if any) and the donor. */
  cancelledForNgo: (d) => ({
    title: 'A delivery was cancelled',
    body: `An admin cancelled the delivery of ${d.food}. Open KindBite to read why.`,
    tab: 'ngo', kind: 'delivery.cancelled', tag: `kb-d${d.id}`, urgency: 'high', ttl: 12 * HOUR,
  }),
  cancelledForVolunteer: (d) => ({
    title: 'A delivery was cancelled',
    body: `An admin cancelled the delivery of ${d.food}, so you do not need to collect it.`,
    tab: 'volunteer', kind: 'delivery.cancelled', tag: `kb-d${d.id}`, urgency: 'high', ttl: 12 * HOUR,
  }),
  cancelledForDonor: (d) => ({
    title: 'The request was cancelled',
    body: `An admin cancelled the request for ${d.food}. Your listing is available again.`,
    tab: 'donor', kind: 'delivery.cancelled', tag: `kb-d${d.id}`, urgency: 'normal', ttl: 12 * HOUR,
  }),

  /** "Report a problem" -> the admins, then the person who reported. */
  reportForAdmin: (r) => ({
    title: 'New report',
    body: `${r.reporterName} (${r.reporterRole}) sent a report: ${r.kindLabel}.`,
    tab: 'admin', kind: 'report.new', tag: `kb-rep${r.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),
  reportStarted: (r) => ({
    title: 'An admin is looking into your report',
    body: 'You will be told when it has been resolved.',
    tab: r.tab, kind: 'report.started', tag: `kb-rep${r.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),
  reportResolved: (r) => ({
    title: 'Your report was resolved',
    body: 'An admin looked into your report. Open KindBite to read the outcome.',
    tab: r.tab, kind: 'report.resolved', tag: `kb-rep${r.id}`, urgency: 'normal', ttl: 24 * HOUR,
  }),

  /** The "Send a test alert" button. */
  test: () => ({
    title: 'KindBite alerts are working',
    body: 'This is a test. You will get alerts like this about your pickups and deliveries.',
    tab: null,
    kind: 'test',
    tag: 'kb-test',
    urgency: 'high',
    ttl: 60,
  }),
};

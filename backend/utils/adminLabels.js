'use strict';
/**
 * The words and fixed lists the admin dashboard uses. They are the same lists as in the admin screens
 * (frontend/admin.js), kept here so the server can check them and write the audit log in plain English.
 */
const H = 3600 * 1000;

/** What an admin can remove a listing for. */
const CATS = { unsafe: 'Unsafe food', duplicate: 'Duplicate listing', inappropriate: 'Inappropriate listing', other: 'Other' };

/** What a person can report. */
const KINDS = {
  unsafe: 'Unsafe or spoiled food',
  noshow: 'No-show or very late',
  conduct: 'Rude or unsafe behaviour',
  wrong: 'Wrong or misleading details',
  duplicate: 'Duplicate listing',
  other: 'Something else',
};

/** How an admin closes a report. */
const OUTCOMES = { action: 'Action taken', none: 'No action needed', invalid: 'Report not valid' };

/** A delivery that waits longer than this (in milliseconds) is flagged "needs attention". */
const STALE = { requested: 2 * H, assigned: 3 * H };

/** Audit-log action codes and their wording. */
const LABEL = {
  'ngo.verify': 'Verified NGO',
  'ngo.reject': 'Rejected NGO application',
  'ngo.suspend': 'Suspended NGO',
  'ngo.reactivate': 'Reactivated NGO',
  'user.deactivate': 'Deactivated account',
  'user.reactivate': 'Reactivated account',
  'donation.remove': 'Removed listing',
  'donation.restore': 'Restored listing',
  'donation.note': 'Added donation note',
  'delivery.reassign': 'Unassigned volunteer',
  'delivery.cancel': 'Cancelled delivery',
  'report.start': 'Started investigation',
  'report.note': 'Added report note',
  'report.resolve': 'Resolved report',
  'system.reset': 'Reset demo data',
};
const GROUPS = ['ngo', 'user', 'donation', 'delivery', 'report', 'system'];

/** The role names the admin can switch off ("manage"). Admins cannot be deactivated from the dashboard. */
const MANAGED_ROLES = ['donor', 'ngo', 'volunteer'];

module.exports = { CATS, KINDS, OUTCOMES, STALE, LABEL, GROUPS, MANAGED_ROLES };

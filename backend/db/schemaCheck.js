'use strict';
/**
 * Checks that the tables in YOUR database have the columns KindBite needs.
 * This protects you if the provisioned database already contained tables with the same
 * names from another project: nothing is changed, you just get a clear explanation.
 */
const db = require('../config/database');

const EXPECTED = {
  users: ['id', 'username', 'name', 'role', 'status', 'password_hash', 'phone', 'address_line', 'area', 'city', 'pin_code', 'verified_by', 'verified_at', 'last_login_at', 'created_at', 'updated_at',
    'verification_note', 'rejected_by', 'rejected_at', 'rejection_reason', 'suspended_by', 'suspended_at', 'suspension_reason', 'deactivated_by', 'deactivated_at', 'deactivation_reason', 'is_demo'],
  donations: ['id', 'donor_id', 'ngo_id', 'volunteer_id', 'food', 'portions', 'pickup_location', 'available_from', 'available_until', 'food_safety_confirmed', 'status', 'handover_code', 'code_failed_attempts', 'code_locked_until', 'requested_at', 'assigned_at', 'delivered_at', 'withdrawn_at', 'created_at', 'updated_at',
    'removed_at', 'removed_by', 'removal_category', 'removal_reason', 'available_date'],
  notifications: ['id', 'user_id', 'donation_id', 'kind', 'message', 'is_read', 'read_at', 'created_at'],
  audit_log: ['id', 'user_id', 'actor_name', 'action', 'details', 'created_at', 'scope', 'target_type', 'target_id', 'target_label', 'reason', 'detail'],
  sessions: ['id', 'user_id', 'created_at', 'last_activity_at', 'expires_at'],
  push_subscriptions: ['id', 'user_id', 'endpoint_hash', 'endpoint_host', 'sub_enc', 'failure_count', 'last_failure_at', 'last_success_at', 'created_at', 'updated_at'],
  donation_notes: ['id', 'donation_id', 'admin_id', 'admin_name', 'note', 'created_at'],
  delivery_events: ['id', 'donation_id', 'act', 'admin_id', 'admin_name', 'reason', 'ngo_name', 'volunteer_id', 'volunteer_name', 'created_at'],
  reports: ['id', 'reporter_id', 'reporter_name', 'reporter_role', 'kind', 'body', 'donation_id', 'donation_label', 'about_user_id', 'about_name', 'about_role', 'status', 'investigating_by', 'investigating_by_name', 'investigating_at', 'resolved_by', 'resolved_by_name', 'resolved_at', 'outcome', 'resolution', 'created_at', 'updated_at'],
  report_notes: ['id', 'report_id', 'admin_id', 'admin_name', 'note', 'created_at'],
  schema_migrations: ['version', 'checksum', 'applied_at'],
};

/** Returns a list of plain-English problems (an empty list means everything is fine). */
async function verify() {
  const rows = await db.query(
    'SELECT table_name AS table_name, column_name AS column_name FROM information_schema.columns WHERE table_schema = DATABASE()'
  );
  const have = {};
  rows.forEach((r) => {
    const t = String(r.table_name).toLowerCase();
    (have[t] = have[t] || new Set()).add(String(r.column_name).toLowerCase());
  });
  const problems = [];
  // A database that KindBite itself created (it has our migration records) only needs the newer migrations applied.
  const ours = Boolean(
    have.schema_migrations &&
      (await db.query("SELECT 1 AS x FROM schema_migrations WHERE version = '001_initial_schema.sql' LIMIT 1")).length
  );
  for (const [table, cols] of Object.entries(EXPECTED)) {
    if (!have[table]) {
      problems.push(`Table "${table}" is missing. Run: npm run db:migrate`);
      continue;
    }
    const missing = cols.filter((c) => !have[table].has(c));
    if (missing.length) {
      problems.push(
        `Table "${table}" exists but is missing column(s): ${missing.join(', ')}. ` +
          (ours
            ? 'This KindBite database is from an older version. Run: npm run db:migrate (it only adds things; your data is kept).'
            : 'It was probably created by something else. Use an empty database for KindBite, or rename the old table.')
      );
    }
  }
  return problems;
}

module.exports = { verify, EXPECTED };

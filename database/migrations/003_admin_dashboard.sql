-- ============================================================================
-- KindBite migration 003: admin dashboard, reports and account controls
--
-- ADDITIVE ONLY. No existing row is changed or deleted and nothing is dropped.
--   * 4 new tables:   donation_notes, delivery_events, reports, report_notes
--   * new columns on: users, donations, audit_log (all NULL-able or with a default)
--   * donations.available_date: the pickup day a donor chooses (NULL for listings made before this existed)
--   * two lossless "wider" changes to existing columns:
--       - users.status may now also hold 'rejected' and 'suspended' (NGO decisions by an admin)
--       - notifications.message grows from 300 to 1000 characters, so an admin's written reason fits
-- SAFE TO RE-RUN: each ALTER first checks information_schema and is skipped if it was already done,
-- and every CREATE TABLE uses IF NOT EXISTS.
-- ============================================================================

-- ---- users: NGO decisions, account deactivation, demo marker -------------------------------------------
-- verification_note  : the optional note an admin typed when verifying an NGO (verified_by/verified_at already exist)
-- rejected_*         : who rejected an NGO application, when, and why (the NGO is shown the reason)
-- suspended_*        : who suspended a verified NGO, when, and why
-- deactivated_*      : an admin switched this account off (it cannot sign in; nothing is deleted)
-- is_demo            : 1 only for the accounts created by `npm run seed:dev`. "Reset demo data" can only touch these.
ALTER TABLE users MODIFY COLUMN status ENUM('active','pending','verified','rejected','suspended') NOT NULL DEFAULT 'active';

SET @kb_sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'deactivated_at') = 0,
  'ALTER TABLE users
     ADD COLUMN verification_note   VARCHAR(300)     NULL AFTER verified_at,
     ADD COLUMN rejected_by         BIGINT UNSIGNED  NULL,
     ADD COLUMN rejected_at         DATETIME         NULL,
     ADD COLUMN rejection_reason    VARCHAR(300)     NULL,
     ADD COLUMN suspended_by        BIGINT UNSIGNED  NULL,
     ADD COLUMN suspended_at        DATETIME         NULL,
     ADD COLUMN suspension_reason   VARCHAR(300)     NULL,
     ADD COLUMN deactivated_by      BIGINT UNSIGNED  NULL,
     ADD COLUMN deactivated_at      DATETIME         NULL,
     ADD COLUMN deactivation_reason VARCHAR(300)     NULL,
     ADD COLUMN is_demo             TINYINT(1)       NOT NULL DEFAULT 0,
     ADD CONSTRAINT fk_users_rejected_by    FOREIGN KEY (rejected_by)    REFERENCES users (id) ON DELETE SET NULL,
     ADD CONSTRAINT fk_users_suspended_by   FOREIGN KEY (suspended_by)   REFERENCES users (id) ON DELETE SET NULL,
     ADD CONSTRAINT fk_users_deactivated_by FOREIGN KEY (deactivated_by) REFERENCES users (id) ON DELETE SET NULL',
  'SELECT 1');
PREPARE kb_stmt FROM @kb_sql;
EXECUTE kb_stmt;
DEALLOCATE PREPARE kb_stmt;

-- ---- donations: "removed by an admin" (the row and its history are kept) ---------------------------------
-- This is separate from withdrawn_at, which is the donor withdrawing their own listing.
SET @kb_sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'donations' AND column_name = 'removed_at') = 0,
  'ALTER TABLE donations
     ADD COLUMN removed_at       DATETIME        NULL AFTER withdrawn_at,
     ADD COLUMN removed_by       BIGINT UNSIGNED NULL AFTER removed_at,
     ADD COLUMN removal_category VARCHAR(20)     NULL AFTER removed_by,
     ADD COLUMN removal_reason   VARCHAR(300)    NULL AFTER removal_category,
     ADD KEY idx_donations_removed (removed_at),
     ADD CONSTRAINT fk_donations_removed_by FOREIGN KEY (removed_by) REFERENCES users (id) ON DELETE SET NULL',
  'SELECT 1');
PREPARE kb_stmt FROM @kb_sql;
EXECUTE kb_stmt;
DEALLOCATE PREPARE kb_stmt;

-- ---- donations: the pickup day -----------------------------------------------------------------------------
SET @kb_sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'donations' AND column_name = 'available_date') = 0,
  'ALTER TABLE donations ADD COLUMN available_date DATE NULL AFTER pickup_location',
  'SELECT 1');
PREPARE kb_stmt FROM @kb_sql;
EXECUTE kb_stmt;
DEALLOCATE PREPARE kb_stmt;

-- ---- audit_log: structured admin entries --------------------------------------------------------------
-- scope 'system' = the existing activity lines (sign-ins, blocked attempts, deliveries ...); every old row stays 'system'.
-- scope 'admin'  = an administrator's action, with what it was done to, the reason given and a few details (JSON text).
SET @kb_sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'audit_log' AND column_name = 'scope') = 0,
  'ALTER TABLE audit_log
     ADD COLUMN scope        VARCHAR(10)  NOT NULL DEFAULT ''system'',
     ADD COLUMN target_type  VARCHAR(20)  NULL,
     ADD COLUMN target_id    VARCHAR(40)  NULL,
     ADD COLUMN target_label VARCHAR(200) NULL,
     ADD COLUMN reason       VARCHAR(500) NULL,
     ADD COLUMN detail       TEXT         NULL,
     ADD KEY idx_audit_scope (scope, id)',
  'SELECT 1');
PREPARE kb_stmt FROM @kb_sql;
EXECUTE kb_stmt;
DEALLOCATE PREPARE kb_stmt;

-- ---- notifications: room for an admin's reason --------------------------------------------------------
ALTER TABLE notifications MODIFY COLUMN message VARCHAR(1000) NOT NULL;

-- ---- admin notes on a donation (internal; only admins can read them) -----------------------------------
CREATE TABLE IF NOT EXISTS donation_notes (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  donation_id  BIGINT UNSIGNED NOT NULL,
  admin_id     BIGINT UNSIGNED NULL,
  admin_name   VARCHAR(40)     NOT NULL,
  note         VARCHAR(400)    NOT NULL,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_donation_notes_donation (donation_id, id),
  CONSTRAINT fk_donation_notes_donation FOREIGN KEY (donation_id) REFERENCES donations (id) ON DELETE CASCADE,
  CONSTRAINT fk_donation_notes_admin FOREIGN KEY (admin_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---- delivery history: an admin unassigned a volunteer ('reassign') or cancelled the delivery ('cancel') ---
-- A volunteer who was removed by 'reassign' cannot accept that same delivery again (checked on the server).
CREATE TABLE IF NOT EXISTS delivery_events (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  donation_id     BIGINT UNSIGNED NOT NULL,
  act             VARCHAR(10)     NOT NULL,
  admin_id        BIGINT UNSIGNED NULL,
  admin_name      VARCHAR(40)     NOT NULL,
  reason          VARCHAR(300)    NOT NULL,
  ngo_name        VARCHAR(40)     NULL,
  volunteer_id    BIGINT UNSIGNED NULL,
  volunteer_name  VARCHAR(40)     NULL,
  created_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_delivery_events_donation (donation_id, id),
  KEY idx_delivery_events_volunteer (volunteer_id, donation_id),
  CONSTRAINT fk_delivery_events_donation FOREIGN KEY (donation_id) REFERENCES donations (id) ON DELETE CASCADE,
  CONSTRAINT fk_delivery_events_admin FOREIGN KEY (admin_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_delivery_events_volunteer FOREIGN KEY (volunteer_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---- "Report a problem": complaints from donors, NGOs and volunteers, reviewed by admins -----------------
-- Names are copied into the row so a report still reads correctly later.
CREATE TABLE IF NOT EXISTS reports (
  id                     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  reporter_id            BIGINT UNSIGNED NULL,
  reporter_name          VARCHAR(40)     NOT NULL,
  reporter_role          ENUM('donor','ngo','volunteer') NOT NULL,
  kind                   ENUM('unsafe','noshow','conduct','wrong','duplicate','other') NOT NULL,
  body                   VARCHAR(500)    NOT NULL,
  donation_id            BIGINT UNSIGNED NULL,
  donation_label         VARCHAR(120)    NULL,
  about_user_id          BIGINT UNSIGNED NULL,
  about_name             VARCHAR(40)     NULL,
  about_role             ENUM('donor','ngo','volunteer') NULL,
  status                 ENUM('open','investigating','resolved') NOT NULL DEFAULT 'open',
  investigating_by       BIGINT UNSIGNED NULL,
  investigating_by_name  VARCHAR(40)     NULL,
  investigating_at       DATETIME        NULL,
  resolved_by            BIGINT UNSIGNED NULL,
  resolved_by_name       VARCHAR(40)     NULL,
  resolved_at            DATETIME        NULL,
  outcome                ENUM('action','none','invalid') NULL,
  resolution             VARCHAR(400)    NULL,
  created_at             DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_reports_status (status, id),
  KEY idx_reports_reporter (reporter_id, status),
  KEY idx_reports_donation (donation_id),
  CONSTRAINT fk_reports_reporter FOREIGN KEY (reporter_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_reports_donation FOREIGN KEY (donation_id) REFERENCES donations (id) ON DELETE SET NULL,
  CONSTRAINT fk_reports_about FOREIGN KEY (about_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_reports_investigating_by FOREIGN KEY (investigating_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_reports_resolved_by FOREIGN KEY (resolved_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS report_notes (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id   BIGINT UNSIGNED NOT NULL,
  admin_id    BIGINT UNSIGNED NULL,
  admin_name  VARCHAR(40)     NOT NULL,
  note        VARCHAR(400)    NOT NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_report_notes_report (report_id, id),
  CONSTRAINT fk_report_notes_report FOREIGN KEY (report_id) REFERENCES reports (id) ON DELETE CASCADE,
  CONSTRAINT fk_report_notes_admin FOREIGN KEY (admin_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

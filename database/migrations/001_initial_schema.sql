-- ============================================================================
-- KindBite migration 001: core tables
-- MySQL 8 - InnoDB - utf8mb4
--
-- SAFE TO RE-RUN: every statement uses CREATE TABLE IF NOT EXISTS.
-- This file never drops, truncates or deletes anything.
-- ============================================================================

-- People who use the platform: donors, NGOs, volunteers and admins.
CREATE TABLE IF NOT EXISTS users (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username        VARCHAR(20)     NOT NULL,
  name            VARCHAR(40)     NOT NULL,
  role            ENUM('donor','ngo','volunteer','admin') NOT NULL,
  status          ENUM('active','pending','verified') NOT NULL DEFAULT 'active',
  password_hash   VARCHAR(100)    NOT NULL,
  phone           VARCHAR(16)     NULL,
  address_line    VARCHAR(100)    NULL,
  area            VARCHAR(50)     NULL,
  city            VARCHAR(40)     NULL,
  pin_code        CHAR(6)         NULL,
  verified_by     BIGINT UNSIGNED NULL,
  verified_at     DATETIME        NULL,
  last_login_at   DATETIME        NULL,
  created_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_name (name),
  KEY idx_users_role_status (role, status),
  CONSTRAINT fk_users_verified_by FOREIGN KEY (verified_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Food donations. "withdrawn_at" is a soft delete: the row is kept for the audit trail.
CREATE TABLE IF NOT EXISTS donations (
  id                     BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  donor_id               BIGINT UNSIGNED  NOT NULL,
  ngo_id                 BIGINT UNSIGNED  NULL,
  volunteer_id           BIGINT UNSIGNED  NULL,
  food                   VARCHAR(60)      NOT NULL,
  portions               INT UNSIGNED     NOT NULL,
  pickup_location        VARCHAR(80)      NOT NULL,
  available_from         TIME             NOT NULL,
  available_until        TIME             NOT NULL,
  food_safety_confirmed  TINYINT(1)       NOT NULL DEFAULT 0,
  status                 ENUM('available','requested','assigned','delivered') NOT NULL DEFAULT 'available',
  handover_code          CHAR(4)          NULL,
  code_failed_attempts   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  code_locked_until      DATETIME         NULL,
  requested_at           DATETIME         NULL,
  assigned_at            DATETIME         NULL,
  delivered_at           DATETIME         NULL,
  withdrawn_at           DATETIME         NULL,
  created_at             DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_donations_status (status, withdrawn_at, created_at),
  KEY idx_donations_donor (donor_id, created_at),
  KEY idx_donations_ngo (ngo_id),
  KEY idx_donations_volunteer (volunteer_id),
  CONSTRAINT fk_donations_donor FOREIGN KEY (donor_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_donations_ngo FOREIGN KEY (ngo_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_donations_volunteer FOREIGN KEY (volunteer_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT chk_donations_portions CHECK (portions BETWEEN 1 AND 5000),
  CONSTRAINT chk_donations_window CHECK (available_from < available_until),
  CONSTRAINT chk_donations_safety CHECK (food_safety_confirmed = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- In-app notifications (the bell). One row per recipient so they follow the user to any device.
CREATE TABLE IF NOT EXISTS notifications (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      BIGINT UNSIGNED NOT NULL,
  donation_id  BIGINT UNSIGNED NULL,
  kind         VARCHAR(30)     NOT NULL,
  message      VARCHAR(300)    NOT NULL,
  is_read      TINYINT(1)      NOT NULL DEFAULT 0,
  read_at      DATETIME        NULL,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notifications_user (user_id, is_read, created_at),
  KEY idx_notifications_donation (donation_id),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_donation FOREIGN KEY (donation_id) REFERENCES donations (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Audit trail shown to admins. actor_name is a copy so the log stays readable if a user is ever removed.
CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NULL,
  actor_name  VARCHAR(40)     NOT NULL,
  action      VARCHAR(40)     NOT NULL,
  details     VARCHAR(500)    NOT NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_created (created_at),
  KEY idx_audit_user (user_id),
  KEY idx_audit_action (action),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Login sessions. The browser cookie holds a random token; only its SHA-256 hash is stored here.
CREATE TABLE IF NOT EXISTS sessions (
  id                CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id           BIGINT UNSIGNED NOT NULL,
  created_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_activity_at  DATETIME        NOT NULL,
  expires_at        DATETIME        NOT NULL,
  PRIMARY KEY (id),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Remembers which migration files have already been applied.
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     VARCHAR(100) NOT NULL,
  checksum    CHAR(64)     NOT NULL,
  applied_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

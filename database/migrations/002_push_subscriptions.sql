-- ============================================================================
-- KindBite migration 002: Web Push subscriptions
--
-- Adds ONE new table. Nothing existing is touched, dropped or deleted.
-- SAFE TO RE-RUN (CREATE TABLE IF NOT EXISTS).
--
-- A "push subscription" is the private address your phone's browser gives us so
-- the server can send alerts while KindBite is closed. The address (endpoint) and
-- its two keys are stored ENCRYPTED in sub_enc (AES-256-GCM, done by the app), so a
-- copy of this table alone reveals nothing. endpoint_hash is a SHA-256 of the
-- endpoint, used to find/replace a device without decrypting anything.
-- ============================================================================
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id               BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  user_id          BIGINT UNSIGNED  NOT NULL,
  endpoint_hash    CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  endpoint_host    VARCHAR(100)     NOT NULL,
  sub_enc          TEXT             NOT NULL,
  failure_count    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_failure_at  DATETIME         NULL,
  last_success_at  DATETIME         NULL,
  created_at       DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_push_endpoint_hash (endpoint_hash),
  KEY idx_push_user (user_id),
  CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

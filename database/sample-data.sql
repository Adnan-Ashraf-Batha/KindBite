-- ============================================================================
-- KindBite SAMPLE DATA - FOR LOCAL DEVELOPMENT AND TESTING ONLY
--
-- !!  NEVER load this on your live (production) database.  !!
-- It creates well-known demo accounts. Their password is public: Demo@2026
--     admin (admin)   bakery (donor)   hope (NGO, verified)   dan (volunteer)
--     meridian, sunrise (more donors)
--
-- Load it with:  npm run seed:dev   (that command refuses to run when NODE_ENV=production)
-- Safe to run twice: it adds a record only if it does not exist yet. Nothing is deleted.
-- Needs the current database structure: run `npm run db:migrate` first.
-- ============================================================================

-- ---------- people ----------
INSERT INTO users (username, name, role, status, password_hash, phone, address_line, area, city, pin_code, created_at, updated_at)
SELECT 'admin', 'Platform Admin', 'admin', 'active', '$2b$12$y8XA783Lj.UD8ps7hhN1a.tJzmHrp8z6CAuI5swBSOgsUk9REgfg.', NULL, NULL, NULL, NULL, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'admin' OR name = 'Platform Admin');
INSERT INTO users (username, name, role, status, password_hash, phone, address_line, area, city, pin_code, created_at, updated_at)
SELECT 'bakery', 'Green Fork Bakery', 'donor', 'active', '$2b$12$y8XA783Lj.UD8ps7hhN1a.tJzmHrp8z6CAuI5swBSOgsUk9REgfg.', '+15550100188', NULL, NULL, NULL, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'bakery' OR name = 'Green Fork Bakery');
INSERT INTO users (username, name, role, status, password_hash, phone, address_line, area, city, pin_code, created_at, updated_at)
SELECT 'meridian', 'Grand Meridian Hotel', 'donor', 'active', '$2b$12$y8XA783Lj.UD8ps7hhN1a.tJzmHrp8z6CAuI5swBSOgsUk9REgfg.', '+15550100277', NULL, NULL, NULL, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'meridian' OR name = 'Grand Meridian Hotel');
INSERT INTO users (username, name, role, status, password_hash, phone, address_line, area, city, pin_code, created_at, updated_at)
SELECT 'sunrise', 'Sunrise Caterers', 'donor', 'active', '$2b$12$y8XA783Lj.UD8ps7hhN1a.tJzmHrp8z6CAuI5swBSOgsUk9REgfg.', '+15550100366', NULL, NULL, NULL, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'sunrise' OR name = 'Sunrise Caterers');
INSERT INTO users (username, name, role, status, password_hash, phone, address_line, area, city, pin_code, created_at, updated_at)
SELECT 'hope', 'Hope Kitchen', 'ngo', 'verified', '$2b$12$y8XA783Lj.UD8ps7hhN1a.tJzmHrp8z6CAuI5swBSOgsUk9REgfg.', NULL, '18 Relief Road', 'Lakeside', 'Kozhikode', '673001', UTC_TIMESTAMP(), UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'hope' OR name = 'Hope Kitchen');
INSERT INTO users (username, name, role, status, password_hash, phone, address_line, area, city, pin_code, created_at, updated_at)
SELECT 'dan', 'Dan', 'volunteer', 'active', '$2b$12$y8XA783Lj.UD8ps7hhN1a.tJzmHrp8z6CAuI5swBSOgsUk9REgfg.', '+15550100455', NULL, NULL, NULL, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'dan' OR name = 'Dan');

-- ---------- donations (one available, one requested, one delivered) ----------
INSERT INTO donations (donor_id, ngo_id, volunteer_id, food, portions, pickup_location, available_from, available_until,
                       food_safety_confirmed, status, handover_code, requested_at, assigned_at, delivered_at, created_at, updated_at)
SELECT (SELECT id FROM users WHERE username = 'bakery'), NULL, NULL, 'Assorted bread and pastries', 40, '12 Market Street', '18:00:00', '20:00:00',
       1, 'available', NULL, NULL, NULL, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM donations WHERE food = 'Assorted bread and pastries' AND donor_id = (SELECT id FROM users WHERE username = 'bakery'));

INSERT INTO donations (donor_id, ngo_id, volunteer_id, food, portions, pickup_location, available_from, available_until,
                       food_safety_confirmed, status, handover_code, requested_at, assigned_at, delivered_at, created_at, updated_at)
SELECT (SELECT id FROM users WHERE username = 'meridian'), (SELECT id FROM users WHERE username = 'hope'), NULL, 'Vegetable biryani from the banquet', 120, 'Grand Meridian, service gate', '22:00:00', '23:30:00',
       1, 'requested', '4821', UTC_TIMESTAMP(), NULL, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM donations WHERE food = 'Vegetable biryani from the banquet' AND donor_id = (SELECT id FROM users WHERE username = 'meridian'));

INSERT INTO donations (donor_id, ngo_id, volunteer_id, food, portions, pickup_location, available_from, available_until,
                       food_safety_confirmed, status, handover_code, requested_at, assigned_at, delivered_at, created_at, updated_at)
SELECT (SELECT id FROM users WHERE username = 'sunrise'), (SELECT id FROM users WHERE username = 'hope'), (SELECT id FROM users WHERE username = 'dan'), 'Packed lunch boxes', 60, '45 Lake Road', '14:00:00', '16:00:00',
       1, 'delivered', NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM donations WHERE food = 'Packed lunch boxes' AND donor_id = (SELECT id FROM users WHERE username = 'sunrise'));

-- ---------- a couple of notifications so the bell is not empty ----------
INSERT INTO notifications (user_id, donation_id, kind, message, is_read, created_at)
SELECT (SELECT id FROM users WHERE username = 'hope'), (SELECT id FROM donations WHERE food = 'Assorted bread and pastries'), 'listing.created',
       'New surplus: 40 portions of Assorted bread and pastries at 12 Market Street, 18:00–20:00.', 0, UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE kind = 'listing.created' AND user_id = (SELECT id FROM users WHERE username = 'hope'));

INSERT INTO notifications (user_id, donation_id, kind, message, is_read, created_at)
SELECT (SELECT id FROM users WHERE username = 'dan'), (SELECT id FROM donations WHERE food = 'Vegetable biryani from the banquet'), 'request.created',
       'Hope Kitchen requested Vegetable biryani from the banquet. A volunteer is needed at Grand Meridian, service gate.', 0, UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE kind = 'request.created' AND user_id = (SELECT id FROM users WHERE username = 'dan'));

INSERT INTO notifications (user_id, donation_id, kind, message, is_read, created_at)
SELECT (SELECT id FROM users WHERE username = 'meridian'), (SELECT id FROM donations WHERE food = 'Vegetable biryani from the banquet'), 'request.created',
       'Hope Kitchen requested Vegetable biryani from the banquet. A volunteer is needed at Grand Meridian, service gate.', 0, UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE kind = 'request.created' AND user_id = (SELECT id FROM users WHERE username = 'meridian'));

-- ---------- mark these accounts as DEMO accounts ----------
-- "Reset demo data" (admin dashboard, off by default) only ever touches accounts with is_demo = 1. An account can only
-- be marked when its password hash IS the public demo hash (Demo@2026), so a real person's account is never marked.
UPDATE users SET is_demo = 1
 WHERE username IN ('admin', 'bakery', 'meridian', 'sunrise', 'hope', 'dan')
   AND password_hash = '$2b$12$y8XA783Lj.UD8ps7hhN1a.tJzmHrp8z6CAuI5swBSOgsUk9REgfg.'
   AND is_demo = 0;

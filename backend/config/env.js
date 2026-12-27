'use strict';
/**
 * Reads every setting from environment variables (and from a local .env file when
 * you run the project on your own computer). Nothing secret is written in the code.
 *
 * If NODE_ENV is missing, the app behaves as "production" (the safe default).
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const env = process.env;

function toInt(name, fallback, min, max) {
  const raw = env[name];
  if (raw === undefined || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) {
    const range = min !== undefined && max !== undefined ? ` between ${min} and ${max}` : '';
    throw new Error(`Environment variable ${name} must be a whole number${range}. Current value: "${raw}"`);
  }
  return n;
}

function toBool(name, fallback) {
  const raw = env[name];
  if (raw === undefined || String(raw).trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

function toList(name) {
  return String(env[name] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const nodeEnv = String(env.NODE_ENV || 'production').toLowerCase();
const isProd = nodeEnv === 'production';

/** TRUST_PROXY: how many reverse proxies are in front of the app (hosting platforms = 1). */
function parseTrustProxy() {
  const raw = env.TRUST_PROXY;
  if (raw === undefined || String(raw).trim() === '') return isProd ? 1 : false;
  const v = String(raw).trim().toLowerCase();
  if (['true', 'yes', 'on'].includes(v)) return 1;
  if (['false', 'no', 'off', '0'].includes(v)) return false;
  const n = Number(v);
  if (Number.isInteger(n) && n > 0 && n < 10) return n;
  throw new Error('TRUST_PROXY must be a number such as 1 (or false).');
}

/** Builds the MySQL connection settings from DATABASE_URL, or from separate DB_* values. */
function resolveDatabase() {
  const urlText = (env.DATABASE_URL || env.MYSQL_URL || '').trim();
  let cfg;
  if (urlText) {
    let u;
    try {
      u = new URL(urlText);
    } catch (e) {
      throw new Error('DATABASE_URL is not a valid address. It should look like: mysql://USER:PASSWORD@HOST:3306/DATABASE_NAME (special characters in the password must be percent-encoded).');
    }
    if (!/^(mysql|mysql2|mariadb):$/.test(u.protocol)) {
      throw new Error('DATABASE_URL must start with mysql:// (found "' + u.protocol + '//").');
    }
    cfg = {
      host: u.hostname.replace(/^\[|\]$/g, ''),
      port: u.port ? Number(u.port) : 3306,
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: decodeURIComponent(u.pathname.replace(/^\//, '')),
    };
    const sslParam = (u.searchParams.get('ssl') || u.searchParams.get('sslmode') || u.searchParams.get('ssl-mode') || '').toLowerCase();
    if (['1', 'true', 'required', 'require', 'verify_ca', 'verify-ca', 'verify_identity'].includes(sslParam)) cfg.useSsl = true;
  } else {
    cfg = {
      host: env.DB_HOST || env.MYSQLHOST || '',
      port: Number(env.DB_PORT || env.MYSQLPORT || 3306),
      user: env.DB_USER || env.MYSQLUSER || '',
      password: env.DB_PASSWORD || env.MYSQLPASSWORD || '',
      database: env.DB_NAME || env.MYSQLDATABASE || '',
    };
  }
  if (!cfg.host || !cfg.user || !cfg.database) {
    throw new Error(
      'No database is configured. Set DATABASE_URL (mysql://USER:PASSWORD@HOST:3306/DATABASE_NAME) ' +
        'or DB_HOST, DB_USER, DB_PASSWORD and DB_NAME. See .env.example.'
    );
  }
  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) throw new Error('The database port is not valid.');
  if (toBool('DB_SSL', false)) cfg.useSsl = true;
  cfg.ssl = cfg.useSsl ? { rejectUnauthorized: toBool('DB_SSL_REJECT_UNAUTHORIZED', true) } : undefined;
  delete cfg.useSsl;
  // MySQL 8 logs users in with "caching_sha2_password". Over a connection WITHOUT TLS the driver can only complete the very
  // first login if it may fetch the server's public key, and recent mysql2 versions refuse to do that unless told to.
  // On this same computer (localhost) nothing can sit between the app and MySQL, so it is allowed automatically there.
  // For a database on another machine use DB_SSL=true (best), or set DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true if you accept the risk.
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(String(cfg.host).toLowerCase());
  cfg.allowPublicKeyRetrieval = toBool('DB_ALLOW_PUBLIC_KEY_RETRIEVAL', loopback && !cfg.ssl);
  return cfg;
}

/** Decodes base64url text to bytes, or returns null if it is not valid. */
function b64urlBytes(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    return Buffer.from(text, 'base64url');
  } catch (e) {
    return null;
  }
}

/**
 * Web Push (VAPID) settings. If the keys are missing or wrong, push alerts are simply
 * switched off (the rest of KindBite keeps working) and the reason is logged at startup.
 */
function resolvePush() {
  const publicKey = (env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (env.VAPID_SUBJECT || '').trim();
  const push = {
    enabled: false,
    problem: null,
    publicKey,
    privateKey,
    subject,
    extraEndpointHosts: toList('PUSH_ENDPOINT_HOSTS').map((h) => h.toLowerCase()),
    allowInsecureEndpoints: !isProd && toBool('PUSH_ALLOW_INSECURE_ENDPOINTS', false),
    maxPerUser: toInt('PUSH_MAX_PER_USER', 10, 1, 50),
    sendConcurrency: toInt('PUSH_CONCURRENCY', 8, 1, 50),
    timeoutMs: toInt('PUSH_TIMEOUT_MS', 10000, 1000, 60000),
    testPerMinute: toInt('PUSH_TEST_PER_MINUTE', 5, 1, 60),
  };
  if (!publicKey && !privateKey) {
    push.problem = 'VAPID keys are not set. Run "npm run vapid:generate" and add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT.';
    return push;
  }
  const pub = b64urlBytes(publicKey);
  const priv = b64urlBytes(privateKey);
  if (!pub || pub.length !== 65 || pub[0] !== 4) {
    push.problem = 'VAPID_PUBLIC_KEY is not a valid key (it should be about 87 characters of letters, numbers, - and _).';
  } else if (!priv || priv.length !== 32) {
    push.problem = 'VAPID_PRIVATE_KEY is not a valid key (it should be about 43 characters of letters, numbers, - and _).';
  } else if (!/^(mailto:[^@\s]+@[^@\s]+\.[^@\s]+|https:\/\/[^\s]+)$/i.test(subject)) {
    push.problem = 'VAPID_SUBJECT must be a contact such as mailto:you@example.com or https://your-site.example.';
  } else {
    push.enabled = true;
  }
  return push;
}

const config = {
  nodeEnv,
  isProd,
  port: toInt('PORT', 3000, 1, 65535),
  host: env.BIND_HOST || '0.0.0.0', // always all interfaces unless you really change it (a hosting platform's own HOST variable is deliberately ignored)
  trustProxy: parseTrustProxy(),
  db: null, // filled below (kept lazy so that scripts can print friendly errors)
  dbPoolSize: toInt('DB_POOL_SIZE', 10, 1, 100),
  bcryptRounds: toInt('BCRYPT_ROUNDS', 12, 10, 15),
  session: {
    cookieName: 'kb_sid',
    idleMinutes: toInt('SESSION_IDLE_MINUTES', 10, 1, 240),
    maxHours: toInt('SESSION_MAX_HOURS', 12, 1, 168),
  },
  cookieSecure: String(env.COOKIE_SECURE || 'auto').toLowerCase(), // auto | true | false
  cookieSameSite: String(env.COOKIE_SAMESITE || 'strict').toLowerCase(), // strict | lax | none
  corsOrigins: toList('CORS_ORIGINS'),
  autoMigrate: toBool('AUTO_MIGRATE', true),
  demoMode: !isProd && toBool('DEMO_MODE', false),
  // "Reset demo data" (admin dashboard). OFF unless you switch it on yourself, and never possible in production.
  // Even when ON it can only touch demo accounts created by `npm run seed:dev` (see models/demo.js).
  demoReset: !isProd && toBool('DEMO_RESET', false),
  adminBootstrap: {
    username: (env.ADMIN_USERNAME || '').trim(),
    password: env.ADMIN_PASSWORD || '',
    name: (env.ADMIN_NAME || 'Platform Admin').trim(),
  },
  limits: {
    apiPerMinute: toInt('API_RATE_LIMIT_PER_MIN', 1500, 10, 100000),
    registerPerHour: toInt('REGISTER_RATE_LIMIT_PER_HOUR', 60, 1, 10000),
  },
  handover: {
    maxAttempts: toInt('HANDOVER_MAX_ATTEMPTS', 5, 3, 20),
    lockMinutes: toInt('HANDOVER_LOCK_MINUTES', 15, 1, 1440),
  },
  push: resolvePush(),
};

if (!['strict', 'lax', 'none'].includes(config.cookieSameSite)) {
  throw new Error('COOKIE_SAMESITE must be strict, lax or none.');
}
if (!['auto', 'true', 'false'].includes(config.cookieSecure)) {
  throw new Error('COOKIE_SECURE must be auto, true or false.');
}

/** Called by the server and scripts when they need the database settings. */
config.requireDb = function requireDb() {
  if (!config.db) config.db = resolveDatabase();
  return config.db;
};

module.exports = config;

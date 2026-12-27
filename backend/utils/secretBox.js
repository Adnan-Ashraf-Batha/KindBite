'use strict';
/**
 * Encrypts small secrets before they are saved in MySQL (AES-256-GCM).
 *
 * Used for push subscriptions: the alert address of a phone and its two keys are encrypted,
 * so a stolen copy of the database does not reveal them. The encryption key is derived from
 * the VAPID private key. That adds no new secret to manage, and if you ever change the VAPID
 * keys the old subscriptions stop working anyway (users simply turn alerts on again).
 *
 * "aad" ties each encrypted value to its own row, so a value cannot be copied to another row.
 */
const crypto = require('crypto');

function deriveKey(secret) {
  const key = crypto.hkdfSync('sha256', Buffer.from(String(secret), 'utf8'), Buffer.from('kindbite-secretbox-v1'), Buffer.from('push-subscription-at-rest'), 32);
  return Buffer.from(key);
}

function seal(key, plainText, aad) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(String(aad)));
  const data = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), data.toString('base64url')].join('.');
}

/** Returns the original text, or throws if the value was changed or the key is different. */
function open(key, sealed, aad) {
  const parts = String(sealed).split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Unknown encrypted format');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64url'));
  decipher.setAAD(Buffer.from(String(aad)));
  decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64url')), decipher.final()]).toString('utf8');
}

module.exports = { deriveKey, seal, open };

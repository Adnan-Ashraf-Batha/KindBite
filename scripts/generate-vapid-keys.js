'use strict';
/**
 * Creates a VAPID key pair for phone (Web Push) alerts:   npm run vapid:generate
 *
 * The PUBLIC key is given to browsers. The PRIVATE key proves to the phone's push service that
 * alerts really come from YOUR server, so keep it secret (environment variables only, never GitHub).
 * Create the keys ONCE. If you change them later, everyone must turn phone alerts on again.
 */
const crypto = require('crypto');

const pad32 = (buf) => (buf.length >= 32 ? buf : Buffer.concat([Buffer.alloc(32 - buf.length), buf]));

const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const jwk = privateKey.export({ format: 'jwk' });
const x = pad32(Buffer.from(jwk.x, 'base64url'));
const y = pad32(Buffer.from(jwk.y, 'base64url'));
const publicKey = Buffer.concat([Buffer.from([4]), x, y]).toString('base64url'); // 65-byte uncompressed point
const privateKeyText = pad32(Buffer.from(jwk.d, 'base64url')).toString('base64url');

console.log('\nCopy these three lines into your .env file (local) or your hosting Environment Variables:\n');
console.log('VAPID_PUBLIC_KEY=' + publicKey);
console.log('VAPID_PRIVATE_KEY=' + privateKeyText);
console.log('VAPID_SUBJECT=mailto:your-real-email@example.com');
console.log('\nChange VAPID_SUBJECT to a real contact email (or your https website address).');
console.log('Keep VAPID_PRIVATE_KEY SECRET: never put it in GitHub or in the frontend files.\n');

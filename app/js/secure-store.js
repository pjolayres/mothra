// Keeps the Firefly access token on this device only, encrypted.
//
// - A fresh AES-GCM key is generated with extractable: false. The browser
//   stores the CryptoKey object in IndexedDB but never lets JavaScript read its
//   bytes, so the key can't be exported or copied to another device.
// - Only the encrypted token (and its IV) is stored. Backups never include the
//   key or the ciphertext, and the token is never shown again after saving.
//
// Limits, honestly: code running on this same origin can still *use* the key
// to decrypt (that's how the app itself reads the token), so this protects
// against copying the stored data, not against malicious script on the origin.

import { kv } from './db.js';

const KEY = 'secure:key';
const TOKEN = 'secure:token';

export function isSupported() {
  return !!(globalThis.crypto?.subtle && globalThis.indexedDB);
}

export async function saveToken(token) {
  if (!isSupported()) throw new Error('This browser has no Web Crypto, so the token cannot be stored safely. Use HTTPS and a current browser.');
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(token));
  await kv.set(KEY, key);
  await kv.set(TOKEN, { iv, ct: new Uint8Array(ct), savedAt: Date.now() });
}

export async function loadToken() {
  const [key, rec] = await Promise.all([kv.get(KEY), kv.get(TOKEN)]);
  if (!key || !rec) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, key, rec.ct);
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

export async function tokenInfo() {
  const rec = await kv.get(TOKEN);
  return rec ? { savedAt: rec.savedAt } : null;
}

export async function clearToken() {
  await kv.del(TOKEN);
  await kv.del(KEY);
}

// Keys that must never leave the device (used by backup.js).
export const SECRET_KEYS = [KEY, TOKEN];

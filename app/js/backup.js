// Export / import of everything this app keeps on the phone, as one JSON file:
// server address, settings, payee aliases, templates, cached accounts,
// categories, budgets, tags, recent transactions, and transactions still
// waiting to be sent (with their screenshots). The access token is never
// included (see secure-store.js).

import { kv, templates as tplDb, outbox as outDb } from './db.js';
import { SECRET_KEYS } from './secure-store.js';

export const BACKUP_APP = 'mothra';
export const BACKUP_SCHEMA = 1;
const KV_KEYS = ['conn', 'settings', 'aliases', 'ref', 'recent'];

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: type || 'application/octet-stream' });
}

export async function makeBackup() {
  const data = { app: BACKUP_APP, schema: BACKUP_SCHEMA, exportedAt: new Date().toISOString(), kv: {}, templates: [], outbox: [] };
  for (const k of KV_KEYS) {
    if (SECRET_KEYS.includes(k)) continue;
    data.kv[k] = (await kv.get(k)) ?? null;
  }
  if (data.kv.conn) {
    const { base, version, email } = data.kv.conn;
    data.kv.conn = { base, version, email }; // never a token
  }
  data.templates = await tplDb.all();
  for (const it of await outDb.all()) {
    const attachments = [];
    for (const a of it.attachments || []) {
      attachments.push({ name: a.name, type: a.blob?.type || '', data: await blobToBase64(a.blob) });
    }
    data.outbox.push({ ...it, attachments });
  }
  return data;
}

export function backupFileName() {
  return `mothra-backup-${new Date().toISOString().slice(0, 10)}.json`;
}

/**
 * Merges a backup into this phone. Newer cached Firefly data wins; templates
 * with the same id and aliases with the same text are replaced.
 */
export async function restoreBackup(data) {
  if (data?.app !== BACKUP_APP) throw new Error('This is not a Mothra backup file.');
  if ((data.schema || 1) > BACKUP_SCHEMA) throw new Error('This backup is from a newer version of Mothra. Update the app first.');
  const summary = { templates: 0, aliases: 0, outbox: 0, accounts: 0 };

  const src = data.kv || {};

  for (const t of data.templates || []) { await tplDb.put(t); summary.templates++; }

  if (src.aliases?.length) {
    const current = (await kv.get('aliases')) || [];
    const byPattern = new Map(current.map((a) => [a.pattern.toLowerCase(), a]));
    for (const a of src.aliases) byPattern.set(a.pattern.toLowerCase(), a);
    await kv.set('aliases', [...byPattern.values()]);
    summary.aliases = src.aliases.length;
  }

  if (src.settings) await kv.set('settings', { ...((await kv.get('settings')) || {}), ...src.settings });

  for (const key of ['ref', 'recent']) {
    if (!src[key]) continue;
    const current = await kv.get(key);
    const newer = key === 'ref' ? (src.ref.fetchedAt || 0) >= (current?.fetchedAt || 0) : !current?.length;
    if (!current || newer) await kv.set(key, src[key]);
  }
  summary.accounts = src.ref?.accounts?.length || 0;

  if (src.conn?.base && !(await kv.get('conn'))) await kv.set('conn', { base: src.conn.base, version: src.conn.version || '', email: src.conn.email || '' });

  const existing = new Set((await outDb.all()).map((x) => x.id));
  for (const it of data.outbox || []) {
    if (existing.has(it.id)) continue;
    await outDb.put({ ...it, attachments: (it.attachments || []).map((a) => ({ name: a.name, blob: base64ToBlob(a.data, a.type) })) });
    summary.outbox++;
  }
  return summary;
}

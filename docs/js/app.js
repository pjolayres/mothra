// Mothra: a fast, installable client for a self-hosted Firefly III.

import { h, $, uid, clone, toast, fmtMoney, fmtDate, nowLocal, confirmDialog, sheet, downloadFile, evalAmount } from './util.js';
import { kv, templates as tplDb, outbox as outDb, shared as sharedDb, wipeAll } from './db.js';
import { Firefly, NetworkError, ApiError } from './api.js';
import { transactionForm } from './form.js';
import { emptyModel, buildPayload, validateModel, modelFromSplits, explodeDraft, cleanCounterparty, accountGroups, accountCurrency, OWN } from './drafts.js';
import { recognize, buildDrafts, PROFILES, FALLBACK, profileLabel } from './recognition/index.js';
import { SHOPS } from './recognition/shops.js';
import { saveToken, loadToken, clearToken, tokenInfo, isSupported as secureSupported } from './secure-store.js';
import { makeBackup, restoreBackup, backupFileName } from './backup.js';
import { VERSION } from './version.js';
import { icon } from './icons.js';

const DEFAULT_SETTINGS = {
  defaultAccountId: '',
  applyRules: true,
  dupCheck: true,
  attachScreenshots: false,
  favoriteAccounts: [], // account ids listed first in every account dropdown, in this order
  shops: {}, // per-shop scan settings, keyed by recognition/shops.js ids
};

const S = {
  conn: null, // { base, version, email } (the token lives only in secure-store.js)
  api: null, // Firefly client, only when a token is stored
  settings: { ...DEFAULT_SETTINGS },
  ref: { accounts: [], categories: [], budgets: [], tags: [], fetchedAt: 0 },
  aliases: [],
  templates: [],
  recent: [],
  outboxCount: 0,
  scan: null,
  pendingTemplate: null,
  refreshing: false,
};

const view = () => $('#view');

// ------------------------------------------------------------------ boot

async function boot() {
  const [conn, settings, ref, aliases, recent] = await Promise.all([kv.get('conn'), kv.get('settings'), kv.get('ref'), kv.get('aliases'), kv.get('recent')]);
  S.conn = conn || null;
  const token = conn ? await loadToken() : null;
  S.api = conn && token ? new Firefly(conn.base, token) : null;
  S.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  if (ref) S.ref = ref;
  S.aliases = aliases || [];
  S.recent = recent || [];
  await loadTemplates();
  await countOutbox();

  window.addEventListener('hashchange', route);
  window.addEventListener('online', () => { flushOutbox(); rerenderIf(['', 'home', 'new']); });
  window.addEventListener('offline', () => rerenderIf(['', 'home', 'new']));
  route();
  registerSW();

  if (S.api) navigator.storage?.persist?.().catch(() => {}); // ask the browser not to evict our data
  if (S.api && navigator.onLine) {
    if (Date.now() - (S.ref.fetchedAt || 0) > 6 * 3600e3 || !S.ref.currencies) refreshRef({ quiet: true });
    refreshRecent();
    flushOutbox();
  }
}

async function loadTemplates() {
  S.templates = (await tplDb.all()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
}

async function countOutbox() {
  S.outboxCount = (await outDb.all()).length;
  const b = $('#outbox-badge');
  if (b) b.textContent = S.outboxCount || '';
}

async function saveSettings() { await kv.set('settings', S.settings); }
async function saveAliases() { await kv.set('aliases', S.aliases); }

// ----------------------------------------------------------------- router

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, q] = raw.split('?');
  return { path: path || 'home', params: new URLSearchParams(q || '') };
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function rerenderIf(paths) {
  const { path } = parseHash();
  if (paths.includes(path) && !document.querySelector('.txform')) route();
}

function route() {
  const { path, params } = parseHash();
  window.scrollTo(0, 0);
  if (!S.api && path !== 'setup') return render(viewSetup());
  const views = {
    home: viewHome, setup: viewSetup, new: viewNew, scan: viewScan, templates: viewTemplates,
    template: viewTemplateEdit, settings: viewSettings, outbox: viewOutbox,
  };
  render((views[path] || viewHome)(params));
}

function render(node) {
  view().replaceChildren(node);
}

function page(title, { back = '#/', actions = [] } = {}, ...content) {
  return h('div', { class: 'page' },
    h('header', { class: 'topbar' },
      back ? h('a', { class: 'icon-btn', href: back, 'aria-label': 'Back' }, icon('back')) : h('span', { class: 'brand-dot', 'aria-hidden': 'true' }),
      h('h1', null, title),
      h('div', { class: 'top-actions' }, actions)),
    h('main', { class: 'content' }, content));
}

// ------------------------------------------------------------------- data

async function refreshRef({ quiet = false } = {}) {
  if (!S.api || S.refreshing) return;
  S.refreshing = true;
  try {
    S.ref = await S.api.fetchRef();
    await kv.set('ref', S.ref);
    if (!quiet) toast(`Updated: ${S.ref.accounts.filter((a) => OWN.includes(a.type)).length} accounts, ${S.ref.categories.length} categories, ${S.ref.budgets.length} budgets`);
  } catch (e) {
    if (!quiet) toast(e.message, { kind: 'bad' });
  } finally {
    S.refreshing = false;
  }
}

async function refreshRecent() {
  if (!S.api) return;
  try {
    S.recent = await S.api.recent(25);
    await kv.set('recent', S.recent);
    rerenderIf(['home', '']);
  } catch { /* stay with cache */ }
}

function suggestFor(description, type) {
  const d = (description || '').trim().toLowerCase();
  if (!d) return null;
  for (const g of S.recent) {
    for (const s of g.splits) {
      if ((s.description || '').toLowerCase() === d && s.type === type) {
        return {
          counterparty: cleanCounterparty(type === 'withdrawal' ? s.destination_name : type === 'deposit' ? s.source_name : ''),
          category: s.category_name || '', budget: s.budget_name || '', tags: (s.tags || []).join(', '),
          accountId: String(type === 'deposit' ? s.destination_id ?? '' : s.source_id ?? ''),
        };
      }
    }
  }
  return null;
}

function recentDescriptions() {
  const set = new Set();
  for (const g of S.recent) for (const s of g.splits) if (s.description) set.add(s.description);
  for (const t of S.templates) for (const s of t.model.splits) if (s.description) set.add(s.description);
  return [...set].slice(0, 60);
}

// Saves to Firefly, or to the outbox if the network is down.
async function submitModel(model, { attachments = [] } = {}) {
  const payload = buildPayload(model, S.ref, S.settings);
  if (model.externalId && navigator.onLine && S.settings.dupCheck !== false) {
    try {
      const found = await S.api.findByExternalId(model.externalId);
      if (found && !(await confirmDialog(`A transaction with this reference was already saved (${fmtDate(found.date)}). Save it again anyway?`, { ok: 'Save again' }))) {
        return { cancelled: true };
      }
    } catch { /* search is best-effort */ }
  }
  try {
    const res = await S.api.storeTransaction(payload);
    const group = res.data;
    const journalId = group.attributes.transactions[0]?.transaction_journal_id;
    for (const a of attachments) {
      try { await S.api.attach(journalId, a.blob, a.name); } catch (e) { toast(`Saved, but the screenshot wasn't attached: ${e.message}`, { kind: 'bad' }); }
    }
    setTimeout(refreshRecent, 300);
    return { saved: true, id: String(group.id) };
  } catch (e) {
    if (e instanceof NetworkError) {
      const id = uid();
      await outDb.put({ id, createdAt: Date.now(), payload, attachments, summary: summarize(model), lastError: null });
      await countOutbox();
      return { queued: true, outboxId: id };
    }
    throw e;
  }
}

function summarize(model) {
  const total = model.splits.reduce((s, x) => s + (evalAmount(x.amount) || 0), 0);
  const cur = accountCurrency(S.ref, model.accountId);
  const title = model.splits.length > 1 ? (model.title || model.splits[0].description) : model.splits[0].description;
  return `${title} · ${fmtMoney(total, cur)}`;
}

let flushing = false;
async function flushOutbox() {
  if (flushing || !S.api || navigator.onLine === false) return;
  flushing = true;
  let sent = 0;
  try {
    const items = (await outDb.all()).sort((a, b) => a.createdAt - b.createdAt);
    for (const it of items) {
      try {
        const res = await S.api.storeTransaction(it.payload);
        const journalId = res.data.attributes.transactions[0]?.transaction_journal_id;
        for (const a of it.attachments || []) { try { await S.api.attach(journalId, a.blob, a.name); } catch { /* keep going */ } }
        await outDb.del(it.id);
        sent++;
      } catch (e) {
        if (e instanceof NetworkError) break;
        it.lastError = e.message;
        await outDb.put(it);
      }
    }
  } finally {
    flushing = false;
    await countOutbox();
    if (sent) { toast(`Sent ${sent} waiting transaction${sent === 1 ? '' : 's'} to Firefly`); refreshRecent(); }
    rerenderIf(['home', 'outbox']);
  }
}

// ------------------------------------------------------------------- home

function viewHome() {
  const tiles = S.templates.map((t) => {
    const amts = t.model.splits.map((s) => evalAmount(s.amount));
    const total = amts.every((v) => v != null) ? amts.reduce((a, b) => a + b, 0) : null;
    let pressTimer;
    const openMenu = async () => {
      const a = await sheet(t.name, [{ label: 'Edit template', value: 'edit' }, { label: 'Open as form', value: 'form' }, { label: 'Delete', value: 'del', danger: true }]);
      if (a === 'edit') go(`#/template?id=${t.id}`);
      if (a === 'form') go(`#/new?t=${t.id}`);
      if (a === 'del' && await confirmDialog(`Delete the “${t.name}” template?`, { ok: 'Delete', danger: true })) { await tplDb.del(t.id); await loadTemplates(); route(); }
    };
    return h('div', { class: 'tile-wrap' },
      h('button', {
        class: 'tile', onclick: () => useTemplate(t),
        oncontextmenu: (e) => { e.preventDefault(); openMenu(); },
        ontouchstart: () => { pressTimer = setTimeout(openMenu, 550); },
        ontouchend: () => clearTimeout(pressTimer), ontouchmove: () => clearTimeout(pressTimer),
      },
      h('span', { class: 'tile-emoji' }, t.emoji || '•'),
      h('span', { class: 'tile-name' }, t.name),
      h('span', { class: 'tile-amt' }, t.oneTap ? h('span', { class: 'tile-bolt', title: 'One-tap save' }, icon('bolt', 12)) : null,
        total != null ? fmtMoney(total, accountCurrency(S.ref, t.model.accountId)) : 'enter amount')),
      h('button', { class: 'tile-more', 'aria-label': `Options for ${t.name}`, onclick: openMenu }, icon('more', 18)));
  });

  const scanInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => startScan([...e.target.files]) });

  return page('Mothra', {
    back: null,
    actions: [
      S.outboxCount ? h('a', { class: 'icon-btn badge-wrap', href: '#/outbox', 'aria-label': 'Waiting to send' }, icon('cloud'), h('span', { class: 'badge', id: 'outbox-badge' }, S.outboxCount)) : null,
      h('button', { class: 'icon-btn', 'aria-label': 'Refresh', onclick: async (e) => { e.currentTarget.classList.add('spin'); await Promise.all([refreshRef(), refreshRecent()]); flushOutbox(); route(); } }, icon('refresh')),
      h('a', { class: 'icon-btn', href: '#/settings', 'aria-label': 'Settings' }, icon('gear')),
    ],
  },
  navigator.onLine === false ? h('div', { class: 'notice' }, "You're offline. New transactions are kept on this phone and sent when you're back online.") : null,
  S.outboxCount ? h('a', { class: 'notice link', href: '#/outbox' }, `${S.outboxCount} transaction${S.outboxCount === 1 ? ' is' : 's are'} waiting to be sent →`) : null,
  !S.ref.accounts.length ? h('div', { class: 'notice warn' }, 'No accounts loaded yet. ', h('button', { class: 'linkish', onclick: async () => { await refreshRef(); route(); } }, 'Load them now')) : null,
  h('div', { class: 'big-actions' },
    h('label', { class: 'big-btn primary' }, scanInput, icon('scan', 26), h('span', null, 'Scan screenshot')),
    h('a', { class: 'big-btn', href: '#/new' }, icon('plus', 26), h('span', null, 'New transaction'))),
  h('section', null,
    h('div', { class: 'section-head' }, h('h2', null, 'Quick add'), h('a', { href: '#/templates', class: 'small' }, 'Manage')),
    S.templates.length
      ? h('div', { class: 'tiles' }, tiles, h('a', { class: 'tile add', href: '#/template' }, icon('plus', 22), h('span', { class: 'tile-name' }, 'New template')))
      : h('div', { class: 'empty' },
        h('p', null, 'Templates make repeating transactions one or two taps: rent, jeepney fare, coffee, your credit-card payment.'),
        h('a', { class: 'btn primary', href: '#/template' }, 'Create your first template'),
        h('p', { class: 'muted small' }, 'Tip: tap a recent transaction below and choose “Make template”.'))),
  h('section', null,
    h('div', { class: 'section-head' }, h('h2', null, 'Recent')),
    S.recent.length ? h('ul', { class: 'list' }, S.recent.map(recentItem)) : h('p', { class: 'muted' }, navigator.onLine ? 'Nothing yet.' : 'Recent transactions appear here once loaded.')));
}

function recentItem(g) {
  const s0 = g.splits[0];
  const total = g.splits.reduce((s, x) => s + parseFloat(x.amount || 0), 0);
  const title = g.splits.length > 1 ? (g.title || s0.description) : s0.description;
  const cls = s0.type === 'deposit' ? 'in' : s0.type === 'transfer' ? 'tr' : 'out';
  const sign = cls === 'in' ? '+' : cls === 'out' ? '−' : '';
  return h('li', null, h('button', {
    class: 'list-item', onclick: async () => {
      const a = await sheet(title, [
        { label: 'Repeat (new transaction like this)', value: 'repeat' },
        { label: 'Make template', value: 'tpl' },
        { label: 'Open in Firefly', value: 'open' },
      ]);
      if (a === 'repeat') go(`#/new?r=${g.id}`);
      if (a === 'tpl') go(`#/template?r=${g.id}`);
      if (a === 'open') window.open(`${S.conn.base}/transactions/show/${g.id}`, '_blank', 'noopener');
    },
  },
  h('span', { class: 'li-main' },
    h('span', { class: 'li-title' }, title, g.splits.length > 1 ? h('span', { class: 'pill' }, `${g.splits.length} splits`) : null),
    h('span', { class: 'li-sub' }, `${fmtDate(s0.date)} · ${s0.source_name || '(cash)'} → ${s0.destination_name || '(cash)'}`)),
  h('span', { class: `li-amt ${cls}` }, sign + fmtMoney(total, s0.currency_code || 'PHP'))));
}

async function useTemplate(t) {
  const model = { ...clone(t.model), date: nowLocal(), meta: null };
  if (t.oneTap && validateModel(model, S.ref).length === 0) {
    try {
      const r = await submitModel(model);
      if (r.cancelled) return;
      const label = `${t.emoji ? t.emoji + ' ' : ''}${summarize(model)}`;
      if (r.saved) {
        toast(`Saved ${label}`, { action: 'Undo', onAction: async () => {
          try { await S.api.deleteTransaction(r.id); toast('Undone'); refreshRecent(); } catch (e) { toast(`Couldn't undo: ${e.message}`, { kind: 'bad' }); }
        } });
      } else if (r.queued) {
        toast(`Offline: ${label} will be sent later`, { action: 'Undo', onAction: async () => { await outDb.del(r.outboxId); await countOutbox(); route(); } });
        route();
      }
    } catch (e) {
      toast(e.message, { kind: 'bad' });
      go(`#/new?t=${t.id}`);
    }
    return;
  }
  go(`#/new?t=${t.id}`);
}

// --------------------------------------------------------- new transaction

function viewNew(params) {
  let model = emptyModel(S.settings);
  let mode = 'new';
  let extras = {};
  let attachPages = [];
  let draftIndex = null;
  let title = 'New transaction';
  let back = '#/';

  if (params.get('t')) {
    const t = S.templates.find((x) => x.id === params.get('t'));
    if (t) { model = { ...clone(t.model), date: nowLocal(), meta: null }; title = `${t.emoji || ''} ${t.name}`.trim(); }
  } else if (params.get('r')) {
    const g = S.recent.find((x) => x.id === params.get('r'));
    if (g) { model = { ...modelFromSplits(g.splits, g.title, S.ref), date: nowLocal() }; title = 'Repeat transaction'; }
  } else if (params.has('d') && S.scan) {
    draftIndex = +params.get('d');
    const d = S.scan.drafts[draftIndex];
    if (d) {
      model = d.model;
      mode = 'draft';
      title = 'Review scan';
      back = '#/scan';
      attachPages = d.model.meta?.pages || [];
      extras = { payeeRaw: d.model.meta?.payeeRaw || '', remember: !!d.model.meta?.payeeRaw, canAttach: attachPages.length > 0, attach: S.settings.attachScreenshots };
    }
  }

  const holder = h('div');
  const form = transactionForm({
    model, ref: S.ref, mode, extras, recentDescriptions: recentDescriptions(), suggest: suggestFor, favorites: S.settings.favoriteAccounts,
    onSaveAsTemplate: (m) => { S.pendingTemplate = m; go('#/template?from=form'); },
    onSubmit: async (m, ext) => {
      if (draftIndex != null) S.scan.drafts[draftIndex].model = m; // keep edits if save fails
      const screenshots = ext.attach ? attachPages.map((i) => S.scan.pages[i]).filter(Boolean).map((p) => ({ blob: p.file, name: p.file.name || `screenshot-${p.idx + 1}.jpg` })) : [];
      const r = await submitModel(m, { attachments: [...screenshots, ...fileAttachments(ext.files)] });
      if (r.cancelled) return;
      if (ext.remember && extras.payeeRaw) rememberPayee(extras.payeeRaw, m);
      toast(r.saved ? `Saved: ${summarize(m)}` : `Offline: kept on this phone, will send later`);
      if (draftIndex != null) {
        S.scan.drafts[draftIndex].saved = true;
        go('#/scan');
      } else {
        go('#/');
      }
    },
  });
  holder.append(form.el);
  return page(title, { back }, holder);
}

// Files picked under "Extra information" in the form.
function fileAttachments(files = []) {
  return files.map((f) => ({ blob: f, name: f.name || 'attachment' }));
}

function rememberPayee(payeeRaw, m) {
  const s = m.splits[0];
  const target = m.type === 'transfer' ? S.ref.accounts.find((a) => a.id === m.account2Id)?.name : s.counterparty;
  if (!target) return;
  const channelTags = new Set(['bpi', 'gcash', 'maya', 'bdo', ...Object.values(SHOPS).map((x) => x.tag)]);
  const tags = s.tags.split(',').map((x) => x.trim()).filter((x) => x && !channelTags.has(x.toLowerCase())).join(', ');
  const existing = S.aliases.find((a) => a.pattern.toLowerCase() === payeeRaw.toLowerCase());
  const alias = { id: existing?.id || uid(), pattern: payeeRaw, account: target, category: s.category, budget: s.budget, tags, description: s.description };
  S.aliases = existing ? S.aliases.map((a) => (a.id === existing.id ? alias : a)) : [...S.aliases, alias];
  saveAliases();
}

// -------------------------------------------------------------------- scan

async function startScan(files) {
  files = files.filter((f) => f && /^image\//.test(f.type || 'image/'));
  if (!files.length) return;
  for (const p of S.scan?.pages || []) URL.revokeObjectURL(p.url);
  S.scan = {
    pages: files.map((f, i) => ({ file: f, url: URL.createObjectURL(f), status: 'Waiting…', done: false, error: null, lines: null, text: '', idx: i })),
    recognized: [],
    forced: {},
    drafts: [],
    running: true,
  };
  go('#/scan');
  const { ocrImage } = await import('./ocr.js');
  for (const p of S.scan.pages) {
    const scan = S.scan;
    try {
      const r = await ocrImage(p.file, (msg) => { p.status = msg; const el = document.getElementById(`pg-${p.idx}`); if (el) el.textContent = msg; });
      Object.assign(p, r, { done: true, status: 'Read ✓' });
    } catch (e) {
      p.error = e.message;
      p.status = 'Failed';
    }
    if (scan !== S.scan) return; // a newer scan started
    const el = document.getElementById(`pg-${p.idx}`);
    if (el) el.textContent = p.status;
  }
  S.scan.running = false;
  recognizeScan();
  if (!S.scan.pages.some((p) => p.done)) toast('No text could be read from these images.', { kind: 'bad' });
  if (parseHash().path === 'scan') route();
}

// (Re)runs recognition on the OCR results, honouring pages the user re-labelled.
function recognizeScan() {
  const sc = S.scan;
  const pages = sc.pages.map((p) => (p.done ? { lines: p.lines, width: p.width, height: p.height } : null));
  const done = pages.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  const rec = recognize(done.map((i) => pages[i]), Object.fromEntries(Object.entries(sc.forced).map(([k, v]) => [done.indexOf(+k), v])));
  sc.recognized = pages.map(() => null);
  done.forEach((pageIdx, j) => { sc.recognized[pageIdx] = rec[j]; });
  const drafts = buildDrafts(sc.recognized, { settings: S.settings, ref: S.ref, aliases: S.aliases, now: nowLocal() });
  sc.drafts = drafts.map((m) => ({ model: m, saved: false }));
}

async function changeRecognition(pageIdx) {
  const sc = S.scan;
  const current = sc.recognized[pageIdx]?.profile?.id;
  const choice = await sheet(`Screenshot ${pageIdx + 1} is…`, [...PROFILES, FALLBACK].map((p) => ({ label: `${p.id === current ? '✓ ' : ''}${profileLabel(p)}`, value: p.id })));
  if (!choice || choice === current) return;
  if (sc.drafts.some((d) => d.saved) && !(await confirmDialog('Re-reading rebuilds the list below. Anything already saved stays in Firefly.', { ok: 'Re-read' }))) return;
  sc.forced[pageIdx] = choice;
  recognizeScan();
  route();
}

async function takeShared() {
  const item = await sharedDb.get('pending');
  if (!item) return false;
  await sharedDb.del('pending');
  startScan(item.files || []);
  return true;
}

function viewScan(params) {
  if (params.get('shared')) {
    history.replaceState(null, '', '#/scan');
    takeShared().then((ok) => { if (!ok) route(); });
    return page('Scan', {}, h('p', { class: 'muted' }, 'Opening shared screenshots…'));
  }
  const pick = (label, extra = {}) => h('label', { class: 'big-btn primary' },
    h('input', { type: 'file', accept: 'image/*', multiple: !extra.capture, hidden: true, ...extra, onchange: (e) => startScan([...e.target.files]) }),
    icon(extra.capture ? 'camera' : 'image', 26), h('span', null, label));

  if (!S.scan) {
    return page('Scan', {},
      h('div', { class: 'big-actions' }, pick('Choose screenshots'), pick('Take a photo', { capture: 'environment' })),
      h('div', { class: 'card prose' },
        h('h3', null, 'What can it read?'),
        h('ul', null, PROFILES.map((p) => h('li', null, h('b', null, profileLabel(p)), p.help ? `: ${p.help}` : '')),
          h('li', null, h('b', null, 'Anything else'), ': amount, date and reference are guessed for you to check.')),
        h('p', { class: 'muted small' }, 'Reading happens on this phone. Nothing is sent anywhere except your own Firefly server, and only when you tap Save. On Android, you can also share screenshots to Mothra from your gallery.')));
  }

  const sc = S.scan;
  const pages = h('div', { class: 'thumbs' }, sc.pages.map((p) => {
    const r = sc.recognized[p.idx];
    return h('figure', { class: 'thumb' },
      h('img', { src: p.url, alt: `Screenshot ${p.idx + 1}` }),
      h('figcaption', { id: `pg-${p.idx}`, class: p.error ? 'bad' : '' }, p.error ? `Failed: ${p.error}` : r ? profileLabel(r.profile) : p.status),
      r ? h('button', { class: 'linkish small', onclick: () => changeRecognition(p.idx) }, 'Change') : null);
  }));

  const drafts = sc.drafts.map((d, i) => {
    const m = d.model;
    const total = m.splits.reduce((s, x) => s + (evalAmount(x.amount) || 0), 0);
    const cur = accountCurrency(S.ref, m.accountId);
    return h('div', { class: `card draft ${d.saved ? 'saved' : ''}` },
      h('div', { class: 'row between' },
        h('div', null, h('div', { class: 'draft-label' }, m.meta?.label || 'Scan'), h('div', { class: 'muted small' }, `${m.splits.length} split${m.splits.length === 1 ? '' : 's'} · ${m.date.replace('T', ' ')}`)),
        h('div', { class: 'draft-amt' }, fmtMoney(total, cur))),
      h('ul', { class: 'draft-lines' }, m.splits.slice(0, 6).map((s) => h('li', null, h('span', null, s.description || '(no description)'), h('span', null, s.amount ? fmtMoney(+evalAmount(s.amount), cur) : '—'))),
        m.splits.length > 6 ? h('li', { class: 'muted' }, `+ ${m.splits.length - 6} more`) : null),
      m.meta?.warnings?.length ? h('p', { class: 'small warn-text' }, `${m.meta.warnings.length} thing${m.meta.warnings.length === 1 ? '' : 's'} to check`) : null,
      d.saved
        ? h('div', { class: 'saved-tag' }, icon('check', 18), 'Saved')
        : h('div', { class: 'row end gap' },
          m.meta?.splittable && m.splits.length > 1 ? h('button', { class: 'btn ghost', onclick: () => {
            const parts = explodeDraft(m).map((x) => ({ model: x, saved: false }));
            sc.drafts.splice(i, 1, ...parts);
            route();
          } }, 'One per order') : null,
          h('a', { class: 'btn primary', href: `#/new?d=${i}` }, 'Review & save')));
  });

  const errors = sc.recognized.filter((r) => r?.error).map((r) => r.error);
  const allSaved = sc.drafts.length && sc.drafts.every((d) => d.saved);
  return page('Scan', {
    actions: [h('button', { class: 'icon-btn', 'aria-label': 'Start over', onclick: () => { for (const p of sc.pages) URL.revokeObjectURL(p.url); S.scan = null; route(); } }, icon('x'))],
  },
  pages,
  sc.running ? h('p', { class: 'muted center' }, 'Reading your screenshots… The first scan downloads the OCR engine (about 7 MB).') : null,
  errors.length ? h('div', { class: 'notice warn small' }, 'A reader failed and the screenshot was treated as unrecognised: ', errors.join('; ')) : null,
  !sc.running && !sc.drafts.length ? h('div', { class: 'notice warn' }, 'Nothing usable was found. Try a sharper screenshot, or enter it manually.') : null,
  drafts,
  !sc.running ? h('details', { class: 'card' }, h('summary', null, 'Show the recognised text'),
    sc.pages.map((p) => h('div', null, h('p', { class: 'small muted' }, `Screenshot ${p.idx + 1}`), h('pre', { class: 'ocr-text' }, p.text || p.error || '')))) : null,
  allSaved ? h('div', { class: 'center' }, h('p', null, 'All saved.'), h('button', { class: 'btn primary', onclick: () => { for (const p of sc.pages) URL.revokeObjectURL(p.url); S.scan = null; go('#/'); } }, 'Done')) : null);
}

// --------------------------------------------------------------- templates

function viewTemplates() {
  const move = async (i, dir) => {
    const list = [...S.templates];
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    for (let k = 0; k < list.length; k++) { list[k].order = k; await tplDb.put(list[k]); }
    await loadTemplates();
    route();
  };
  return page('Templates', {},
    h('a', { class: 'btn primary block', href: '#/template' }, icon('plus', 18), 'New template'),
    S.templates.length ? h('ul', { class: 'list' }, S.templates.map((t, i) => h('li', { class: 'tpl-row' },
      h('a', { class: 'list-item', href: `#/template?id=${t.id}` },
        h('span', { class: 'tile-emoji sm' }, t.emoji || '•'),
        h('span', { class: 'li-main' }, h('span', { class: 'li-title' }, t.name, t.oneTap ? h('span', { class: 'pill' }, 'one-tap') : null),
          h('span', { class: 'li-sub' }, `${({ withdrawal: 'Expense', deposit: 'Income', transfer: 'Transfer' })[t.model.type]} · ${t.model.splits.length} split${t.model.splits.length === 1 ? '' : 's'}`))),
      h('div', { class: 'reorder' },
        h('button', { class: 'icon-btn sm', 'aria-label': 'Move up', disabled: i === 0, onclick: () => move(i, -1) }, '▲'),
        h('button', { class: 'icon-btn sm', 'aria-label': 'Move down', disabled: i === S.templates.length - 1, onclick: () => move(i, 1) }, '▼'))))) : h('p', { class: 'muted' }, 'No templates yet.'),
    backupCard());
}

function viewTemplateEdit(params) {
  let existing = null;
  let model = emptyModel(S.settings);
  let tplMeta = { name: '', emoji: '', oneTap: false };
  if (params.get('id')) {
    existing = S.templates.find((t) => t.id === params.get('id'));
    if (existing) { model = clone(existing.model); tplMeta = { name: existing.name, emoji: existing.emoji, oneTap: !!existing.oneTap }; }
  } else if (params.get('r')) {
    const g = S.recent.find((x) => x.id === params.get('r'));
    if (g) { model = modelFromSplits(g.splits, g.title, S.ref); tplMeta.name = g.splits.length > 1 ? (g.title || '') : g.splits[0].description; }
  } else if (params.get('from') === 'form' && S.pendingTemplate) {
    model = S.pendingTemplate;
    tplMeta.name = model.splits[0]?.description || '';
  }
  model.date = '';
  model.meta = null;
  model.externalId = '';
  for (const s of model.splits) delete s._store;

  const form = transactionForm({
    model, ref: S.ref, mode: 'template', template: tplMeta, recentDescriptions: recentDescriptions(), suggest: suggestFor, favorites: S.settings.favoriteAccounts,
    onSubmit: async (m, ext) => {
      const t = {
        id: existing?.id || uid(),
        name: ext.template.name.trim(),
        emoji: ext.template.emoji.trim(),
        oneTap: ext.template.oneTap,
        order: existing?.order ?? S.templates.length,
        model: { ...m, date: '', meta: null, externalId: '' },
      };
      await tplDb.put(t);
      await loadTemplates();
      S.pendingTemplate = null;
      toast(`Template “${t.name}” saved`);
      go('#/');
    },
  });
  return page(existing ? 'Edit template' : 'New template', {
    back: '#/templates',
    actions: existing ? [h('button', { class: 'icon-btn', 'aria-label': 'Delete template', onclick: async () => {
      if (await confirmDialog(`Delete the “${existing.name}” template?`, { ok: 'Delete', danger: true })) { await tplDb.del(existing.id); await loadTemplates(); go('#/templates'); }
    } }, icon('x'))] : [],
  },
  h('p', { class: 'muted small' }, 'Fill in what stays the same each time. Leave the amount empty if it changes; you\'ll be asked for it when you use the template.'),
  form.el);
}

function backupCard() {
  const fileIn = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: (e) => importBackup(e.target.files[0]) });
  return h('section', { class: 'card' },
    h('h3', null, 'Backup'),
    h('p', { class: 'muted small' }, 'Everything Mothra keeps lives only on this phone: templates, payee aliases, settings, your accounts, categories, budgets and tags, and anything waiting to be sent. Export it to keep a copy or move to another phone. The access token is never included.'),
    h('div', { class: 'row gap' },
      h('button', { class: 'btn ghost', onclick: exportBackup }, 'Export'),
      h('label', { class: 'btn ghost' }, fileIn, 'Import')));
}

async function exportBackup() {
  try {
    const data = await makeBackup();
    downloadFile(backupFileName(), JSON.stringify(data, null, 2));
  } catch (e) {
    toast(`Export failed: ${e.message}`, { kind: 'bad' });
  }
}

async function importBackup(file) {
  if (!file) return;
  try {
    const sum = await restoreBackup(JSON.parse(await file.text()));
    await reloadLocalState();
    toast(`Restored ${sum.templates} template${sum.templates === 1 ? '' : 's'}, ${sum.aliases} alias${sum.aliases === 1 ? '' : 'es'}, ${sum.accounts} accounts${sum.outbox ? `, ${sum.outbox} waiting` : ''}`);
    route();
  } catch (e) {
    toast(`Import failed: ${e.message}`, { kind: 'bad' });
  }
}

async function reloadLocalState() {
  const [conn, settings, ref, aliases, recent] = await Promise.all([kv.get('conn'), kv.get('settings'), kv.get('ref'), kv.get('aliases'), kv.get('recent')]);
  S.conn = conn || S.conn;
  S.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  if (ref) S.ref = ref;
  S.aliases = aliases || [];
  S.recent = recent || [];
  await loadTemplates();
  await countOutbox();
}

// ------------------------------------------------------------------ setup

function viewSetup() {
  const base = h('input', { type: 'url', value: S.conn?.base || '', placeholder: 'https://firefly.example.com', autocomplete: 'url', inputmode: 'url', autocapitalize: 'off' });
  const token = h('textarea', { rows: 4, placeholder: 'Paste your Personal Access Token', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const replacing = !!S.api;
  const err = h('div');
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, replacing ? 'Save' : 'Connect');
  const formEl = h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault();
    err.replaceChildren();
    const b = base.value.trim().replace(/\/+$/, '');
    const typed = token.value.trim();
    if (!b) { err.append(h('div', { class: 'notice error' }, 'Enter the address of your Firefly III.')); return; }
    if (!typed && !replacing) { err.append(h('div', { class: 'notice error' }, 'Paste a Personal Access Token.')); return; }
    if (!secureSupported()) { err.append(h('div', { class: 'notice error' }, 'This browser cannot store the token safely (no Web Crypto). Open Mothra over HTTPS in a current browser.')); return; }
    btn.disabled = true; btn.textContent = 'Connecting…';
    try {
      const t = typed || (await loadToken());
      const api = new Firefly(b, t);
      const about = await api.about();
      let email = '';
      try { email = (await api.user())?.data?.attributes?.email || ''; } catch { /* optional */ }
      if (typed) await saveToken(typed);
      token.value = '';
      S.conn = { base: b, version: about?.data?.version || '', email };
      S.api = api;
      await kv.set('conn', S.conn);
      navigator.storage?.persist?.().catch(() => {});
      btn.textContent = 'Loading accounts…';
      await refreshRef({ quiet: true });
      await refreshRecent();
      toast(`Connected to Firefly III ${S.conn.version}`);
      go('#/');
    } catch (e2) {
      const cross = (() => { try { return new URL(b).origin !== location.origin; } catch { return false; } })();
      err.append(h('div', { class: 'notice error' }, e2.message,
        e2 instanceof NetworkError && cross ? h('div', { class: 'small' },
          h('p', null, 'Things to check:'),
          h('ul', null,
            h('li', null, 'Is the phone connected to Tailscale (or your home network)? Try opening the address in the browser.'),
            h('li', null, 'If Chrome asked to “look for and connect to devices on your local network”, it must be allowed. Check the site settings for this page.'),
            h('li', null, 'Firefly III must allow requests from this page (CORS). Recent versions do; see the README if yours doesn\'t.'))) : null));
    } finally {
      btn.disabled = false; btn.textContent = replacing ? 'Save' : 'Connect';
    }
  } },
  h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Firefly III address'), base),
  h('label', { class: 'field' }, h('span', { class: 'field-label' }, replacing ? 'New token (leave empty to keep the current one)' : 'Personal Access Token'), token),
  h('p', { class: 'muted small' }, 'The token is encrypted on this phone with a key that cannot be exported. It is never shown again or included in backups.'),
  err, btn);

  return page(replacing ? 'Connection' : 'Connect to Firefly III', { back: replacing ? '#/settings' : null },
    !replacing ? h('div', { class: 'hero' }, h('span', { class: 'brand-dot big', 'aria-hidden': 'true' }), h('div', null, h('h2', null, 'Mothra'), h('p', { class: 'lead' }, 'Quick add, templates and screenshot scanning for your own Firefly III.'))) : null,
    formEl,
    h('details', { class: 'card', open: !replacing },
      h('summary', null, 'How to get a token'),
      h('ol', { class: 'prose' },
        h('li', null, 'Open Firefly III in your browser and go to ', h('b', null, 'Options → Profile → OAuth'), '.'),
        h('li', null, 'Under ', h('b', null, 'Personal Access Tokens'), ', choose ', h('b', null, 'Create new token'), ' and name it “Mothra”.'),
        h('li', null, 'Copy the long token and paste it above.'))),
    !replacing ? h('details', { class: 'card' }, h('summary', null, 'Moving from another phone?'),
      h('p', { class: 'muted small' }, 'Import a Mothra backup to bring back your templates, aliases, settings and cached accounts. You still need to paste a token afterwards.'),
      backupCard()) : null);
}

// --------------------------------------------------------------- settings

function viewSettings() {
  const st = S.settings;
  st.shops ||= {};
  const acctSelect = (value, onChange, placeholder = 'None') => {
    const sel = h('select', { onchange: (e) => onChange(e.target.value) },
      h('option', { value: '' }, placeholder),
      accountGroups(S.ref, OWN, st.favoriteAccounts).map((g) => h('optgroup', { label: g.label }, g.accounts.map((a) => h('option', { value: a.id }, a.name)))));
    sel.value = value || '';
    return sel;
  };
  const toggle = (key, label, small) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked: !!st[key], onchange: async (e) => { st[key] = e.target.checked; await saveSettings(); } }),
    h('span', null, h('b', null, label), small ? h('small', null, small) : null));
  const fld = (label, input) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input);

  const shopSection = (id, shop) => {
    const cfg = (st.shops[id] ||= {});
    const save = async (key, value) => { cfg[key] = value; await saveSettings(); };
    const text = (key, placeholder, list, fallback = '') => h('input', { type: 'text', value: cfg[key] ?? fallback, placeholder, list, onchange: (e) => save(key, e.target.value.trim()) });
    const payee = h('select', { onchange: (e) => save('payee', e.target.value) },
      h('option', { value: 'app' }, `“${shop.name}” for every order`),
      h('option', { value: 'store' }, 'The store name (e.g. Watsons Official Store)'));
    payee.value = cfg.payee || 'app';
    return h('section', { class: 'card' },
      h('h3', null, `${shop.name} scans`),
      fld('Pay with (account)', acctSelect(cfg.accountId, (v) => save('accountId', v), 'Ask each time')),
      fld('Payee', payee),
      fld('Default category', text('category', 'e.g. Shopping', 'set-cat')),
      fld('Tags', text('tags', shop.tag, null, shop.tag)));
  };

  const aliasList = h('ul', { class: 'list' }, S.aliases.map((a) => h('li', null, h('button', { class: 'list-item', onclick: () => editAlias(a) },
    h('span', { class: 'li-main' }, h('span', { class: 'li-title' }, a.pattern), h('span', { class: 'li-sub' }, `→ ${a.account || '—'}${a.category ? ` · ${a.category}` : ''}${a.tags ? ` · ${a.tags}` : ''}`))))));

  const tokenLine = h('p', { class: 'muted small' }, 'Token: …');
  tokenInfo().then((info) => {
    tokenLine.textContent = info ? `Token: encrypted on this phone since ${new Date(info.savedAt).toLocaleDateString()}. It can't be viewed or exported.` : 'Token: none stored.';
  });

  return page('Settings', {},
    h('datalist', { id: 'set-cat' }, S.ref.categories.map((c) => h('option', { value: c }))),
    h('section', { class: 'card' },
      h('h3', null, 'Connection'),
      h('p', { class: 'small' }, S.conn.base, h('br'), h('span', { class: 'muted' }, `Firefly III ${S.conn.version || ''}${S.conn.email ? ` · ${S.conn.email}` : ''}`)),
      tokenLine,
      h('div', { class: 'row gap wrap' },
        h('a', { class: 'btn ghost', href: '#/setup' }, 'Change address or token'),
        h('button', { class: 'btn ghost', onclick: async () => { await refreshRef(); route(); } }, 'Reload accounts & categories')),
      h('p', { class: 'muted small' }, S.ref.fetchedAt ? `Accounts and categories last loaded ${new Date(S.ref.fetchedAt).toLocaleString()}` : 'Accounts not loaded yet')),
    h('section', { class: 'card' },
      h('h3', null, 'Saving'),
      fld('Default account for new transactions', acctSelect(st.defaultAccountId, async (v) => { st.defaultAccountId = v; await saveSettings(); })),
      toggle('applyRules', 'Run my Firefly rules', 'Firefly applies your rules to everything saved from this app.'),
      toggle('dupCheck', 'Block duplicates', 'Firefly refuses exact duplicates, and scans with a reference number are checked first.'),
      toggle('attachScreenshots', 'Attach screenshots by default', 'Upload the scanned image to the transaction.')),
    favoritesCard(),
    Object.entries(SHOPS).map(([id, shop]) => shopSection(id, shop)),
    h('section', { class: 'card' },
      h('div', { class: 'row between' }, h('h3', null, 'Payee aliases'), h('button', { class: 'btn ghost sm', onclick: () => editAlias(null) }, icon('plus', 16), 'Add')),
      h('p', { class: 'muted small' }, 'When a scan mentions this text, fill in the account, category and tags for you. Example: “BPI EXPRESS CARD” → your credit-card account. Works for shop store names too.'),
      S.aliases.length ? aliasList : h('p', { class: 'muted small' }, 'None yet. They are also created when you tick “Remember” while saving a scan.')),
    backupCard(),
    h('section', { class: 'card' },
      h('h3', null, 'Offline'),
      h('p', { class: 'muted small' }, 'The app itself works offline once installed. The OCR engine downloads on your first scan; download it now so scanning works without a connection too.'),
      h('button', { class: 'btn ghost', onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Downloading…';
        try { const { warmUp } = await import('./ocr.js'); await warmUp(); b.textContent = 'OCR ready offline'; } catch (err) { b.disabled = false; b.textContent = 'Download OCR engine'; toast(err.message, { kind: 'bad' }); }
      } }, 'Download OCR engine')),
    h('section', { class: 'card' },
      h('h3', null, 'Danger zone'),
      h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn ghost danger-text', onclick: async () => {
          if (!(await confirmDialog('Remove the access token from this phone? Templates and everything else stay. You will need to paste a token again.', { ok: 'Remove token', danger: true }))) return;
          await clearToken();
          S.api = null;
          go('#/setup');
        } }, 'Remove token'),
        h('button', { class: 'btn danger', onclick: async () => {
          if (!(await confirmDialog('Remove the token, templates, aliases, cached accounts and waiting transactions from this phone? Nothing in Firefly is touched. Export a backup first if you want to keep them.', { ok: 'Remove everything', danger: true }))) return;
          await wipeAll();
          Object.assign(S, { conn: null, api: null, settings: { ...DEFAULT_SETTINGS }, ref: { accounts: [], categories: [], budgets: [], tags: [], fetchedAt: 0 }, aliases: [], templates: [], recent: [], outboxCount: 0, scan: null });
          go('#/setup');
        } }, 'Clear this phone'))),
    h('p', { class: 'muted small center' }, `Mothra ${VERSION} · `, h('a', { href: 'https://github.com/pjolayres/mothra', target: '_blank', rel: 'noopener' }, 'source')));
}

// Favorite accounts are listed first wherever you pick an account or payee.
function favoritesCard() {
  const st = S.settings;
  const kinds = [['asset', 'Asset accounts'], ['liability', 'Liabilities'], ['expense', 'Expense accounts'], ['revenue', 'Revenue accounts']];
  const save = async (ids) => {
    st.favoriteAccounts = ids;
    await saveSettings();
    card.replaceWith(favoritesCard()); // redraw in place, without jumping to the top
  };
  const card = h('section', { class: 'card', id: 'favorites' },
    h('h3', null, 'Favorite accounts'),
    h('p', { class: 'muted small' }, 'Favorites are listed first when you pick an account or payee, in the order you add them.'),
    !S.ref.accounts.length ? h('p', { class: 'muted small' }, 'Load your accounts first.') : null,
    kinds.map(([type, label]) => {
      const list = S.ref.accounts.filter((a) => a.active && a.type === type);
      if (!list.length) return null;
      const favs = (st.favoriteAccounts || []).map((id) => list.find((a) => a.id === id)).filter(Boolean);
      const others = list.filter((a) => !favs.includes(a)).sort((a, b) => a.name.localeCompare(b.name));
      return h('div', { class: 'fav-group' },
        h('div', { class: 'field-label' }, label),
        favs.length ? h('ul', { class: 'fav-list' }, favs.map((a) => h('li', null,
          h('span', { class: 'fav-name' }, a.name),
          h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': `Remove ${a.name} from favorites`, onclick: () => save((st.favoriteAccounts || []).filter((id) => id !== a.id)) }, icon('x', 16))))) : null,
        others.length ? (() => {
          const sel = h('select', { 'aria-label': `Add a favorite: ${label.toLowerCase()}`, onchange: (e) => { if (e.target.value) save([...(st.favoriteAccounts || []), e.target.value]); } },
            h('option', { value: '' }, favs.length ? 'Add another…' : 'Add a favorite…'),
            others.map((a) => h('option', { value: a.id }, a.name)));
          return sel;
        })() : null);
    }));
  return card;
}

function editAlias(a) {
  const isNew = !a;
  a = a ? { ...a } : { id: uid(), pattern: '', account: '', category: '', budget: '', tags: '', description: '' };
  const allNames = S.ref.accounts.filter((x) => x.active).map((x) => x.name);
  const inp = (key, label, attrs = {}) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label),
    h('input', { type: 'text', value: a[key] || '', oninput: (e) => { a[key] = e.target.value; }, ...attrs }));
  const dlg = h('dialog', { class: 'dialog wide' },
    h('h3', null, isNew ? 'New payee alias' : 'Edit payee alias'),
    h('datalist', { id: 'al-acct' }, allNames.map((n) => h('option', { value: n }))),
    h('datalist', { id: 'al-cat' }, S.ref.categories.map((n) => h('option', { value: n }))),
    h('datalist', { id: 'al-bud' }, S.ref.budgets.map((b) => h('option', { value: b.name }))),
    inp('pattern', 'When the screenshot contains', { placeholder: 'BPI EXPRESS CARD' }),
    inp('account', 'Use this account / payee', { list: 'al-acct', placeholder: 'Your card account, or an expense name' }),
    inp('description', 'Description (optional)'),
    inp('category', 'Category (optional)', { list: 'al-cat' }),
    inp('budget', 'Budget (optional)', { list: 'al-bud' }),
    inp('tags', 'Tags (optional)', { placeholder: 'comma, separated' }),
    h('div', { class: 'row between' },
      !isNew ? h('button', { class: 'btn danger', onclick: async () => { S.aliases = S.aliases.filter((x) => x.id !== a.id); await saveAliases(); dlg.close(); route(); } }, 'Delete') : h('span'),
      h('div', { class: 'row gap' },
        h('button', { class: 'btn ghost', onclick: () => dlg.close() }, 'Cancel'),
        h('button', { class: 'btn primary', onclick: async () => {
          if (!a.pattern.trim() || !a.account.trim()) { toast('Fill in the text to look for and the account.', { kind: 'bad' }); return; }
          a.pattern = a.pattern.trim();
          S.aliases = isNew ? [...S.aliases, a] : S.aliases.map((x) => (x.id === a.id ? a : x));
          await saveAliases();
          dlg.close();
          route();
        } }, 'Save'))));
  dlg.addEventListener('close', () => setTimeout(() => dlg.remove(), 50));
  document.body.append(dlg);
  dlg.showModal();
}

// ----------------------------------------------------------------- outbox

function viewOutbox(params) {
  const holder = h('div', null, h('p', { class: 'muted' }, 'Loading…'));
  outDb.all().then((items) => {
    items.sort((a, b) => a.createdAt - b.createdAt);
    if (params.get('edit')) {
      const it = items.find((x) => x.id === params.get('edit'));
      if (it) {
        const model = modelFromSplits(it.payload.transactions, it.payload.group_title, S.ref);
        const form = transactionForm({
          model, ref: S.ref, mode: 'new', recentDescriptions: recentDescriptions(), suggest: suggestFor, favorites: S.settings.favoriteAccounts,
          onSubmit: async (m, ext) => {
            const r = await submitModel(m, { attachments: [...(it.attachments || []), ...fileAttachments(ext.files)] });
            if (r.cancelled) return;
            await outDb.del(it.id);
            await countOutbox();
            toast(r.saved ? 'Saved to Firefly' : 'Still offline, kept for later');
            go('#/outbox');
          },
        });
        holder.replaceChildren(form.el);
        return;
      }
    }
    holder.replaceChildren(...[
      items.length ? h('div', { class: 'row gap' }, h('button', { class: 'btn primary', disabled: navigator.onLine === false, onclick: flushOutbox }, 'Send now')) : null,
      items.length ? h('ul', { class: 'list' }, items.map((it) => h('li', { class: 'card' },
        h('div', { class: 'li-title' }, it.summary),
        h('div', { class: 'li-sub' }, `Waiting since ${new Date(it.createdAt).toLocaleString()}`),
        it.lastError ? h('div', { class: 'notice error small' }, `Firefly said: ${it.lastError}`) : null,
        h('div', { class: 'row end gap' },
          h('a', { class: 'btn ghost sm', href: `#/outbox?edit=${it.id}` }, 'Edit'),
          h('button', { class: 'btn ghost sm danger-text', onclick: async () => {
            if (await confirmDialog('Discard this transaction? It was never sent to Firefly.', { ok: 'Discard', danger: true })) { await outDb.del(it.id); await countOutbox(); route(); }
          } }, 'Discard'))))) : h('p', { class: 'muted' }, 'Nothing waiting. Everything is in Firefly.'),
    ].filter(Boolean));
  });
  return page('Waiting to send', { back: params.get('edit') ? '#/outbox' : '#/' }, holder);
}

// ---------------------------------------------------------- service worker

// Updates: the service worker re-checks the app's files when the app starts
// or returns to the foreground, and says UPDATE_READY once a complete new copy
// is downloaded (see the top of sw.js).
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  let offered = false;
  const sw = navigator.serviceWorker;
  sw.addEventListener('message', (e) => {
    if (e.data?.type === 'UPDATE_READY' && !offered) {
      offered = true;
      toast('A new version of Mothra is ready.', { action: 'Update', ms: 15000, onAction: () => sw.controller?.postMessage({ type: 'APPLY_UPDATE' }) });
    }
    if (e.data?.type === 'UPDATE_APPLIED') location.reload();
  });
  let lastCheck = 0;
  const check = () => {
    if (!navigator.onLine || Date.now() - lastCheck < 60_000) return;
    lastCheck = Date.now();
    sw.controller?.postMessage({ type: 'CHECK_UPDATE' });
  };
  sw.register('./sw.js').then((reg) => {
    sw.ready.then(check);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      reg.update().catch(() => {}); // picks up a changed sw.js
      check(); // picks up changed app files
    });
  }).catch(() => { /* http or unsupported: app still works online */ });
}

boot().catch((e) => {
  view().replaceChildren(h('div', { class: 'notice error' }, `Failed to start: ${e.message}`));
  console.error(e);
});

export { ApiError };

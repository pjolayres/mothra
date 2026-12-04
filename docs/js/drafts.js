// Form models, OCR findings -> drafts, and drafts -> Firefly payloads.
//
// A form model looks like:
// { type: 'withdrawal'|'deposit'|'transfer', date: 'YYYY-MM-DDTHH:mm', title,
//   accountId,   // your own account: source of a withdrawal/transfer, destination of a deposit
//   account2Id,  // transfer destination
//   splits: [{ description, amount, counterparty, category, budget, tags, notes }],
//   externalId, meta: { profile, payeeRaw, pages, warnings } }

import { evalAmount, toFireflyDate, fromFireflyDate } from './util.js';

export const OWN = ['asset', 'liability'];

export function emptySplit() {
  return { description: '', amount: '', counterparty: '', category: '', budget: '', tags: '', notes: '' };
}

export function emptyModel(settings = {}) {
  return { type: 'withdrawal', date: '', title: '', accountId: settings.defaultAccountId || '', account2Id: '', splits: [emptySplit()], externalId: '', meta: null };
}

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function matchAlias(text, aliases = []) {
  const t = norm(text);
  if (!t) return null;
  let best = null;
  for (const a of aliases) {
    const p = norm(a.pattern);
    if (p && t.includes(p) && (!best || p.length > norm(best.pattern).length)) best = a;
  }
  return best;
}

export function findAccountByName(name, ref, types) {
  const n = norm(name);
  if (!n) return null;
  return ref.accounts.find((a) => a.active && (!types || types.includes(a.type)) && norm(a.name) === n) || null;
}

export function matchOwnAccount(name, last4, ref) {
  const own = ref.accounts.filter((a) => a.active && OWN.includes(a.type));
  const n = norm(name);
  if (n) {
    const exact = own.find((a) => norm(a.name) === n);
    if (exact) return exact;
  }
  if (last4) {
    const byNum = own.find((a) => (a.number || '').replace(/\s/g, '').endsWith(last4) || (a.iban || '').replace(/\s/g, '').endsWith(last4));
    if (byNum) return byNum;
  }
  if (n) {
    const contains = own.find((a) => norm(a.name).includes(n) || n.includes(norm(a.name)));
    if (contains) return contains;
    const words = new Set(n.split(' '));
    let best = null;
    for (const a of own) {
      const aw = norm(a.name).split(' ');
      const common = aw.filter((w) => words.has(w)).length;
      const score = common / Math.max(aw.length, words.size);
      if (score >= 0.5 && (!best || score > best.score)) best = { a, score };
    }
    if (best) return best.a;
  }
  return null;
}

// Turns one multi-split draft (e.g. a shop order list) into one draft per split.
export function explodeDraft(d) {
  const app = (d.meta?.label || '').split(' · ')[0];
  return d.splits.map((s) => ({
    ...d,
    title: '',
    splits: [{ ...s }],
    meta: {
      ...d.meta,
      label: `${app ? app + ' · ' : ''}${s._store || s.description}`,
      warnings: (d.meta?.warnings || []).filter((w) => !s._store || w.startsWith(s._store) || (app && w.startsWith(app))),
    },
  }));
}

// ---------------------------------------------------- model -> Firefly payload

export function splitTags(s) {
  return (s || '').split(',').map((t) => t.trim()).filter(Boolean);
}

export function validateModel(m, ref, { template = false } = {}) {
  const errs = [];
  if (!template && !m.accountId) errs.push(m.type === 'deposit' ? 'Choose the account the money goes into.' : 'Choose the account the money comes from.');
  if (m.type === 'transfer' && !template) {
    if (!m.account2Id) errs.push('Choose the account the money goes to.');
    if (m.account2Id && m.account2Id === m.accountId) errs.push('From and To must be different accounts.');
  }
  m.splits.forEach((s, i) => {
    const tag = m.splits.length > 1 ? `Split ${i + 1}: ` : '';
    if (!template || s.amount) {
      const v = evalAmount(s.amount);
      if (!template && (v == null || v <= 0)) errs.push(`${tag}enter an amount above zero.`);
      if (template && s.amount && v == null) errs.push(`${tag}the amount isn't a number.`);
    }
    if (!template && !s.description.trim()) errs.push(`${tag}add a description.`);
  });
  return errs;
}

export function buildPayload(m, ref, settings = {}) {
  const own = (id) => ref.accounts.find((a) => a.id === String(id));
  const lia = (name, types) => findAccountByName(name, ref, types);
  const transactions = m.splits.map((s, i) => {
    const t = {
      type: m.type,
      date: toFireflyDate(m.date),
      amount: evalAmount(s.amount).toFixed(2),
      description: s.description.trim(),
      order: i,
    };
    if (m.type === 'withdrawal') {
      t.source_id = String(m.accountId);
      const known = lia(s.counterparty, ['liability', 'expense']);
      if (known) t.destination_id = known.id;
      else if (s.counterparty.trim()) t.destination_name = s.counterparty.trim();
      if (s.budget) {
        const b = ref.budgets.find((x) => x.name.toLowerCase() === s.budget.toLowerCase());
        if (b) t.budget_id = b.id; else t.budget_name = s.budget;
      }
    } else if (m.type === 'deposit') {
      t.destination_id = String(m.accountId);
      const known = lia(s.counterparty, ['liability', 'revenue']);
      if (known) t.source_id = known.id;
      else if (s.counterparty.trim()) t.source_name = s.counterparty.trim();
    } else {
      t.source_id = String(m.accountId);
      t.destination_id = String(m.account2Id);
    }
    if (s.category.trim()) t.category_name = s.category.trim();
    const tags = splitTags(s.tags);
    if (tags.length) t.tags = tags;
    if (s.notes.trim()) t.notes = s.notes.trim();
    if (i === 0 && m.externalId) t.external_id = m.externalId;
    if (own(m.accountId)?.currency) t.currency_code = own(m.accountId).currency;
    return t;
  });
  return {
    error_if_duplicate_hash: settings.dupCheck !== false,
    apply_rules: settings.applyRules !== false,
    fire_webhooks: true,
    group_title: m.splits.length > 1 ? (m.title.trim() || m.splits[0].description.trim()) : null,
    transactions,
  };
}

// Firefly shows cash accounts as "(cash)"; don't turn that into a new payee.
export function cleanCounterparty(name) {
  return name && !/^\(.*\)$/.test(name.trim()) ? name : '';
}

// Firefly splits (from the API or a stored payload) -> form model
export function modelFromSplits(splits, title = '') {
  const first = splits[0];
  const type = first.type === 'deposit' ? 'deposit' : first.type === 'transfer' ? 'transfer' : 'withdrawal';
  return {
    type,
    date: first.date ? fromFireflyDate(first.date) : '',
    title: title || '',
    accountId: String(type === 'deposit' ? first.destination_id ?? '' : first.source_id ?? ''),
    account2Id: type === 'transfer' ? String(first.destination_id ?? '') : '',
    splits: splits.map((s) => ({
      description: s.description || '',
      amount: s.amount != null ? String(parseFloat(s.amount)) : '',
      counterparty: cleanCounterparty(type === 'withdrawal' ? s.destination_name : type === 'deposit' ? s.source_name : ''),
      category: s.category_name || '',
      budget: s.budget_name || '',
      tags: (s.tags || []).join(', '),
      notes: s.notes || '',
    })),
    externalId: '',
    meta: null,
  };
}

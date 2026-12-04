// Form models, OCR findings -> drafts, and drafts -> Firefly payloads.
//
// A form model looks like:
// { type: 'withdrawal'|'deposit'|'transfer', date: 'YYYY-MM-DDTHH:mm', title,
//   accountId,   // your own account: source of a withdrawal/transfer, destination of a deposit
//   account2Id,  // transfer destination
//   splits: [{ description, amount,          // amount is in the currency of accountId
//              foreignAmount, foreignCurrency, // optional, e.g. '4000' and 'JPY'
//              counterparty,                  // payee name (expense/revenue account or liability)
//              category, budget, bill, piggyBank, tags, notes }],  // names; tags comma-separated
//   externalId, meta: { profile, payeeRaw, pages, warnings } }
// Templates saved before a field existed simply lack it: read fields with `|| ''`.

import { evalAmount, toFireflyDate, fromFireflyDate } from './util.js';

export const OWN = ['asset', 'liability'];

export function emptySplit() {
  return { description: '', amount: '', foreignAmount: '', foreignCurrency: '', counterparty: '', category: '', budget: '', bill: '', piggyBank: '', tags: '', notes: '' };
}

// Firefly's default ("primary") currency, as cached by api.js fetchRef().
export function defaultCurrency(ref) {
  return ref.defaultCurrency || ref.accounts?.find((a) => OWN.includes(a.type) && a.currency)?.currency || 'PHP';
}

export function accountCurrency(ref, id) {
  return (id && ref.accounts?.find((a) => a.id === String(id))?.currency) || defaultCurrency(ref);
}

export function currencyName(ref, code) {
  const c = ref.currencies?.find((x) => x.code === code);
  if (c?.name) return c.name;
  try { return new Intl.DisplayNames(undefined, { type: 'currency' }).of(code) || code; } catch { return code; }
}

const GROUP_LABELS = { asset: 'Asset accounts', liability: 'Liabilities', expense: 'Expense accounts', revenue: 'Revenue accounts' };

/**
 * Active accounts of the given types for a dropdown: your favorites first (in
 * the order you added them), then one group per type. Asset accounts and
 * liabilities keep Firefly's order; expense and revenue accounts are sorted.
 * @returns {{ label: string, accounts: object[] }[]}
 */
export function accountGroups(ref, types, favorites = []) {
  const active = ref.accounts.filter((a) => a.active && types.includes(a.type));
  const fav = favorites.map((id) => active.find((a) => a.id === String(id))).filter(Boolean);
  const favIds = new Set(fav.map((a) => a.id));
  const groups = types.map((t) => {
    const list = active.filter((a) => a.type === t && !favIds.has(a.id));
    if (t === 'expense' || t === 'revenue') list.sort((a, b) => a.name.localeCompare(b.name));
    return { label: GROUP_LABELS[t] || t, accounts: list };
  });
  return [{ label: 'Favorites', accounts: fav }, ...groups].filter((g) => g.accounts.length);
}

// Payees you can pick for a withdrawal ("Paid to") or deposit ("Received from").
export const PAYEE_TYPES = { withdrawal: ['expense', 'liability'], deposit: ['revenue', 'liability'] };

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
  const cur = accountCurrency(ref, m.accountId);
  // A transfer between accounts in different currencies needs the amount that arrives.
  const arrives = m.type === 'transfer' && m.accountId && m.account2Id ? accountCurrency(ref, m.account2Id) : null;
  m.splits.forEach((s, i) => {
    const tag = m.splits.length > 1 ? `Split ${i + 1}: ` : '';
    if (!template || s.amount) {
      const v = evalAmount(s.amount);
      if (!template && (v == null || v <= 0)) errs.push(`${tag}enter an amount above zero.`);
      if (template && s.amount && v == null) errs.push(`${tag}the amount isn't a number.`);
    }
    if (!template && !s.description.trim()) errs.push(`${tag}add a description.`);
    const fx = s.foreignCurrency || '';
    const fxAmount = (s.foreignAmount || '').trim();
    if (fx || fxAmount) {
      const fv = evalAmount(fxAmount);
      if (!fx) errs.push(`${tag}choose the currency of the foreign amount, or clear it.`);
      else if (fx === cur) errs.push(`${tag}the foreign currency must differ from the account's (${cur}).`);
      if (fxAmount && (fv == null || fv <= 0)) errs.push(`${tag}the foreign amount isn't a number above zero.`);
      else if (!fxAmount && fx && !template) errs.push(`${tag}enter the amount in ${fx}.`);
    }
    if (!template && arrives && arrives !== cur && fx !== arrives) {
      errs.push(`${tag}the accounts use different currencies. Enter the amount that arrives in ${arrives} as the foreign amount.`);
    }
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
      if (s.bill) { // Firefly calls these subscriptions now; bill_id still works on every 6.x
        const b = (ref.bills || []).find((x) => x.name.toLowerCase() === s.bill.toLowerCase());
        if (b) t.bill_id = b.id; else t.bill_name = s.bill;
      }
    } else if (m.type === 'deposit') {
      t.destination_id = String(m.accountId);
      const known = lia(s.counterparty, ['liability', 'revenue']);
      if (known) t.source_id = known.id;
      else if (s.counterparty.trim()) t.source_name = s.counterparty.trim();
    } else {
      t.source_id = String(m.accountId);
      t.destination_id = String(m.account2Id);
      if (s.piggyBank) { // piggy banks only work with transfers
        const p = (ref.piggyBanks || []).find((x) => x.name.toLowerCase() === s.piggyBank.toLowerCase());
        if (p) t.piggy_bank_id = p.id; else t.piggy_bank_name = s.piggyBank;
      }
    }
    if ((s.category || '').trim()) t.category_name = s.category.trim();
    const tags = splitTags(s.tags);
    if (tags.length) t.tags = tags;
    if ((s.notes || '').trim()) t.notes = s.notes.trim();
    if (i === 0 && m.externalId) t.external_id = m.externalId;
    if (own(m.accountId)?.currency) t.currency_code = own(m.accountId).currency;
    const fv = s.foreignCurrency ? evalAmount(s.foreignAmount) : null;
    if (fv != null) {
      t.foreign_currency_code = s.foreignCurrency;
      t.foreign_amount = fv.toFixed(2);
    }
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

// Firefly splits (from the API or a stored payload) -> form model. Payloads
// waiting in the outbox may only carry ids; `ref` turns those back into names.
export function modelFromSplits(splits, title = '', ref = null) {
  const first = splits[0];
  const type = first.type === 'deposit' ? 'deposit' : first.type === 'transfer' ? 'transfer' : 'withdrawal';
  const byId = (list, id) => (id != null && list?.find((x) => x.id === String(id))?.name) || '';
  const payee = (name, id) => cleanCounterparty(name || byId(ref?.accounts, id));
  return {
    type,
    date: first.date ? fromFireflyDate(first.date) : '',
    title: title || '',
    accountId: String(type === 'deposit' ? first.destination_id ?? '' : first.source_id ?? ''),
    account2Id: type === 'transfer' ? String(first.destination_id ?? '') : '',
    splits: splits.map((s) => {
      const hasFx = s.foreign_amount != null && s.foreign_currency_code && parseFloat(s.foreign_amount) !== 0;
      return {
        description: s.description || '',
        amount: s.amount != null ? String(parseFloat(s.amount)) : '',
        foreignAmount: hasFx ? String(Math.abs(parseFloat(s.foreign_amount))) : '',
        foreignCurrency: hasFx ? s.foreign_currency_code : '',
        counterparty: type === 'withdrawal' ? payee(s.destination_name, s.destination_id) : type === 'deposit' ? payee(s.source_name, s.source_id) : '',
        category: s.category_name || '',
        budget: s.budget_name || byId(ref?.budgets, s.budget_id),
        bill: s.subscription_name || s.bill_name || byId(ref?.bills, s.subscription_id ?? s.bill_id),
        piggyBank: s.piggy_bank_name || byId(ref?.piggyBanks, s.piggy_bank_id),
        tags: (s.tags || []).join(', '),
        notes: s.notes || '',
      };
    }),
    externalId: '',
    meta: null,
  };
}

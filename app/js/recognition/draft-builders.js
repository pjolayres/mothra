// Turn parsed findings into form drafts (see drafts.js for the model shape).
// Profiles call these so similar screens from different apps produce the same
// kind of transaction.

import { matchAlias, matchOwnAccount, findAccountByName } from '../drafts.js';
import { titleCase } from '../util.js';
import { SHOPS } from './shops.js';

function money(n) { return Number(n).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function shopSettings(settings, shopId) {
  const shop = SHOPS[shopId] || { name: shopId, tag: shopId };
  const s = settings.shops?.[shopId] || {};
  return {
    name: shop.name,
    accountId: s.accountId || settings.defaultAccountId || '',
    payee: s.payee || 'app',
    category: s.category || '',
    budget: s.budget || '',
    tags: s.tags ?? shop.tag,
  };
}

/**
 * Orders from a shop's order list → one withdrawal with one split per order.
 * @param {object[]} orders  from blocks/order-cards.js, each with a `page` index
 */
export function ordersDraft(orders, { shopId, profile, ctx }) {
  const { settings, aliases, now } = ctx;
  const shop = shopSettings(settings, shopId);
  const warnings = [];
  const splits = orders.map((o) => {
    const first = o.items[0] || { title: '', qty: 1 };
    const visibleQty = o.items.reduce((s, i) => s + (i.qty || 1), 0);
    let description = first.title || `${o.store} order`;
    if (first.qty > 1) description += ` ×${first.qty}`;
    if (o.items.length > 1) description += ` + ${o.items.length - 1} more`;
    let amount = o.total;
    if (amount == null) {
      amount = o.items.reduce((s, i) => s + (i.unitPrice || 0) * (i.qty || 1), 0) || '';
      warnings.push(`${o.store}: the order total wasn't in the screenshot, so the item price is used (vouchers and shipping not included).`);
    }
    const notes = [`${shop.name} · ${o.store}${o.status ? ` · ${o.status}` : ''}`];
    for (const it of o.items) {
      notes.push(`- ${it.qty || 1} × ${it.title || '(item)'}${it.variant ? ` (${it.variant})` : ''}${it.unitPrice != null ? ` @ ₱${money(it.unitPrice)}` : ''}${it.listPrice ? ` (was ₱${money(it.listPrice)})` : ''}`);
    }
    if (o.count != null) notes.push(`Order total ₱${money(o.total ?? amount)} for ${plural(o.count, 'item')}`);
    const hidden = (o.count ?? visibleQty) - visibleQty;
    if (o.hiddenItems || hidden > 0) {
      if (hidden > 0) {
        notes.push(`${plural(hidden, 'item')} hidden behind "View More"`);
        warnings.push(`${o.store}: ${plural(hidden, 'item')} hidden behind "View More". The amount is the full order total, but the description only names the first item.`);
      }
    }
    const alias = matchAlias(o.store, aliases);
    return {
      description,
      amount: amount === '' ? '' : String(amount),
      counterparty: alias?.account || (shop.payee === 'store' ? o.store : shop.name),
      category: alias?.category || shop.category,
      budget: alias?.budget || shop.budget,
      tags: [shop.tags, alias?.tags].filter(Boolean).join(', '),
      notes: notes.join('\n'),
      _store: o.store,
    };
  });
  warnings.unshift(`${shop.name}'s order list doesn't show when you paid, so the date is set to now. Change it if needed.`);
  return {
    type: 'withdrawal',
    date: now,
    title: `${shop.name} (${plural(orders.length, 'order')})`,
    accountId: shop.accountId,
    account2Id: '',
    splits,
    externalId: '',
    meta: { profile: profile.id, label: `${shop.name} · ${plural(orders.length, 'order')}`, pages: [...new Set(orders.map((o) => o.page))], warnings, splittable: true },
  };
}

/** A payment / transfer confirmation (blocks/labeled-fields.js) → one transaction. */
export function paymentDraft(r, { profile, ctx }) {
  const { settings, ref, aliases, now } = ctx;
  const warnings = [];
  const from = matchOwnAccount(r.from, r.fromLast4, ref);
  if (r.from && !from) warnings.push(`Couldn't match “${r.from}”${r.fromLast4 ? ` (…${r.fromLast4})` : ''} to one of your Firefly accounts. Pick it below.`);
  const alias = matchAlias(r.payee, aliases);
  const nicePayee = titleCase(r.payee || 'Unknown payee');
  let type = 'withdrawal';
  let account2Id = '';
  let counterparty = alias?.account || nicePayee;
  const target = alias?.account ? findAccountByName(alias.account, ref) : null;
  if (target?.type === 'asset') { type = 'transfer'; account2Id = target.id; counterparty = ''; }
  if (!alias && r.payee) warnings.push(`New payee “${r.payee}”. Choose where it should go, and keep “Remember” ticked so it's automatic next time.`);
  if (!r.amount) warnings.push('No amount found. Please enter it.');
  if (!r.date) warnings.push('No date found, so it is set to now.');
  const label = r.channel || profile.app;
  const notes = [
    `${label} payment${r.ref ? ` · ${r.refLabel || 'Ref'} ${r.ref}` : ''}`,
    r.payee ? `Paid to: ${r.payee}${r.payeeLast4 ? ` (ending ${r.payeeLast4})` : ''}` : null,
    r.from ? `From: ${r.from}${r.fromLast4 ? ` (ending ${r.fromLast4})` : ''}` : null,
  ].filter(Boolean).join('\n');
  return {
    type,
    date: r.date || now,
    title: '',
    accountId: from?.id || settings.defaultAccountId || '',
    account2Id,
    splits: [{
      description: alias?.description || `Payment to ${target ? target.name : nicePayee}`,
      _auto: !alias?.description,
      amount: r.amount != null ? String(r.amount) : '',
      counterparty,
      category: alias?.category || '',
      budget: alias?.budget || '',
      tags: [r.channel ? r.channel.toLowerCase() : null, alias?.tags].filter(Boolean).join(', '),
      notes,
    }],
    externalId: r.ref ? `${(r.channel || 'ref').toLowerCase()}:${r.ref}` : '',
    meta: { profile: profile.id, label: `${label} payment`, payeeRaw: r.payee || '', pages: [r.page], warnings },
  };
}

/** Best-effort guess for screens no profile recognised. */
export function guessDraft(g, { profile, ctx }) {
  const { settings, aliases, now } = ctx;
  const alias = matchAlias(g.merchant, aliases);
  return {
    type: 'withdrawal',
    date: g.date || now,
    title: '',
    accountId: settings.defaultAccountId || '',
    account2Id: '',
    splits: [{
      description: alias?.description || g.merchant || '',
      amount: g.amount != null ? String(g.amount) : '',
      counterparty: alias?.account || g.merchant || '',
      category: alias?.category || '',
      budget: alias?.budget || '',
      tags: alias?.tags || '',
      notes: g.ref ? `Ref ${g.ref}` : '',
    }],
    externalId: g.ref ? `ref:${g.ref}` : '',
    meta: { profile: profile.id, label: 'Unrecognised screen', payeeRaw: g.merchant || '', pages: [g.page], warnings: ["This screen wasn't recognised, so only the amount, date and reference were guessed. Please check everything."] },
  };
}

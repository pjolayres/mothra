// The transaction form, used for new transactions, templates and OCR drafts.

import { h, clone, evalAmount, fmtMoney, nowLocal } from './util.js';
import { emptySplit, validateModel, OWN } from './drafts.js';
import { icon } from './icons.js';

const TYPES = [
  ['withdrawal', 'Expense'],
  ['deposit', 'Income'],
  ['transfer', 'Transfer'],
];

export function transactionForm(opts) {
  const { ref, mode = 'new', onSubmit, onSaveAsTemplate, extras = {}, recentDescriptions = [], suggest } = opts;
  const m = clone(opts.model);
  if (!m.date && mode !== 'template') m.date = nowLocal();
  if (!m.splits?.length) m.splits = [emptySplit()];
  const tpl = mode === 'template' ? { name: '', emoji: '', oneTap: false, ...(opts.template || {}) } : null;
  const ext = { remember: !!extras.remember, attach: !!extras.attach };
  const own = ref.accounts.filter((a) => a.active && OWN.includes(a.type));
  const root = h('form', { class: 'txform', novalidate: true });
  let errors = [];
  let busy = false;

  const names = (types) => ref.accounts.filter((a) => a.active && types.includes(a.type)).map((a) => a.name);
  const datalists = () => [
    h('datalist', { id: 'dl-pay-to' }, names(['expense', 'liability']).map((n) => h('option', { value: n }))),
    h('datalist', { id: 'dl-pay-from' }, names(['revenue', 'liability']).map((n) => h('option', { value: n }))),
    h('datalist', { id: 'dl-cat' }, ref.categories.map((n) => h('option', { value: n }))),
    h('datalist', { id: 'dl-tags' }, ref.tags.map((n) => h('option', { value: n }))),
    h('datalist', { id: 'dl-desc' }, recentDescriptions.map((n) => h('option', { value: n }))),
  ];

  function accountSelect(value, onChange, placeholder) {
    const groups = [['asset', 'Accounts'], ['liability', 'Liabilities']];
    const sel = h('select', { onchange: (e) => onChange(e.target.value) },
      h('option', { value: '' }, placeholder),
      groups.map(([t, label]) => {
        const list = own.filter((a) => a.type === t);
        return list.length ? h('optgroup', { label }, list.map((a) => h('option', { value: a.id }, a.name + (a.role === 'ccAsset' ? ' · credit card' : '')))) : null;
      }));
    sel.value = value || '';
    return sel;
  }

  function field(label, input, hint) {
    return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint || null);
  }

  function currency() {
    return own.find((a) => a.id === m.accountId)?.currency || 'PHP';
  }

  function totalText() {
    const sum = m.splits.reduce((s, x) => s + (evalAmount(x.amount) || 0), 0);
    return fmtMoney(sum, currency());
  }

  function splitCard(s, i) {
    const hint = h('span', { class: 'hint' });
    const showHint = () => {
      const v = evalAmount(s.amount);
      hint.textContent = s.amount && /[+\-*/x×]/i.test(s.amount.replace(/^-/, '')) && v != null ? `= ${fmtMoney(v, currency())}` : '';
    };
    showHint();
    const amount = h('input', {
      class: 'amount', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: mode === 'template' ? 'Amount (optional)' : '0.00', value: s.amount,
      oninput: (e) => { s.amount = e.target.value; showHint(); updateTotal(); },
      onblur: (e) => {
        const v = evalAmount(e.target.value);
        if (v != null && /[+*/x×]|\d-\d/i.test(e.target.value)) { s.amount = String(v); e.target.value = s.amount; showHint(); }
      },
    });
    const isWd = m.type === 'withdrawal';
    return h('div', { class: 'split' },
      m.splits.length > 1 ? h('div', { class: 'split-head' },
        h('span', null, `Split ${i + 1}`),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove split', onclick: () => { m.splits.splice(i, 1); render(); } }, icon('x', 18))) : null,
      field('Amount', amount, hint),
      field('Description', h('input', { type: 'text', value: s.description, list: 'dl-desc', autocomplete: 'off', placeholder: 'What was it?', oninput: (e) => { s.description = e.target.value; s._auto = false; },
        onchange: (e) => {
          // Picked a description you've used before: fill the empty fields the same way.
          const hit = suggest?.(e.target.value, m.type);
          if (!hit) return;
          let changed = false;
          for (const k of ['counterparty', 'category', 'budget', 'tags']) if (!s[k] && hit[k]) { s[k] = hit[k]; changed = true; }
          if (i === 0 && !m.accountId && hit.accountId) { m.accountId = hit.accountId; changed = true; }
          if (changed) render();
        } })),
      m.type !== 'transfer' ? field(isWd ? 'Paid to' : 'Received from', h('input', {
        type: 'text', value: s.counterparty, list: isWd ? 'dl-pay-to' : 'dl-pay-from', autocomplete: 'off',
        placeholder: isWd ? 'Store, person or liability' : 'Employer, person…',
        oninput: (e) => { s.counterparty = e.target.value; },
      })) : null,
      field('Category', h('input', { type: 'text', value: s.category, list: 'dl-cat', autocomplete: 'off', placeholder: 'Optional', oninput: (e) => { s.category = e.target.value; } })),
      h('details', { class: 'more', open: !!s.budget && mode === 'template' },
        h('summary', null, 'Budget, tags, notes'),
        isWd ? field('Budget', (() => {
          const sel = h('select', { onchange: (e) => { s.budget = e.target.value; } },
            h('option', { value: '' }, 'No budget'),
            ref.budgets.map((b) => h('option', { value: b.name }, b.name)),
            s.budget && !ref.budgets.some((b) => b.name === s.budget) ? h('option', { value: s.budget }, s.budget) : null);
          sel.value = s.budget || '';
          return sel;
        })()) : null,
        field('Tags', h('input', { type: 'text', value: s.tags, list: 'dl-tags', autocomplete: 'off', placeholder: 'comma, separated', oninput: (e) => { s.tags = e.target.value; } })),
        field('Notes', h('textarea', { rows: 3, oninput: (e) => { s.notes = e.target.value; } }, s.notes))));
  }

  let totalEl;
  function updateTotal() { if (totalEl) totalEl.textContent = totalText(); }

  function render() {
    const warnings = m.meta?.warnings || [];
    const accounts = m.type === 'transfer'
      ? h('div', { class: 'grid2' },
        field('From', accountSelect(m.accountId, (v) => { m.accountId = v; }, 'Choose…')),
        field('To', accountSelect(m.account2Id, (v) => {
          m.account2Id = v;
          // Keep an auto-generated "Payment to …" description in step with the chosen account.
          const s0 = m.splits[0];
          const name = own.find((a) => a.id === v)?.name;
          if (s0?._auto && name && /^Payment to /.test(s0.description)) { s0.description = `Payment to ${name}`; render(); }
        }, 'Choose…')))
      : field(m.type === 'deposit' ? 'Into account' : 'Paid from', accountSelect(m.accountId, (v) => { m.accountId = v; updateTotal(); }, 'Choose account…'));

    totalEl = h('strong', null, totalText());
    const submitLabel = mode === 'template' ? 'Save template' : navigator.onLine === false ? 'Save (sends when online)' : 'Save to Firefly';

    root.replaceChildren(...[
      ...datalists(),
      tpl ? h('div', { class: 'card tpl-card' },
        h('div', { class: 'grid-emoji' },
          field('Icon', h('input', { type: 'text', class: 'emoji-in', value: tpl.emoji, maxlength: 4, placeholder: '☕', oninput: (e) => { tpl.emoji = e.target.value; } })),
          field('Template name', h('input', { type: 'text', value: tpl.name, placeholder: 'e.g. Coffee, Jeepney, Rent', oninput: (e) => { tpl.name = e.target.value; } }))),
        h('label', { class: 'check' },
          h('input', { type: 'checkbox', checked: tpl.oneTap, onchange: (e) => { tpl.oneTap = e.target.checked; } }),
          h('span', null, h('b', null, 'One-tap save'), h('small', null, 'Tapping the template saves it right away (with Undo). Needs an amount and account.')))) : null,
      warnings.length ? h('div', { class: 'notice warn' }, h('ul', null, warnings.map((w) => h('li', null, w)))) : null,
      h('div', { class: 'seg', role: 'tablist' }, TYPES.map(([t, label]) =>
        h('button', { type: 'button', class: `seg-btn ${m.type === t ? 'on' : ''} ${t}`, 'aria-pressed': m.type === t ? 'true' : 'false', onclick: () => { m.type = t; render(); } }, label))),
      h('div', { class: 'card' },
        accounts,
        mode !== 'template' ? field('Date', h('input', { type: 'datetime-local', value: m.date, onchange: (e) => { m.date = e.target.value; } })) : null,
        m.splits.length > 1 ? field('Title for the whole transaction', h('input', { type: 'text', value: m.title, placeholder: 'e.g. Shopee haul', oninput: (e) => { m.title = e.target.value; } })) : null),
      m.splits.map(splitCard),
      h('div', { class: 'row between split-foot' },
        h('button', { type: 'button', class: 'btn ghost', onclick: () => { m.splits.push(emptySplit()); render(); root.querySelectorAll('.split .amount')[m.splits.length - 1]?.focus(); } }, icon('plus', 18), 'Add split'),
        m.splits.length > 1 ? h('span', { class: 'total' }, 'Total ', totalEl) : null),
      m.externalId ? h('p', { class: 'muted small' }, `Reference: ${m.externalId} (used to catch duplicates)`) : null,
      extras.payeeRaw ? h('label', { class: 'check card' },
        h('input', { type: 'checkbox', checked: ext.remember, onchange: (e) => { ext.remember = e.target.checked; } }),
        h('span', null, h('b', null, `Remember “${extras.payeeRaw}”`), h('small', null, 'Next time, fill in the same destination, category, budget and tags automatically.'))) : null,
      extras.canAttach ? h('label', { class: 'check card' },
        h('input', { type: 'checkbox', checked: ext.attach, onchange: (e) => { ext.attach = e.target.checked; } }),
        h('span', null, h('b', null, 'Attach the screenshot'), h('small', null, 'Uploads the image to this transaction in Firefly.'))) : null,
      errors.length ? h('div', { class: 'notice error', role: 'alert' }, h('ul', null, errors.map((e) => h('li', null, e)))) : null,
      h('div', { class: 'actions' },
        onSaveAsTemplate ? h('button', { type: 'button', class: 'btn ghost', onclick: () => onSaveAsTemplate(clone(m)) }, 'Save as template') : null,
        h('button', { type: 'submit', class: 'btn primary grow', disabled: busy }, busy ? 'Saving…' : submitLabel)),
    ].flat().filter(Boolean));
  }

  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    errors = validateModel(m, ref, { template: mode === 'template' });
    if (tpl && !tpl.name.trim()) errors.unshift('Give the template a name.');
    if (errors.length) { render(); root.querySelector('.notice.error')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    busy = true;
    render();
    try {
      await onSubmit(clone(m), { ...ext, template: tpl });
      errors = [];
    } catch (err) {
      errors = [err.message || String(err)];
    } finally {
      busy = false;
      if (root.isConnected) {
        render();
        root.querySelector('.notice.error')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  });

  render();
  return { el: root, getModel: () => clone(m) };
}

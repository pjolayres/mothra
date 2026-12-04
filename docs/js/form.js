// The transaction form, used for new transactions, templates and OCR drafts.
// It follows Firefly III's own form so the two feel the same: split tabs, then
// "Basic transaction information", "Amount information", "Meta information"
// and "Extra information".

import { h, clone, evalAmount, fmtMoney, nowLocal } from './util.js';
import { emptySplit, validateModel, OWN, PAYEE_TYPES, accountGroups, accountCurrency, currencyName } from './drafts.js';
import { tagInput } from './tag-input.js';
import { icon } from './icons.js';

const TYPES = [
  ['withdrawal', 'Expense'],
  ['deposit', 'Income'],
  ['transfer', 'Transfer'],
];
const NEW = '__new__';
let seq = 0;
const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

export function transactionForm(opts) {
  const { ref, mode = 'new', onSubmit, onSaveAsTemplate, extras = {}, recentDescriptions = [], suggest, favorites = [] } = opts;
  const m = clone(opts.model);
  if (!m.date && mode !== 'template') m.date = nowLocal();
  m.splits = (m.splits?.length ? m.splits : [emptySplit()]).map((s) => ({ ...emptySplit(), ...s }));
  const tpl = mode === 'template' ? { name: '', emoji: '', oneTap: false, ...(opts.template || {}) } : null;
  const ext = { remember: !!extras.remember, attach: !!extras.attach };
  const files = []; // picked under "Extra information"
  const newPayee = new WeakSet(); // splits where "New…" was picked for the payee
  let active = 0; // the split tab on show
  let moreOpen = m.splits.some((s) => s.budget || s.bill || s.piggyBank);
  const root = h('form', { class: 'txform', novalidate: true });
  let errors = [];
  let busy = false;
  let totalEl;

  const datalists = () => [
    h('datalist', { id: 'dl-cat' }, ref.categories.map((n) => h('option', { value: n }))),
    h('datalist', { id: 'dl-desc' }, recentDescriptions.map((n) => h('option', { value: n }))),
  ];

  const currency = () => accountCurrency(ref, m.accountId);

  function totalText() {
    return fmtMoney(m.splits.reduce((s, x) => s + (evalAmount(x.amount) || 0), 0), currency());
  }
  function updateTotal() { if (totalEl) totalEl.textContent = totalText(); }

  function card(title, ...content) {
    return h('section', { class: 'card group' }, h('h3', { class: 'group-title' }, title), ...content);
  }

  function field(label, input, ...after) {
    return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, ...after);
  }

  // Your own accounts (asset accounts and liabilities), favorites first.
  function ownSelect(value, onChange, placeholder) {
    const sel = h('select', { onchange: (e) => onChange(e.target.value) },
      h('option', { value: '' }, placeholder),
      accountGroups(ref, OWN, favorites).map((g) => h('optgroup', { label: g.label },
        g.accounts.map((a) => h('option', { value: a.id }, a.name + (a.role === 'ccAsset' ? ' · credit card' : ''))))));
    sel.value = value || '';
    return sel;
  }

  // "Paid to" / "Received from": pick an existing account, or "New…" to type a name.
  function payeeField(s, label) {
    const groups = accountGroups(ref, PAYEE_TYPES[m.type], favorites);
    const all = groups.flatMap((g) => g.accounts);
    const known = s.counterparty.trim() ? all.find((a) => same(a.name, s.counterparty)) : null;
    const isNew = !known && (!!s.counterparty.trim() || newPayee.has(s));
    const kind = m.type === 'withdrawal' ? 'expense' : 'revenue';
    const sel = h('select', {
      onchange: (e) => {
        if (e.target.value === NEW) {
          newPayee.add(s);
          s.counterparty = '';
          render();
          root.querySelector('.payee-new')?.focus();
        } else {
          newPayee.delete(s);
          s.counterparty = all.find((a) => a.id === e.target.value)?.name || '';
          render();
        }
      },
    },
    h('option', { value: '', hidden: true, disabled: true }, 'Choose…'), // placeholder; iOS ignores hidden
    h('option', { value: NEW }, 'New…'),
    groups.map((g) => h('optgroup', { label: g.label }, g.accounts.map((a) => h('option', { value: a.id }, a.name)))));
    sel.value = known ? known.id : isNew ? NEW : '';
    return h('div', { class: 'field' },
      h('label', { class: 'field-stack' }, h('span', { class: 'field-label' }, label), sel),
      isNew ? h('input', {
        type: 'text', class: 'payee-new', value: s.counterparty, autocomplete: 'off', autocapitalize: 'words',
        'aria-label': `New ${kind} account`, placeholder: `Name of the new ${kind} account`,
        oninput: (e) => { s.counterparty = e.target.value; },
      }) : null,
      isNew ? h('span', { class: 'hint' }, 'Firefly creates it when you save.') : null);
  }

  function amountInput({ value, set, cur, cls, placeholder, label, disabled }) {
    const hint = h('span', { class: 'hint' });
    const showHint = (v) => {
      const x = evalAmount(v);
      hint.textContent = v && /[+\-*/x×]/i.test(v.replace(/^-/, '')) && x != null ? `= ${fmtMoney(x, cur())}` : '';
    };
    const input = h('input', {
      class: cls, type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder, value, disabled, 'aria-label': label,
      oninput: (e) => { set(e.target.value); showHint(e.target.value); },
      onblur: (e) => {
        const x = evalAmount(e.target.value);
        if (x != null && /[+*/x×]|\d-\d/i.test(e.target.value)) { e.target.value = String(x); set(e.target.value); showHint(e.target.value); }
      },
    });
    showHint(value);
    return { input, hint };
  }

  // A transfer between accounts in different currencies needs the amount that
  // arrives, which Firefly takes as the foreign amount.
  function syncTransferCurrency() {
    if (m.type !== 'transfer' || !m.accountId || !m.account2Id) return;
    const to = accountCurrency(ref, m.account2Id);
    if (to === currency()) return;
    for (const s of m.splits) if (!s.foreignCurrency) s.foreignCurrency = to;
  }

  // ------------------------------------------------------------- the cards

  function basicCard(s, i) {
    const own = (label, key, onPicked) => field(label, ownSelect(m[key], (v) => { m[key] = v; onPicked?.(v); syncTransferCurrency(); render(); }, 'Choose account…'));
    const accounts = m.type === 'withdrawal'
      ? [own('Paid from', 'accountId'), payeeField(s, 'Paid to')]
      : m.type === 'deposit'
        ? [payeeField(s, 'Received from'), own('Into account', 'accountId')]
        : [own('From', 'accountId'), own('To', 'account2Id', (v) => {
          // Keep an auto-generated "Payment to …" description in step with the chosen account.
          const s0 = m.splits[0];
          const name = ref.accounts.find((a) => a.id === v)?.name;
          if (s0?._auto && name && /^Payment to /.test(s0.description)) s0.description = `Payment to ${name}`;
        })];
    const shared = { withdrawal: ['“Paid from”'], deposit: ['“Into account”'], transfer: ['“From”', '“To”'] }[m.type];
    if (mode !== 'template') shared.push('the date');
    return card('Basic transaction information',
      m.splits.length > 1 ? h('p', { class: 'muted small shared-note' }, `${shared.join(', ').replace(/, ([^,]*)$/, ' and $1')} ${shared.length > 1 ? 'apply' : 'applies'} to every split.`) : null,
      field('Description', h('input', {
        type: 'text', name: 'description', value: s.description, list: 'dl-desc', autocomplete: 'off', placeholder: 'What was it?',
        oninput: (e) => { s.description = e.target.value; s._auto = false; },
        onchange: (e) => {
          // Picked a description you've used before: fill the empty fields the same way.
          const hit = suggest?.(e.target.value, m.type);
          if (!hit) return;
          let changed = false;
          for (const k of ['counterparty', 'category', 'budget', 'tags']) if (!s[k] && hit[k]) { s[k] = hit[k]; changed = true; }
          if (i === 0 && !m.accountId && hit.accountId) { m.accountId = hit.accountId; changed = true; }
          if (changed) render();
        },
      })),
      ...accounts,
      mode !== 'template' ? field('Date', h('input', { type: 'datetime-local', value: m.date, onchange: (e) => { m.date = e.target.value; } })) : null);
  }

  function amountCard(s) {
    const cur = currency();
    const rate = h('span', { class: 'hint' });
    const showRate = () => {
      const a = evalAmount(s.amount);
      const f = s.foreignCurrency ? evalAmount(s.foreignAmount) : null;
      rate.textContent = a > 0 && f > 0 ? `1 ${s.foreignCurrency} = ${Number((a / f).toPrecision(4))} ${cur}` : '';
    };
    const amt = amountInput({
      value: s.amount, cls: 'amount', placeholder: mode === 'template' ? 'Optional' : '0.00', cur: () => cur,
      set: (v) => { s.amount = v; updateTotal(); showRate(); },
    });
    const fxList = (ref.currencies || []).filter((c) => c.code !== cur);
    let fxField = null;
    if (fxList.length || s.foreignCurrency) {
      const fx = amountInput({
        value: s.foreignAmount, cls: 'fx-amount', placeholder: mode === 'template' ? 'Optional' : '0.00', label: 'Foreign amount',
        disabled: !s.foreignCurrency, cur: () => s.foreignCurrency || cur,
        set: (v) => { s.foreignAmount = v; showRate(); },
      });
      const sel = h('select', {
        'aria-label': 'Foreign currency',
        onchange: (e) => {
          s.foreignCurrency = e.target.value;
          if (!s.foreignCurrency) { s.foreignAmount = ''; fx.input.value = ''; fx.hint.textContent = ''; }
          fx.input.disabled = !s.foreignCurrency;
          if (s.foreignCurrency) fx.input.focus();
          showRate();
        },
      },
      h('option', { value: '' }, 'None'),
      fxList.map((c) => h('option', { value: c.code }, `${c.code} · ${c.name}`)),
      s.foreignCurrency && !fxList.some((c) => c.code === s.foreignCurrency) ? h('option', { value: s.foreignCurrency }, s.foreignCurrency) : null);
      sel.value = s.foreignCurrency || '';
      fxField = h('div', { class: 'field' },
        h('span', { class: 'field-label' }, 'Amount in foreign currency, if any'),
        h('div', { class: 'fx-row' }, sel, fx.input),
        fx.hint);
    }
    showRate();
    const id = `amt-${++seq}`;
    amt.input.id = id;
    amt.input.setAttribute('aria-describedby', `${id}-cur`);
    return card('Amount information',
      h('div', { class: 'field' },
        h('div', { class: 'field-label label-row' }, h('label', { for: id }, 'Amount'), h('span', { class: 'field-cur', id: `${id}-cur` }, currencyName(ref, cur))),
        amt.input, amt.hint),
      fxField,
      rate);
  }

  function metaCard(s) {
    const pick = (label, list, key, none) => {
      if (!list.length && !s[key]) return null;
      const hit = list.find((x) => same(x.name, s[key]));
      const sel = h('select', { onchange: (e) => { s[key] = e.target.value; } },
        h('option', { value: '' }, none),
        list.map((x) => h('option', { value: x.name }, x.name)),
        s[key] && !hit ? h('option', { value: s[key] }, s[key]) : null);
      sel.value = hit?.name || s[key] || '';
      return { label, el: field(label, sel) };
    };
    const more = [
      m.type === 'withdrawal' ? pick('Budget', ref.budgets || [], 'budget', '(no budget)') : null,
      m.type === 'withdrawal' ? pick('Subscription', ref.bills || [], 'bill', '(no subscription)') : null,
      m.type === 'transfer' ? pick('Piggy bank', ref.piggyBanks || [], 'piggyBank', '(no piggy bank)') : null,
    ].filter(Boolean);
    const tagsLabel = h('span', { class: 'field-label' }, 'Tags');
    const tags = tagInput({ value: s.tags, tags: ref.tags || [], onChange: (v) => { s.tags = v; } });
    tagsLabel.addEventListener('click', () => tags.querySelector('input').focus());
    return card('Meta information',
      field('Category', h('input', { type: 'text', value: s.category, list: 'dl-cat', autocomplete: 'off', placeholder: 'Optional', oninput: (e) => { s.category = e.target.value; } })),
      h('div', { class: 'field' }, tagsLabel, tags),
      field('Notes', h('textarea', { rows: 3, oninput: (e) => { s.notes = e.target.value; } }, s.notes)),
      more.length ? h('details', { class: 'more', open: moreOpen, ontoggle: (e) => { moreOpen = e.target.open; } },
        h('summary', null, more.map((x, j) => (j ? x.label.toLowerCase() : x.label)).join(', ')),
        more.map((x) => x.el)) : null);
  }

  function extraCard() {
    const parts = [];
    if (extras.canAttach) {
      parts.push(h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: ext.attach, onchange: (e) => { ext.attach = e.target.checked; } }),
        h('span', null, h('b', null, 'Attach the screenshot'), h('small', null, 'Uploads the image to this transaction in Firefly.'))));
    }
    if (mode !== 'template') {
      const picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { files.push(...e.target.files); render(); } });
      parts.push(h('div', { class: 'field' },
        h('span', { class: 'field-label' }, 'Attachments'),
        files.length ? h('ul', { class: 'files' }, files.map((f, i) => h('li', null,
          h('span', { class: 'file-name' }, f.name),
          h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': `Remove ${f.name}`, onclick: () => { files.splice(i, 1); render(); } }, icon('x', 16))))) : null,
        h('label', { class: 'btn ghost sm file-btn' }, picker, icon('plus', 16), files.length ? 'Add more files' : 'Choose files')));
    }
    if (extras.payeeRaw) {
      parts.push(h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: ext.remember, onchange: (e) => { ext.remember = e.target.checked; } }),
        h('span', null, h('b', null, `Remember “${extras.payeeRaw}”`), h('small', null, 'Next time, fill in the same destination, category, budget and tags automatically.'))));
    }
    if (m.externalId) parts.push(h('p', { class: 'muted small' }, `Reference: ${m.externalId} (used to catch duplicates)`));
    return parts.length ? card('Extra information', ...parts) : null;
  }

  // ------------------------------------------------------------------ render

  function badSplits() {
    return new Set(errors.map((e) => /^Split (\d+):/.exec(e)?.[1]).filter(Boolean).map((n) => +n - 1));
  }

  function addSplit() {
    m.splits.push(emptySplit());
    active = m.splits.length - 1;
    render();
    root.querySelector('input[name=description]')?.focus();
  }

  function render() {
    active = Math.min(active, m.splits.length - 1);
    const s = m.splits[active];
    const warnings = m.meta?.warnings || [];
    const bad = badSplits();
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
        h('button', { type: 'button', class: `seg-btn ${m.type === t ? 'on' : ''} ${t}`, 'aria-pressed': m.type === t ? 'true' : 'false', onclick: () => { m.type = t; syncTransferCurrency(); render(); } }, label))),
      m.splits.length > 1 ? h('div', { class: 'card' },
        field('Description of the split transaction', h('input', { type: 'text', value: m.title, placeholder: 'e.g. Shopee haul', oninput: (e) => { m.title = e.target.value; } }))) : null,
      h('div', { class: 'split-bar' },
        h('div', { class: 'split-tabs', role: 'tablist', 'aria-label': 'Splits' },
          m.splits.map((_, i) => h('button', {
            type: 'button', role: 'tab', class: `split-tab${i === active ? ' on' : ''}${bad.has(i) ? ' err' : ''}`,
            'aria-selected': String(i === active), onclick: () => { active = i; render(); },
          }, `Split ${i + 1}`))),
        h('button', { type: 'button', class: 'split-add', 'aria-label': 'Add split', title: 'Add split', onclick: addSplit }, icon('plus', 18)),
        h('span', { class: 'split-total' }, 'Total: ', totalEl)),
      h('div', { class: 'split-panel', role: 'tabpanel', 'aria-label': `Split ${active + 1}` },
        basicCard(s, active),
        amountCard(s),
        metaCard(s),
        m.splits.length > 1 ? h('button', {
          type: 'button', class: 'btn ghost sm danger-text remove-split',
          onclick: () => { m.splits.splice(active, 1); errors = []; render(); },
        }, icon('x', 16), `Remove split ${active + 1}`) : null),
      extraCard(),
      errors.length ? h('div', { class: 'notice error', role: 'alert' }, h('ul', null, errors.map((e) => h('li', null, e)))) : null,
      h('div', { class: 'actions' },
        onSaveAsTemplate ? h('button', { type: 'button', class: 'btn ghost', onclick: () => onSaveAsTemplate(clone(m)) }, 'Save as template') : null,
        h('button', { type: 'submit', class: 'btn primary grow', disabled: busy }, busy ? 'Saving…' : submitLabel)),
    ].flat().filter(Boolean));
    // Many splits: keep the open tab in view
    const strip = root.querySelector('.split-tabs');
    const on = strip?.querySelector('.on');
    if (on && strip.scrollWidth > strip.clientWidth) {
      const sr = strip.getBoundingClientRect();
      const tr = on.getBoundingClientRect();
      if (tr.left < sr.left || tr.right > sr.right) strip.scrollLeft += tr.left - sr.left - 8;
    }
  }

  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    errors = validateModel(m, ref, { template: mode === 'template' });
    if (tpl && !tpl.name.trim()) errors.unshift('Give the template a name.');
    if (errors.length) {
      const bad = badSplits();
      if (bad.size && !bad.has(active)) active = Math.min(...bad); // show the split that needs fixing
      render();
      root.querySelector('.notice.error')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    busy = true;
    render();
    try {
      await onSubmit(clone(m), { ...ext, template: tpl, files: [...files] });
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

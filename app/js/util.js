// Small DOM and formatting helpers. No framework, no build step.

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const $ = (sel, root = document) => root.querySelector(sel);

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function clone(o) { return JSON.parse(JSON.stringify(o)); }

let toastTimer;
export function toast(msg, { action, onAction, ms = 3500, kind = '' } = {}) {
  const box = document.getElementById('toast');
  box.replaceChildren(h('span', null, msg));
  if (action) {
    box.append(h('button', { class: 'toast-action', onclick: () => { box.classList.remove('show'); onAction?.(); } }, action));
  }
  box.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), action ? Math.max(ms, 6000) : ms);
}

export function fmtMoney(n, currency = 'PHP') {
  const v = typeof n === 'string' ? parseFloat(n) : n;
  if (v == null || isNaN(v)) return '';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(v);
  } catch {
    return `${currency} ${v.toFixed(2)}`;
  }
}

function pad(n) { return String(n).padStart(2, '0'); }

export function nowLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// "2026-11-23T17:22" (local) -> "2026-11-23T17:22:00+08:00"
export function toFireflyDate(local) {
  const d = local ? new Date(local) : new Date();
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

// Firefly ISO date -> "YYYY-MM-DDTHH:mm" in local time
export function fromFireflyDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const today = new Date();
  const sameYear = d.getFullYear() === today.getFullYear();
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' });
}

export function titleCase(s) {
  return (s || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\b(Bpi|Bdo|Rcbc|Pnb|Mc|Ph|Gcash|Atm)\b/g, (m) => (m === 'Gcash' ? 'GCash' : m.toUpperCase()));
}

// Evaluates "275*4", "1,699 + 996", "(120+80)/2". Returns number or null.
export function evalAmount(input) {
  const s = String(input ?? '').replace(/[₱\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(/,/g, '.').replace(/[x×]/gi, '*');
  if (!s) return null;
  if (!/^[\d.+\-*/()]+$/.test(s)) return null;
  let i = 0;
  const peek = () => s[i];
  function num() {
    if (peek() === '(') { i++; const v = expr(); if (s[i] !== ')') throw 0; i++; return v; }
    if (peek() === '-') { i++; return -num(); }
    const m = s.slice(i).match(/^\d*\.?\d+|^\d+\./);
    if (!m) throw 0;
    i += m[0].length;
    return parseFloat(m[0]);
  }
  function term() { let v = num(); while (peek() === '*' || peek() === '/') { const op = s[i++]; const r = num(); v = op === '*' ? v * r : v / r; } return v; }
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const op = s[i++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; }
  try {
    const v = expr();
    if (i !== s.length || !isFinite(v)) return null;
    return Math.round(v * 100) / 100;
  } catch { return null; }
}

export function debounce(fn, ms = 300) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function downloadFile(name, text, type = 'application/json') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export function confirmDialog(message, { ok = 'OK', cancel = 'Cancel', danger = false } = {}) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog' },
      h('p', null, message),
      h('div', { class: 'row end' },
        h('button', { class: 'btn ghost', onclick: () => { dlg.close(); resolve(false); } }, cancel),
        h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => { dlg.close(); resolve(true); } }, ok)));
    dlg.addEventListener('close', () => setTimeout(() => dlg.remove(), 50));
    document.body.append(dlg);
    dlg.showModal();
  });
}

export function sheet(title, actions) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog sheet' },
      title ? h('h3', null, title) : null,
      actions.map((a) => h('button', { class: `sheet-btn ${a.danger ? 'danger-text' : ''}`, onclick: () => { dlg.close(); resolve(a.value); } }, a.label)),
      h('button', { class: 'sheet-btn muted', onclick: () => { dlg.close(); resolve(null); } }, 'Cancel'));
    dlg.addEventListener('close', () => setTimeout(() => dlg.remove(), 50));
    dlg.addEventListener('click', (e) => { if (e.target === dlg) { dlg.close(); resolve(null); } });
    document.body.append(dlg);
    dlg.showModal();
  });
}

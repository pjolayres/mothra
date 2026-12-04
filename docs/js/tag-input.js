// Tag picker: chosen tags are chips (tap × to remove), and typing lists the
// matching Firefly tags. Enter, a comma or leaving the field turns what you
// typed into a tag, so new tags work too. The value stays a comma-separated
// string, the same as everywhere else in the app.

import { h } from './util.js';

const parse = (s) => (s || '').split(',').map((t) => t.trim()).filter(Boolean);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/**
 * Tags that match what was typed and aren't chosen yet. Tags that start with
 * the text (or have a word that does) come first, then the rest that contain it.
 */
export function matchTags(all, chosen, query, limit = 80) {
  const q = query.trim().toLowerCase();
  const pool = all.filter((t) => !chosen.some((c) => same(c, t)));
  if (!q) return pool.slice(0, limit);
  const first = [];
  const rest = [];
  for (const t of pool) {
    const l = t.toLowerCase();
    if (l.startsWith(q) || l.includes(` ${q}`)) first.push(t);
    else if (l.includes(q)) rest.push(t);
  }
  return [...first, ...rest].slice(0, limit);
}

let seq = 0;

export function tagInput({ value, tags = [], onChange, label = 'Tags', placeholder = 'Add tags' }) {
  const chosen = parse(value);
  const listId = `tag-list-${++seq}`;
  let items = [];
  let hi = -1;

  const chips = h('span', { class: 'chips' });
  const input = h('input', {
    type: 'text', class: 'tags-text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'enter',
    role: 'combobox', 'aria-label': label, 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': listId,
  });
  const list = h('ul', { class: 'tag-list', role: 'listbox', id: listId, 'aria-label': `${label} to choose from`, hidden: true });
  const box = h('div', { class: 'tags-in' }, chips, input);
  const wrap = h('div', { class: 'tags-wrap' }, box, list);

  const emit = () => onChange(chosen.join(', '));
  const placeholderText = () => { input.placeholder = chosen.length ? '' : placeholder; };

  function drawChips() {
    chips.replaceChildren(...chosen.map((t, i) => h('span', { class: 'chip' },
      h('span', { class: 'chip-text' }, t),
      h('button', {
        type: 'button', class: 'chip-x', 'aria-label': `Remove tag ${t}`, tabindex: -1,
        onmousedown: (e) => e.preventDefault(), // keep the keyboard open
        onclick: (e) => { e.stopPropagation(); chosen.splice(i, 1); drawChips(); emit(); refresh(); },
      }, '×'))));
    placeholderText();
  }

  function add(text) {
    const t = (text || '').trim();
    if (!t) return;
    const known = tags.find((x) => same(x, t)) || t;
    if (!chosen.some((c) => same(c, known))) { chosen.push(known); drawChips(); emit(); }
  }

  function close() {
    list.hidden = true;
    hi = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function highlight(i) {
    hi = i;
    [...list.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === hi)));
    if (hi >= 0) {
      input.setAttribute('aria-activedescendant', `${listId}-${hi}`);
      list.children[hi]?.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  // Opens below the field, or above it when the keyboard leaves no room below.
  function place() {
    const vv = window.visualViewport;
    const top = vv ? vv.offsetTop : 0;
    const bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const r = box.getBoundingClientRect();
    const below = bottom - r.bottom - 8;
    const above = r.top - top - 8;
    const up = below < 180 && above > below;
    list.classList.toggle('up', up);
    list.style.maxHeight = `${Math.max(120, Math.min(280, up ? above : below))}px`;
  }

  function refresh() {
    if (document.activeElement !== input) { close(); return; }
    const q = input.value.trim();
    items = matchTags(tags, chosen, q).map((t) => ({ label: t, value: t }));
    if (q && !tags.some((t) => same(t, q)) && !chosen.some((c) => same(c, q))) items.unshift({ label: `Add “${q}”`, value: q, isNew: true });
    if (!items.length) { close(); return; }
    list.replaceChildren(...items.map((it, i) => h('li', {
      id: `${listId}-${i}`, role: 'option', class: `tag-opt${it.isNew ? ' new' : ''}`, 'aria-selected': 'false',
      onmousedown: (e) => e.preventDefault(), // don't blur the input (that would commit the typed text)
      onclick: () => { add(it.value); input.value = ''; refresh(); },
    }, it.label)));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    place();
    // Enter picks the best match; "Add …" (or a comma) keeps exactly what you typed.
    highlight(!q ? -1 : items[0].isNew && items.length > 1 ? 1 : 0);
  }

  // Phone keyboards don't report the comma key, so commas are handled as input.
  // Once a typed tag is added the list closes, so it doesn't cover the next field.
  input.addEventListener('input', () => {
    if (input.value.includes(',')) {
      const parts = input.value.split(',');
      input.value = parts.pop().trimStart();
      parts.forEach(add);
      if (!input.value) { close(); return; }
    }
    refresh();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault(); // never submit the form from here
      if (hi >= 0 && items[hi]) add(items[hi].value);
      else add(input.value);
      input.value = '';
      close();
    } else if (e.key === 'Backspace' && !input.value && chosen.length) {
      chosen.pop(); drawChips(); emit(); refresh();
    } else if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      if (list.hidden) refresh();
      highlight(Math.min(items.length - 1, hi + 1));
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      highlight(Math.max(0, hi - 1));
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault();
      close();
    }
  });
  input.addEventListener('focus', refresh);
  input.addEventListener('blur', () => { add(input.value); input.value = ''; close(); });
  // Tapping the field opens or closes the list, like a native select.
  box.addEventListener('mousedown', (e) => {
    if (e.target.closest('.chip-x')) return;
    if (document.activeElement === input) {
      e.preventDefault(); // keep the keyboard open
      if (list.hidden) refresh(); else close();
    } else if (e.target !== input) {
      e.preventDefault();
      input.focus();
    }
  });

  drawChips();
  return wrap;
}

// Building block: shop order lists made of cards.
//
//   [badge] Store name ............ Status      <- header
//   [thumb] Product title...
//           Variant ................ x2
//           ₱300 ₱250                           <- list price (struck out) + price
//   View More                                   <- optional, more items hidden
//   Total 2 items: ₱480                         <- what was actually paid
//
// A shop profile passes its own words and patterns in `config` (see SHOPEE in
// profiles/shopee-order-list.js), so another shop with a similar layout only
// needs a new config.

import { textFrom } from '../lines.js';
import { CUR, findAmounts, cleanTitle, cleanName } from '../text.js';

/**
 * @typedef {Object} OrderCardsConfig
 * @property {RegExp} statusEnd   status at the end of a header line; group 1 = status
 * @property {RegExp} statusAny   global regex; a line with 2+ matches is a tab bar, not a header
 * @property {RegExp} statusWord  first word of the status, to find it on the right side
 * @property {RegExp} total       group 1 = item count, group 2 = rest of line with the amount
 * @property {RegExp} [viewMore]  "View More" style line: items are hidden
 * @property {RegExp} [skip]      lines to ignore (buttons, delivery info)
 * @property {number} [thumbnailFraction=0.25] words left of this share of the width are thumbnail noise
 * @property {number} [statusMinX=0.55] the status word must start right of this share of the width
 */

export function cardHeaders(page, config) {
  const out = [];
  page.lines.forEach((l, i) => {
    const m = l.text.match(config.statusEnd);
    if (!m) return;
    if ((l.text.match(config.statusAny) || []).length >= 2) return; // the tab bar
    const prefix = l.text.slice(0, m.index).trim();
    const statusWord = l.words.find((w) => config.statusWord.test(w.t) && w.x0 > page.width * (config.statusMinX ?? 0.55));
    if (!statusWord || !/[A-Za-z]{2}/.test(prefix)) return;
    out.push({ i, store: cleanName(prefix), status: m[1].replace(/\s+/g, ' ') });
  });
  return out;
}

const PRICE_TOKEN = new RegExp(`^(?:${CUR}?\\d[\\d.,]*)+$`);

// "₱899 ₱649", "1,099", and "ul $280" (OCR junk before the price) → the price text; else null.
function priceText(t) {
  const toks = t.split(/\s+/);
  let i = toks.length;
  while (i > 0 && PRICE_TOKEN.test(toks[i - 1])) i--;
  if (i === toks.length) return null;
  const junk = toks.slice(0, i);
  if (junk.some((x) => x.length > 2)) return null;
  const price = toks.slice(i).join(' ');
  const amts = findAmounts(price);
  if (!amts.length) return null;
  // a lone 1–2 digit number without a currency sign is OCR noise, not a price
  if (amts.length === 1 && !amts[0].currency && amts[0].value < 100 && junk.length === 0 && !/[.,]/.test(price)) return null;
  return price;
}

/**
 * @returns {{store, status, items: {title, variant, qty, unitPrice, listPrice}[], total, count, hiddenItems, complete}[]}
 */
export function parseOrderCards(page, config) {
  const minX = page.width * (config.thumbnailFraction ?? 0.25);
  const headers = cardHeaders(page, config);
  const orders = [];
  headers.forEach((h, k) => {
    const end = k + 1 < headers.length ? headers[k + 1].i : page.lines.length;
    const order = { store: h.store, status: h.status, items: [], total: null, count: null, hiddenItems: false, complete: false };
    let cur = null;
    const newItem = (title) => { cur = { title: cleanTitle(title), variant: '', qty: 1, unitPrice: null, listPrice: null }; order.items.push(cur); };
    for (let j = h.i + 1; j < end; j++) {
      const line = page.lines[j];
      const tm = line.text.match(config.total);
      if (tm) {
        order.count = parseInt(tm[1], 10);
        const amts = findAmounts(tm[2]);
        if (amts.length) order.total = amts[amts.length - 1].value;
        order.complete = true;
        break;
      }
      if (config.viewMore?.test(line.text)) { order.hiddenItems = true; continue; }
      if (config.skip?.test(line.text)) continue;
      const t = textFrom(line, minX).trim();
      if (!t || /^(\.{2,}|…)$/.test(t)) continue; // a title's "..." wrapped onto its own line
      const price = priceText(t);
      if (price != null || /^\d{1,2}$/.test(t)) {
        // Prices belong to the item above; a price with no item to attach to is noise.
        if (price == null || !cur || cur.unitPrice != null) continue;
        const amts = findAmounts(price);
        cur.unitPrice = amts[amts.length - 1].value;
        if (amts.length > 1 && amts[0].value > cur.unitPrice) cur.listPrice = amts[0].value;
        continue;
      }
      const qm = t.match(/(?:^|\s)[x×]\s?(\d{1,3})$/i);
      if (qm) {
        const rest = t.slice(0, qm.index).trim();
        if (!cur || cur.unitPrice != null) newItem(rest);
        else if (rest) cur.variant = rest;
        cur.qty = parseInt(qm[1], 10);
        continue;
      }
      if (!cur || cur.unitPrice != null) newItem(t);
      else if (!cur.variant) cur.variant = t;
    }
    if (order.items.length || order.total != null) orders.push(order);
  });
  return orders;
}

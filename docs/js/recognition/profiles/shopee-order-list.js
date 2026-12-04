// Shopee → Me → My Purchases (To Pay / To Ship / To Receive / Completed tabs).
// One card per order; the card's "Total N items" is what was actually paid.

import { has, countLines } from '../lines.js';
import { parseOrderCards, cardHeaders } from '../blocks/order-cards.js';
import { ordersDraft } from '../draft-builders.js';

export const SHOPEE_ORDER_CARDS = {
  statusEnd: /(To\s*Ship|To\s*Receive|Completed|To\s*Pay|Cancell?ed|Return\s*\/?\s*Refund|Refunded|Delivered)\s*$/i,
  statusAny: /(To\s*Ship|To\s*Receive|Completed|To\s*Pay|Cancell?ed)/gi,
  statusWord: /^(To|Completed|Cancell?ed|Return|Refunded|Delivered)/i,
  total: /Total\s*(\d+)\s*items?\s*:?\s*(.*)$/i,
  viewMore: /View\s*More/i,
  skip: /Expected\s+delivery|Contact\s+Seller|Buy\s+Again|Order\s+Received|Rate\b|Track|Cancel\s+Order|Pay\s+Now/i,
  thumbnailFraction: 0.25,
};

export default {
  id: 'shopee.order-list',
  app: 'Shopee',
  format: 'Order list',
  shop: 'shopee',
  help: 'one split per order, using the order total you paid. Choose several screenshots at once and overlapping orders are merged.',

  detect(page) {
    if (has(page, /\bLaz(ada|Mall)\b/i)) return 0; // similar layout, different shop
    const totals = countLines(page, SHOPEE_ORDER_CARDS.total);
    const headers = cardHeaders(page, SHOPEE_ORDER_CARDS).length;
    const title = has(page, /My\s*Purchases/i) ? 0.2 : 0;
    return Math.min(1, totals * 0.35 + headers * 0.15 + title);
  },

  parse(page) {
    return { orders: parseOrderCards(page, SHOPEE_ORDER_CARDS) };
  },

  // All pages recognised as Shopee order lists become ONE draft; orders that
  // appear on two overlapping screenshots are merged.
  toDrafts(results, ctx) {
    const seen = new Set();
    const orders = [];
    for (const { findings, page } of results) {
      for (const o of findings.orders) {
        const key = `${o.store}|${o.items[0]?.title || ''}|${o.total}`.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        orders.push({ ...o, page });
      }
    }
    return orders.length ? [ordersDraft(orders, { shopId: 'shopee', profile: this, ctx })] : [];
  },
};

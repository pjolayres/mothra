// Fallback for screens no other profile claims: guesses the amount (prefers
// lines with "Total"/"Amount"), the date, a reference number and a merchant.

import { findAmounts, parseDateTime, cleanName } from '../text.js';
import { REF_RE } from '../blocks/labeled-fields.js';
import { guessDraft } from '../draft-builders.js';

export default {
  id: 'unrecognized',
  app: 'Other',
  format: 'Unrecognised screen',

  detect() {
    return 0; // only used when nothing else matches
  },

  parse(page) {
    const lines = page.lines;
    const r = { amount: null, date: null, ref: null, merchant: null };
    const cands = [];
    lines.forEach((l, i) => {
      const t = l.text;
      for (const a of findAmounts(t, { requireCurrency: true })) {
        let w = 0;
        if (/total|amount|paid|payment|grand/i.test(t)) w += 3;
        if (i > 0 && /total|amount|paid/i.test(lines[i - 1].text)) w += 2;
        cands.push({ ...a, w });
      }
      if (!r.date) r.date = parseDateTime(t);
      const rm = t.match(REF_RE);
      if (rm && !r.ref) r.ref = rm[2];
    });
    cands.sort((a, b) => b.w - a.w || b.value - a.value);
    if (cands.length) r.amount = cands[0].value;
    const skip = /successful|receipt|details|back|share|download|done|home|order|invoice|payment|thank/i;
    const top = lines.filter((l) => l.y < (page.height || 99999) * 0.4 && /[A-Za-z]{3}/.test(l.text) && !skip.test(l.text));
    if (top.length) r.merchant = cleanName(top[0].text).slice(0, 60);
    return r;
  },

  toDrafts(results, ctx) {
    return results.map(({ findings, page }) => guessDraft({ ...findings, page }, { profile: this, ctx }));
  },
};

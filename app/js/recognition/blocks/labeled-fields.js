// Building block: confirmation screens that list "Label" then "Value" lines,
// like bank transfers, bill payments and e-wallet receipts:
//
//   Pay to                 <- label
//   SOME BILLER CORP       <- value
//   1234XXXXXXXX5678       <- optional account number under it
//   Payment amount
//   PHP 1,000.00

import { findAmounts, parseDateTime, cleanName, last4 } from '../text.js';

export const DEFAULT_LABELS = {
  payee: /^(Pay\s*to|Send\s*to|Sent\s*to|Transfer\s*to|Recipient|Merchant|Biller|Paid\s*to)\s*:?$/i,
  from: /^(Pay\s*from|Send\s*from|Sent\s*from|Transfer\s*from|From|Source(\s*account)?|Debit(ed)?\s*from)\s*:?$/i,
  amount: /^(Payment\s*amount|Amount|Total\s*amount|Amount\s*sent|Transfer\s*amount|Total\s*Amount\s*Sent|Amount\s*paid)\s*:?$/i,
};
export const REF_RE = /(Confirmation\s*No\.?|Ref(?:erence)?\.?\s*(?:No\.?|Number|#)?|Transaction\s*(?:ID|No\.?)|Trace\s*No\.?)\s*:?\s*([A-Z0-9][A-Z0-9-]{5,})/i;
const SUCCESS_RE = /successful|success!|sent!|paid!/i;
const CHANNELS = /\b(BPI|GCash|Maya|BDO|UnionBank|Metrobank|Security\s*Bank|RCBC|PNB|Landbank|SeaBank|GoTyme|CIMB)\b/i;

export function labeledFieldsScore(page, labels = DEFAULT_LABELS) {
  let hits = 0, ref = false, success = false;
  for (const l of page.lines) {
    const t = l.text.trim();
    if (labels.payee.test(t) || labels.from.test(t) || labels.amount.test(t)) hits++;
    if (REF_RE.test(t)) ref = true;
    if (SUCCESS_RE.test(t)) success = true;
  }
  return Math.min(1, hits * 0.2 + (ref ? 0.25 : 0) + (success ? 0.1 : 0));
}

const after = (lines, i, n = 1) => (lines[i + n] ? lines[i + n].text.trim() : '');

/**
 * @returns {{payee, payeeLast4, from, fromLast4, amount, ref, refLabel, date, channel, success}}
 */
export function parseLabeledFields(page, labels = DEFAULT_LABELS) {
  const lines = page.lines;
  const r = { payee: null, payeeLast4: null, from: null, fromLast4: null, amount: null, ref: null, refLabel: null, date: null, channel: null, success: false };
  lines.forEach((l, i) => {
    const t = l.text.trim();
    if (labels.payee.test(t) && !r.payee) {
      r.payee = cleanName(after(lines, i));
      const nxt = after(lines, i, 2);
      if (/^[\dXx*•\s-]{4,}$/.test(nxt.replace(/\s+\S{1,2}$/, ''))) r.payeeLast4 = last4(nxt);
    } else if (labels.from.test(t) && !r.from) {
      r.from = cleanName(after(lines, i));
      const nxt = after(lines, i, 2);
      if (/\d{4}/.test(nxt) && /^[\dXx*•\s-]{4,}/.test(nxt)) r.fromLast4 = last4(nxt);
    } else if (labels.amount.test(t) && r.amount == null) {
      const a = findAmounts(after(lines, i));
      if (a.length) r.amount = a[a.length - 1].value;
    }
    const inline = t.match(/^(Amount|Total\s*amount|Payment\s*amount)\s*:?\s+(.+)$/i);
    if (inline && r.amount == null) { const a = findAmounts(inline[2]); if (a.length) r.amount = a[a.length - 1].value; }
    const rm = t.match(REF_RE);
    if (rm && !r.ref) { r.ref = rm[2]; r.refLabel = rm[1].replace(/\s+/g, ' '); }
    if (!r.date) r.date = parseDateTime(t);
    const cm = t.match(/Sent\s+via\s+([A-Za-z]+)/i);
    if (cm) r.channel = cm[1].toUpperCase();
    if (SUCCESS_RE.test(t)) r.success = true;
  });
  if (!r.channel) {
    const m = lines.map((l) => l.text).join(' ').match(CHANNELS);
    if (m) r.channel = m[1].replace(/\s+/g, '');
  }
  return r;
}

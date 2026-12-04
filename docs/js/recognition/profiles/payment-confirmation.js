// Bank / e-wallet "payment successful" screens that list labels and values:
// BPI bill payments and transfers, and similar screens from other banks.

import { labeledFieldsScore, parseLabeledFields } from '../blocks/labeled-fields.js';
import { paymentDraft } from '../draft-builders.js';

export default {
  id: 'bank.payment-confirmation',
  app: 'Bank or e-wallet',
  format: 'Payment confirmation',
  help: 'amount, date, payee, your account and the reference number (BPI and similar).',

  detect(page) {
    return labeledFieldsScore(page);
  },

  parse(page) {
    return parseLabeledFields(page);
  },

  toDrafts(results, ctx) {
    return results.map(({ findings, page }) => paymentDraft({ ...findings, page }, { profile: this, ctx }));
  },
};

// Text helpers shared by all screenshot profiles: amounts, dates, names.

// Peso signs come out of OCR as all sorts of things: ₱ P £ $ # ® € ¥ F
export const CUR = '(?:₱|PHP|Php|P|£|\\$|#|®|€|¥|F)';
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// "2,700" -> 2700, "19,000.00" -> 19000, "3.000" -> 3000 (OCR often reads , as .)
export function toNumber(s) {
  if (s == null) return null;
  s = String(s).replace(/\s/g, '');
  let dec = '';
  const m = s.match(/^(.*?)[.,](\d{2})$/);
  if (m && m[1] !== '') { s = m[1]; dec = m[2]; }
  const intPart = s.replace(/[.,]/g, '');
  if (!/^\d+$/.test(intPart)) return null;
  return parseFloat(intPart + (dec ? '.' + dec : ''));
}

// All amounts in a string, in order. Skips numbers glued to letters (G09, 40g, 1item).
export function findAmounts(str, { requireCurrency = false } = {}) {
  const out = [];
  const re = new RegExp(`(${CUR})?\\s?(\\d[\\d.,]*\\d|\\d)`, 'g');
  let m;
  while ((m = re.exec(str))) {
    const cur = m[1];
    const start = m.index;
    const end = start + m[0].length;
    const before = start > 0 ? str[start - 1] : ' ';
    const after = str[end] || ' ';
    if (/[A-Za-z]/.test(before)) continue; // G09, TOP5
    const nextIsAmount = new RegExp(`^${CUR}\\s?\\d`).test(str.slice(end)); // £3.000P2,700
    if (/[A-Za-z°%]/.test(after) && !nextIsAmount) continue; // 40g, 360°, 1item
    if (requireCurrency && !cur) continue;
    const n = toNumber(m[2]);
    if (n != null) out.push({ value: n, currency: !!cur, index: start });
  }
  return out;
}

export function lastAmount(str) {
  const a = findAmounts(str);
  return a.length ? a[a.length - 1].value : null;
}

function pad(n) { return String(n).padStart(2, '0'); }

function to24(h, ampm) {
  h = parseInt(h, 10);
  if (!ampm) return h;
  const pm = /p/i.test(ampm);
  if (h === 12) return pm ? 12 : 0;
  return pm ? h + 12 : h;
}

// Returns "YYYY-MM-DDTHH:mm" (local) or null.
export function parseDateTime(text) {
  let m;
  const fmt = (y, mo, d, h, mi) => `${y}-${pad(mo)}-${pad(d)}T${pad(h ?? 12)}:${pad(mi ?? 0)}`;
  const okDate = (y, mo, d) => y > 2000 && y < 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31;
  const month = (s) => MONTHS[s.slice(0, 3).toLowerCase()];

  m = text.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})(?:[;,]?\s+(?:at\s+)?(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]\.?M\.?)?)?/i);
  if (m && month(m[1])) {
    const mo = month(m[1]), d = +m[2], y = +m[3];
    if (okDate(y, mo, d)) return fmt(y, mo, d, m[4] ? to24(m[4], m[6]) : null, m[5] ? +m[5] : null);
  }
  m = text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})(?:[;,]?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?)?/i);
  if (m && month(m[2])) {
    const mo = month(m[2]), d = +m[1], y = +m[3];
    if (okDate(y, mo, d)) return fmt(y, mo, d, m[4] ? to24(m[4], m[6]) : null, m[5] ? +m[5] : null);
  }
  m = text.match(/\b(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (m && okDate(+m[1], +m[2], +m[3])) return fmt(+m[1], +m[2], +m[3], m[4] ? +m[4] : null, m[5] ? +m[5] : null);
  m = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?)?/i);
  if (m && okDate(+m[3], +m[1], +m[2])) return fmt(+m[3], +m[1], +m[2], m[4] ? to24(m[4], m[6]) : null, m[5] ? +m[5] : null);
  return null;
}

// Product titles: drop the "..." Shopee adds and leading OCR junk.
export function cleanTitle(s) {
  return s.replace(/\s*(\.{2,}|…)\s*$/, '').replace(/^[^A-Za-z0-9(]+/, '').replace(/\s{2,}/g, ' ').trim();
}

// Store / payee names: drop badges ("Preferred", "Mall", "LIVE") and trailing symbols (★ → %).
export function cleanName(s) {
  return s
    .replace(/\s+[^A-Za-z0-9\s]{1,3}$/g, '')
    .replace(/\s+(?:\S*LIVE\S*|I{2,}|\|+)$/i, '')
    .replace(/^(?:Preferred\s*\+?|Mall|LazMall|Choice)\s+/i, '')
    .replace(/^(?:[^A-Za-z0-9\s]\S*\s+)+/, '') // badge read as junk: "[ZED Daily Care" → "Daily Care"
    .replace(/^[^A-Za-z0-9]+/, '')
    .trim();
}

export function last4(s) {
  const m = (s || '').match(/(\d{4})(?!.*\d)/);
  return m ? m[1] : null;
}

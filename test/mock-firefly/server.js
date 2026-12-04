// Fake Firefly III API plus a static server for the app, for development and tests.
//   App:  http://localhost:4173/mothra/   (same path as GitHub Pages)
//   API:  http://localhost:4173/api/v1    (same origin)  and
//         http://localhost:4174/api/v1    (other origin, with CORS like Firefly III)
// Token: test-token.  GET /__log shows what the app sent; GET /__reset clears it.
// POST /__override?path=js/version.js (body = new content) simulates a new deploy of one file.
import http from 'http';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const APP = path.join(ROOT, 'docs'); // the published site
const PORT = +process.env.PORT || 4173;
const API_PORT = +process.env.API_PORT || 4174; // a second origin, like firefly.example.com vs. github.io
const TOKEN = 'test-token';
const log = [];
const overrides = new Map(); // site path → replacement content
let nextId = 100;
let nextJournal = 500;

const accounts = [
  { id: '1', attributes: { name: 'My Savings', type: 'asset', account_role: 'savingAsset', account_number: '00001234', currency_code: 'PHP', active: true, current_balance: '50000' } },
  { id: '2', attributes: { name: 'Credit Card', type: 'asset', account_role: 'ccAsset', account_number: '', currency_code: 'PHP', active: true, current_balance: '-12000' } },
  { id: '3', attributes: { name: 'GCash', type: 'asset', account_role: 'defaultAsset', currency_code: 'PHP', active: true } },
  { id: '4', attributes: { name: 'Shopee', type: 'expense', active: true } },
  { id: '5', attributes: { name: 'Starbucks', type: 'expense', active: true } },
  { id: '6', attributes: { name: 'Employer Inc', type: 'revenue', active: true } },
  { id: '7', attributes: { name: 'Car loan', type: 'liabilities', liability_type: 'loan', currency_code: 'PHP', active: true } },
  { id: '8', attributes: { name: 'General Expenses', type: 'expense', active: true } },
  { id: '9', attributes: { name: 'Dollar Wallet', type: 'asset', account_role: 'defaultAsset', currency_code: 'USD', active: true } },
];
const currencies = [
  ['PHP', 'Philippine Peso', '₱', 2, true, true],
  ['USD', 'US Dollar', '$', 2, true],
  ['JPY', 'Japanese yen', '¥', 0, true],
  ['EUR', 'Euro', '€', 2, true],
  ['GBP', 'British Pound', '£', 2, false], // disabled: not offered
].map(([code, name, symbol, decimal_places, enabled, primary = false], i) => ({ id: String(i + 1), attributes: { code, name, symbol, decimal_places, enabled, primary } }));
const bills = [{ id: '1', attributes: { name: 'Netflix', active: true } }, { id: '2', attributes: { name: 'Old gym', active: false } }];
const piggyBanks = [{ id: '1', attributes: { name: 'New phone' } }];
const categories = ['Food', 'Shopping', 'Personal care', 'Transport'].map((n, i) => ({ id: String(i + 1), attributes: { name: n } }));
const budgets = [{ id: '1', attributes: { name: 'Groceries', active: true } }, { id: '2', attributes: { name: 'Fun', active: true } }];
const tags = ['shopee', 'Accommodation', 'delivery', 'Boracay 2024', 'Boracay 2026', 'Japan 2026', 'Europe 2023'].map((tag, i) => ({ id: String(i + 1), attributes: { tag } }));
const groups = [];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
};

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.gz': 'application/octet-stream' };

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/vnd.api+json', ...CORS, ...headers });
  res.end(body == null ? '' : JSON.stringify(body));
}

function paginate(list, url) {
  const limit = +url.searchParams.get('limit') || 50;
  const page = +url.searchParams.get('page') || 1;
  const total_pages = Math.max(1, Math.ceil(list.length / limit));
  return { data: list.slice((page - 1) * limit, page * limit), meta: { pagination: { total: list.length, count: Math.min(limit, list.length), per_page: limit, current_page: page, total_pages } } };
}

function body(req) {
  return new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
}

const acc = (id) => accounts.find((a) => a.id === String(id));

async function handle(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  if (url.pathname === '/__log') return send(res, 200, log);
  if (url.pathname === '/__reset') { log.length = 0; groups.length = 0; overrides.clear(); return send(res, 200, { ok: true }); }
  if (url.pathname === '/__override' && req.method === 'POST') {
    overrides.set(url.searchParams.get('path'), (await body(req)).toString());
    return send(res, 200, { ok: true });
  }

  if (url.pathname.startsWith('/api/v1/')) {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { message: 'Unauthenticated.' });
    const p = url.pathname.slice(7);
    if (p === '/about') return send(res, 200, { data: { version: '6.4.0', api_version: '6.4.0' } });
    if (p === '/about/user') return send(res, 200, { data: { id: '1', attributes: { email: 'you@example.com' } } });
    if (p === '/accounts') return send(res, 200, paginate(accounts, url));
    if (p === '/categories') return send(res, 200, paginate(categories, url));
    if (p === '/budgets') return send(res, 200, paginate(budgets, url));
    if (p === '/tags') return send(res, 200, paginate(tags, url));
    if (p === '/currencies') return send(res, 200, paginate(currencies, url));
    if (p === '/bills') return send(res, 200, paginate(bills, url));
    if (p === '/piggy-banks') return send(res, 200, paginate(piggyBanks, url));
    if (p === '/search/transactions') {
      const q = url.searchParams.get('query') || '';
      const m = q.match(/external_id_is:"(.+)"/);
      const hits = m ? groups.filter((g) => g.attributes.transactions.some((t) => t.external_id === m[1])) : [];
      return send(res, 200, paginate(hits, url));
    }
    if (p === '/transactions' && req.method === 'GET') return send(res, 200, paginate([...groups].reverse(), url));
    if (p === '/transactions' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      log.push({ method: 'POST', path: p, body: b });
      const errors = {};
      b.transactions.forEach((t, i) => {
        if (!(parseFloat(t.amount) > 0)) errors[`transactions.${i}.amount`] = ['Amount must be more than zero.'];
        if (!t.description) errors[`transactions.${i}.description`] = ['Description is required.'];
        if (t.type === 'withdrawal' && !['asset', 'liabilities'].includes(acc(t.source_id)?.attributes.type)) errors[`transactions.${i}.source_id`] = ['Bad source account.'];
        if (t.type === 'transfer' && acc(t.destination_id)?.attributes.type !== 'asset') errors[`transactions.${i}.destination_id`] = ['Bad destination.'];
        if (t.foreign_currency_code && !(parseFloat(t.foreign_amount) > 0)) errors[`transactions.${i}.foreign_amount`] = ['The foreign amount is required.'];
      });
      if (Object.keys(errors).length) return send(res, 422, { message: 'The given data was invalid.', errors });
      const key = JSON.stringify(b.transactions.map((t) => [t.type, t.amount, t.description, t.date, t.source_id, t.destination_id, t.destination_name]));
      const dup = groups.find((g) => g._key === key);
      if (b.error_if_duplicate_hash && dup) return send(res, 422, { message: 'Duplicate of transaction #' + dup.id + '.', errors: { 'transactions.0.description': [`Duplicate of transaction #${dup.id}.`] } });
      const id = String(nextId++);
      const g = {
        id, _key: key, type: 'transactions',
        attributes: {
          group_title: b.group_title,
          transactions: b.transactions.map((t) => ({
            ...t,
            transaction_journal_id: String(nextJournal++),
            source_name: t.source_name || acc(t.source_id)?.attributes.name,
            destination_name: t.destination_name || acc(t.destination_id)?.attributes.name,
            currency_code: acc(t.type === 'deposit' ? t.destination_id : t.source_id)?.attributes.currency_code || 'PHP',
            foreign_amount: t.foreign_amount ?? null,
            foreign_currency_code: t.foreign_currency_code ?? null,
          })),
        },
      };
      groups.push(g);
      return send(res, 200, { data: g });
    }
    let m = p.match(/^\/transactions\/(\d+)$/);
    if (m && req.method === 'DELETE') {
      log.push({ method: 'DELETE', path: p });
      const i = groups.findIndex((g) => g.id === m[1]);
      if (i >= 0) groups.splice(i, 1);
      return send(res, 204, null);
    }
    if (p === '/attachments' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      log.push({ method: 'POST', path: p, body: b });
      return send(res, 200, { data: { id: '77', attributes: b } });
    }
    m = p.match(/^\/attachments\/(\d+)\/upload$/);
    if (m) {
      const b = await body(req);
      log.push({ method: 'POST', path: p, bytes: b.length, contentType: req.headers['content-type'] });
      return send(res, 204, null);
    }
    return send(res, 404, { message: 'Not found ' + p });
  }

  if (url.pathname === '/' || url.pathname === '/mothra') { res.writeHead(302, { Location: '/mothra/' }); return res.end(); }
  if (url.pathname.startsWith('/mothra/')) {
    const rel = decodeURIComponent(url.pathname.slice('/mothra/'.length));
    if (overrides.has(rel)) {
      res.writeHead(200, { 'Content-Type': types[path.extname(rel)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      return res.end(overrides.get(rel));
    }
    let f = path.join(APP, rel);
    if (f.endsWith('/') || f === APP) f = path.join(f, 'index.html');
    if (!f.startsWith(APP) || !fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    return fs.createReadStream(f).pipe(res);
  }
  res.writeHead(404); res.end();
}

http.createServer(handle).listen(PORT, () => console.log(`Mothra: http://localhost:${PORT}/mothra/  (token: ${TOKEN})`));
http.createServer(handle).listen(API_PORT, () => console.log(`Fake Firefly API on another origin: http://localhost:${API_PORT}`));

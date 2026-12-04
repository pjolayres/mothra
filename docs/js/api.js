// Firefly III REST client (API v1) using a Personal Access Token.

export class NetworkError extends Error {}
export class ApiError extends Error {
  constructor(status, body) {
    super(ApiError.message(status, body));
    this.status = status;
    this.body = body;
  }
  static message(status, body) {
    if (body?.errors) {
      const msgs = Object.values(body.errors).flat();
      if (msgs.length) return msgs.join(' ');
    }
    if (body?.message) return body.message;
    if (status === 401) return 'Firefly rejected the token (401). Create a new Personal Access Token.';
    return `Firefly returned HTTP ${status}.`;
  }
}

export class Firefly {
  constructor(base, token) {
    this.base = (base || '').replace(/\/+$/, '');
    this.token = token;
  }

  async request(path, { method = 'GET', body, raw, contentType } = {}) {
    const headers = { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.api+json, application/json' };
    let payload;
    if (raw) { payload = raw; headers['Content-Type'] = contentType || 'application/octet-stream'; }
    else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    let res;
    try {
      res = await fetch(`${this.base}/api/v1${path}`, { method, headers, body: payload, credentials: 'omit', cache: 'no-store' });
    } catch (e) {
      throw new NetworkError(navigator.onLine === false ? 'You are offline.' : `Could not reach Firefly (${e.message}). Check the server URL, HTTPS and CORS.`);
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!res.ok) throw new ApiError(res.status, json);
    if (text && json === null) throw new ApiError(res.status, { message: 'Got a non-JSON reply. Is the server URL right, and is a login page or proxy in the way?' });
    return json;
  }

  async all(path) {
    const out = [];
    let page = 1;
    for (;;) {
      const sep = path.includes('?') ? '&' : '?';
      const r = await this.request(`${path}${sep}limit=200&page=${page}`);
      out.push(...(r?.data || []));
      const pg = r?.meta?.pagination;
      if (!pg || page >= pg.total_pages) break;
      page++;
    }
    return out;
  }

  about() { return this.request('/about'); }
  user() { return this.request('/about/user'); }

  async fetchRef() {
    const [accounts, categories, budgets, tags, currencies, bills, piggyBanks] = await Promise.all([
      this.all('/accounts?type=all'),
      this.all('/categories'),
      this.all('/budgets'),
      this.all('/tags').catch(() => []),
      this.all('/currencies').catch(() => []),
      this.all('/bills').catch(() => []),
      this.all('/piggy-banks').catch(() => []),
    ]);
    // Firefly 6.3+ marks its default currency as "primary"; older versions say "default".
    const primary = currencies.find((c) => c.attributes.primary || c.attributes.default);
    let defaultCurrency = primary?.attributes.code || null;
    if (!defaultCurrency) {
      for (const p of ['/currencies/primary', '/currencies/default']) {
        try { defaultCurrency = (await this.request(p))?.data?.attributes?.code || null; } catch { /* try the next one */ }
        if (defaultCurrency) break;
      }
    }
    const kind = (a) => {
      const t = (a.attributes.type || '').toLowerCase();
      if (t === 'asset') return 'asset';
      if (t === 'expense') return 'expense';
      if (t === 'revenue') return 'revenue';
      if (['liabilities', 'liability', 'loan', 'debt', 'mortgage'].includes(t) || a.attributes.liability_type) return 'liability';
      return t;
    };
    return {
      fetchedAt: Date.now(),
      accounts: accounts
        .map((a) => ({
          id: String(a.id),
          name: a.attributes.name,
          type: kind(a),
          role: a.attributes.account_role || null,
          number: a.attributes.account_number || '',
          iban: a.attributes.iban || '',
          currency: a.attributes.currency_code || null,
          balance: a.attributes.current_balance ?? null,
          active: a.attributes.active !== false,
        }))
        .filter((a) => ['asset', 'liability', 'expense', 'revenue'].includes(a.type)),
      categories: categories.map((c) => c.attributes.name).sort((a, b) => a.localeCompare(b)),
      budgets: budgets.filter((b) => b.attributes.active !== false).map((b) => ({ id: String(b.id), name: b.attributes.name })),
      tags: tags.map((t) => t.attributes.tag).filter(Boolean).sort((a, b) => a.localeCompare(b)),
      defaultCurrency,
      currencies: currencies
        .filter((c) => c.attributes.enabled !== false)
        .map((c) => ({ code: c.attributes.code, name: c.attributes.name, symbol: c.attributes.symbol, decimals: c.attributes.decimal_places ?? 2 }))
        .sort((a, b) => a.code.localeCompare(b.code)),
      bills: bills.filter((b) => b.attributes.active !== false).map((b) => ({ id: String(b.id), name: b.attributes.name })),
      piggyBanks: piggyBanks.filter((p) => p.attributes.active !== false).map((p) => ({ id: String(p.id), name: p.attributes.name })),
    };
  }

  async recent(limit = 25) {
    const r = await this.request(`/transactions?limit=${limit}&page=1`);
    return (r?.data || []).map((g) => ({ id: String(g.id), title: g.attributes.group_title, splits: g.attributes.transactions }));
  }

  storeTransaction(payload) { return this.request('/transactions', { method: 'POST', body: payload }); }
  deleteTransaction(id) { return this.request(`/transactions/${id}`, { method: 'DELETE' }); }

  async findByExternalId(externalId) {
    const q = encodeURIComponent(`external_id_is:"${externalId}"`);
    const r = await this.request(`/search/transactions?query=${q}&limit=1`);
    const g = r?.data?.[0];
    return g ? { id: String(g.id), date: g.attributes.transactions?.[0]?.date } : null;
  }

  async attach(journalId, blob, filename) {
    const meta = await this.request('/attachments', {
      method: 'POST',
      body: { filename, attachable_type: 'TransactionJournal', attachable_id: String(journalId), title: filename },
    });
    await this.request(`/attachments/${meta.data.id}/upload`, { method: 'POST', raw: blob, contentType: 'application/octet-stream' });
  }
}

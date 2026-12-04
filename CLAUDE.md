# Mothra

An installable phone web app (PWA) for a self-hosted **Firefly III**. It does quick add with templates, reads screenshots with on-device OCR, and keeps an offline outbox. It's hosted on GitHub Pages at https://pjolayres.github.io/mothra/ and talks to the user's Firefly III API directly from the browser. There is no backend of our own.

## Commands

```bash
npm install                       # dev tools only: Playwright, Tesseract.js for Node
npm test                          # unit tests (node:test), fast, run them often
npm run test:e2e                  # browser tests against the fake Firefly server
PW_CHANNEL=chrome npm run test:e2e  # same, using an installed Chrome
npm run serve                     # app at http://localhost:4173/mothra/, fake API (token: test-token)
npm run samples [-- name]         # render test/samples/*.html → test/fixtures/images/*.png
npm run ocr -- <image> [...]      # OCR like the phone does → test/fixtures/ocr/<name>.json
npm run screens [-- <regex>]      # screenshot every screen and state → design/handover/screens/*.png
                                  #   (PW_EXECUTABLE=/path/to/chromium if Playwright's own browser isn't installed)
```

## Layout

```
docs/                   THE APP (not documentation): the published site, no build step. GitHub Pages serves this folder
  index.html            shell + Content-Security-Policy
  sw.js                 service worker: app-shell cache + update check, OCR engine cache, Android share target
  js/app.js             screens (hash router: #/, #/new, #/scan, #/template, #/settings, #/outbox, #/setup)
  js/form.js            transaction form (new, template, scanned draft), laid out like Firefly's
  js/tag-input.js       tag picker: chips plus a list of matching tags
  js/drafts.js          form model ⇄ Firefly payload, validation, alias/account matching, account dropdown groups
  js/api.js             Firefly III API v1 client
  js/db.js              IndexedDB (stores: kv, templates, outbox, shared)
  js/secure-store.js    token encryption (non-extractable AES-GCM key)
  js/backup.js          export/import of everything except the token
  js/ocr.js, ocr-params.js  Tesseract.js in a worker (vendored in docs/vendor/tesseract)
  js/recognition/       which screen is this, and what's on it (see below)
test/unit/              node:test; fixtures in test/fixtures/ocr/*.json
test/e2e/               Playwright specs; images in test/fixtures/images/*.png
test/samples/           synthetic screens (fake data) that become the fixtures
test/mock-firefly/      fake Firefly API: :4173 (same origin) and :4174 (other origin, with CORS)
design/handover/        design handover of the current UI: README.md (features, screens, tokens, constraints) + screenshots
.claude/skills/         project skills (add-screenshot-format)
```

## Screenshot recognition

- One **profile** per screen in `docs/js/recognition/profiles/`. One app can have several, e.g. `shopee.order-list` and later `shopee.order-details`. The contract is documented at the top of `recognition/index.js`.
- `detect(page)` returns 0..1. The best score ≥ `MIN_SCORE` (0.5) wins; otherwise the `unrecognized` fallback guesses the amount, date and reference. Users can re-label a page in the scan screen ("Change").
- Shared building blocks are in `recognition/blocks/` (`order-cards.js`, `labeled-fields.js`). Findings become drafts through `recognition/draft-builders.js`. Shops with their own settings are listed in `recognition/shops.js`.
- To add a format, follow `.claude/skills/add-screenshot-format/SKILL.md`.
- OCR runs Tesseract in sparse-text mode (PSM 11), and `lines.js` rebuilds the lines from word boxes. The ₱ sign is often read as `P £ $ # ®`, so use `findAmounts()` and never a hand-written price regex.

## Rules

- **No build step, no frameworks, no runtime dependencies.** What's committed in `docs/` is exactly what's published. Plain ES modules with relative imports and relative URLs only. The app is served from `/mothra/` on GitHub Pages, and from other paths when self-hosted.
- **Only the app goes in `docs/`.** Everything in it is public on the website; tests, tools and notes stay outside it.
- **Every new file under `docs/js` or `docs/css` goes into `SHELL_FILES` in `docs/sw.js`**, or the app won't start offline. `test/unit/service-worker.test.js` enforces it. The IndexedDB name, version and stores must match between `db.js` and `sw.js`.
- **CSP** (`index.html`): no inline scripts or event-handler attributes, no `style="..."` strings, no `eval`. Build DOM with `h()` from `util.js`, set styles through `el.style`, and keep CSS in `docs/css/app.css`.
- **The Firefly token** is only stored through `secure-store.js`. Never put it in `kv` in plain text, never log it, never show it, and never include it in backups. `backup.js` must keep excluding `SECRET_KEYS`.
- **Privacy:** the repo is public. Never commit real screenshots, OCR of them, real account names or numbers, or confirmation numbers. Real samples go in `test/fixtures/private/` (git-ignored). Committed fixtures come from `test/samples/` with fake data.
- **Local data:** everything the user creates lives on the phone (templates, aliases, settings, cached accounts/categories/budgets/tags, outbox). When adding a new kind of stored data, add it to `backup.js` too and extend `test/e2e/backup.spec.js`.
- **Firefly API:** use `/api/v1` with `Authorization: Bearer`. Withdrawals need one source for all splits, deposits one destination, transfers both. Asset → liability is a withdrawal; asset ↔ asset is a transfer. Firefly 6.7 sends CORS headers for `api/*` by default.
- **Transaction form:** keep it close to Firefly III's own form so the two feel the same: split tabs, then the cards "Basic transaction information", "Amount information", "Meta information" (budget, subscription and piggy bank folded under a toggle) and "Extra information". Account and payee pickers are native `<select>`s built from `accountGroups()`, which lists `settings.favoriteAccounts` first. The amount is in the account's currency (else Firefly's default, `ref.defaultCurrency`); a split may add `foreignAmount`/`foreignCurrency`. Stored models predate some fields, so read split fields with `|| ''`.
- **UI copy:** short, plain, second person. Say what happened and what to do next.
- Tesseract.js is vendored in `docs/vendor/tesseract/` (v7, English `best_int` data). If you upgrade it, update the devDependency to the same version, re-copy the files from `node_modules/tesseract.js/dist`, `tesseract.js-core` (`*-lstm.wasm.js`) and `@tesseract.js-data/eng`, and rename the OCR cache in `sw.js`.

## Deploying

GitHub Pages deploys from a branch: `main`, folder `/docs` (set once in the repo's Settings → Pages). Every push to `main` publishes `docs/` as-is to https://pjolayres.github.io/mothra/, so keep `main` working. `ci.yml` runs the unit and browser tests on every push and PR, but it doesn't block the deploy.

Installed apps update themselves without version stamps. When the app opens or returns to the foreground, the service worker re-downloads `SHELL_FILES`. If any file changed, it stages a complete copy and the app offers "Update". The switch happens all at once, on Update or at the next launch (`test/e2e/update.spec.js`). `VERSION` in `docs/js/version.js` is only a label shown in Settings.

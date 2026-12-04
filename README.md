# Mothra

**Mothra** is a phone app for your self-hosted [Firefly III](https://www.firefly-iii.org/). It's a web app you install from the browser, and it adds:

- **Templates for repeating transactions.** Tap a template to open a filled-in form, or turn on **one-tap save** to save instantly (with Undo). You can make any recent transaction into a template, or repeat it.
- **Screenshot scanning.** OCR runs on your phone and fills in the transaction, including splits:
  - **Shopee order lists:** one split per order, using the order total you actually paid. Overlapping screenshots are merged.
  - **Bank and e-wallet payment confirmations** (BPI and similar): amount, date and time, payee, your account and the reference number. The reference number stops the same screenshot from being imported twice.
  - **Anything else:** the amount, date and reference are guessed for you to check.
- **The same form as Firefly:** fields are grouped the way Firefly III groups them, with split tabs, amounts in a foreign currency, tags you pick from a list, and budgets, subscriptions and piggy banks one tap away.
- **Favorite accounts:** choose them in **Settings** and they're listed first wherever you pick an account or payee.
- **Payee aliases:** map text like `BPI EXPRESS CARD` to your credit-card account, category and tags once, and it's filled in from then on.
- **Offline use:** the app opens instantly. Transactions you enter offline wait on the phone and are sent when you're back online.
- **Android share target:** share screenshots from your gallery straight into Mothra.

**Open it:** https://pjolayres.github.io/mothra/

## Connect it to your Firefly III

1. In Firefly III, go to **Options → Profile → OAuth → Personal Access Tokens → Create new token**.
2. Open Mothra on your phone, enter your Firefly address (e.g. `https://firefly.example.com`), paste the token and tap **Connect**.

### Firefly that's only reachable over Tailscale

This works. Mothra itself loads from GitHub Pages, and your phone then talks to Firefly directly over Tailscale:

- **Tailscale has to be on** whenever you want to save or refresh. When it's off, Mothra still opens and keeps new transactions in its outbox until Firefly is reachable again.
- **Chrome may ask once to "look for and connect to devices on your local network".** Tailscale addresses (`100.64.0.0/10`) count as local, so Chrome asks before a public website (GitHub Pages) may reach them. Tap **Allow**. If you denied it, re-enable "Local network access" for `pjolayres.github.io` in Chrome's site settings.
- **CORS:** the browser only lets Mothra read Firefly's replies if Firefly allows other websites. Recent Firefly III versions do this for `/api/*` out of the box. If Connect fails with "Could not reach Firefly" while the address opens fine in the browser, add these headers to `/api/` in your reverse proxy, and answer `OPTIONS` requests with `204`:
  ```
  Access-Control-Allow-Origin: https://pjolayres.github.io
  Access-Control-Allow-Headers: Authorization, Content-Type, Accept
  Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS
  ```

## Install on your phone

- **Android (Chrome):** open the ⋮ menu and choose **Install app**. Mothra then appears in the share sheet for images.
- **iPhone (Safari):** tap Share, then **Add to Home Screen**.

Optional: in **Settings → Offline**, tap **Download OCR engine** (about 7 MB) so scanning also works without a connection.

## Your data

- **Everything stays on your phone:** templates, payee aliases, settings (including favorite accounts), your cached accounts, categories, budgets, tags, currencies, subscriptions and piggy banks, and transactions waiting to be sent. To move it to another phone or keep a copy, use **Settings → Backup → Export**. Then **Import** on the new phone, either from Settings or the "Moving from another phone?" link on the connect screen.
- **The access token** is encrypted on the phone with a key the browser marks as non-extractable, so it can't be exported or copied off the device. It is never shown again after you paste it, and it's never in backups. You can replace or remove it in Settings.
- **Screenshots** are read on the phone. They're only uploaded to *your* Firefly server, and only if you tick **Attach the screenshot**.
- **Shared website address:** every GitHub Pages site of the same account shares the address `pjolayres.github.io`. The encryption protects the stored token from being copied, but pages under that same address could still use it. If you ever host something you don't trust there, give Mothra its own domain (GitHub Pages supports custom domains), or host it yourself (below).

## Host it yourself (optional)

The `docs/` folder is the whole site (it's the app, not documentation), with no build step. Serve it from any HTTPS address, for example `https://firefly.example.com/mothra/` behind the reverse proxy that already serves Firefly. Serving it from the same domain also avoids CORS completely.

## Development

GitHub Pages publishes the `docs/` folder of `main` (Settings → Pages → Deploy from a branch → `main` / `/docs`). Installed apps notice changes on their own and offer **Update**.

See [CLAUDE.md](CLAUDE.md) for the layout, commands and rules. In short:

```bash
npm install
npm test            # unit tests
npm run test:e2e    # browser tests (PW_CHANNEL=chrome to use an installed Chrome)
npm run serve       # http://localhost:4173/mothra/ with a fake Firefly (token: test-token)
```

To teach Mothra a new kind of screenshot, see [.claude/skills/add-screenshot-format/SKILL.md](.claude/skills/add-screenshot-format/SKILL.md).

Mothra bundles [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0) for OCR.

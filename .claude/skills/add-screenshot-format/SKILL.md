---
name: add-screenshot-format
description: Add support for a new kind of screenshot (a new app, or another screen of an app Mothra already reads, such as Shopee order details, Lazada orders, a GCash receipt or a Steam purchase). Use whenever someone shares screenshots that Mothra recognises wrongly or not at all.
---

# Add a screenshot format

Recognition lives in `docs/js/recognition/`. Each supported screen is a
**profile** (`profiles/<app>-<format>.js`); `index.js` scores every profile on
each screenshot and the best score ≥ `MIN_SCORE` (0.5) wins. Read
`docs/js/recognition/index.js` first. It documents the profile contract.

## 1. Look at real samples, privately

- Ask for 2–3 screenshots of the screen, ideally with different content (one
  item vs. many, long names, discounts).
- Save them in `test/fixtures/private/` (git-ignored). **Never commit real
  screenshots or their OCR output**: they contain names, account numbers and
  purchases, and the repository is public.
- See what the phone's OCR reads:
  `npm run ocr -- test/fixtures/private/<file> --out-dir test/fixtures/private`
  Note the OCR quirks: ₱ is often read as `P £ $ # ®`, struck-out prices get
  mangled, and thumbnails and badges produce junk words.

## 2. Decide where it fits

- **Another screen of an app that already has a profile** (e.g. Shopee order
  *details* next to the order *list*): add a new profile with the same `app`
  and a different `format` and id (`shopee.order-details`). Make the two
  `detect()` functions exclude each other. The test "each sample is recognised
  as exactly one profile" enforces this.
- **A new shop**: add it to `shops.js`. That gives it a Settings section for
  the paying account, payee, category and tags. Then add its profile.
- **Reuse a building block** in `blocks/` when the layout matches:
  - `order-cards.js`: a list of order cards (store header with a status,
    items, "Total N items"). A new shop usually needs only a new config object;
    see `SHOPEE_ORDER_CARDS`.
  - `labeled-fields.js`: "Label / value" confirmation screens (bank
    transfers, bill payments, e-wallet receipts).
  - Otherwise write a new block if other apps are likely to share the layout,
    or keep the parsing inside the profile.
- Turn findings into transactions with `draft-builders.js` (`ordersDraft`,
  `paymentDraft`, `guessDraft`) so every app behaves the same way. Add a new
  builder only for a genuinely new kind of transaction.

## 3. Write the profile

`docs/js/recognition/profiles/<app>-<format>.js` exports an object with `id`,
`app`, `format`, optional `shop` and `help` (one line for the Scan screen),
and these functions:

- `detect(page)` returns a confidence from 0 to 1. Use `has()` and
  `countLines()` from `lines.js`. Count the screen's distinctive labels. Give
  a brand word a bonus when the screen shows one. Return 0 for known lookalikes
  (the Shopee list returns 0 when it sees "LazMall"). Aim for ≥ 0.8 on real
  samples and < 0.5 on every other sample.
- `parse(page)` returns findings. Lines are in reading order with word
  positions. Use `textFrom(line, minX)` to ignore thumbnail noise on the left,
  and the helpers in `text.js` for amounts, dates and names.
- `toDrafts(results, ctx)` receives every page recognised as this profile
  (`[{ findings, page }]`), so list screens can merge overlapping screenshots.
  It returns drafts. Put a human-readable `meta.label` and any `meta.warnings`
  on them, and set `meta.splittable` when splits can be saved separately.

Then:
- add it to `PROFILES` in `recognition/index.js`;
- add the new file(s) to `SHELL_FILES` in `docs/sw.js` (a unit test checks this).

## 4. Test with synthetic screenshots

1. Recreate the screen in `test/samples/<app>-<format>.html` with **fake**
   data, copying the real layout: thumbnails, badges, struck-out prices,
   colours. Reuse `_phone.css`.
2. `npm run samples -- <app>-<format>` renders `test/fixtures/images/<name>.png`.
3. `npm run ocr -- test/fixtures/images/<name>.png` writes
   `test/fixtures/ocr/<name>.json`.
4. In `test/unit/recognition.test.js`, add the sample to the
   "recognised as exactly one profile" map, and add a test for the drafts it
   produces (amounts, payee, date, accounts, warnings).
5. Also check the private real screenshots locally, with a throwaway script or
   a test that isn't committed.
6. Run `npm test`, then `npm run test:e2e` (add `PW_CHANNEL=chrome` to use an
   installed Chrome). Add an e2e step in `test/e2e/scan.spec.js` if the new
   screen needs a new flow.

## 5. Finish

- Update the "What can it read?" list in README.md.
- Tell the user which screens are now supported, and what still needs checking
  by hand (e.g. "the order date isn't on this screen").

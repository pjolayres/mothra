# Mothra: design handover

**What this is:** a complete description of Mothra as it works today (version 1.2.0, `main` at `237561d`, December 2026), with screenshots of every screen and state. It is the starting point for a full redesign of the UI in Claude Design, before the app is re-implemented.

**How to read it:** keep the behaviour, question the presentation. Sections 1 to 6 describe what exists. Section 7 is the current visual language. Sections 8 and 9 are the domain and the constraints any new design has to live with. Sections 10 to 12 are observations and open questions to start the design conversation.

**What's in the pack**

- `README.md`: this document.
- `screens/`: 63 screenshots. Phone size 390 × 844 at 2× (780 px wide). Files ending in `-full` or marked "full page" show the whole scrolling screen as if the phone were tall enough. Files ending in `--dark` are the same state in dark mode.
- `assets/`: the current app icons.
- All data is fake: a fake Firefly III server with made-up accounts, amounts and screenshots. The currency is the Philippine peso (₱) because that's the owner's.
- Some native controls can't be captured (account dropdowns, the date-time picker, text autocomplete). Their contents are described in text.
- To regenerate the screenshots after a change: `npm run screens` (script: `test/tools/capture-screens.js`).

---

## Contents

1. [Mothra in one minute](#1-mothra-in-one-minute)
2. [Feature inventory](#2-feature-inventory)
3. [Map of the app](#3-map-of-the-app)
4. [Screens, one by one](#4-screens-one-by-one)
5. [Key flows](#5-key-flows)
6. [Feedback: toasts, dialogs, sheets](#6-feedback-toasts-dialogs-sheets)
7. [Current visual language](#7-current-visual-language)
8. [The domain the UI has to express](#8-the-domain-the-ui-has-to-express)
9. [Constraints for the redesign](#9-constraints-for-the-redesign)
10. [Observations: what works, what doesn't](#10-observations-what-works-what-doesnt)
11. [Not in Mothra today](#11-not-in-mothra-today)
12. [Open questions for the design phase](#12-open-questions-for-the-design-phase)
13. [Screenshot index](#13-screenshot-index)

---

## 1. Mothra in one minute

**Firefly III** is a free, self-hosted personal finance manager: you run it on your own server and record every expense, income and transfer in it. Its web interface is thorough but slow to use on a phone, standing in a queue, with a receipt in your hand.

**Mothra** is a phone app for your own Firefly III. It's a web app you install from the browser (a PWA), hosted on GitHub Pages at `https://pjolayres.github.io/mothra/`. It has no server of its own: it talks to your Firefly III directly from the phone, and keeps everything else on the phone.

It's built for one person and their own Firefly server. The current user lives in the Philippines, which is why the examples are pesos, GCash and BPI (a local e-wallet and bank), Shopee (an online shop) and jeepney fares.

**The three jobs, from most to least frequent:**

1. **Log a repeating expense in one or two taps.** Coffee, a jeepney fare, rent. These are *templates*; a *one-tap* template saves the moment you tap it, with Undo.
2. **Turn a screenshot into a transaction.** A Shopee order list, a bank's "payment successful" screen, a receipt. Text is read on the phone (OCR) and becomes a filled-in form to check and save.
3. **Enter anything else** with a full form that mirrors Firefly III's own form: splits, foreign currency, tags, budgets.

**And around them:** it opens instantly and works offline (anything saved offline waits in an *outbox* and is sent later), it's private (the token is encrypted on the phone, screenshots never leave it unless you choose to attach them), and it can be moved to another phone with a backup file.

---

## 2. Feature inventory

Every feature in the app today, grouped by area. Screen numbers refer to [section 13](#13-screenshot-index).

### Connecting to Firefly III

- Connect with the server address and a Personal Access Token (created in Firefly under Options → Profile → OAuth). Instructions are folded in on the connect screen. (01)
- The token is encrypted on the phone with a key the browser can't export. It is never shown again, never logged, never in backups. Settings only says "encrypted on this phone since 12/4/2026". (36)
- Clear errors when the server can't be reached, with a checklist (Tailscale/VPN on, Chrome's local-network permission, CORS). (02)
- Change the address or replace the token later; leaving the token empty keeps the current one. (39)
- "Moving from another phone?": import a backup before connecting. (03)
- After connecting, Mothra loads and caches accounts, categories, budgets, tags, currencies, subscriptions (Firefly's "bills") and piggy banks, plus the 25 most recent transactions. The cache refreshes automatically after 6 hours, or on demand.

### Home

- Two big actions: **Scan screenshot** (opens the photo picker straight away) and **New transaction**. (05)
- **Quick add**: a grid of template tiles with emoji, name and amount ("enter amount" when the amount varies). A small ⚡ marks one-tap templates. Each tile has a "…" menu (also on long-press): Edit template, Open as form, Delete. A dashed "New template" tile ends the grid. "Manage" opens the template list. (05, 06)
- **Recent**: the latest 25 transactions from Firefly with description, date, from → to, and amount (red with − for expenses, green with + for income, neutral for transfers; a "4 splits" pill for split transactions). Tap one for: Repeat (new transaction like this), Make template, Open in Firefly. (05, 07)
- Top bar: refresh (reloads accounts and recent, sends the outbox), settings, and a cloud icon with a count badge when transactions are waiting to be sent. (41)
- Banners: "You're offline…", "3 transactions are waiting to be sent →", "No accounts loaded yet. Load them now". (41)
- Empty state for templates with a short explanation, "Create your first template", and a tip. (04)

### Templates

- A template stores a whole transaction minus the date: type, accounts, payee, amount (optional), category, tags, notes, splits, foreign currency, budget and so on. Plus an emoji icon, a name and the one-tap switch. (21, 22)
- **One-tap save:** tapping the tile saves immediately and shows "Saved ☕ Coffee · ₱180.00" with **Undo** (which deletes it from Firefly, or from the outbox if offline). Needs everything a save needs (amount, account, description); otherwise the tile opens the form. If Firefly refuses it, an error toast shows and the form opens. (08)
- A template without an amount opens the form filled in, with the date set to now, so you only type the amount. (23)
- Create a template from scratch, from a recent transaction (Make template), or from the form you're filling in ("Save as template"). (19, 21)
- Reorder templates with ▲ ▼ on the Templates screen; delete from the tile menu or the editor. (20)

### The transaction form

Used for new transactions, templates, repeats, scan reviews and outbox edits. It's deliberately laid out like Firefly III's own form.

- Type: **Expense**, **Income** or **Transfer** (Firefly calls them withdrawal, deposit, transfer). (10, 14, 15)
- **Splits** as tabs ("Split 1", "Split 2", +), a running **Total**, and a "Description of the split transaction" when there's more than one. Your account(s) and the date apply to all splits; everything else is per split. A split with an error gets a red dot on its tab, and saving jumps to it. (16, 17)
- **Basic transaction information:** Description (suggests descriptions you've used before; picking one fills the empty payee, category, budget, tags and account the same way as last time), your account and the counterparty (labels change with the type: Paid from / Paid to, Received from / Into account, From / To), and Date (date and time).
- **Account pickers** are native dropdowns grouped as Favorites, Asset accounts, Liabilities (and Expense / Revenue accounts for payees). Credit cards are labelled "· credit card".
- **Payee:** pick an existing expense/revenue account or liability, or "New…" to type a name; Firefly creates the account when you save. (13)
- **Amount information:** a big amount field in the account's currency (its name shown on the right, e.g. "Philippine Peso"). It accepts arithmetic, so `1,299.75 + 84.50`, `275*4` and `(120+80)/2` work and show "= ₱1,384.25" while you type. An optional amount in a foreign currency, with the exchange rate shown ("1 JPY = 0.3788 PHP"). A transfer between accounts in different currencies asks for the amount that arrives. (11, 13)
- **Meta information:** Category (free text with suggestions from Firefly), Tags (chips; type to filter your Firefly tags, "Add “…”" for a new one, comma or Enter to add, × to remove), Notes. Budget and Subscription (expenses) or Piggy bank (transfers) are folded under a toggle and open automatically when filled. (12, 15)
- **Extra information:** attach files; for scans, "Attach the screenshot", "Remember “PAYEE”" and the reference number used to catch duplicates. (30)
- Validation lists everything to fix in one red box at the bottom. Firefly's own errors (e.g. a duplicate) appear in the same place. (17, 35)
- Sticky bottom bar: **Save as template** and **Save to Firefly**. Offline it reads "Save (sends when online)". (12, 40)

### Screenshot scanning

- Pick several screenshots at once, take a photo, or share images to Mothra from the Android gallery. (24)
- Text recognition runs on the phone (Tesseract OCR, a 7 MB download on first use, which can also be pre-downloaded in Settings). Each image shows its progress: "Loading OCR engine…", "Waiting…", "Read ✓". (25)
- Mothra recognises which kind of screen each image is, and turns it into one or more **drafts**. (26)
  - **Shopee order list:** one split per order, using the total actually paid. Overlapping screenshots are merged so an order isn't counted twice. Uses the Shopee settings (paying account, payee, category, tags). "One per order" turns the draft into one transaction per order. (26, 33)
  - **Bank or e-wallet payment confirmation** (BPI and similar): amount, date and time, payee, your account (matched by name or last four digits) and the reference number. (30)
  - **Anything else:** amount, date, reference and merchant are guessed for you to check.
- If recognition is wrong, re-label a page ("Change" → Shopee order list / Payment confirmation / Unrecognised screen). (27)
- Each draft card shows its label, splits, date, total, the first six lines, and "N things to check". (26)
- **Review & save** opens the form with the warnings at the top (e.g. "Shopee's order list doesn't show when you paid, so the date is set to now."). (29)
- The **reference number** stops the same screenshot being imported twice: Mothra searches Firefly first and asks before saving again. (34)
- **Remember the payee:** ticking "Remember “SAMPLE CARD SERVICES CORP”" creates a payee alias, so next time the destination, category, budget and tags are filled in. (30)
- "Show the recognised text" reveals the raw OCR text per image. (28)
- Saved drafts turn into "✓ Saved"; when all are saved, "All saved." and Done. (31, 32)

### Payee aliases

- Rules like "when the screenshot contains `BPI EXPRESS CARD`, use the Credit Card account". Each has optional description, category, budget and tags. An alias pointing to one of your own accounts turns a payment into a transfer. Managed in Settings, also created by "Remember" when saving a scan. (36, 37)

### Favorite accounts

- Choose favorites per kind (asset, liability, expense, revenue). They're listed first, in your order, in every account and payee dropdown. Nothing is pre-selected because of a favorite. (36)

### Shop settings

- Per supported shop (Shopee today): which account pays ("Ask each time" or an account), the payee (the shop for every order, or the store name), default category and tags. (36)

### Offline and the outbox

- The app opens without a connection. Saving offline keeps the transaction on the phone ("Offline: kept on this phone, will send later"). (40, 41)
- **Waiting to send**: each waiting transaction with "Waiting since…", any error Firefly returned ("Firefly said: …"), Edit and Discard, and "Send now". (42, 43)
- Waiting transactions are sent automatically when the phone is back online or the app opens: "Sent 3 waiting transactions to Firefly". (44)

### Settings

Connection (address, Firefly version, signed-in email, token status, change, reload accounts), Saving (default account; run Firefly rules; block duplicates; attach screenshots by default), Favorite accounts, Shopee scans, Payee aliases, Backup, Offline (download OCR engine), Danger zone (Remove token; Clear this phone), version and source link. (36)

### Backup and moving phones

- **Export** writes one JSON file with everything except the token: address, settings, aliases, templates, cached accounts and the like, recent transactions and waiting transactions (with screenshots). **Import** restores it: "Restored 6 templates, 2 aliases, 9 accounts". Available in Settings, on the Templates screen and on the connect screen. (03, 20, 36)
- **Remove token** keeps everything else; **Clear this phone** removes everything from the phone (nothing in Firefly). Both confirm first. (38)

### Installing and updating

- Install from Chrome ("Install app") or Safari ("Add to Home Screen"). Standalone window, portrait, dark splash. App-icon shortcuts: **Scan** and **New**. On Android, Mothra appears in the share sheet for images.
- Updates download themselves in the background; "A new version of Mothra is ready. **Update**". If ignored, the new version starts at the next launch. (45)

---

## 3. Map of the app

There's no tab bar. **Home is the hub**: everything is one step away from it, and every other screen has a back arrow top left.

```
Connect to Firefly III  (first launch, or after the token is removed)
        │
        ▼
Home ─┬─ Scan screenshot ─▶ (photo picker) ─▶ Scan ─▶ Review scan (form) ─▶ back to Scan
      ├─ New transaction ─▶ form
      ├─ template tile ─▶ saved instantly (one-tap)  or  form, filled in
      │     └─ "…" ─▶ Edit template · Open as form · Delete
      ├─ "Manage" ─▶ Templates ─▶ New / Edit template
      ├─ recent row ─▶ Repeat (form) · Make template · Open in Firefly (browser)
      ├─ cloud badge / banner ─▶ Waiting to send ─▶ Edit (form)
      ├─ refresh
      └─ gear ─▶ Settings ─▶ Connection
                          └─ alias editor (dialog)
```

| Route | Title in the top bar | How you get there | Back goes to |
|---|---|---|---|
| `#/setup` (not connected) | Connect to Firefly III | First launch; after Remove token or Clear this phone | (none) |
| `#/` | Mothra | Launch | (none) |
| `#/new` | New transaction | Home; app-icon shortcut "New" | Home |
| `#/new?t=…` | ☕ Coffee (template's emoji and name) | Tap a template that isn't one-tap; tile menu → Open as form | Home |
| `#/new?r=…` | Repeat transaction | Recent → Repeat | Home |
| `#/new?d=…` | Review scan | Scan → Review & save | Scan |
| `#/scan` | Scan | Home → Scan screenshot (after picking); app-icon shortcut "Scan"; Android share | Home |
| `#/templates` | Templates | Home → Manage | Home |
| `#/template` | New template | "New template" tile, empty state, Templates screen, recent → Make template, form → Save as template | Templates |
| `#/template?id=…` | Edit template | Tile menu → Edit; Templates row | Templates |
| `#/settings` | Settings | Home → gear | Home |
| `#/setup` (connected) | Connection | Settings → Change address or token | Settings |
| `#/outbox` | Waiting to send | Home → cloud badge or banner | Home |
| `#/outbox?edit=…` | Waiting to send (form) | Waiting to send → Edit | Waiting to send |

Overlays on top of screens: bottom **sheets** (action menus), centred **dialogs** (confirmations, alias editor), and **toasts** at the bottom (see [section 6](#6-feedback-toasts-dialogs-sheets)).

---

## 4. Screens, one by one

### 4.1 Start-up

While the app loads, a glowing amber dot pulses alone in the middle of an empty page (no screenshot; it lasts a fraction of a second once installed).

### 4.2 Connect to Firefly III

**Purpose:** first-run setup. **Shown when:** no token is stored.

Top to bottom: brand-dot hero with "Mothra" and "Quick add, templates and screenshot scanning for your own Firefly III." → a card with **Firefly III address** (placeholder `https://firefly.example.com`), **Personal Access Token** (multi-line, placeholder "Paste your Personal Access Token"), a note that the token is encrypted and never shown again, and **Connect** → "How to get a token" (open by default, three numbered steps) → "Moving from another phone?" (folded; holds the Backup card).

States: button reads "Connecting…" then "Loading accounts…"; inline errors ("Enter the address of your Firefly III.", "Paste a Personal Access Token."); a network error with a three-point checklist (02); success toast "Connected to Firefly III 6.4.0" and you land on Home.

<p>
<img src="screens/01-connect.png" width="240" alt="Connect screen">
<img src="screens/01-connect--dark.png" width="240" alt="Connect screen, dark">
<img src="screens/02-connect-error.png" width="240" alt="Connect error with checklist">
<img src="screens/03-connect-moving-phones.png" width="240" alt="Connect screen with backup import open">
</p>

### 4.3 Home

**Purpose:** the launch screen and hub; the fastest way to log something.

Top bar: brand dot, "Mothra", then (when needed) the cloud badge, refresh, settings. Then, in order:

1. Banners when relevant: offline, waiting to send (a link), no accounts loaded.
2. Two big buttons side by side: **Scan screenshot** (amber, primary) and **New transaction** (white card).
3. **Quick add** heading with "Manage" on the right, then the template grid (three columns on a phone; more on wide screens), ending with the dashed **New template** tile.
4. **Recent** heading, then the list of up to 25 transactions.

States: empty (04: templates explainer, "Nothing yet." under Recent); populated (05); tile menu (06); recent menu (07); after a one-tap save (08, toast with Undo); offline with waiting transactions (41); wide screen (09: a centred column, max 640 px).

<p>
<img src="screens/04-home-empty.png" width="240" alt="Home, empty">
<img src="screens/05-home.png" width="240" alt="Home">
<img src="screens/05-home--dark.png" width="240" alt="Home, dark">
<img src="screens/05-home-full.png" width="240" alt="Home, whole page">
</p>
<p>
<img src="screens/06-home-template-menu.png" width="240" alt="Template tile menu">
<img src="screens/07-home-recent-menu.png" width="240" alt="Recent transaction menu">
<img src="screens/08-home-one-tap-saved-toast.png" width="240" alt="One-tap save with Undo">
<img src="screens/41-home-offline.png" width="240" alt="Home offline, with waiting transactions">
</p>
<p>
<img src="screens/41-home-offline--dark.png" width="240" alt="Home offline, dark">
<img src="screens/09-home-wide-screen.png" width="490" alt="Home on a wide screen">
</p>

### 4.4 The transaction form

**Purpose:** enter or check one transaction (which can have several splits). **Titles:** New transaction, the template's name ("☕ Coffee"), Repeat transaction, Review scan, Waiting to send, New/Edit template.

Anatomy, top to bottom:

1. *(Templates only)* a card with **Icon** (one emoji), **Template name** and **One-tap save** ("Tapping the template saves it right away (with Undo). Needs an amount and account.").
2. *(Scans only)* an amber box listing the warnings.
3. Segmented control: **Expense** (red when on) · **Income** (green) · **Transfer**.
4. *(Several splits only)* card "Description of the split transaction".
5. Split bar: tabs **Split 1 … n**, a round **+**, and **Total: ₱1,384.25** on the right.
6. Card **Basic transaction information**: a note when there are several splits ("“Paid from” and the date apply to every split."), Description, the two account fields, Date (not in templates).
7. Card **Amount information**: "Amount" with the currency name on the right, the big amount field, the "= ₱…" result while typing arithmetic, then "Amount in foreign currency, if any" (currency dropdown + amount, disabled until a currency is chosen) and the rate.
8. Card **Meta information**: Category, Tags, Notes, then a toggle "Budget, subscription" (expenses) or "Piggy bank" (transfers).
9. *(Several splits)* "× Remove split 2".
10. Card **Extra information**: Attach the screenshot (scans), Attachments ("+ Choose files", a removable list), Remember “PAYEE” (scans), Reference (scans).
11. Red error box when saving fails.
12. Sticky bottom bar: **Save as template** (outlined) and **Save to Firefly** (amber); "Saving…" while busy.

**What the two account fields are, per type:**

| Type | First field | Second field |
|---|---|---|
| Expense | **Paid from**: your asset account or liability | **Paid to**: an expense account or liability, or "New…" + a name |
| Income | **Received from**: a revenue account or liability, or "New…" + a name | **Into account**: your asset account or liability |
| Transfer | **From**: your account | **To**: your account |

**Dropdown contents (native, not capturable):** your accounts are grouped *Favorites*, *Asset accounts*, *Liabilities*, with "Choose account…" as the empty option. Payees: "Choose…" (hidden placeholder), "New…", then *Favorites*, *Expense accounts* (or *Revenue accounts*, sorted A–Z), *Liabilities*. Foreign currency: "None", then every enabled Firefly currency except the account's own, as "JPY · Japanese yen".

<p>
<img src="screens/10-new-expense-empty.png" width="240" alt="New expense, empty">
<img src="screens/10-new-expense-empty--dark.png" width="240" alt="New expense, empty, dark">
<img src="screens/11-new-expense-filled-tag-picker.png" width="240" alt="Tag picker open">
<img src="screens/12-new-expense-filled.png" width="240" alt="Filled expense, whole form">
</p>
<p>
<img src="screens/13-new-expense-new-payee-foreign-currency.png" width="240" alt="New payee and foreign currency">
<img src="screens/14-new-income.png" width="240" alt="Income">
<img src="screens/15-new-transfer.png" width="240" alt="Transfer with piggy bank">
<img src="screens/16-new-splits.png" width="240" alt="Three splits">
</p>
<p>
<img src="screens/17-new-splits-validation-errors.png" width="240" alt="Validation errors">
<img src="screens/18-repeat-transaction.png" width="240" alt="Repeat of a split transaction">
<img src="screens/35-form-firefly-error.png" width="240" alt="Error returned by Firefly">
<img src="screens/40-new-offline.png" width="240" alt="Form while offline">
</p>
<p>
<img src="screens/11-new-expense-filled-tag-picker--dark.png" width="240" alt="Tag picker, dark">
<img src="screens/16-new-splits--dark.png" width="240" alt="Three splits, dark">
</p>

**Validation messages** (shown together in the red box; "Split 2: " is prefixed when there are several splits):
"Choose the account the money comes from." · "Choose the account the money goes into." · "Choose the account the money goes to." · "From and To must be different accounts." · "enter an amount above zero." · "add a description." · "choose the currency of the foreign amount, or clear it." · "the foreign currency must differ from the account's (PHP)." · "the foreign amount isn't a number above zero." · "enter the amount in JPY." · "the accounts use different currencies. Enter the amount that arrives in USD as the foreign amount." · Templates: "Give the template a name." · "the amount isn't a number."

### 4.5 Templates

**Templates** (from Home → Manage): a full-width amber "+ New template", then one row per template (emoji, name, a "one-tap" pill, "Expense · 1 split") with ▲ ▼ to reorder, then the Backup card.

**New / Edit template:** the form in template mode, under the hint "Fill in what stays the same each time. Leave the amount empty if it changes; you'll be asked for it when you use the template." No date and no attachments; the amount says "Optional"; the button says "Save template". Edit adds an × in the top bar to delete. Made from a recent transaction, it's pre-filled with that transaction (19).

<p>
<img src="screens/20-templates-manage.png" width="240" alt="Templates list">
<img src="screens/20-templates-manage--dark.png" width="240" alt="Templates list, dark">
<img src="screens/21-template-new.png" width="240" alt="New template">
<img src="screens/22-template-edit.png" width="240" alt="Edit template">
</p>
<p>
<img src="screens/19-template-from-recent.png" width="240" alt="Template from a recent transaction">
<img src="screens/23-template-used-asks-amount.png" width="240" alt="Using a template without an amount">
</p>

### 4.6 Scan

**Start** (24): two amber buttons, **Choose screenshots** and **Take a photo**, then a card "What can it read?" listing the supported screens and a privacy note ("Reading happens on this phone. Nothing is sent anywhere except your own Firefly server, and only when you tap Save."). Note that Home's Scan button skips this page and opens the photo picker directly; the start page only shows up through the app-icon shortcut "Scan" or after "Start over" (×).

**Reading** (25): a horizontal strip of thumbnails (96 × 150) with live status under each, and "Reading your screenshots… The first scan downloads the OCR engine (about 7 MB)."

**Results** (26): each thumbnail is captioned with what it was recognised as, plus a "Change" link (27). Then one card per draft: label ("Shopee · 4 orders", "BPI payment"), "4 splits · 2026-12-04 18:45", the total, up to six lines (+ "N more"), "2 things to check" in amber, and the buttons **One per order** (multi-order drafts) and **Review & save**. At the bottom, "Show the recognised text" (28). The × in the top bar starts over.

**Review** (29, 30): the form titled "Review scan", warnings at the top, back arrow returns to the results.

**After saving** (31, 32): the card dims and shows "✓ Saved"; when every draft is saved, "All saved." and **Done**.

Other states: "Nothing usable was found. Try a sharper screenshot, or enter it manually." (no drafts); "A reader failed and the screenshot was treated as unrecognised: …"; toast "No text could be read from these images."; "Opening shared screenshots…" (Android share).

<p>
<img src="screens/24-scan-start.png" width="240" alt="Scan start">
<img src="screens/24-scan-start--dark.png" width="240" alt="Scan start, dark">
<img src="screens/25-scan-reading.png" width="240" alt="Reading screenshots">
<img src="screens/26-scan-results.png" width="240" alt="Scan results">
</p>
<p>
<img src="screens/26-scan-results--dark.png" width="240" alt="Scan results, dark">
<img src="screens/26-scan-results-full.png" width="240" alt="Scan results, whole page">
<img src="screens/27-scan-change-recognition.png" width="240" alt="Re-label a screenshot">
<img src="screens/28-scan-recognised-text.png" width="240" alt="Recognised text">
</p>
<p>
<img src="screens/29-scan-review-shopee.png" width="240" alt="Review a Shopee draft">
<img src="screens/29-scan-review-shopee--dark.png" width="240" alt="Review a Shopee draft, dark">
<img src="screens/29-scan-review-shopee-full.png" width="240" alt="Review a Shopee draft, whole form">
<img src="screens/30-scan-review-payment.png" width="240" alt="Review a payment confirmation">
</p>
<p>
<img src="screens/31-scan-one-saved.png" width="240" alt="One draft saved">
<img src="screens/32-scan-all-saved.png" width="240" alt="All saved">
<img src="screens/33-scan-one-per-order.png" width="240" alt="One draft per order">
<img src="screens/34-scan-already-saved-dialog.png" width="240" alt="Already saved dialog">
</p>

The sample screenshots that were scanned (fake, from `test/fixtures/images/`) are a Shopee "My Purchases" list in two overlapping parts and a bank "Payment successful" screen.

### 4.7 Settings

One long page of cards, in this order:

1. **Connection:** address; "Firefly III 6.4.0 · you@example.com"; token status; **Change address or token**; **Reload accounts & categories**; "last loaded …".
2. **Saving:** Default account for new transactions (dropdown); checkboxes with explanations: Run my Firefly rules (on), Block duplicates (on), Attach screenshots by default (off).
3. **Favorite accounts:** per kind (Asset accounts, Liabilities, Expense accounts, Revenue accounts) a list of favorites with × and an "Add a favorite…" dropdown.
4. **Shopee scans:** Pay with (account, or "Ask each time"), Payee ("“Shopee” for every order" or "The store name"), Default category, Tags.
5. **Payee aliases:** "+ Add", an explanation, then rows "PATTERN → account · category · tags". Tapping a row opens the alias editor dialog (37): When the screenshot contains · Use this account / payee · Description · Category · Budget · Tags, with Delete / Cancel / Save.
6. **Backup:** Export, Import.
7. **Offline:** Download OCR engine ("Downloading…" → "OCR ready offline").
8. **Danger zone:** Remove token (red text), Clear this phone (red button), both with a confirmation (38).
9. Footer: "Mothra 1.2.0 · source".

**Connection** (39): the connect form without the hero, with "New token (leave empty to keep the current one)" and **Save**.

<p>
<img src="screens/36-settings.png" width="240" alt="Settings">
<img src="screens/36-settings--dark.png" width="240" alt="Settings, dark">
<img src="screens/36-settings-full.png" width="240" alt="Settings, whole page">
<img src="screens/37-settings-edit-alias.png" width="240" alt="Alias editor">
</p>
<p>
<img src="screens/37-settings-edit-alias--dark.png" width="240" alt="Alias editor, dark">
<img src="screens/38-settings-clear-confirm.png" width="240" alt="Clear this phone confirmation">
<img src="screens/39-connection-change.png" width="240" alt="Connection">
</p>

### 4.8 Waiting to send (outbox)

**Purpose:** see and fix what hasn't reached Firefly yet. **Reached from:** the cloud badge or banner on Home.

An amber **Send now** (disabled offline), then one card per transaction: "Dinner with friends · ₱1,250.00", "Waiting since 12/4/2026, 9:12 AM", Firefly's error in a red box if a previous send failed, and **Edit** / **Discard**. Edit opens the form; saving sends it. Empty: "Nothing waiting. Everything is in Firefly."

<p>
<img src="screens/42-outbox.png" width="240" alt="Waiting to send">
<img src="screens/42-outbox--dark.png" width="240" alt="Waiting to send, dark">
<img src="screens/43-outbox-edit.png" width="240" alt="Editing a waiting transaction">
<img src="screens/44-back-online-sent-toast.png" width="240" alt="Sent when back online">
</p>

---

## 5. Key flows

Tap counts start from Home with the app open.

| Flow | Steps | Taps |
|---|---|---|
| **One-tap template** | Tap the tile → toast "Saved ☕ Coffee · ₱180.00 · Undo" | 1 |
| **Template that needs an amount** | Tap the tile → form opens filled in → type the amount → Save to Firefly → back on Home with a toast | 3 + typing |
| **Manual expense** | New transaction → Description (picking a past one fills the rest) → Paid to → Amount → Save. "Paid from" starts on the default account | 4–5 + typing |
| **Scan** | Scan screenshot → pick 1 or more images → wait a few seconds per image → Review & save → check, fix → Save to Firefly → repeat per draft → Done | 4 + per draft |
| **Repeat** | Tap a recent transaction → Repeat → form with the same details, date now → Save | 3 |
| **Make a template** | Tap a recent transaction → Make template → name, emoji, one-tap → Save template | 3 + typing |
| **Offline** | Save as usual → "Offline: kept on this phone" → banner and badge on Home → sent automatically when back online ("Sent 2 waiting transactions to Firefly"), or Send now / Edit / Discard | as usual |
| **First run** | Open → address + token → Connect → Home (empty state) | 1 + pasting |
| **Move phones** | Old phone: Settings → Export. New phone: "Moving from another phone?" → Import → paste a new token → Connect | |
| **Update** | Open the app → toast "A new version of Mothra is ready. Update" → tap Update (or ignore; it applies at next launch) | 1 |

---

## 6. Feedback: toasts, dialogs, sheets

**Toasts** (dark pill above the bottom edge; 3.5 s, or 6 s with an action; red for errors):

- "Connected to Firefly III 6.4.0"
- "Saved: Lunch · ₱295.00" / "Offline: kept on this phone, will send later"
- "Saved ☕ Coffee · ₱180.00" **Undo** → "Undone" / "Offline: ☕ Coffee · ₱180.00 will be sent later" **Undo**
- "Template “Coffee” saved"
- "Updated: 5 accounts, 4 categories, 2 budgets" (refresh)
- "Sent 2 waiting transactions to Firefly"
- "Restored 6 templates, 2 aliases, 9 accounts, 1 waiting"
- "A new version of Mothra is ready." **Update**
- Errors: "Saved, but the screenshot wasn't attached: …", "No text could be read from these images.", "Couldn't undo: …", "Export failed: …"

**Dialogs** (centred card over a dim backdrop):

- "Delete the “Coffee” template?" Cancel / **Delete** (red)
- "A transaction with this reference was already saved (Nov 23). Save it again anyway?" Cancel / **Save again** (34)
- "Re-reading rebuilds the list below. Anything already saved stays in Firefly." Cancel / **Re-read**
- "Discard this transaction? It was never sent to Firefly." Cancel / **Discard** (red)
- "Remove the access token from this phone? Templates and everything else stay. You will need to paste a token again." Cancel / **Remove token** (red)
- "Remove the token, templates, aliases, cached accounts and waiting transactions from this phone? Nothing in Firefly is touched. Export a backup first if you want to keep them." Cancel / **Remove everything** (red) (38)
- The payee alias editor (37)

**Bottom sheets** (action menus that slide up, with a muted title and Cancel):

- Template: Edit template · Open as form · Delete (red) (06)
- Recent transaction: Repeat (new transaction like this) · Make template · Open in Firefly (07)
- "Screenshot 3 is…": Shopee · Order list · ✓ Bank or e-wallet · Payment confirmation · Unrecognised screen (27)

<p>
<img src="screens/45-update-ready-toast.png" width="240" alt="Update available toast">
<img src="screens/06-home-template-menu--dark.png" width="240" alt="Sheet, dark">
</p>

---

## 7. Current visual language

The current look is a plain, native-feeling phone UI: system font, light grey ground with white cards, one warm amber accent, and a dark theme that follows the phone's setting. Everything below comes from `docs/css/app.css` and `docs/js/icons.js`.

### Colour tokens

| Token | Light | Dark | Used for |
|---|---|---|---|
| `--bg` | `#f4f5f7` | `#0f1115` | Page background, top bar (88 % with blur) |
| `--card` | `#ffffff` | `#181b21` | Cards, tiles, list rows, buttons |
| `--card-2` | `#f0f1f4` | `#1f232b` | Inputs, segmented-control track, pressed states, pills |
| `--text` | `#15171c` | `#e9ebef` | Text |
| `--muted` | `#6a7180` | `#98a0ad` | Labels, secondary text, placeholders |
| `--line` | `#e2e5ea` | `#2a2f38` | Borders, dividers |
| `--accent` | `#f5a623` | `#ffb636` | Primary buttons, Scan button, tag chips, focus border, badge, ⚡ |
| `--accent-ink` | `#221500` | `#221500` | Text on amber |
| `--accent-soft` | `#fff4dd` | `#2b2416` | Highlighted list option, pressed tile |
| `--out` | `#d23c3c` | `#ff7a7a` | Expenses, errors, danger |
| `--in` | `#1f9d55` | `#5bd68f` | Income, "Saved" |
| `--warn-bg` / `--warn-line` | `#fff7e0` / `#f2d48a` | `#2a2314` / `#5a4719` | Warning boxes ("things to check": `#b7791f` / `#f2c66d`) |
| `--err-bg` / `--err-line` | `#fdecec` / `#f1b5b5` | `#2c1717` / `#5e2a2a` | Error boxes |
| Toast | `#1d2027` (errors `#5b1c1c`), text `#f2f3f5` | same | Toasts |
| Theme colour | `#0f1115` | | Browser bar, splash |

### Type

System font stack (`system-ui, -apple-system, "Segoe UI", Roboto, …`); base 16 px / 1.45. No custom fonts.

| Use | Size / weight |
|---|---|
| Top-bar title | 19 / 700 |
| Connect hero "Mothra" | 24 / 750 |
| Section heading ("Quick add", "Recent") | 15 / 650 |
| Card title ("Basic transaction information") | 15–16 / 650 |
| Amount input | 26 / 700, tabular figures |
| Draft total | 20 / 750 |
| Body, inputs, buttons | 16 (buttons 600) |
| Field labels | 12.5 / 600, muted |
| Secondary text, hints | 13 |
| Tile name / tile amount | 14 / 650, 12.5 |
| Pills | 11 / 600 |

### Shape, size, spacing

- Radii: cards 14, buttons 12, inputs 11, tiles 16, big buttons 18, dialogs 18, bottom sheets 20 (top corners), chips 8, pills fully round.
- Touch targets: buttons 46 px tall (small 36), Save bar 52, inputs 46, icon buttons 42 × 42 (small 34).
- Layout: one column, max 640 px wide, centred; 14 px side padding; 14 px between sections; 12 px between form cards; 10 px gaps in grids.
- Elevation: light theme uses a soft two-layer shadow on cards; dark theme uses none (borders only). Dialogs and the tag list have larger shadows.
- Top bar: sticky, translucent with background blur, respects the notch (safe-area insets). The Save bar is sticky at the bottom with a fade into the background.

### Icons and brand

- 12 line icons on a 24 px grid, 2 px stroke, round caps: back, gear, refresh, scan, plus, more (…), x, cloud (upload), check, image, camera, bolt (⚡ one-tap).
- Templates use **emoji** as their icons, chosen by the user.
- **Brand mark:** a glowing amber dot (radial gradient with a soft halo) next to the name in the top bar, larger on the connect screen, pulsing while loading. The app icon is the same glowing amber circle with a dark "+" on a near-black rounded square (`docs/icons/`).
- Motion is minimal: pressed buttons shift 1 px or scale to 98 %, the refresh icon spins, toasts slide up, the loading dot pulses. All of it is off with "reduce motion".

<p>
<img src="assets/icon-512.png" width="120" alt="App icon">
<img src="assets/maskable-512.png" width="120" alt="Maskable app icon">
</p>

---

## 8. The domain the UI has to express

A redesign can reorganise these, but each one has to exist somewhere.

**A transaction** (Firefly calls it a transaction *group*) has:

- one **type**: expense (withdrawal), income (deposit) or transfer;
- **shared** fields: your account (and the second account for a transfer), the date and time, a group description when it has several splits, and a reference number (from scans);
- one or more **splits**, each with: description, amount (in the account's currency), optional foreign amount and currency, payee (for expenses and income), category, tags, notes, and the type-specific budget and subscription (expenses) or piggy bank (transfers);
- optional **attachments** (files, or the scanned screenshot).

**Accounts** come in four kinds: *asset* (bank, wallet, cash, including credit cards marked as such), *liability* (loans, cards set up as liabilities), *expense* (where money goes: shops, people) and *revenue* (where it comes from: employers). Your own accounts are assets and liabilities. Each own account has one currency. An expense from an asset to a liability, like paying a loan, is still an expense; asset to asset is a transfer.

**Reference data** cached from Firefly: accounts, categories, budgets, tags, currencies (the default is shown as the amount's currency), subscriptions, piggy banks.

**Mothra's own data**, all on the phone:

| Thing | Holds |
|---|---|
| Template | name, emoji, one-tap on/off, order, and a whole transaction without a date |
| Payee alias | text to look for → account/payee, and optional description, category, budget, tags |
| Favorite accounts | ordered list of account ids |
| Shop settings | per shop: paying account, payee rule, category, tags |
| Settings | default account, run rules, block duplicates, attach screenshots by default |
| Outbox item | the transaction to send, attachments, a one-line summary, when it was queued, the last error |
| Connection | server address, Firefly version, email (the token is stored separately, encrypted) |
| Scan session | images, their OCR text, what each was recognised as, the drafts and which are saved (in memory only) |

---

## 9. Constraints for the redesign

### Fixed by how Mothra is built and hosted

- **No build step, no framework, no runtime dependencies.** Plain HTML, CSS and JavaScript modules, published exactly as written. Components have to be buildable by hand with DOM calls; a design system means CSS classes and tokens, not a React library.
- **Strict Content-Security-Policy:** no inline scripts or styles, no `style="…"` attributes, no `eval`. Styles live in CSS files; dynamic styles are set from code.
- **Only the app's own files load.** Fonts, icons and images must be bundled with the app (no Google Fonts or icon CDNs). Every added file must be listed for offline use, so keep the asset count and weight modest; a custom font is possible but costs download size.
- **Installed web app (PWA):** standalone window, portrait, served from a sub-path (`/mothra/`). Must respect the notch and home-indicator safe areas. Primary platform: Android Chrome (it's also a share target for images); iPhone Safari home-screen install must work too.
- **Offline first:** every screen must open without a connection; Firefly data shown is a cache. Online/offline and "waiting to send" states need a home in any design.
- **On-device OCR:** reading takes a few seconds per image, and the first scan downloads about 7 MB. Scanning needs a waiting state with per-image progress.
- **Light and dark** follow the phone's setting today (no in-app switch).

### Rules about data and privacy (keep)

- The token is never shown, logged, exported or put in a backup. Settings can only say whether one is stored and since when.
- Screenshots stay on the phone unless the user chooses to attach them.
- Everything Mothra creates lives on the phone and must be in the backup.

### Project rules a redesign may want to revisit (decide explicitly)

- **"Keep the form close to Firefly III's own form"**, with its card names (Basic transaction information, Amount information, Meta information, Extra information) and split tabs, so the two feel the same. This is a deliberate rule in the project today. A redesign that breaks from it should say so and be agreed.
- **Native dropdowns for account and payee pickers**, built from the favorites-first grouping. Native pickers are accessible and familiar but can't be searched and get long; a custom picker is possible but must work with phone keyboards and screen readers.
- **UI copy**: short, plain, second person; say what happened and what to do next. This should stay.

### Accessibility baseline today

Icon buttons have labels; the split tabs and tag picker use proper roles and keyboard support; inputs are 16 px (no zoom on iPhone); focus shows an amber border; reduced motion is respected. Amber buttons use near-black text for contrast.

---

## 10. Observations: what works, what doesn't

These are notes from reading the code and walking every screen, to start the conversation. They are not decisions.

### Worth keeping

- **Speed where it matters:** one-tap templates with Undo, descriptions that fill in the rest from history, arithmetic in the amount field, a default account, favorites first.
- **Plain, honest copy** that says what happened and what to do next, including privacy notes in context.
- **A complete offline story:** banner, badge, outbox with errors, automatic sending.
- **Scanning explains itself:** what it can read, what it recognised (and "Change"), "things to check", the raw text when in doubt, and duplicate protection.
- **Dark mode** with the same structure.

### Where it struggles

1. **The form is long and the amount comes late.** For a new expense the amount is the sixth field, in the bottom fifth of a 390 × 844 screen (10), and under the keyboard while you type the description. A ₱13 fare and a four-split shopping haul get the same four cards. Typical entry needs description, payee and amount; the rest could fold away.
2. **Account fields change meaning with the type.** Switching Expense / Income / Transfer swaps the labels and the order of the two account fields (Paid from / Paid to → Received from / Into account → From / To).
3. **Pickers don't scale.** Native dropdowns can't be searched, and expense-account lists grow long because Firefly creates one per payee. "New…" plus a separate text box is awkward, and a payee saved recently (e.g. "Neighborhood Market") still shows as "New…" until the cached accounts are reloaded (12).
4. **Splits are hard to scan.** Tabs are numbered, not named; which fields are shared is explained in a sentence; the total is small text in the corner.
5. **Errors appear after the fact, at the bottom.** All problems are listed in one red box below the form; fields themselves aren't marked (only the split tab gets a dot) (17).
6. **Navigation hides things.** No persistent navigation; template management, the outbox and the scan start page (the only place with "Take a photo") are one level deeper than they look. Home's "Scan screenshot" goes straight to the gallery, so the camera option is effectively hidden.
7. **Settings is a single long page** of nine cards that mixes everyday things (favorites, aliases, shop defaults) with rare ones (token, danger zone). The Backup card appears in three places (Templates, Settings, connect screen).
8. **Home's tiles are ambiguous.** It's hard to tell before tapping whether a tile saves instantly (only a small ⚡) or opens a form ("enter amount"). The "…" menu and long-press are easy to miss.
9. **Recent is thin.** A flat list of 25 with no day grouping, no balances, and no way to view or edit a saved transaction in Mothra (only Repeat, Make template, or Open in Firefly).
10. **Scan review is dense.** Small thumbnails with underlined "Change" links; warnings are a count until you open the draft; the "Remember" checkbox sits at the bottom of the form, far from the payee it affects (30).
11. **Feedback is mostly toasts** that cover the bottom of the list (08, 44); after saving you're sent back with no other confirmation.
12. **The identity is generic.** System font, grey cards and amber everywhere: primary buttons, the Scan button, tag chips, focus rings, badges and ⚡ all share one colour, so there's little hierarchy. The brand dot only appears in the top bar and on the connect screen.
13. **Wide screens** get a centred phone column (09), which is fine for a phone-first app but leaves tablets and desktop browsers bare.
14. **Status lives only on Home.** Being offline, or having transactions waiting, isn't visible from the form or the scan screen until you return.

---

## 11. Not in Mothra today

To decide whether any of these belong in the new design's scope: account balances or an overview; budgets and their progress; reports or charts; the full transaction history with search and filters; viewing or editing saved transactions (other than Undo right after a one-tap save); recurring or scheduled transactions; reminders or notifications; more than one Firefly server; an in-app light/dark switch; languages other than English; scanning formats beyond Shopee order lists and payment confirmations (more are planned, one "profile" per screen type).

---

## 12. Open questions for the design phase

1. **Scope:** a re-skin of the same screens, or a new structure (e.g. bottom navigation with Home / Scan / Templates / Settings)?
2. **The form:** keep Firefly's card structure, or design a quick-entry form (amount first, essentials only) with an "all fields" mode for splits and the rest?
3. **Pickers:** stay with native dropdowns, or a searchable account/payee picker?
4. **Brand:** the name Mothra next to Firefly III, with a glowing amber dot as the mark, suggests a moth drawn to a firefly's light. Build the identity on that, or start fresh? Custom typeface or system font?
5. **Home:** what's the first thing you see: templates, the two big actions, recent activity, or a balance?
6. **Scanning:** should it become the centre of the app (camera first), or stay one option among three?
7. **Tablet and desktop:** stay a phone column, or get a proper wide layout?
8. **Dark mode:** follow the phone only, or also offer a switch?

---

## 13. Screenshot index

| File | Screen | State |
|---|---|---|
| `01-connect` (+ `--dark`) | Connect to Firefly III | First launch (full page) |
| `02-connect-error` | Connect to Firefly III | Server can't be reached, with checklist |
| `03-connect-moving-phones` | Connect to Firefly III | "Moving from another phone?" open (full page) |
| `04-home-empty` | Home | Just connected: no templates, no transactions (full page) |
| `05-home` (+ `--dark`), `05-home-full` | Home | Six templates, recent transactions |
| `06-home-template-menu` (+ `--dark`) | Home | Template tile menu (sheet) |
| `07-home-recent-menu` | Home | Recent transaction menu (sheet) |
| `08-home-one-tap-saved-toast` | Home | After a one-tap save, with Undo |
| `09-home-wide-screen` | Home | 1024 px wide browser |
| `10-new-expense-empty` (+ `--dark`) | New transaction | Empty expense (full page) |
| `11-new-expense-filled-tag-picker` (+ `--dark`) | New transaction | Tag picker open while typing "Bo" |
| `12-new-expense-filled` | New transaction | Filled: autofilled from history, arithmetic amount, tags, budget open (full page) |
| `13-new-expense-new-payee-foreign-currency` | New transaction | New payee, amount in JPY with rate (full page) |
| `14-new-income` | New transaction | Income (full page) |
| `15-new-transfer` | New transaction | Transfer with piggy bank (full page) |
| `16-new-splits` (+ `--dark`) | New transaction | Three splits (full page) |
| `17-new-splits-validation-errors` | New transaction | Errors after Save (full page) |
| `18-repeat-transaction` | Repeat transaction | Repeating a four-split transaction (full page) |
| `19-template-from-recent` | New template | Made from a recent transaction (full page) |
| `20-templates-manage` (+ `--dark`) | Templates | List with reorder and Backup (full page) |
| `21-template-new` | New template | Empty (full page) |
| `22-template-edit` | Edit template | One-tap template (full page) |
| `23-template-used-asks-amount` | ☕/🍜 template form | Template without an amount, opened from Home (full page) |
| `24-scan-start` (+ `--dark`) | Scan | Start page (full page) |
| `25-scan-reading` | Scan | OCR in progress |
| `26-scan-results` (+ `--dark`), `26-scan-results-full` | Scan | Two drafts from three screenshots |
| `27-scan-change-recognition` | Scan | "Screenshot 3 is…" sheet |
| `28-scan-recognised-text` | Scan | Recognised text open |
| `29-scan-review-shopee` (+ `--dark`), `29-…-full` | Review scan | Shopee draft: warnings, four splits |
| `30-scan-review-payment` | Review scan | Payment draft: new payee, Remember, reference (full page) |
| `31-scan-one-saved` | Scan | One draft saved (full page) |
| `32-scan-all-saved` | Scan | All saved, Done |
| `33-scan-one-per-order` | Scan | After "One per order" (full page) |
| `34-scan-already-saved-dialog` | Review scan | Duplicate reference dialog |
| `35-form-firefly-error` | Review scan | Firefly refused a duplicate |
| `36-settings` (+ `--dark`), `36-settings-full` | Settings | All cards |
| `37-settings-edit-alias` (+ `--dark`) | Settings | Payee alias editor (dialog) |
| `38-settings-clear-confirm` | Settings | "Clear this phone" confirmation |
| `39-connection-change` | Connection | Change address or token (full page) |
| `40-new-offline` | New transaction | Offline: "Save (sends when online)" (full page) |
| `41-home-offline` (+ `--dark`) | Home | Offline banner, waiting banner, badge, offline one-tap toast |
| `42-outbox` (+ `--dark`) | Waiting to send | Three waiting, one with an error (full page) |
| `43-outbox-edit` | Waiting to send | Editing a waiting transaction (full page) |
| `44-back-online-sent-toast` | Home | Back online, waiting transactions sent |
| `45-update-ready-toast` | Home | A new version is ready |

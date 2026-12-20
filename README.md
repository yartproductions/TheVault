# Obsidian Vault

The Gadget Flippers internal app covers intake, the Inventory Vault, the Master Vault, Shopify listing packets with photos, sales, the Customer Vault, bookkeeping and an activity log of who did what. It is a static site: one `index.html` plus `config.js`, with no build step.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole app |
| `config.js` | The only file you edit: Firebase keys and photo storage choice |
| `firestore.rules` | Database security rules (paste into the Firebase console) |
| `storage.rules` | File storage rules, needed only if you set `photos: 'storage'` |
| `cors.json` | Needed only with `photos: 'storage'`, for the "Photos (.zip)" button |
| `.nojekyll` | Tells GitHub Pages to serve the files as-is |

## 1. Put it on GitHub Pages (5 minutes)

1. Copy every file in this folder into the root of your repo (for example `ObsidianVault`). Overwrite the old `index.html` and delete the old `.js` and `.css` files, which this version no longer uses.
2. Commit and push.
3. In the repo, go to **Settings → Pages**. Under **Source**, pick **Deploy from a branch**, then `main` and `/ (root)`, and save.
4. Open `https://<your-user>.github.io/<repo>/`.

At this point the app runs in **local mode**. Everything saves in that browser only, the same way the old site did. It works, but other devices won't see the data. Step 2 turns on live sync.

## 2. Turn on live sync across devices (Firebase, free plan, about 15 minutes)

1. Go to <https://console.firebase.google.com>, click **Add project**, and name it (for example `obsidian-vault`). Google Analytics is optional; turn it off.
2. Create the database: **Build → Firestore Database → Create database**. Pick **Production mode** and a location close to you (for example `us-east1`).
3. Turn on email sign-in: **Build → Authentication → Get started → Sign-in method → Email/Password → Enable**.
4. Create the two owner accounts in **Authentication → Users → Add user**: one email and password per owner. These are the logins each device uses once. The owner PINs inside the app still lock the workspace.
5. Lock down the data in **Firestore Database → Rules**. Paste in the contents of `firestore.rules`, replace `owner1@example.com` and `owner2@example.com` with the two emails from step 4, and click **Publish**. Without this step, anyone could sign up and read your data.
6. Allow your site in **Authentication → Settings → Authorized domains → Add domain**: add `<your-user>.github.io`.
7. Get the keys. Go to **Project settings** (gear icon) → **Your apps** and click the **`</>`** (Web) icon. Register the app (any nickname, no hosting) and copy the `firebaseConfig` object.
8. Open `config.js`, replace `firebase: null` with the object you copied, then commit and push.

Reload the site. It asks for the vault email and password once per device, then shows the PIN lock. The sidebar should read **"Synced · live on every device"**.

### Add vault accounts

After deploying the included Firebase Functions and updated rules, an owner can open **Settings → Vault access accounts**, add any number of email accounts, and copy each person's one-time password setup link. Members can use the vault; owners can also add or disable accounts. The two bootstrap owner emails in `firestore.rules` and `functions/index.js` keep the original owners from being locked out while membership records are created.

Deploy the backend with:

```sh
firebase deploy --only functions,firestore:rules,storage
```

**The Firebase keys in `config.js` are not secrets.** They only identify the project. Protection comes from sign-in plus the rules from step 5.

### Photos

- **`photos: 'firestore'`:** works on the free Spark plan. Photos are compressed to about 1600 px (around 300–600 KB each) and stored in the database.
- **`photos: 'storage'` (current configuration):** stores full-size originals in Cloud Storage and gives Shopify usable image URLs. Cloud Storage requires the pay-as-you-go **Blaze** plan. To finish setup:
  1. Go to **Build → Storage → Get started**.
  2. Paste `storage.rules`, using the same two emails as in step 5.
  3. So the "Photos (.zip)" button can download the photos, apply `cors.json` once with the Cloud Shell in Google Cloud: `gsutil cors set cors.json gs://<your-bucket>`.

## Shopify (not linked to any store)

Every listing packet has two buttons:
- **Shopify CSV:** in any store's admin, go to *Products → Import*.
- **Photos (.zip):** drag the photos onto the product.

With Firebase Functions deployed, Settings can switch Shopify to **Create Shopify drafts**. The listing flow is:

1. **Quantity in this listing:** use − / ＋ in the packet to pull in other in-stock units from the same purchase with the same title. Those units link to this listing and can't be listed separately.
2. **Create Shopify draft:** creates an unpublished product (SKU = the Vault code, e.g. `VR-00001`), sets Shopify's quantity to the number of units, and opens the product in a new tab.
3. **Activate Shopify listing:** switches the Shopify product from Draft to Active, publishes it to the Online Store and Shop channels, and once Shopify confirms, moves every unit in the listing to **Listed** in the Vault. The packet shows where it's visible, or why it isn't.

**Update Shopify draft / listing** re-syncs title, price, photos and quantity at any time.

### Listing descriptions (SYG rulebook)

The packet's **Lister notes** are plain English, not final copy: what the item is, what was tested, every defect and what's included, like you'd tell a coworker. **Generate listing** (also run automatically on Create Shopify draft) has Claude write the final listing from those notes plus the record's details, following the SYG "Thoky" listing rulebook in `functions/listing.js`:
- Title in the category format (phones: lock status → brand → model → model no. → MPN → storage → BH% → color → condition), max 80 characters, `-inch` screen sizes, no letter grades or banned words.
- Condition graded in words (New / Used – Good / Used – Fair / For Parts) from the notes; the Vault's "For Parts" always wins; For Parts ends with "Sold for parts or repair."; optional standard wear text for Used items (Settings).
- The eBay-safe HTML table is rendered by the Vault itself (navy Product Details / Shipping & Returns bars, alternating rows, "Shipping: Paid by buyer · calculated at checkout" and the chosen return policy (buyer pays return shipping)), so the template never drifts.
- `custom.*` metafields per type plus eBay readiness fields (category ID only from the confirmed list, condition code, returns).
- Missing details, values filled from research (it can do a few web lookups for model numbers and MPNs) and conflicts are shown in the preview.

**Provider switch** (Settings → Shopify → Listing generator): Claude (Anthropic) or OpenAI, or Auto (Claude when its key is set, otherwise OpenAI). Both get the same rulebook prompt and the same checks; OpenAI uses the Responses API with web search and automatic prompt caching, model set in Settings (default `gpt-5.4`). The preview shows which provider and model wrote it and the cost.

Both secrets must exist for the functions to deploy; set the one you don't use to `none`:
```
npx firebase-tools functions:secrets:set OPENAI_API_KEY      # paste the OpenAI key
npx firebase-tools functions:secrets:set ANTHROPIC_API_KEY   # paste the Anthropic key, or type: none
```
A listing costs a few cents and is regenerated only when the notes or details change.

### High-value protection (Settings → eBay direct)
On by default for orders of **$150** or more (threshold editable). eBay sells signature confirmation only with the shipping label, so the Vault: adds “Ships with signature confirmation” to the listing's Shipping & Returns, uses an optional stricter **high-value shipping policy** and **payment policy** (e.g. tracked/insured services only, immediate payment) when publishing, and flags eBay and Shopify sales at or over the threshold — in the sale notification, the activity log and the item's **Ship safe** checklist — to ship with signature confirmation. eBay itself requires signature confirmation for seller protection on orders of $750+. Changes reach live listings on their next Update.

### New Purchase: describe it in plain English
Pick a category and type what you bought the way you'd say it ("iphone 14 pro 128 purple unlocked, small scratch, battery 87. paid 300 sell 450. also 2 ps5 disc, loud fan, 280 each"). **Write it up** (⌘↵) sends the note to `intakeAssist`, which uses the same AI provider as the listing generator (Settings → Shopify → Listing generator) and fills the device card: proper brand and model name, specs, serial, condition, defects in plain English, qty, and the prices only when you said them. Several devices in one note load one after another. Anything missing shows as a **Check:** line. Nothing is saved until you add it to the queue; **Fill in by hand** still works. Helpers in `functions/intake.js`.

### Listing routes: Shopify or eBay direct
Each packet has a **Route** (default in Settings → eBay direct):
- **Shopify** — Write listing → Shopify draft → Activate. eBay, if wanted, goes through Marketplace Connect by hand.
- **eBay direct** — Write listing → **Check eBay details** (eBay's required item details for the item's category, filled from the listing; anything missing is asked for on the packet) → **Publish to eBay**, live right away. Update / End from the packet.
- **eBay SKU (custom label)** = the Vault code plus the item's storage location, e.g. `VR-00043-A-01` (just `VR-00043` with no location). A live listing keeps the SKU it went up with — eBay can't rename one — so after moving an item the packet shows the old label; End and relist to update it. eBay orders are matched by the `VR-#####` at the start of the SKU.
- **Switching eBay accounts:** each listing remembers the account it was published under, and every account that connects keeps its own saved login (`private/ebayAccount_<name>`). An item listed under a different account than the connected one shows **End on <account>** (ends it on eBay with that account's login) and **Publish here**. Accounts connected before this change have no saved login, so End only clears the item in the Vault and says to end it on ebay.com — or connect that account once, then switch back.

Setup (Settings → eBay direct): in the eBay developer account create a RuName (User Tokens → Get a Token from eBay via Your Application) with **auth accepted URL** `https://us-east1-obsidian-vault-38dfd.cloudfunctions.net/ebaySellerAuthCallback`, paste the RuName, press **Connect eBay** and sign in with the seller account, then load business policies and save the ship-from location. Tokens are stored in `private/ebaySeller` (closed to the app). `ebayOrdersPoll` books paid eBay orders every 10 minutes (exactly once, `ebayOrders/{id}`) and keeps eBay and Shopify quantities matched; a Shopify sale also updates the eBay quantity. Functions: `ebaySellerAuthStart`, `ebaySellerAuthCallback` (public), `ebaySellerDisconnect`, `ebaySellerSetup`, `ebayDetails`, `ebayPublish`, `ebayEnd`, `ebayOrdersPoll`; helpers in `functions/ebaysell.js`, description template `functions/ebay-template.html`.

### Product sync (Shopify → Vault)
Settings → Shopify → **Connect Shopify sync** subscribes paid orders plus product updates and deletions, all to the existing `shopifyOrderWebhook` endpoint (no new public function).
- **Deleted in Shopify:** the packet forgets the product (the steps go back to *Create Shopify draft*), Listed units return to Prepared, and the listing keeps its units so re-creating brings back the same quantity.
- **Status changed in Shopify:** Active moves Prepared units to Listed; Draft or Archived moves Listed units back to Prepared.
- **Safety net:** if a notice is missed, Update, Activate and the stock sync notice the product is gone and handle it the same way (Update creates a new product).

### Automatic item status
New → Processing as soon as someone edits the item, adds photos, sets the quantity or writes the listing; → Prepared when the Shopify draft is ready; → Listed on Activate. It only moves forward and never changes Listed, Sold or Archived items.

### Sales sync
- **Vault → Shopify:** recording a sale or a return in the Vault resets Shopify's quantity to the units still in stock. At zero the product goes back to Draft so it leaves the store.
- **Shopify → Vault:** press **Settings → Shopify → Connect Shopify orders** once. Every paid Shopify order then marks the sold units **Sold**, books each sale (price after discounts, Shopify fee 2.9% + $0.30, your flat shipping) with its bookkeeping entry, and logs it in Activity. Each order is recorded exactly once, even if Shopify sends it twice. Lines without a Vault SKU, or with more quantity than is in stock, show up in Settings → System log.
- The Shopify app needs these scopes: `write_products`, `write_inventory`, `read_orders` (order sync) and `read_publications` + `write_publications` (so **Activate** can put the product on the Online Store and Shop channels; API-created products otherwise stay invisible). After changing scopes, release a new app version and approve it in the store.
- The webhook function `shopifyOrderWebhook` must allow public access (Cloud Run → service → Security), like the other functions. It only accepts requests signed with the app's client secret. Configure the `SHOPIFY_SHOP`, `SHOPIFY_CLIENT_ID`, and `SHOPIFY_CLIENT_SECRET` Firebase secrets; never put them in `config.js` or Firestore. The Shopify app needs `write_products` and `write_inventory` access.

### Photo backgrounds
Photos shot on a solid-colour backdrop (white sheet, grey card, green screen) get the backdrop replaced with pure white, in the browser, as they upload (Settings → Photo backgrounds → Automatic / Off). The backdrop colour is read from the photo's edges and flood-filled inward, so parts of the item in the same colour stay; busy backgrounds are left alone. Each photo also has a wand button (remove) or ↺ (restore the original), and the packet has **Remove backgrounds** for all of them. Originals are kept in `packet.bgOriginals` and the photo cleanup keeps them while the edited photo is in use. Hard, dark shadows are treated as part of the item.

## eBay Market

The **Market** page shows, for every model in stock (plus any you add): how many are listed on eBay right now, the median price and its trend, an estimate of how many sell per week, your own past sales of that model, and a suggested price for a fast sale or for maximum profit. Each item page has a **Market check** box with one-click buttons to use those prices.

The top of the page shows the **total suggested value** of your stock in watched models (at fast and max prices, next to what you paid) and a **price confidence** score. Each model has its own confidence meter with a "Why this confidence?" breakdown. The score's rules and weights live in one place, `CONFIDENCE_RULES` in `index.html`, so they can be reworked without touching anything else.

**Matching to eBay.** Each model is matched to eBay's own item specifics (Brand, Model, Storage Capacity, Network) so the search only compares the same device, not cases, other storage sizes or carrier-locked phones. The match is found automatically, shown on each model ("✓ exact match" or "⚠ keyword search"), and can be fixed with **Fix match**, choosing from eBay's own values. Listings whose titles say they're accessories, iCloud-locked or for parts are filtered out, and each model shows a few of the listings it matched so you can check them. **Lots.** A record titled like `Lot of 4 | SK hynix 64GB` is priced as one unit (`SK hynix 64GB`) and multiplied by 4. eBay lot listings ("Lot of 5", "2x16GB") are divided into a per-unit price before comparing. Items the Vault has no fixed category for (RAM, SSDs, other parts) get their category from eBay. Records without a purchase cost show "Profit unknown" instead of a made-up profit.

**Precise details.** A brand and size alone ("SK hynix 64GB") matches many different products, so the Market reads identifying details from each record's title and specs: a **part number** (searched first, e.g. `HMA84GR7AFR4N-VK`), and eBay item specifics like type, speed, form factor and interface (`DDR4 2933MHz RDIMM`). Records without enough detail get a warning with links to fix them, and score lower in price confidence ("Item described precisely"). For phones, put storage and carrier in the specs (e.g. `128GB Unlocked Midnight`).

How it works: every 6 hours a Firebase function takes a snapshot of eBay's live fixed-price listings for each model through eBay's Browse API. eBay doesn't share sold prices, so "sold per week" counts listings that disappear between snapshots (most sold, some just ended). Only counts, prices and listing ids are kept.

Setup (once):
1. In the eBay developer portal, use your **Production** keyset (App ID = client ID, Cert ID = client secret).
2. eBay requires production apps to accept account-deletion notices. Under **Alerts and Notifications → Marketplace Account Deletion**, enter the endpoint `https://us-east1-obsidian-vault-38dfd.cloudfunctions.net/ebayAccountDeletion` and a verification token (32–80 letters, digits, `_` or `-`; for example from `openssl rand -hex 24`). Save, then **Send Test Notification**.
3. Deploy. The Firebase CLI asks for `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` and `EBAY_VERIFICATION_TOKEN` (the same token as step 2) the first time.
4. Make `ebayaccountdeletion` publicly accessible in Cloud Run (Security tab), like the other functions.
5. Open **Market → Refresh now**.

## Photo cleanup

On the 1st and 15th of each month (America/New_York, early morning) a backend job keeps Firebase photo storage small without losing photos (rules in `functions/photos.js`):
- **On Shopify:** once Shopify reports its copies as READY, the item's photos switch to Shopify's copies and the Firebase files are deleted.
- **Sold or archived** for 14 / 30 (default) / 90 days with photos not on Shopify: the photos are deleted.
- **Unused uploads** no item refers to, after 14 days.
- **Never touched:** photos of in-stock items that aren't confirmed on Shopify.

**Settings → Photo cleanup** turns it on/off, sets the waiting period, shows the last run, and has **Preview cleanup** (nothing deleted) and **Run now** (owners only). Each run is logged in Activity; problems go to the System log.

## Database rules

`firestore.rules` gives every vault account two levels:
- **Members** read and add/edit records (intake, sales, packets, photos, bookkeeping entries) and can report errors to the system log.
- **Owners** (the two bootstrap emails, or accounts added with the Owner role) can also delete records, change settings and PINs, set counters from a backup, and read or clear the system log.
- Record codes can't be changed or skipped, the activity log can only grow, member accounts and Shopify order records are written only by the backend, and any collection not listed is closed.

`tests/rules.test.mjs` checks all of this in the Firestore emulator. The GitHub deploy workflow runs it first and stops if any check fails.

## System log (developer maintenance)

**Settings → System log** is a terminal-style view of every error the system hits, from every device:
- **App:** crashes and unhandled errors in the page.
- **Sync:** saves or live updates that failed.
- **Backend:** failed Firebase Function calls, recorded by both the page and the function itself (with the raw Firebase/Shopify error).
- **Shown to user:** every red error message someone saw.

Click a line for details (user, page, device, error code, stack trace). **Copy** or **Download** the log to share it, **Test entry** checks logging works, and **Clear log** deletes the entries. Entries live in the `syslog` collection; the view shows the latest 300.

## Moving data in

In **Settings → Sync & data → Restore / import** you can load either kind of file:
- A vault backup, from **Download backup**.
- A backup from the old Obsidian Vault site (`gadget-flippers-backup-*.json`). Its items get fresh `VR-` codes and its customers are matched by phone number.

## Record codes

| Code | Record |
|---|---|
| `VR-` | Vault record (one physical item, permanent) |
| `PU-` | Purchase / intake |
| `LT-` | Listing |
| `SL-` | Sale |
| `RT-` | Return |
| `TX-` | Bookkeeping transaction |
| `AJ-` | Adjustment |
| `CU-` | Customer |

The numbers come from shared counters, so two devices never create the same code.

## Limits and good habits

- **Backups:** download one from Settings every week.
- **Free plan:** about 50,000 reads and 20,000 writes per day, which is far more than a two-person shop uses.
- **List size:** each list loads up to 1,000 records live. Past that, archive sold items by year and keep the backups.

## Vault Pricer (standalone price checker)

`pricer.html` is a separate one-page price checker. Open it at
`https://yartproductions.github.io/TheVault/pricer.html` (or run it locally with
`python3 -m http.server` in this folder and open `http://localhost:8000/pricer.html`).

- Sign in with your Vault account; prices come from the Vault backend's `ebayMarketLookup`
  function, so the eBay keys stay on the server.
- **One item:** what it should sell for, the quick-sale and fair prices, the cheapest competition.
- **A list of items:** paste up to 50 models or part numbers, get a table, download it as CSV.
- **What would I make?:** what you keep after eBay's fee and your label, profit at your cost,
  and the most to pay for a profit you choose. These settings stay in that browser.

## Notifications (Home Screen app)

Install on iPhone: open the site in **Safari** → **Share** → **Add to Home Screen**, then open the Vault from the Home Screen and go to **Money** (or **More**) → **Notifications** → **Turn on notifications**. Each person does this once per device and picks which alerts they want:

- **Every sale, with profit:** the moment `ebayOrdersPoll` books an eBay order (it now checks every 2 minutes). Shopify sales too.
- **Payouts unlocked:** when the Money waterfall goes from locked to open.
- **Tax deadlines & bills:** 3 days before and on the day (9:05 AM New York, `vaultAlertsDaily`), plus running costs when due.
- **Returns & cases:** new eBay returns, item-not-received requests and cases (`ebayCasesPoll`, every 10 minutes, eBay Post-Order API). If eBay refuses that API for this app, the System log says so once.

No setup: the server creates its own Web Push (VAPID) keys in `private/webpush` on first use. Subscriptions live in `pushSubs/` (each person can only see and change their own). Messages are encrypted per RFC 8291 using Node's built-in crypto (`functions/notify.js`, tested against the RFC's example).

**eBay order timing:** sales are booked on the **New York date the buyer paid** (eBay's timestamps are UTC), and the exact paid time is kept on the sale (`soldAt`). Orders are fetched by **last-modified** time, so an order paid after it was created is still caught; orders older than 30 days are ignored.

## New Purchase: step by step

1. **Customer** — search or add one. The panel shows their past buys and a trait (Easy-going, Fair, Tough negotiator, Careful, or New). The trait is worked out from how past deals went, or set by hand per customer.
2. **Items** — type it like a text and press **Read it**, or pick a category. Part numbers (SK hynix HMA…, Samsung M393…, Micron MTA…, Kingston KSM…) win, then key words, then the AI. Each item gets a category and a kind (e.g. Computer Parts › Server RAM); the kind decides the helper dropdowns, writes the title and tells the pricer what to search.
3. **What to offer** — the pricer looks up live eBay prices and shows three offers worked out from what you keep after fees: low (70% margin), fair (50%), top (35%). Change the margins in Settings. The customer's trait picks the recommended one. Items can also be taken in at $0.
4. **Check & buy** — items, a one-tap "how did the deal go" (keeps the customer's trait current), payment, and the Next-buy jar budget, with a warning (not a block) when the buy is bigger than the jar. $0 purchases add the items without a Bookkeeping entry.

### Categories

25 Vault categories, laid out like eBay's main sections (Computer Parts, Servers & Networking, Smartphone, Laptop, Desktop & All-in-One, Monitors & Printers, TV & Home Theater, Cameras & Drones, Smart Watches & Wearables, Smart Home, Tools & Equipment, Musical Instruments, Collectibles & Cards, Sneakers & Clothing, Watches & Jewelry, Toys & LEGO, Home Appliances, Sporting Goods, Car Electronics & Parts, Books, Movies & Music, …), each with kinds. Intake shows the 8 you use most as tiles and the rest in a dropdown.

For the listing, any of eBay's own categories can be picked: **Find on eBay** searches eBay's whole category tree (`ebayCategorySearch`), and the pick is saved on the item as `packet.ebayCategoryId`, which publishing already uses. If none is picked, one is suggested from the title. Deploy functions for the search: `firebase deploy --only functions:ebayCategorySearch`.

### Grades

Every item gets a grade — **New, Open box, A** (like new), **B** (light wear), **C** (heavy wear), **D** (works, damaged or a fault), **For parts** — and the matching eBay condition, filled in from the grade and changeable. A quick check per kind (phones: screen, body, battery, works; RAM and parts: tested, label & contacts; servers: powers on, chassis, tested; and so on) takes one tap per row, suggests the grade from the worst answer and writes the defect line. Publishing uses the item's eBay condition when the eBay category allows it, and the closest allowed one when it doesn't.

## Admin board

Sidebar → **Admin board** (on phones: More → Admin board). One place for legal, tax, bank and partner paperwork.

- **Tasks** move To do → Doing → Done. Each has an area (Legal, Taxes, Banking, Partners, Licenses, Insurance, Other), an optional due date, who's doing it, and notes. Tap a task to edit it.
- **Log a note** for things that happened: "Filed ST-50, confirmation 48213", "Called the bank".
- **Start with the basics** adds a starter checklist for a 2-member NJ LLC (papers, operating agreement, sales tax, resale certificate, bank account, TurboTax, 1099-K, insurance).
- **Tax & filing dates** come from the Money page, so they aren't typed twice.
- The dashboard's To do card shows how many admin tasks are open, how many are late, and the next one.

Records are saved in the `admin` collection. Deploy the rules once: `firebase deploy --only firestore:rules`.

## eBay orders (ask for feedback)

Sidebar → **eBay orders** (phone: More → eBay orders). Shows your eBay orders from the last 60 days.

- **Ready to ask** = shipped, not cancelled or refunded, not asked yet, and at least N days old (you pick N; 5 by default).
- Tick orders, or use **Select all ready** / **Newest 5 ready**, then **Send**. Each buyer gets the message on eBay with their own first name (`{name}`) and item (`{item}`).
- The message can be edited; an owner can **Save as default**.
- Each order is only asked once. Who asked and when is saved in `reviewAsks` (only the backend reads or writes it).
- eBay rules: asking for feedback is fine. Never ask only for positive feedback and never offer anything for it.

Setup once: `firebase deploy --only functions`, then **Settings → Connect eBay** again so eBay grants the new messaging permission (`commerce.message`).

## Lock screen and light mode

- **Lock screen:** pick your face (owners and members, e.g. Ibrahim), and the greeting flips to "Hey <name>!". On a phone: big avatar, keypad, and it opens by itself once the PIN is right; "Not <name>?" switches person. On a computer: type the PIN and press Enter; Tab switches person.
- PINs set from now on remember their length, so the phone opens the moment the last digit is right. Older PINs still work (press OK, or it checks as you type).
- **Light mode:** the sun/moon button (sidebar, phone top bar, lock screen) switches; More → Appearance also has "Match phone". The choice is saved on each device.

## Listing health and auto-filled item details

- **Listing health** (sidebar; phone: More): every live eBay listing on a route — Listed → Seen in search → Clicked → Sold — from eBay's traffic for the last 30 days. Each listing gets a status (On track, Needs a fix, Stalled, Too new to tell), the step where it's stuck, why, and what to fix (item details, price vs recent sales, photos, title).
- **Auto-fill details** (on the health page, in bulk, or in an item's Item details box): writes eBay's own spelling for what the Vault knows ("SKhynix" → "SK Hynix", "PC4-2933Y" → "PC4-23400 (DDR4-2933)") and asks the AI for the empty required/recommended details, keeping only answers that match eBay's allowed values. Nothing goes to eBay until you press **Send changes to eBay** / **Update**.
- Setup once: `firebase deploy --only functions`, then **Settings → Connect eBay** again (new permission to read views and sales: `sell.analytics.readonly`).

## Selling options: Best Offer and volume pricing

On an item's eBay listing steps:
- **Listing check** lists what costs sales before/after publishing (missing or misspelled item details, short title, few photos, Best Offer off, volume pricing off with 2+ available), with one-tap fixes.
- **Best Offer**: on/off, auto-accept at or above, auto-decline below (suggested from price and break-even after fees). Sent with Publish/Update.
- **Volume pricing** (live listings with 2+ available): buy 2 / 3 / 4+ and save %. Creates or updates one eBay promotion for that listing; Turn off removes it. Shows the price at the biggest tier against break-even.
- Setup once: `firebase deploy --only functions`, then **Settings → Connect eBay** again (volume pricing needs `sell.marketing`).

## Label fixer

**Label fixer** (side menu) turns a shipping label into a 4×6 page for a thermal printer. It works with UPS, USPS, FedEx, Pirate Ship and eBay labels that come as a full letter page, and with PNG/JPG labels. Drop one or more files on it. The Vault finds the label on each page and cuts it out as-is: vectors stay vectors, so the barcodes are as sharp as the original. It turns the label upright and fits it to 4×6, with each label on its own page. If a label comes out upside down, press **Flip**. Then press **Download 4×6 PDF** or **Print**, and print at 100% / Actual size.

Everything happens in the browser and nothing is uploaded. The PDF tools (pdf.js and pdf-lib) load from cdnjs the first time the page is used.

## Get it selling (Listing health)

Pick a listing on **Listing health** and the side panel (or the panel under the row, on a phone) shows **Get it selling**. The steps are ordered by where the listing is stuck:

- **Price vs. live competition:** searches eBay (Browse API) for the same part number. It only compares the same condition and the same number of units (a lot of 10 never counts against a single stick), and leaves out your own listings. It works out everyone's price *with shipping* to a NJ buyer, says where you rank, and offers one-tap prices: **be the cheapest** or **middle of the pack**. A price under break-even is flagged. The new price goes straight to eBay.
- **Send an offer to watchers:** eBay's Negotiation API sends a private 48-hour offer to everyone watching. It has to be at least 5% under the price.
- **Promote it:** Promoted Listings (cost per sale) at the rate you choose, 2–20%. The listing goes into one "Vault promoted" campaign. eBay only charges when someone buys after clicking the ad. **Stop** takes it out again.
- **Say the condition in the title:** adds "Tested", "New" or "For Parts" to the title and updates eBay.
- **Cover photo:** a reminder that one item on white sells better than a pile of units.

Callables: `ebayCompetition`, `ebayOfferWatchers`, `ebayPromote`. These use scopes the Vault already has (sell.inventory and sell.marketing), so there's no need to reconnect.

## Bookkeeping with Mercury

**Bookkeeping** has three tabs:

- **Overview:**
  - Bank balance (Mercury, each account), books (the ledger added up), and **Bank vs. books**, which shows the gap and what explains it.
  - The month's **profit & loss**: sales after eBay fees, minus the buy price of what sold, minus running costs = net profit. Money that isn't profit is listed under it: stock bought, owner money in and out, taxes.
  - A chart of net profit by month.
- **Bank:** every Mercury line from the last 120 days.
  - Lines are matched automatically: an exact amount within 4 days pairs with a ledger line.
  - An **eBay payout** is booked in full as it lands (Sales · Payout). Once payouts reach Mercury, the sale records eBay orders create stay as records of what sold, but they no longer count as cash, so nothing is counted twice and nothing is guessed.
  - With the `sell.finances` permission (press **Connect eBay** again in Settings once), the Vault reads **eBay's own report** for each payout and shows its orders, fees, labels, ads and refunds. The payout is identified by its exact amount, paid out within 5 days before it landed. The Vault also marks which sale records that payout paid. If eBay's parts don't add up to the payout, it says so instead of filling the gap.
  - Transfers between your own Mercury accounts are ignored automatically.
  - Everything else waits under **Needs you**, with a suggested category, **Add to books** and **Ignore** (personal, duplicate).
  - Once every line is booked, any gap left is the money that was in the bank before the Vault kept books. Book it once as the **starting balance** and the two match.
- **Ledger:** the old transaction list. Lines that are in the bank show "✓ in the bank".

**Connecting it:**

1. In Mercury, go to Settings → API Tokens and create a **Read Only** token. It can't move money and needs no IP allowlist.
2. Run `firebase functions:secrets:set MERCURY_API_TOKEN` and paste the token there.
3. Deploy the functions.

`mercurySyncScheduled` runs every 30 minutes, and owners can press **Sync Mercury** at any time. The data goes to `bankTx/{id}` and `bank/summary`, which only owners can read (firestore.rules). The only change the app itself makes there is how a line was booked. Code: `functions/bank.js`, tested in `bank.test.js`.

## Next buy rounds (Money)

**Next buy** works in rounds with two pots:

- **Goal:** what the round should spend on stock. This is the "Next buy goal" under Rules.
- **Ready to spend:** money that came in since the round started (eBay payouts, other sales), up to the goal, minus the stock bought since then (Inventory acquisition).

Payouts fill Next buy first. Only money beyond the goal goes on to tax, running costs and the float, so stock buying never uses their money.

The bar shows **spent · ready · still to come**. When the goal has come in and been spent, **Start round N+1** closes the round and logs it in the round history (in, spent, dates).

Within 30 days of an estimated-tax date, a notice says how short the tax jar is. Because Next buy gets payouts first, keep some aside for tax.

## Exports (serial log for every order)

**Exports** (side menu, next to eBay orders) records which exact unit left in each order, by serial number. That way, if a buyer returns a different unit, you can prove it.

- **To export:** orders from the last 14 days that don't have serials yet, with units of the same order grouped.
  - Scan or type each unit's serial and press Enter. A USB or Bluetooth barcode scanner types straight into the field. On phones whose browser supports it, **Scan** uses the camera. On iPhone, use the keyboard's Scan Text.
  - If the serial was recorded at intake, it's offered in one tap.
  - **Log export** saves it.
  - A serial already used in another order, or on another unit, is refused.
  - Older orders without serials are folded away underneath.
- **Exported:** every order with its serials. Search by serial, order, buyer or item, and export to CSV.
- **Return check:** scan the serial on the unit that came back (the order number is optional).
  - The Vault says **Match**, **Not the unit we sent** (and which order that serial actually went out in, if any), or **Not found**.
  - It writes the text for the eBay return or case in one tap, and can save the check to the order.

Saved on the sale as `export: { serials, at, by }` and `returnCheck: { serial, result, at, by }`.

## Shipments (Exports → Shipments)

**Shipments** is the first tab of Exports and shows where each eBay order from the last 45 days is:

**Paid → Serials logged → Shipped → On the way → Expected [eBay's delivery window]**

- **Filters:** Open · To ship · On the way · Past expected · All.
- **To ship:** shows the ship-by date. Orders due within 24 hours say **Ship today**; orders past it are marked **Late**.
- **Shipped:** shows the carrier and tracking number (opens USPS, UPS or FedEx tracking) and the ship date.
- **Past expected delivery:** shipped orders more than a day past eBay's latest delivery date, for one week, with a nudge to check tracking and message the buyer before a case. After that they're shown as history.
- **Serials:** each order shows whether its serials are logged, with a shortcut to **To export**.

All of it comes from eBay's Fulfillment API (callable `ebayShipments`, `functions/shipments.js`, tested). Carrier delivery scans aren't read; USPS/UPS tracking keys can be added later.

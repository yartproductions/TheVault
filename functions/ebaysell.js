// Direct eBay selling (Sell Inventory API). Pure helpers — no network, no Firebase — tested in ebaysell.test.js.
// The Vault's generated listing (listing.js) already carries eBay's condition code, category and specs;
// this module turns it into the Inventory API's inventory item + offer, and fills eBay's item details.

const fs = require('fs');
const path = require('path');
const listing = require('./listing');
const { vaultCodeOf } = require('./sku');

const ENV = {
  production: { api: 'https://api.ebay.com', auth: 'https://auth.ebay.com', web: 'https://www.ebay.com' },
  sandbox: { api: 'https://api.sandbox.ebay.com', auth: 'https://auth.sandbox.ebay.com', web: 'https://www.sandbox.ebay.com' }
};
const SCOPES = [
  'https://api.ebay.com/oauth/api_scope',
  'https://api.ebay.com/oauth/api_scope/sell.inventory',
  'https://api.ebay.com/oauth/api_scope/sell.account',
  'https://api.ebay.com/oauth/api_scope/sell.fulfillment',
  'https://api.ebay.com/oauth/api_scope/commerce.identity.readonly',
  'https://api.ebay.com/oauth/api_scope/commerce.message',
  'https://api.ebay.com/oauth/api_scope/sell.analytics.readonly',
  'https://api.ebay.com/oauth/api_scope/sell.marketing',
  'https://api.ebay.com/oauth/api_scope/sell.finances'
];

// eBay's numeric condition IDs → Inventory API condition values.
const CONDITION_ENUM = {
  '1000': 'NEW', '1500': 'NEW_OTHER', '1750': 'NEW_WITH_DEFECTS', '2000': 'CERTIFIED_REFURBISHED',
  '2010': 'EXCELLENT_REFURBISHED', '2020': 'VERY_GOOD_REFURBISHED', '2030': 'GOOD_REFURBISHED', '2500': 'SELLER_REFURBISHED',
  '2750': 'LIKE_NEW', '3000': 'USED_EXCELLENT', '4000': 'USED_VERY_GOOD', '5000': 'USED_GOOD', '6000': 'USED_ACCEPTABLE',
  '7000': 'FOR_PARTS_OR_NOT_WORKING', '2990': 'PRE_OWNED_EXCELLENT', '3010': 'PRE_OWNED_FAIR'
};
// Each eBay category allows its own set of condition IDs (many allow only New / Used / For parts, phones use
// graded ones). Given the IDs the category allows, pick the closest match to the listing's grade.
const CONDITION_PREFS = {
  'New': ['1000', '1500', '2750'],
  'Used – Good': ['3000', '2990', '4000', '5000', '2750', '3010', '6000', '2500'],
  'Used – Fair': ['3010', '6000', '5000', '3000', '4000', '2500'],
  'For Parts': ['7000']
};
// preferred: the eBay condition chosen at intake (from the grade). Used when the category allows it.
function pickCondition(gen, allowedIds, preferred) {
  const allowed = (allowedIds || []).map(String).filter(id => CONDITION_ENUM[id]);
  const pref = String(preferred || '');
  if (pref && CONDITION_ENUM[pref] && (!allowed.length || allowed.includes(pref))) return CONDITION_ENUM[pref];
  if (pref === '7000' && !allowed.includes('7000') && allowed.length) gen = { ...(gen || {}), grade: 'For Parts' };
  else if (/^(1000|1500)$/.test(pref)) gen = { ...(gen || {}), grade: 'New' };
  const code = String(((gen || {}).ebay || {}).ebay_condition_code || '3000');
  if (!allowed.length) return conditionFor(gen);
  const grade = (gen && gen.grade) || (code === '1000' ? 'New' : code === '7000' ? 'For Parts' : 'Used – Good');
  const prefs = CONDITION_PREFS[grade] || CONDITION_PREFS['Used – Good'];
  const id = prefs.find(p => allowed.includes(p)) || (allowed.includes(code) ? code : null)
    || (grade === 'New' ? allowed.find(a => +a < 2000) : allowed.find(a => +a >= 2000 && a !== '7000')) || allowed[0];
  return CONDITION_ENUM[id];
}
const conditionFor = gen => CONDITION_ENUM[String(((gen || {}).ebay || {}).ebay_condition_code || '3000')] || 'USED_EXCELLENT';

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// The Vault's spec labels / metafield keys that answer each common eBay item detail.
const SYNONYMS = {
  'brand': ['brand', 'manufacturer', 'make'],
  'mpn': ['mpn', 'part number', 'model number', 'manufacturer part number', 'pn'],
  'model': ['model', 'model name', 'product model'],
  'storage capacity': ['storage capacity', 'capacity', 'storage', 'hard drive capacity', 'ssd capacity'],
  'capacity per module': ['capacity per module', 'module capacity', 'capacity'],
  'total capacity': ['total capacity', 'ram', 'memory', 'capacity'],
  'ram size': ['ram size', 'ram', 'memory'],
  'form factor': ['form factor', 'size'],
  'interface': ['interface', 'connection', 'connectivity'],
  'type': ['type', 'drive type', 'memory type'],
  'color': ['color', 'colour'],
  'processor': ['processor', 'cpu'],
  'gpu': ['gpu', 'graphics', 'graphics processing type'],
  'screen size': ['screen size', 'display size', 'display'],
  'network': ['network', 'carrier'],
  'operating system': ['operating system', 'os'],
  'bus speed': ['bus speed', 'speed'],
  'number of modules': ['number of modules', 'modules', 'kit'],
  'rotation speed': ['rotation speed', 'rpm', 'spindle speed'],
  'cache': ['cache', 'buffer'],
  'chipset manufacturer': ['chipset manufacturer', 'gpu brand'],
  'platform': ['platform', 'console'],
  'serial number': ['serial number', 'serial']
};

// Collected answers from the generated listing: spec rows, metafields, then the lister's own eBay details.
function knownDetails(gen, overrides) {
  const out = {};
  const put = (k, v) => { const key = norm(k); const val = String(v == null ? '' : v).trim(); if (key && val && !/^(n\/?a|none|unknown|-)$/i.test(val)) out[key] = val; };
  for (const r of (gen && gen.rows) || []) put(r.label, r.value);
  for (const [k, v] of Object.entries((gen && gen.metafields) || {})) put(k.replace(/_/g, ' '), v);
  for (const [k, v] of Object.entries(overrides || {})) put(k, v);
  return out;
}

function answerFor(aspectName, known, overrides) {
  const exact = Object.entries(overrides || {}).find(([k]) => norm(k) === norm(aspectName));
  if (exact && String(exact[1]).trim()) return String(exact[1]).trim();
  const name = norm(aspectName);
  for (const key of [name, ...(SYNONYMS[name] || [])]) if (known[norm(key)]) return known[norm(key)];
  return '';
}

// eBay's aspect list (Taxonomy getItemAspectsForCategory) → aspects to send + what's still missing.
// Selection-only aspects must use one of eBay's values, so the closest match is picked.
// eBay's own spelling of a value: "SKhynix" → "SK Hynix", "PC4-2933Y" → "PC4-23400 (DDR4-2933)".
// Exact, then same letters ignoring spaces/dashes, then one clear containing match, then the one value that
// shares every 3–5 digit number (speeds, capacities). '' when nothing fits clearly.
const compact = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function matchSuggestion(value, allowed) {
  const list = (allowed || []).filter(Boolean); if (!value || !list.length) return '';
  const v = norm(value), c = compact(value);
  const exact = list.find(x => norm(x) === v) || list.find(x => compact(x) === c); if (exact) return exact;
  const contains = list.filter(x => { const n = norm(x); return n.length > 2 && v.length > 2 && (n.includes(v) || v.includes(n)); });
  if (contains.length === 1) return contains[0];
  const nums = String(value).match(/\d{3,5}/g) || [];
  if (nums.length) {
    let cands = list.filter(x => nums.every(n => String(x).includes(n)));
    if (cands.length > 1) { const fam = (String(value).match(/pc[2345]|ddr[2345]/i) || [''])[0].toLowerCase(); if (fam) cands = cands.filter(x => String(x).toLowerCase().includes(fam)); }
    if (cands.length === 1) return cands[0];
  }
  return '';
}
function fillAspects(ebayAspects, gen, overrides) {
  const known = knownDetails(gen, overrides);
  const aspects = {}; const missing = []; const filled = []; const all = [];
  for (const a of ebayAspects || []) {
    const name = a.localizedAspectName;
    const c = a.aspectConstraint || {};
    const required = !!c.aspectRequired;
    if (!required && c.aspectUsage !== 'RECOMMENDED') continue;
    let value = answerFor(name, known, overrides);
    const allowed = (a.aspectValues || []).map(v => v.localizedValue);
    let from = '';
    if (value && c.aspectMode === 'SELECTION_ONLY' && allowed.length) { const m = matchSuggestion(value, allowed); if (m !== value) from = value; value = m; }
    else if (value && allowed.length) { const m = matchSuggestion(value, allowed); if (m && m !== value) { from = value; value = m; } } // free text: use eBay's spelling when it clearly matches
    if (value) { aspects[name] = [value.slice(0, 65)]; filled.push({ name, value, required, ...(from ? { from } : {}) }); }
    else if (required) missing.push({ name, options: c.aspectMode === 'SELECTION_ONLY' ? allowed.slice(0, 40) : [] });
    // Every required and recommended detail, for the Vault's item details editor: eBay's suggested values
    // (a pick list when eBay only accepts its own values), and what the Vault filled in.
    all.push({ name, required, value: value || '', options: allowed.slice(0, 60), selectOnly: c.aspectMode === 'SELECTION_ONLY' });
  }
  return { aspects, missing, filled, all };
}

// The packed box from the item's Package fields ({lb, oz, l, w, h}; older {weightLb, lengthIn, …} too).
// eBay's calculated shipping needs the weight and all three sides.
function packageOf(p) {
  const n = v => { const x = Number(v); return x > 0 ? x : 0; };
  const q = p || {};
  const weightLb = n(q.weightLb) || +(n(q.lb) + n(q.oz) / 16).toFixed(3);
  return { weightLb, lengthIn: n(q.lengthIn) || n(q.l), widthIn: n(q.widthIn) || n(q.w), heightIn: n(q.heightIn) || n(q.h) };
}

// Inventory item body: PUT /sell/inventory/v1/inventory_item/{sku}
function inventoryItem({ gen, quantity, photos, aspects, packageInfo, condition: chosen }) {
  const condition = chosen || conditionFor(gen);
  const body = {
    availability: { shipToLocationAvailability: { quantity: Math.max(0, Number(quantity) || 0) } },
    condition,
    product: {
      title: String(gen.title || '').slice(0, 80),
      aspects: aspects || {},
      imageUrls: (photos || []).filter(u => /^https:\/\//.test(u)).slice(0, 24)
    }
  };
  const desc = String(((gen || {}).ebay || {}).ebay_condition_description || '').trim();
  if (desc && !/^NEW/.test(condition)) body.conditionDescription = desc.slice(0, 1000);
  // Brand and MPN always travel as a complete pair. eBay files product.brand/product.mpn under its
  // <BrandMPN> tag and refuses the publish ("Input data for tag <BrandMPN> is invalid or missing") when one
  // half is blank, so MPN falls back to "Does Not Apply" and the item details carry the same values.
  const mf = gen.metafields || {};
  const a = body.product.aspects = { ...(aspects || {}) };
  const key = name => Object.keys(a).find(k => k.toLowerCase() === name);
  const first = name => { const k = key(name); return k ? String((a[k] || [])[0] || '').trim() : ''; };
  const brand = (first('brand') || String(mf.brand || '').trim()).slice(0, 65);
  const mpn = (first('mpn') || String(mf.mpn || '').trim() || 'Does Not Apply').slice(0, 65);
  if (brand) {
    a[key('brand') || 'Brand'] = [brand];
    a[key('mpn') || 'MPN'] = [mpn];
    body.product.brand = brand;
    body.product.mpn = mpn;
  }
  const pk = packageOf(packageInfo);
  if (pk.weightLb > 0) {
    body.packageWeightAndSize = { weight: { value: pk.weightLb, unit: 'POUND' } };
    if (pk.lengthIn > 0 && pk.widthIn > 0 && pk.heightIn > 0)
      body.packageWeightAndSize.dimensions = { length: pk.lengthIn, width: pk.widthIn, height: pk.heightIn, unit: 'INCH' };
  }
  return body;
}

// Offer body: POST /sell/inventory/v1/offer (or PUT /offer/{id}).
// Best Offer on the listing: on/off, plus optional auto-accept (at or above) and auto-decline (below) prices.
// eBay wants decline < accept < price; a price that breaks that is left out rather than failing the publish.
function bestOfferTerms(price, selling) {
  const b = (selling || {}).bestOffer || {};
  if (!b.on) return null;
  const p = Number(price) || 0; const money = v => ({ value: Number(v).toFixed(2), currency: 'USD' });
  let acc = Number(b.accept) || 0, dec = Number(b.decline) || 0;
  if (!(acc > 0 && acc < p)) acc = 0;
  if (!(dec > 0 && dec < (acc || p))) dec = 0;
  return { bestOfferEnabled: true, ...(acc ? { autoAcceptPrice: money(acc) } : {}), ...(dec ? { autoDeclinePrice: money(dec) } : {}) };
}
// Volume pricing (eBay "VOLUME_DISCOUNT" promotion) for one listing: buy 2 / 3 / 4+ and save %.
// eBay's rules: first tier is 1 item at 0%, then 2, 3, 4 items with rising % (5–80). tiers = [pct2, pct3?, pct4?].
function volumeTiers(tiers) {
  const t = (tiers || []).map(Number).filter(x => x > 0).slice(0, 3);
  if (!t.length) return { error: 'Set at least the "buy 2" discount.' };
  if (t[0] < 5 || t[0] > 79) return { error: 'The "buy 2" discount must be 5–79%.' };
  for (let i = 1; i < t.length; i++) if (!(t[i] > t[i - 1]) || t[i] > 80) return { error: 'Each tier must be a bigger discount than the one before (up to 80%).' };
  return { rules: [{ discountSpecification: { minQuantity: 1 }, discountBenefit: { percentageOffOrder: '0' }, ruleOrder: 1 }, ...t.map((pct, i) => ({ discountSpecification: { minQuantity: i + 2 }, discountBenefit: { percentageOffOrder: String(Math.round(pct)) }, ruleOrder: i + 2 }))] };
}
function volumePromotion({ name, listingId, rules, start, end }) {
  return { name: String(name).slice(0, 90), marketplaceId: 'EBAY_US', promotionStatus: 'SCHEDULED', promotionType: 'VOLUME_DISCOUNT', applyDiscountToSingleItemOnly: true,
    startDate: start, endDate: end, inventoryCriterion: { inventoryCriterionType: 'INVENTORY_BY_VALUE', listingIds: [String(listingId)] }, discountRules: rules };
}
function offer({ sku, categoryId, price, quantity, policies, locationKey, descriptionHtml, bestOffer }) {
  return {
    sku,
    marketplaceId: 'EBAY_US',
    format: 'FIXED_PRICE',
    availableQuantity: Math.max(0, Number(quantity) || 0),
    categoryId: String(categoryId),
    listingDescription: descriptionHtml,
    listingPolicies: { fulfillmentPolicyId: policies.fulfillment, paymentPolicyId: policies.payment, returnPolicyId: policies.returns, ...(bestOffer ? { bestOfferTerms: bestOffer } : {}) },
    pricingSummary: { price: { value: Number(price).toFixed(2), currency: 'USD' } },
    merchantLocationKey: locationKey
  };
}

// What still stops a publish, in plain words.
function readiness({ gen, price, photos, settings, connected, missingAspects, packageInfo, selling }) {
  const problems = [];
  const box = packageOf(packageInfo);
  if (!connected) problems.push('Connect eBay in Settings first.');
  if (!gen) problems.push('Write the listing first (step 1).');
  if (!(Number(price) > 0)) problems.push('Set a price.');
  if (!(photos || []).some(u => /^https:\/\//.test(u))) problems.push('Add at least one photo.');
  const s = settings || {};
  if (!s.fulfillmentPolicyId || !s.paymentPolicyId || !s.returnPolicyId) problems.push('Pick your eBay shipping, payment and return policies in Settings.');
  if (!s.locationKey) problems.push('Save your ship-from location in Settings.');
  if (!(box.weightLb > 0)) problems.push('Enter the packed weight under Package.');
  if (!(box.lengthIn > 0 && box.widthIn > 0 && box.heightIn > 0)) problems.push('Enter the box size (L × W × H) under Package.');
  for (const m of missingAspects || []) problems.push(`eBay needs “${m.name}”.`);
  return problems;
}

// ── Description: the Gadget Flippers template with the Vault's report inside ──
const TEMPLATE = fs.readFileSync(path.join(__dirname, 'ebay-template.html'), 'utf8');
const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const escText = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function descriptionHtml(gen, { photos = [], standardWear = true, title, signature = false } = {}) {
  const ok = (photos || []).filter(u => /^https:\/\//.test(u));
  const noReturns = (((gen || {}).ebay || {}).ebay_returns_accepted) === 'No';
  const gallery = ok.length > 1
    ? `<div class="gf-card gf-gallery" style="box-sizing:border-box;margin:24px 24px 0;overflow:hidden;background:#0e2c20;border:1px solid rgba(255,255,255,.1);border-radius:14px;display:grid;grid-template-columns:repeat(4,1fr);gap:12px;padding:20px">${ok.slice(1, 13).map(u => `<img alt="Additional product photo" src="${escAttr(u)}" style="box-sizing:border-box;display:block;width:100%;height:160px;object-fit:contain;background:#08201a;border:1px solid rgba(255,255,255,.1);border-radius:10px"/>`).join('')}</div>`
    : '';
  const fills = {
    '{{TITLE}}': escText(title || gen.title || ''),
    '{{PHOTO}}': ok[0] ? `<img alt="Product photo" class="gf-z" src="${escAttr(ok[0])}" style="box-sizing:border-box;position:relative;z-index:1;display:block;max-width:100%;width:auto;height:auto;max-height:340px;border-radius:8px"/>` : '',
    '{{REPORT}}': listing.renderHtml(gen, { standardWear, signature }),
    '{{GALLERY}}': gallery,
    '{{RETURNS_FACT}}': noReturns ? 'eBay buyer protection' : 'Returns accepted',
    '{{RETURNS_PILL}}': noReturns ? 'eBay buyer protection' : 'Returns accepted',
    '{{RETURNS_TEXT}}': noReturns ? 'Seller does not accept discretionary returns. eBay buyer protections may still apply.' : 'Returns accepted within 30 days; buyer pays return shipping. See the listing’s return policy for full terms.'
  };
  let html = TEMPLATE;
  for (const [k, v] of Object.entries(fills)) html = html.split(k).join(v);
  return html;
}

// ── High-value protection (Settings → eBay direct) ──
// On by default at $150. eBay only sells signature confirmation with the shipping label, so the Vault
// says so in the listing, can swap in a stricter shipping / payment policy, and flags the order to ship signed.
function protectionOf(settings) {
  const p = (settings || {}).protection || {};
  const threshold = Number(p.threshold) > 0 ? Number(p.threshold) : 150;
  return { enabled: p.enabled !== false, threshold, fulfillmentPolicyId: p.fulfillmentPolicyId || '', paymentPolicyId: p.paymentPolicyId || '', notice: p.notice !== false };
}
const needsSignature = (amount, prot) => !!(prot && prot.enabled && Number(amount) >= prot.threshold);
// Order total for the signature rule: everything the buyer paid for its lines (items + shipping).
const orderTotal = lines => +(lines || []).reduce((a, l) => a + (Number(l.price) + Number(l.shipping || 0)) * (Number(l.qty) || 1), 0).toFixed(2);

// ── Orders (Fulfillment API getOrders) ──
// Paid, not cancelled, with Vault SKUs → [{ sku, qty, price, shipping }] per line (price per unit).
function orderLines(order) {
  const o = order || {};
  if (o.orderPaymentStatus && !/PAID/i.test(o.orderPaymentStatus)) return [];
  if (o.cancelStatus && /CANCELED|IN_PROGRESS/i.test(o.cancelStatus.cancelState || '')) return [];
  return (o.lineItems || []).map(l => {
    const qty = Math.max(0, Number(l.quantity) || 0);
    const total = Number((l.lineItemCost || {}).value) || 0;
    const ship = Number(((l.deliveryCost || {}).shippingCost || {}).value) || 0;
    const sku = String(l.sku || '').trim();
    return { sku, code: vaultCodeOf(sku), qty, price: qty ? +(total / qty).toFixed(2) : 0, shipping: qty ? +(ship / qty).toFixed(2) : 0, lineItemId: l.lineItemId };
  }).filter(l => l.sku && l.qty);
}
const ebayFee = (price, shipping, feePct) => +(((Number(price) || 0) + (Number(shipping) || 0)) * (Number(feePct) || 13.25) / 100 + 0.30).toFixed(2);

const listingUrl = (env, listingId) => listingId ? `${(ENV[env] || ENV.production).web}/itm/${listingId}` : '';
const consentUrl = (env, clientId, ruName, state) => `${(ENV[env] || ENV.production).auth}/oauth2/authorize?` + new URLSearchParams({ client_id: clientId, redirect_uri: ruName, response_type: 'code', scope: SCOPES.join(' '), state, prompt: 'login' }).toString();

// ── Getting a stuck listing selling ──
// Price ending in .99 at or below v.
const below99 = v => Math.max(0, Math.floor(Number(v) + 0.01) - 0.01);
// How many units a title sells: "Lot of 10", "2x64GB", "(4 x 32GB)", "Set of 2"; 1 when it doesn't say.
function unitCount(title) {
  const t = String(title || '');
  const m = t.match(/\blot\s+of\s+(\d{1,3})\b/i) || t.match(/\bset\s+of\s+(\d{1,3})\b/i) || t.match(/\(?\b(\d{1,2})\s*[x×]\s*\d+\s*(?:gb|tb)\b/i) || t.match(/\b(\d{1,3})\s*(?:pcs|pieces|units)\b/i);
  return m ? Math.max(1, Number(m[1])) : 1;
}
const isParts = s => /\bfor\s+parts\b|\bnot\s+working\b|\bas[\s-]is\b/i.test(String(s || ''));
// Browse item summaries → comparable rows with the delivered price (item + shipping to the buyer).
function competitorRows(items, { title = '', exclude = '', parts = false } = {}) {
  const want = unitCount(title); const me = String(exclude || '').toLowerCase(); const out = [];
  for (const it of items || []) {
    const seller = String(((it.seller || {}).username) || '');
    if (me && seller.toLowerCase() === me) continue;
    const t = String(it.title || '');
    if (unitCount(t) !== want) continue;                       // a lot of 10 isn't a competitor for one stick
    if (isParts(t) !== !!parts) continue;                      // working vs for-parts never compare
    const price = Number((it.price || {}).value); if (!(price > 0)) continue;
    const so = (it.shippingOptions || [])[0] || null; let ship = null;
    if (so && so.shippingCost && so.shippingCost.value != null) ship = Number(so.shippingCost.value);
    else if (so && so.shippingCostType === 'FREE') ship = 0;
    out.push({ title: t.slice(0, 120), price, ship, delivered: ship == null ? null : +(price + ship).toFixed(2), free: ship === 0, seller, feedback: Number((it.seller || {}).feedbackScore) || 0, positive: Number((it.seller || {}).feedbackPercentage) || 0, url: it.itemWebUrl || '', condition: it.condition || '' });
  }
  return out.sort((a, b) => (a.delivered ?? 1e9) - (b.delivered ?? 1e9));
}
const median = a => { const s = a.slice().sort((x, y) => x - y); if (!s.length) return 0; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Where our delivered price sits against the others, and the item price that would put us at the front or the middle.
function priceAdvice({ rows, price, ship = 0, breakEven = 0 }) {
  const d = (rows || []).map(r => r.delivered).filter(x => x != null && x > 0);
  const ours = +(Number(price) + Number(ship || 0)).toFixed(2);
  if (!d.length) return { count: 0, ours };
  const lowest = Math.min(...d), mid = +median(d).toFixed(2);
  const cheaper = d.filter(x => x < ours).length;
  const front = below99(lowest - 0.01 - ship), middle = below99(mid - ship);
  const floor = Number(breakEven) || 0;
  return { count: d.length, ours, lowest, median: mid, rank: cheaper + 1, cheaper, freeShare: Math.round((rows.filter(r => r.free).length / rows.length) * 100),
    front: front > 0 ? front : 0, middle: middle > 0 ? middle : 0, frontBelowCost: !!(floor && front < floor), middleBelowCost: !!(floor && middle < floor) };
}
// An offer to watchers must be at least 5% under the listing price; never under break-even.
function watcherOffer(price, breakEven = 0) {
  const p = Number(price); if (!(p > 0)) return { error: 'No price on the listing.' };
  const max = p * 0.95; let v = below99(max); if (v <= 0) v = +(max).toFixed(2);
  if (breakEven && v < breakEven) return { price: v, belowCost: true, maxAllowed: +max.toFixed(2) };
  return { price: v, maxAllowed: +max.toFixed(2) };
}
// Does the title tell buyers the state of the item? (Listings that say it got clicked more.)
const CONDITION_WORDS = /\b(tested|new|sealed|untested|for\s+parts|working|refurbished|health|\d{2,3}%|grade\s+[a-c]|open\s+box|mint)\b/i;
const hasConditionWord = t => CONDITION_WORDS.test(String(t || ''));
// Promoted Listings (cost per sale): the ad rate eBay accepts, as the string it wants.
function adRate(pct) { const n = Number(pct); if (!(n > 0)) return ''; return Math.min(100, Math.max(2, Math.round(n * 10) / 10)).toFixed(1); }

module.exports = { below99, unitCount, competitorRows, priceAdvice, watcherOffer, hasConditionWord, adRate, volumeTiers, volumePromotion, bestOfferTerms, matchSuggestion, protectionOf, needsSignature, orderTotal, packageOf, ENV, SCOPES, CONDITION_ENUM, conditionFor, pickCondition, knownDetails, fillAspects, inventoryItem, offer, readiness, descriptionHtml, orderLines, ebayFee, listingUrl, consentUrl };

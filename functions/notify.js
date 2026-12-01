// Vault notifications: Web Push to phones that added the Vault to their Home Screen (and to desktop browsers).
// No extra packages: Web Push message encryption (RFC 8291, "aes128gcm") and VAPID (RFC 8292) are built on
// Node's crypto. Also the pieces the alerts need: New York dates/times, the money waterfall and the deadline list,
// kept in step with the Money page in index.html.
'use strict';
const crypto = require('crypto');

const b64u = buf => Buffer.from(buf).toString('base64url');
const unb64u = s => Buffer.from(String(s || ''), 'base64url');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

// ── VAPID keys (P-256). The private half lives in private/webpush, which the app can't read. ──
function newVapidKeys() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

// ── RFC 8291 message encryption. `as` and `salt` can be fixed for the test vector; normally random. ──
function encrypt(subscription, plaintext, opts = {}) {
  const uaPublic = unb64u(subscription.keys.p256dh), authSecret = unb64u(subscription.keys.auth);
  const as = crypto.createECDH('prime256v1');
  if (opts.asPrivateKey) as.setPrivateKey(unb64u(opts.asPrivateKey)); else as.generateKeys();
  const asPublic = as.getPublicKey();
  const salt = opts.salt ? unb64u(opts.salt) : crypto.randomBytes(16);
  const ecdhSecret = as.computeSecret(uaPublic);
  const prkKey = hmac(authSecret, ecdhSecret);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]);
  const ikm = hmac(prkKey, keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

// ── VAPID (RFC 8292): a short-lived ES256 token for the push service's origin. ──
function vapidHeader(endpoint, keys, subject, now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
  const pub = unb64u(keys.publicKey);
  const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${keys.publicKey}`;
}

// Sends one notification. Resolves { ok, gone } — gone means the subscription is dead and should be deleted.
async function sendPush(subscription, message, keys, subject, fetchImpl = fetch) {
  const body = encrypt(subscription, JSON.stringify(message));
  const res = await fetchImpl(subscription.endpoint, {
    method: 'POST',
    headers: { Authorization: vapidHeader(subscription.endpoint, keys, subject), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: message.urgent ? 'high' : 'normal' },
    body
  });
  return { ok: res.ok, gone: res.status === 404 || res.status === 410, status: res.status };
}

// ── New York time ──
const TZ = 'America/New_York';
const nyDate = (iso = new Date().toISOString()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const nyTime = iso => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const money = n => (n < 0 ? '−' : '') + '$' + Math.abs(+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// When the buyer paid (falls back to when the order was made): what the Vault books the sale under.
function orderPaidAt(order) {
  const pays = ((order || {}).paymentSummary || {}).payments || [];
  const paid = pays.map(p => p.paymentDate).filter(Boolean).sort()[0];
  return paid || (order || {}).creationDate || new Date().toISOString();
}

// ── The money waterfall (same rules as the Money page) ──
const MONEY_DEFAULTS = { taxPct: 30, cushionMonths: 3, floatMin: 3500, floatTarget: 5000, acqBudget: 0, people: '', llcMonth: '', recurring: [], done: {} };
const NON_OPEX = ['Inventory acquisition', 'Sales', 'Owner funding', 'Owner payout', 'Taxes & filing', 'Transfers'];
const num = v => { const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; };
function moneyState({ txs, items, settings }) {
  const m = { ...MONEY_DEFAULTS, ...((settings || {}).money || {}) };
  const monthly = (m.recurring || []).reduce((a, c) => a + num(c.amount) / (c.every === 'year' ? 12 : 1), 0);
  const cash = txs.reduce((a, t) => a + num(t.amount), 0);
  const sales = txs.filter(t => t.category === 'Sales').reduce((a, t) => a + num(t.amount), 0);
  const soldCost = items.filter(i => i.status === 'sold' && i.sale).reduce((a, i) => a + num(i.cost), 0);
  const opex = -txs.filter(t => !NON_OPEX.includes(t.category) && num(t.amount) < 0).reduce((a, t) => a + num(t.amount), 0);
  const profit = sales - soldCost - opex;
  const taxPaid = -txs.filter(t => t.category === 'Taxes & filing' && num(t.amount) < 0).reduce((a, t) => a + num(t.amount), 0);
  const buckets = [
    { key: 'tax', name: 'Tax jar', need: Math.max(0, profit * num(m.taxPct) / 100 - taxPaid) },
    { key: 'run', name: 'Running costs', need: num(m.cushionMonths) * monthly },
    { key: 'float', name: 'eBay float', need: num(m.floatTarget) },
    { key: 'acq', name: 'Next buy', need: num(m.acqBudget) }];
  let left = Math.max(0, cash);
  for (const b of buckets) { b.have = Math.min(b.need, left); left -= b.have; b.full = b.key === 'acq' && !b.need ? false : b.have >= b.need - 0.005; }
  const short = buckets.find(b => !b.full);
  return { cash, profit, buckets, withdrawable: short ? 0 : left, locked: !!short, short: short ? short.name : '' };
}

// ── Deadlines (same list as the Money page). Dates on a weekend move to the next business day. ──
function nextBizDay(d) { const x = new Date(d + 'T12:00:00Z'); while (x.getUTCDay() === 0 || x.getUTCDay() === 6) x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); }
function deadlines(settings, from = nyDate()) {
  const m = { ...MONEY_DEFAULTS, ...((settings || {}).money || {}) }, y = +from.slice(0, 4), out = [];
  for (const yr of [y, y + 1]) {
    const add = (md, title) => out.push({ key: yr + '-' + md + '-' + title, date: nextBizDay(yr + '-' + md), title });
    add('01-15', 'Estimated taxes · Q4'); add('04-15', 'Estimated taxes · Q1'); add('06-15', 'Estimated taxes · Q2'); add('09-15', 'Estimated taxes · Q3');
    add('01-20', 'NJ sales tax return (ST-50) · Oct–Dec'); add('04-20', 'NJ sales tax return (ST-50) · Jan–Mar');
    add('07-20', 'NJ sales tax return (ST-50) · Apr–Jun'); add('10-20', 'NJ sales tax return (ST-50) · Jul–Sep');
    add('03-15', 'Federal partnership return (Form 1065)'); add('04-15', 'NJ partnership return (NJ-1065)');
    if (+m.llcMonth >= 1 && +m.llcMonth <= 12) out.push({ key: yr + '-llc', date: new Date(Date.UTC(yr, +m.llcMonth, 0)).toISOString().slice(0, 10), title: 'NJ LLC annual report ($75)' });
  }
  return out.filter(d => d.date >= from && !(m.done || {})[d.key]).sort((a, b) => a.date.localeCompare(b.date));
}
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);

// ── The messages ──
const msg = {
  sale: s => ({ kind: 'sale', title: `Sold · ${s.title}`, body: `${money(s.price)} · ${s.profit >= 0 ? '+' : ''}${money(s.profit)} profit · ${nyTime(s.at)}${s.signature ? ' · Ship with signature confirmation' : ''}`, url: `#/item/${encodeURIComponent(s.code)}`, tag: 'sale-' + s.code, urgent: true }),
  payout: st => ({ kind: 'payout', title: 'Payouts unlocked', body: `Every bucket is full. ${money(st.withdrawable)} can be reinvested or paid out.`, url: '#/money', tag: 'payout' }),
  deadline: (d, days) => ({ kind: 'deadline', title: days === 0 ? `Due today: ${d.title}` : `${d.title} · in ${days} days`, body: days === 0 ? 'Open Money to see what to do, then mark it done.' : `Due ${d.date}. Open Money to get ready.`, url: '#/money', tag: 'dl-' + d.key }),
  bill: c => ({ kind: 'deadline', title: `${c.name} is due`, body: `${money(num(c.amount))} · tap to log it`, url: '#/money', tag: 'bill-' + c.id }),
  returnOpened: r => ({ kind: 'returns', title: `Return opened · ${r.title}`, body: `${r.reason ? r.reason + ' · ' : ''}Respond within 2 business days. Check the serial when it comes back.`, url: r.code ? `#/item/${encodeURIComponent(r.code)}` : '#/inventory', tag: 'rt-' + r.id, urgent: true }),
  caseOpened: c => ({ kind: 'returns', title: `${c.type} opened · ${c.title}`, body: `${c.detail || 'A buyer needs an answer.'} Respond quickly in eBay.`, url: c.code ? `#/item/${encodeURIComponent(c.code)}` : '#/inventory', tag: 'case-' + c.id, urgent: true })
};

module.exports = { b64u, newVapidKeys, encrypt, vapidHeader, sendPush, nyDate, nyTime, orderPaidAt, moneyState, deadlines, daysBetween, msg, num };

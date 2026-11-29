const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const n = require('./notify');

test('encryption matches the RFC 8291 Appendix A example byte for byte', () => {
  const body = n.encrypt(
    { keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } },
    'When I grow up, I want to be a watermelon',
    { asPrivateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
  assert.strictEqual(n.b64u(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('VAPID token is a valid ES256 signature for the push service origin', () => {
  const keys = n.newVapidKeys();
  const h = n.vapidHeader('https://web.push.apple.com/abc123', keys, 'https://yartproductions.github.io/TheVault/', Date.parse('2026-11-29T12:00:00Z'));
  const [, t, k] = h.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.strictEqual(k, keys.publicKey);
  const [head, claims, sig] = t.split('.');
  const c = JSON.parse(Buffer.from(claims, 'base64url'));
  assert.strictEqual(c.aud, 'https://web.push.apple.com');
  assert.ok(c.exp > Date.parse('2026-11-29T12:00:00Z') / 1000);
  const pub = Buffer.from(keys.publicKey, 'base64url');
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(head + '.' + claims), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
});

test('a sale paid at 9:41 PM New York is booked on that New York day, not the next UTC day', () => {
  const order = { creationDate: '2026-11-30T02:40:00.000Z', paymentSummary: { payments: [{ paymentDate: '2026-11-30T02:41:10.000Z' }] } };
  assert.strictEqual(n.orderPaidAt(order), '2026-11-30T02:41:10.000Z');
  assert.strictEqual(n.nyDate(n.orderPaidAt(order)), '2026-11-29');
  assert.strictEqual(n.nyTime(n.orderPaidAt(order)), '9:41 PM');
});

test('money waterfall matches the Money page (sample books)', () => {
  const tx = (amount, category) => ({ amount, category });
  const st = n.moneyState({
    txs: [tx(2000, 'Owner funding'), tx(-1200, 'Inventory acquisition'), tx(435, 'Sales'), tx(174, 'Sales'), tx(-40, 'Supplies')],
    items: [{ status: 'sold', sale: {}, cost: 300 }, { status: 'sold', sale: {}, cost: 100 }],
    settings: { money: { recurring: [{ amount: 27.95, every: 'month' }, { amount: 75, every: 'year' }] } } });
  assert.strictEqual(+st.cash.toFixed(2), 1369);
  assert.strictEqual(+st.profit.toFixed(2), 169);
  assert.strictEqual(+st.buckets[0].need.toFixed(2), 50.7);
  assert.strictEqual(+st.buckets[1].need.toFixed(2), 102.6);
  assert.ok(st.locked); assert.strictEqual(st.short, 'eBay float');
  const open = n.moneyState({ txs: [tx(10000, 'Owner funding')], items: [], settings: { money: { floatTarget: 500, acqBudget: 200 } } });
  assert.ok(!open.locked); assert.strictEqual(open.withdrawable, 9300);
});

test('deadlines: weekends move to Monday, done items drop out', () => {
  const d = n.deadlines({ money: {} }, '2026-11-29');
  assert.strictEqual(d[0].title, 'Estimated taxes · Q4'); assert.strictEqual(d[0].date, '2027-01-15');
  assert.strictEqual(d[1].date, '2027-01-20');
  assert.strictEqual(n.deadlines({ money: {} }, '2029-01-01').find(x => x.key === '2029-01-20-NJ sales tax return (ST-50) · Oct–Dec').date, '2029-01-22');   // Sat Jan 20 2029 → Mon Jan 22
  const done = n.deadlines({ money: { done: { [d[0].key]: '2027-01-14' } } }, '2026-11-29');
  assert.strictEqual(done[0].title.startsWith('NJ sales tax'), true);
});

test('sale message reads like a real alert', () => {
  const m = n.msg.sale({ code: 'VR-00001', title: 'iPhone 13 128GB', price: 500, profit: 135, at: '2026-11-30T02:41:10.000Z' });
  assert.strictEqual(m.title, 'Sold · iPhone 13 128GB');
  assert.strictEqual(m.body, '$500.00 · +$135.00 profit · 9:41 PM');
  assert.strictEqual(m.url, '#/item/VR-00001');
});

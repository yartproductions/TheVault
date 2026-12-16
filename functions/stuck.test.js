const test = require('node:test'); const assert = require('node:assert');
const e = require('./ebaysell');
test('units in a title', () => {
  assert.equal(e.unitCount('Lot of 10 Kingston DC500R 480GB SSDs'), 10);
  assert.equal(e.unitCount('Kingston 128GB 2x64GB KSM26RD4/64HCR'), 2);
  assert.equal(e.unitCount('Samsung 32GB (16GBx2) 2Rx4'), 1); // "16GBx2" is written the other way round; treated as unknown → 1
  assert.equal(e.unitCount('Kit (4 x 32GB) DDR4'), 4);
  assert.equal(e.unitCount('SK hynix 64GB DDR4-2933 ECC RDIMM 2Rx4'), 1);
});
test('competitors: delivered price, own listings, lots and for-parts left out', () => {
  const items = [
    { title: 'SK hynix 64GB 2933 RDIMM HMAA8GR7AJR4N-WM', price: { value: '350.00' }, shippingOptions: [{ shippingCostType: 'FIXED', shippingCost: { value: '0.00' } }], seller: { username: 'a', feedbackScore: 900, feedbackPercentage: '100' } },
    { title: 'SK Hynix 64GB 2Rx4 HMAA8GR7AJR4N-WM', price: { value: '329.99' }, shippingOptions: [{ shippingCost: { value: '0.0' } }], seller: { username: 'b' } },
    { title: 'HMAA8GR7AJR4N-WM 64GB', price: { value: '300' }, shippingOptions: [{ shippingCost: { value: '12.50' } }], seller: { username: 'c' } },
    { title: 'Lot of 4 HMAA8GR7AJR4N-WM 64GB', price: { value: '1200' }, seller: { username: 'd' } },
    { title: 'HMAA8GR7AJR4N-WM 64GB For Parts', price: { value: '90' }, seller: { username: 'e' } },
    { title: 'Ours', price: { value: '349.99' }, seller: { username: 'GadgetFlipers' } },
    { title: 'HMAA8GR7AJR4N-WM calculated', price: { value: '310' }, shippingOptions: [{ shippingCostType: 'CALCULATED' }], seller: { username: 'f' } }];
  const rows = e.competitorRows(items, { title: 'SK hynix 64GB DDR4-2933 ECC RDIMM', exclude: 'gadgetflipers' });
  assert.deepEqual(rows.map(r => r.seller), ['c', 'b', 'a', 'f']);
  assert.equal(rows[0].delivered, 312.5); assert.equal(rows[3].delivered, null);
  const a = e.priceAdvice({ rows, price: 349.99, ship: 6.33, breakEven: 200 });
  assert.equal(a.count, 3); assert.equal(a.ours, 356.32); assert.equal(a.rank, 4); assert.equal(a.lowest, 312.5); assert.equal(a.median, 329.99);
  assert.equal(a.front, 305.99); assert.equal(a.middle, 322.99); assert.equal(a.frontBelowCost, false);
  assert.equal(e.priceAdvice({ rows, price: 349.99, ship: 6.33, breakEven: 310 }).frontBelowCost, true);
});
test('watcher offer is at least 5% off and respects break-even', () => {
  assert.deepEqual(e.watcherOffer(349.99), { price: 331.99, maxAllowed: 332.49 });
  assert.equal(e.watcherOffer(349.99, 340).belowCost, true);
  assert.ok(e.watcherOffer(0).error);
});
test('condition word and ad rate', () => {
  assert.equal(e.hasConditionWord('SK hynix 64GB DDR4 RDIMM'), false);
  assert.equal(e.hasConditionWord('Kingston KC3000 2TB - 93% Health'), true);
  assert.equal(e.hasConditionWord('Micron 7400 For Parts'), true);
  assert.equal(e.adRate(3), '3.0'); assert.equal(e.adRate(1), '2.0'); assert.equal(e.adRate(0), '');
});

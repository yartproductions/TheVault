const test = require('node:test'); const assert = require('assert');
const { matchSuggestion } = require('./ebaysell'); const A = require('./aspectsai');
test('eBay spelling match', () => {
  assert.equal(matchSuggestion('SKhynix', ['Samsung', 'SK Hynix', 'Micron']), 'SK Hynix');
  assert.equal(matchSuggestion('PC4-2933Y', ['PC4-21300 (DDR4-2666)', 'PC4-23400 (DDR4-2933)', 'PC4-25600 (DDR4-3200)']), 'PC4-23400 (DDR4-2933)');
  assert.equal(matchSuggestion('480GB', ['240 GB', '480 GB', '960 GB']), '480 GB');
  assert.equal(matchSuggestion('Blue', ['Black', 'White']), '');
});
test('AI answers are checked', () => {
  const aspects = [{ name: 'Number of Pins', options: ['240', '260', '288'], selectOnly: true }, { name: 'Brand', options: ['SK Hynix'], selectOnly: false }, { name: 'Voltage', options: [], selectOnly: false }, { name: 'Color', options: ['Black'], selectOnly: true }];
  const out = A.parseAspectAnswer('Here: {"Number of Pins":"288","Brand":"SKhynix","Voltage":"1.2V","Color":"Green"}', aspects);
  assert.deepEqual(out, { 'Number of Pins': '288', Brand: 'SK Hynix', Voltage: '1.2V' });
  const p = A.buildAspectPrompt({ title: 'X', rows: [{ label: 'a', value: 'b' }] }, aspects);
  assert.match(p.user, /Number of Pins — pick one of: 240 \| 260 \| 288/);
});
test('Best Offer terms', () => {
  const E = require('./ebaysell');
  assert.equal(E.bestOfferTerms(300, {}), null);
  assert.deepEqual(E.bestOfferTerms(300, { bestOffer: { on: true, accept: 285, decline: 250 } }), { bestOfferEnabled: true, autoAcceptPrice: { value: '285.00', currency: 'USD' }, autoDeclinePrice: { value: '250.00', currency: 'USD' } });
  assert.deepEqual(E.bestOfferTerms(300, { bestOffer: { on: true, accept: 320, decline: 310 } }), { bestOfferEnabled: true }); // both invalid → just Best Offer
  const o = E.offer({ sku: 'X', categoryId: 1, price: 300, quantity: 2, policies: { fulfillment: 'f', payment: 'p', returns: 'r' }, locationKey: 'L', descriptionHtml: '', bestOffer: E.bestOfferTerms(300, { bestOffer: { on: true } }) });
  assert.deepEqual(o.listingPolicies.bestOfferTerms, { bestOfferEnabled: true });
});
test('Volume pricing tiers', () => {
  const E = require('./ebaysell');
  const t = E.volumeTiers([5, 10, 15]);
  assert.deepEqual(t.rules.map(r => [r.discountSpecification.minQuantity, r.discountBenefit.percentageOffOrder, r.ruleOrder]), [[1, '0', 1], [2, '5', 2], [3, '10', 3], [4, '15', 4]]);
  assert.match(E.volumeTiers([3]).error, /5–79/);
  assert.match(E.volumeTiers([10, 8]).error, /bigger/);
  assert.match(E.volumeTiers([]).error, /buy 2/);
  const p = E.volumePromotion({ name: 'x', listingId: 123, rules: t.rules, start: 's', end: 'e' });
  assert.equal(p.promotionType, 'VOLUME_DISCOUNT'); assert.deepEqual(p.inventoryCriterion.listingIds, ['123']); assert.equal(p.applyDiscountToSingleItemOnly, true);
});

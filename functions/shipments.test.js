const test = require('node:test'); const assert = require('node:assert'); const s = require('./shipments');
const base = { orderId: '05-1', creationDate: '2026-12-10T10:00:00Z', buyer: { username: 'zetaincai' }, orderFulfillmentStatus: 'NOT_STARTED', orderPaymentStatus: 'PAID',
  fulfillmentStartInstructions: [{ shippingStep: { shipTo: { contactAddress: { city: 'Orange', stateOrProvince: 'CA' } } } }],
  lineItems: [{ title: 'SK hynix 64GB', quantity: 2, legacyItemId: '137988102333', lineItemFulfillmentInstructions: { shipByDate: '2026-12-12T07:59:59Z', minEstimatedDeliveryDate: '2026-12-15T08:00:00Z', maxEstimatedDeliveryDate: '2026-12-18T08:00:00Z' } }],
  pricingSummary: { total: { value: '663.98' } } };
const at = d => Date.parse(d);
test('to ship, late to ship', () => {
  const a = s.shipmentOf(base, [], at('2026-12-10T12:00:00Z')); assert.equal(a.stage, 'toship'); assert.deepEqual(a.flags, []); assert.equal(a.shipTo, 'Orange, CA');
  assert.deepEqual(s.shipmentOf(base, [], at('2026-12-13T12:00:00Z')).flags, ['lateShip']);
  assert.deepEqual(s.shipmentOf(base, [], at('2026-12-11T20:00:00Z')).flags, ['shipToday']);
});
test('shipped, then past the delivery window', () => {
  const f = [{ shipmentTrackingNumber: '1ZAC98180397471108', shippingCarrierCode: 'UPS', shippedDate: '2026-12-11T20:00:00Z' }];
  const a = s.shipmentOf({ ...base, orderFulfillmentStatus: 'FULFILLED' }, f, at('2026-12-16T12:00:00Z'));
  assert.equal(a.stage, 'transit'); assert.equal(a.tracking[0].carrier, 'UPS'); assert.match(a.tracking[0].url, /ups\.com\/track\?tracknum=1ZAC/);
  const b = s.shipmentOf({ ...base, orderFulfillmentStatus: 'FULFILLED' }, f, at('2026-12-20T12:00:00Z')); assert.equal(b.stage, 'check'); assert.deepEqual(b.flags, ['pastWindow']);
  assert.equal(s.shipmentOf({ ...base, orderFulfillmentStatus: 'FULFILLED' }, f, at('2026-12-30T12:00:00Z')).stage, 'past');
});
test('carrier from the number when eBay leaves it out', () => {
  assert.equal(s.carrierOf('', '9300111047400033456265'), 'USPS'); assert.equal(s.carrierOf('', '1ZAC98184236451662'), 'UPS'); assert.equal(s.carrierOf('USPS', 'x'), 'USPS');
});
test('cancelled', () => { assert.equal(s.shipmentOf({ ...base, cancelStatus: { cancelState: 'CANCELED' } }, []).stage, 'cancelled'); });

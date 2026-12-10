const assert = require('assert');
const R = require('./reviews');
const now = new Date().toISOString();
const order = { orderId: '12-345', creationDate: now, buyer: { username: 'techfan22' }, orderFulfillmentStatus: 'FULFILLED', orderPaymentStatus: 'PAID',
  pricingSummary: { total: { value: '84.50' } }, lineItems: [{ title: 'Apple iPod nano 7th Generation 16GB Silver A1446 Tested Works Great', legacyItemId: '1234567890', quantity: 1 }],
  fulfillmentStartInstructions: [{ shippingStep: { shipTo: { fullName: 'DAVID moore', contactAddress: { addressLine1: 'x' } } } }] };
const row = R.summarizeOrder(order);
assert.equal(row.name, 'David'); assert.equal(row.buyer, 'techfan22'); assert.equal(row.shipped, true); assert.equal(row.total, 84.5);
assert.ok(!JSON.stringify(row).includes('addressLine1'), 'no address in the row');
const msg = R.fillTemplate(R.DEFAULT_TEXT, row);
assert.ok(msg.startsWith('Hi David, thanks for buying Apple iPod nano 7th Generation 16GB Silver A1446 Tested'), msg);
assert.ok(msg.length <= 2000);
assert.equal(R.blockReason(row), '');
assert.match(R.blockReason({ ...row, cancelled: true }), /cancel/);
assert.match(R.blockReason({ ...row, created: '2020-01-01T00:00:00Z' }), /90 days/);
assert.equal(R.itemPhrase([{ title: 'A' }, { title: 'B' }, { title: 'C' }]), 'A and 2 more items');
assert.equal(R.fillTemplate('Hey {name}', { ...row, name: '' }), 'Hey there');
const c = R.summarizeOrder({ ...order, cancelStatus: { cancelState: 'CANCELED' } }); assert.equal(c.cancelled, true);
console.log('reviews tests passed');

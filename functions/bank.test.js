const test = require('node:test'); const assert = require('node:assert');
const b = require('./bank');
const acct = { id: 'A1', name: 'Checking ••1234' };
test('normalises a Mercury transaction', () => {
  const t = b.normTx({ id: 'm1', amount: -24.99, postedAt: '2026-12-10T15:00:00Z', createdAt: '2026-12-09T10:00:00Z', counterpartyName: 'ROLLO', bankDescription: 'ROLLO LABELS', kind: 'debitCardTransaction', status: 'sent' }, acct);
  assert.equal(t.date, '2026-12-10'); assert.equal(t.counterparty, 'ROLLO'); assert.equal(t.accountName, 'Checking ••1234'); assert.equal(t.amount, -24.99);
});
test('suggests categories', () => {
  assert.equal(b.suggest({ counterparty: 'eBay Inc', desc: 'EBAY PAYOUT', amount: 625.2, kind: 'externalTransfer' }).category, 'Sales');
  assert.equal(b.suggest({ counterparty: 'USPS', desc: '', amount: -9.4, kind: 'debitCardTransaction' }).category, 'Shipping');
  assert.equal(b.suggest({ counterparty: 'USPS', desc: '', amount: -9.4, kind: 'debitCardTransaction' }).method, 'Card');
  assert.equal(b.suggest({ counterparty: 'Google', desc: 'GOOGLE *FIREBASE', amount: -1.2, kind: 'debitCardTransaction' }).category, 'Software & subscriptions');
  assert.equal(b.suggest({ counterparty: 'Marcus T', desc: 'Zelle payment', amount: -60, kind: 'externalTransfer' }).category, 'Inventory acquisition');
  assert.equal(b.suggest({ counterparty: '', desc: '', amount: -100, kind: 'internalTransfer' }).category, 'Transfers');
});
test('exact matches: amount to the cent, 4 days, used once, sales skipped', () => {
  const bank = [{ id: 'x', amount: -60, date: '2026-12-12', counterparty: 'Zelle Marcus', desc: '', kind: 'externalTransfer' }, { id: 'y', amount: -60, date: '2026-12-13', counterparty: 'Zelle', desc: '', kind: 'externalTransfer' }, { id: 'z', amount: -42.18, date: '2026-12-01', counterparty: 'Uline', desc: '', kind: 'debitCardTransaction' }];
  const vault = [{ code: 'TX-1', amount: -60, date: '2026-12-11', category: 'Inventory acquisition' }, { code: 'TX-2', amount: -42.18, date: '2026-11-20', category: 'Supplies' }, { code: 'TX-3', amount: -60, date: '2026-12-13', category: 'Sales' }];
  const m = b.matchExact(bank, vault);
  assert.deepEqual(m, { x: { tx: 'TX-1', how: 'exact' } });   // y has no second $60 buy; z is 11 days off
});
test('payouts are booked in full', () => {
  const p = { id: 'p1', amount: 625.2, date: '2026-12-16', counterparty: 'eBay', desc: 'EBAY COMH2PUDXQR; PAYMENTS', kind: 'externalTransfer', status: 'sent', accountName: 'Checking ••4979' };
  assert.equal(b.isEbayPayout(p), true); assert.equal(b.isEbayPayout({ ...p, amount: -5 }), false);
  const tx = b.payoutTx(p, 'TX-0048', 'now');
  assert.deepEqual([tx.amount, tx.category, tx.method, tx.bankId, tx.tags], [625.2, 'Sales', 'Payout', 'p1', 'eBay payout']);
});
test('reconcile', () => {
  const r = b.reconcile({ balance: 759.84, vaultCash: 700, bankTxs: [{ id: 'a', amount: -10, kind: 'debitCardTransaction' }, { id: 'b', amount: 5, kind: 'internalTransfer' }, { id: 'c', amount: 3, match: { tx: 'T' } }] });
  assert.deepEqual(r, { balance: 759.84, vaultCash: 700, gap: 59.84, unmatched: 1, unmatchedTotal: -10 });
});

test('eBay payout breakdown is read, not estimated', () => {
  const txns = [
    { transactionType: 'SALE', bookingEntry: 'CREDIT', amount: { value: '300.00' }, totalFeeAmount: { value: '45.10' }, orderId: '01-1' },
    { transactionType: 'SALE', bookingEntry: 'CREDIT', amount: { value: '360.00' }, totalFeeAmount: { value: '50.00' }, orderId: '02-2' },
    { transactionType: 'SHIPPING_LABEL', bookingEntry: 'DEBIT', amount: { value: '24.80' } },
    { transactionType: 'NON_SALE_CHARGE', bookingEntry: 'DEBIT', amount: { value: '10.00' }, feeType: 'AD_FEE', transactionMemo: 'Promoted Listings fee' }];
  const r = b.payoutBreakdown(txns, 625.2);
  assert.deepEqual([r.sales, r.fees, r.labels, r.ads, r.total, r.addsUp], [755.1, -95.1, -24.8, -10, 625.2, true]);
  assert.deepEqual(r.orders, ['01-1', '02-2']);
  assert.equal(b.payoutBreakdown(txns.slice(0, 2), 625.2).addsUp, false);
});
test('finds the one eBay payout for a deposit', () => {
  const line = { amount: 625.2, date: '2026-12-16' };
  const ps = [{ payoutId: 'A', amount: { value: '625.20' }, payoutDate: '2026-12-14T08:00:00Z' }, { payoutId: 'B', amount: { value: '100.00' }, payoutDate: '2026-12-14T08:00:00Z' }];
  assert.equal(b.findPayout(ps, line).payoutId, 'A');
  assert.equal(b.findPayout(ps.concat({ payoutId: 'C', amount: { value: '625.20' }, payoutDate: '2026-12-15T08:00:00Z' }), line), null);   // two candidates: don't pick
  assert.equal(b.findPayout([{ payoutId: 'D', amount: { value: '625.20' }, payoutDate: '2026-12-01T08:00:00Z' }], line), null);
});

test('payoutsInTransit: sent but not landed counts; landed or failed does not', () => {
  const payouts = [
    { payoutId: 'A', amount: { value: '4313.59' }, payoutDate: '2026-12-22T10:00:00Z', payoutStatus: 'SUCCEEDED' },
    { payoutId: 'B', amount: { value: '625.20' }, payoutDate: '2026-12-15T10:00:00Z', payoutStatus: 'SUCCEEDED' },
    { payoutId: 'C', amount: { value: '99.00' }, payoutDate: '2026-12-21T10:00:00Z', payoutStatus: 'TERMINAL_FAILED' },
    { payoutId: 'D', amount: { value: '50.00' }, payoutDate: '2026-11-01T10:00:00Z', payoutStatus: 'SUCCEEDED' },
  ];
  const rows = [
    { id: 'm1', date: '2026-12-16', amount: 625.20, counterparty: 'EBAY COMUS', desc: 'eBay payout', status: 'sent' },
    { id: 'm2', date: '2026-12-23', amount: 4313.59, counterparty: 'EBAY COMUS', desc: 'eBay payout', status: 'pending' },
  ];
  const t = require("./bank").payoutsInTransit(payouts, rows, '2026-12-23');
  assert.deepEqual(t.map(x => x.payoutId), ['A']);
  assert.equal(t[0].amount, 4313.59);
  const landed = require("./bank").payoutsInTransit(payouts, [...rows, { id: 'm3', date: '2026-12-24', amount: 4313.59, counterparty: 'EBAY COMUS', status: 'sent' }], '2026-12-24');
  assert.deepEqual(landed.map(x => x.payoutId), []);
});

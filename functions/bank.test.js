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
test('payouts claim the oldest eBay sales and report what eBay kept', () => {
  const bank = [{ id: 'p1', amount: 625.2, date: '2026-12-15', counterparty: 'eBay', desc: 'EBAY ComUS payout', kind: 'externalTransfer' }];
  const vault = [{ code: 'S1', category: 'Sales', amount: 170.2, date: '2026-12-01' }, { code: 'S2', category: 'Sales', amount: 168.1, date: '2026-12-05' }, { code: 'S3', category: 'Sales', amount: 310, date: '2026-12-09' }, { code: 'S4', category: 'Sales', amount: 50, date: '2026-12-16' }];
  const m = b.matchPayouts(bank, vault);
  assert.deepEqual(m.p1.sales, ['S1', 'S2', 'S3']); assert.equal(m.p1.salesTotal, 648.3); assert.equal(m.p1.kept, 23.1);
  assert.deepEqual(b.matchPayouts([{ ...bank[0], amount: 2000 }], vault), {});   // not enough sales to explain it
});
test('reconcile', () => {
  const r = b.reconcile({ balance: 759.84, vaultCash: 700, bankTxs: [{ id: 'a', amount: -10, kind: 'debitCardTransaction' }, { id: 'b', amount: 5, kind: 'internalTransfer' }, { id: 'c', amount: 3, match: { tx: 'T' } }] });
  assert.deepEqual(r, { balance: 759.84, vaultCash: 700, gap: 59.84, unmatched: 1, unmatchedTotal: -10 });
});

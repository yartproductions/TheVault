// Mercury bank feed → the Vault's books. Pure helpers (tested in bank.test.js); index.js does the fetching.
const day = s => String(s || '').slice(0, 10);
const daysApart = (a, b) => Math.abs((Date.parse(day(a) + 'T12:00:00Z') - Date.parse(day(b) + 'T12:00:00Z')) / 864e5);
const cents = v => Math.round(Number(v) * 100);

// One Mercury transaction in the shape the Vault keeps.
function normTx(m, account) {
  return {
    id: String(m.id), account: account.id, accountName: account.name || account.nickname || 'Mercury',
    amount: +Number(m.amount || 0).toFixed(2), date: day(m.postedAt || m.createdAt), createdAt: m.createdAt || '', postedAt: m.postedAt || '',
    counterparty: String(m.counterpartyNickname || m.counterpartyName || '').slice(0, 120), desc: String(m.bankDescription || m.externalMemo || m.note || '').slice(0, 200),
    kind: String(m.kind || 'other'), status: String(m.status || ''), link: m.dashboardLink || '', category: String(m.mercuryCategory || '')
  };
}
const isEbay = t => /\bebay\b/i.test(`${t.counterparty} ${t.desc}`);
const isOwnTransfer = t => t.kind === 'internalTransfer' || t.kind === 'treasuryTransfer';

// A first guess at the books category, from who it was with.
const RULES = [
  [/\b(usps|ups|fedex|dhl|pirate ?ship|shippo|stamps\.com|shipstation)\b/i, 'Shipping'],
  [/\b(uline|staples|office ?depot|rollo|amazon|home ?depot|walmart|target)\b/i, 'Supplies'],
  [/\b(google|firebase|shopify|adobe|apple\.com|icloud|microsoft|github|openai|anthropic|claude|notion|canva|turbotax|intuit)\b/i, 'Software & subscriptions'],
  [/\b(irs|treasury|nj ?div|division of taxation|state of new jersey|njbgs)\b/i, 'Taxes & filing'],
  [/\b(facebook|meta ?ads|google ?ads)\b/i, 'Marketing'],
  [/\b(pseg|verizon|comcast|optimum|t-mobile|at&t)\b/i, 'Rent & utilities'],
  [/\b(newegg|micro ?center|best ?buy)\b/i, 'Computer parts']
];
function suggest(t) {
  const text = `${t.counterparty} ${t.desc}`;
  if (isOwnTransfer(t)) return { category: 'Transfers', method: 'Transfer', why: 'Between your own Mercury accounts' };
  if (isEbay(t) && t.amount > 0) return { category: 'Sales', method: 'Payout', why: 'eBay payout' };
  if (isEbay(t) && t.amount < 0) return { category: 'Marketplace fees', method: 'Transfer', why: 'eBay charged the account' };
  for (const [re, category] of RULES) if (re.test(text)) return { category, method: /card/i.test(t.kind) ? 'Card' : 'Transfer', why: 'From the name' };
  if (/zelle|venmo|cash ?app|paypal/i.test(text) && t.amount < 0) return { category: 'Inventory acquisition', method: /zelle/i.test(text) ? 'Zelle' : 'Transfer', why: 'Payment to a person, usually a buy' };
  if (t.amount > 0) return { category: 'Owner funding', method: 'Transfer', why: 'Money in that isn’t an eBay payout' };
  return { category: 'Other', method: /card/i.test(t.kind) ? 'Card' : 'Transfer', why: '' };
}

// Exact matches: same direction and amount (to the cent), within 4 days, each Vault transaction used once.
function matchExact(bankTxs, vaultTxs) {
  const used = new Set(); const out = {};
  for (const b of bankTxs) {
    if (b.match || isOwnTransfer(b) || (isEbay(b) && b.amount > 0) || b.status === 'failed' || b.status === 'cancelled') continue;
    let best = null;
    for (const v of vaultTxs) {
      if (used.has(v.code) || v.bankId || v.category === 'Sales') continue;   // eBay sales are matched through payouts
      if (cents(v.amount) !== cents(b.amount)) continue;
      const gap = daysApart(v.date, b.date); if (gap > 4) continue;
      if (!best || gap < best.gap) best = { code: v.code, gap };
    }
    if (best) { used.add(best.code); out[b.id] = { tx: best.code, how: 'exact' }; }
  }
  return out;
}

// How far the bank is from the books: the bank balance against Vault cash, with what explains the gap.
function reconcile({ balance, vaultCash, bankTxs }) {
  const open = (bankTxs || []).filter(b => !b.match && !isOwnTransfer(b) && b.status !== 'failed' && b.status !== 'cancelled');
  const pending = open.reduce((a, b) => a + Number(b.amount), 0);
  return { balance: +Number(balance || 0).toFixed(2), vaultCash: +Number(vaultCash || 0).toFixed(2), gap: +(Number(balance || 0) - Number(vaultCash || 0)).toFixed(2), unmatched: open.length, unmatchedTotal: +pending.toFixed(2) };
}

// An eBay payout is booked as it arrives: the full amount, as sales money in. eBay's own sale records stay as
// records of what sold; the cash is the payout. Nothing to guess or approve.
const isEbayPayout = t => isEbay(t) && Number(t.amount) > 0 && t.status !== 'failed' && t.status !== 'cancelled';
function payoutTx(t, code, now) {
  return { code, date: t.date, desc: 'eBay payout', amount: +Number(t.amount).toFixed(2), category: 'Sales', method: 'Payout', by: 'sys', payee: 'eBay', ref: String(t.desc || '').slice(0, 80), link: '', tags: 'eBay payout', notes: `${t.accountName || 'Mercury'} · booked from the bank`, bankId: t.id, createdAt: now };
}

// eBay's own report of one payout (Finances API transactions with that payoutId), summed as eBay states it.
// Nothing is estimated: if the parts don't add up to the payout, that is reported, not papered over.
function payoutBreakdown(txns, payoutAmount) {
  const out = { orders: [], sales: 0, fees: 0, labels: 0, ads: 0, refunds: 0, other: 0, lines: 0 };
  const v = x => Number((x && x.value) || 0);
  for (const t of txns || []) {
    const sign = t.bookingEntry === 'DEBIT' ? -1 : 1; const amt = sign * v(t.amount); out.lines++;
    if (t.transactionType === 'SALE') { out.sales += amt + v(t.totalFeeAmount); out.fees -= v(t.totalFeeAmount); if (t.orderId) out.orders.push(String(t.orderId)); }
    else if (t.transactionType === 'SHIPPING_LABEL') out.labels += amt;
    else if (t.transactionType === 'NON_SALE_CHARGE') { if (/ad|promot/i.test(`${t.feeType || ''} ${t.transactionMemo || ''}`)) out.ads += amt; else out.fees += amt; }
    else if (t.transactionType === 'REFUND' || t.transactionType === 'DISPUTE') out.refunds += amt;
    else out.other += amt;
  }
  for (const k of ['sales', 'fees', 'labels', 'ads', 'refunds', 'other']) out[k] = +out[k].toFixed(2);
  out.total = +(out.sales + out.fees + out.labels + out.ads + out.refunds + out.other).toFixed(2);
  out.addsUp = Math.abs(out.total - Number(payoutAmount)) < 0.01;
  out.orders = [...new Set(out.orders)];
  return out;
}
// The eBay payout for a bank deposit: same amount to the cent, paid out within 5 days before it landed. One or none.
function findPayout(payouts, bankLine) {
  const hits = (payouts || []).filter(p => Math.round(Number((p.amount || {}).value) * 100) === Math.round(Number(bankLine.amount) * 100) && daysApart(String(p.payoutDate || '').slice(0, 10), bankLine.date) <= 5 && String(p.payoutDate || '').slice(0, 10) <= bankLine.date);
  return hits.length === 1 ? hits[0] : null;
}

// eBay payouts that eBay has sent but that haven't landed in Mercury yet (no posted eBay deposit of the same amount
// on or after the payout date). Failed or reversed payouts don't count. Only the last 10 days are considered.
function payoutsInTransit(payouts, bankRows, today) {
  const now = today || new Date().toISOString().slice(0, 10);
  const cents = v => Math.round(Number(v) * 100);
  const posted = (bankRows || []).filter(r => isEbayPayout(r) && r.status !== 'pending');
  const used = new Set();
  return (payouts || []).filter(p => {
    const st = String(p.payoutStatus || '').toUpperCase(); if (/FAIL|REVERS/.test(st)) return false;
    const d = String(p.payoutDate || '').slice(0, 10); if (!d || daysApart(d, now) > 10) return false;
    const hit = posted.find(r => !used.has(r.id) && cents(r.amount) === cents((p.amount || {}).value) && r.date >= d && daysApart(d, r.date) <= 10);
    if (hit) { used.add(hit.id); return false; }
    return true;
  }).map(p => ({ payoutId: p.payoutId, amount: +Number((p.amount || {}).value || 0).toFixed(2), payoutDate: String(p.payoutDate || '').slice(0, 10), status: p.payoutStatus || '' }));
}

module.exports = { payoutsInTransit, payoutBreakdown, findPayout, normTx, suggest, matchExact, reconcile, isEbay, isOwnTransfer, isEbayPayout, payoutTx };

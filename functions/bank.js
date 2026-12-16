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

// eBay payouts pay out several sales at once, minus labels and ad fees taken by eBay. Pair a payout with the
// oldest eBay sales in the Vault (up to 21 days before it) that no payout has claimed yet, as long as the sales
// add up to at least the payout and no more than 30% over it; the gap is what eBay kept.
function matchPayouts(bankTxs, vaultTxs) {
  const claimed = new Set(); vaultTxs.forEach(v => (v.payoutId ? claimed.add(v.code) : null));
  const sales = vaultTxs.filter(v => v.category === 'Sales' && Number(v.amount) > 0 && !v.payoutId && !v.bankId).sort((a, b) => day(a.date).localeCompare(day(b.date)));
  const out = {};
  const payouts = bankTxs.filter(b => !b.match && isEbay(b) && b.amount > 0 && b.status !== 'failed' && b.status !== 'cancelled').sort((a, b) => a.date.localeCompare(b.date));
  for (const p of payouts) {
    const pool = sales.filter(s => !claimed.has(s.code) && day(s.date) <= p.date && daysApart(s.date, p.date) <= 21);
    let sum = 0, pick = [], best = null;
    for (const s of pool) { sum += Number(s.amount); pick = pick.concat(s.code); const gap = +(sum - p.amount).toFixed(2); if (gap >= -0.01 && gap <= Math.max(1, p.amount * 0.3)) { best = { codes: pick.slice(), sum: +sum.toFixed(2), gap: Math.max(0, gap) }; break; } }
    if (best) { best.codes.forEach(c => claimed.add(c)); out[p.id] = { payout: true, sales: best.codes, salesTotal: best.sum, kept: best.gap, how: 'payout' }; }
  }
  return out;
}

// How far the bank is from the books: the bank balance against Vault cash, with what explains the gap.
function reconcile({ balance, vaultCash, bankTxs }) {
  const open = (bankTxs || []).filter(b => !b.match && !isOwnTransfer(b) && b.status !== 'failed' && b.status !== 'cancelled');
  const pending = open.reduce((a, b) => a + Number(b.amount), 0);
  return { balance: +Number(balance || 0).toFixed(2), vaultCash: +Number(vaultCash || 0).toFixed(2), gap: +(Number(balance || 0) - Number(vaultCash || 0)).toFixed(2), unmatched: open.length, unmatchedTotal: +pending.toFixed(2) };
}

module.exports = { normTx, suggest, matchExact, matchPayouts, reconcile, isEbay, isOwnTransfer };

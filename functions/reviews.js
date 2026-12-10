'use strict';
// Review requests: turn eBay Fulfillment API orders into short rows for the Vault's
// eBay orders page, and fill the message template for each buyer.
// eBay allows a polite request for feedback after a good sale. It does not allow demanding
// positive feedback or offering anything in return for it, so the default message does neither.

const DEFAULT_TEXT = 'Hi {name}, thanks for buying {item} from us! We hope it arrived safely and works great. ' +
  'If everything went well, we’d really appreciate it if you left us feedback on eBay. It helps a small shop like ours a lot. ' +
  'If anything isn’t right, just message us here and we’ll sort it out. Thanks again! Obsidian Gadget';

const firstName = full => {
  const w = String(full || '').trim().split(/\s+/)[0] || '';
  return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : '';
};

// One row per order. Only what the page needs: no address, phone or email.
function summarizeOrder(o) {
  const lines = (o.lineItems || []).map(li => ({ title: String(li.title || ''), itemId: String(li.legacyItemId || ''), qty: +li.quantity || 1 }));
  const shipTo = (((o.fulfillmentStartInstructions || [])[0] || {}).shippingStep || {}).shipTo || {};
  const cancelled = String((o.cancelStatus || {}).cancelState || '') === 'CANCELED';
  const total = +(((o.pricingSummary || {}).total || {}).value || 0);
  return {
    orderId: String(o.orderId || ''),
    created: String(o.creationDate || ''),
    buyer: String((o.buyer || {}).username || ''),
    name: firstName(shipTo.fullName || ((o.buyer || {}).buyerRegistrationAddress || {}).fullName),
    items: lines,
    total,
    shipped: String(o.orderFulfillmentStatus || '') === 'FULFILLED',
    cancelled,
    refunded: String(o.orderPaymentStatus || '') === 'FULLY_REFUNDED'
  };
}

// Short item name for the message: the first line's title, cut at a word, plus "and N more".
function itemPhrase(items) {
  const first = String((items[0] || {}).title || 'your order').replace(/\s+/g, ' ').trim();
  let t = first.length > 60 ? first.slice(0, 60).replace(/\s+\S*$/, '') : first;
  if (items.length > 1) t += ` and ${items.length - 1} more item${items.length > 2 ? 's' : ''}`;
  return t;
}

function fillTemplate(text, row) {
  const name = row.name || 'there';
  return String(text || DEFAULT_TEXT)
    .replace(/\{name\}/gi, name)
    .replace(/\{item\}/gi, itemPhrase(row.items || []))
    .replace(/\{order\}/gi, row.orderId || '')
    .replace(/[ \t]+/g, ' ').trim().slice(0, 2000);
}

// Why an order can't be messaged (or '' if it can).
function blockReason(row) {
  if (!row.buyer) return 'No buyer username on this order.';
  if (row.cancelled) return 'Order was cancelled.';
  if (row.refunded) return 'Order was refunded.';
  if (!(row.items || []).some(i => /^\d+$/.test(i.itemId))) return 'No eBay item number on this order.';
  if (Date.now() - Date.parse(row.created || 0) > 89 * 864e5) return 'eBay only allows messages within 90 days of the order.';
  return '';
}

module.exports = { DEFAULT_TEXT, firstName, summarizeOrder, itemPhrase, fillTemplate, blockReason };

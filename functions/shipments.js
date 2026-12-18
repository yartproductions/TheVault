// Shipment tracker from eBay's own order data (Fulfillment API). No carrier scans: eBay tells us paid, shipped
// (tracking number, carrier, date) and the delivery window it promised the buyer. Pure helpers, tested.
const TRACK_URL = {
  USPS: n => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(n)}`,
  UPS: n => `https://www.ups.com/track?tracknum=${encodeURIComponent(n)}`,
  FEDEX: n => `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(n)}`,
  DHL: n => `https://www.dhl.com/us-en/home/tracking/tracking-express.html?tracking-id=${encodeURIComponent(n)}`
};
function carrierOf(code, number) {
  const c = String(code || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (/USPS|STAMPS|ENDICIA/.test(c)) return 'USPS'; if (/UPS/.test(c)) return 'UPS'; if (/FEDEX/.test(c)) return 'FEDEX'; if (/DHL/.test(c)) return 'DHL';
  const n = String(number || ''); if (/^1Z/i.test(n)) return 'UPS'; if (/^9[2-5]\d{18,24}$/.test(n)) return 'USPS';
  return c || 'OTHER';
}
const trackUrl = (carrier, n) => (TRACK_URL[carrier] ? TRACK_URL[carrier](n) : '');
function shipmentOf(o, fulfillments, now = Date.now()) {
  const li = o.lineItems || []; const instr = (li[0] || {}).lineItemFulfillmentInstructions || {};
  const shipTo = (((o.fulfillmentStartInstructions || [])[0] || {}).shippingStep || {}).shipTo || {}; const addr = shipTo.contactAddress || {};
  const tracking = (fulfillments || []).map(f => { const carrier = carrierOf(f.shippingCarrierCode, f.shipmentTrackingNumber); return { number: String(f.shipmentTrackingNumber || ''), carrier, shippedDate: String(f.shippedDate || ''), url: trackUrl(carrier, f.shipmentTrackingNumber) }; }).filter(t => t.number);
  const cancelled = String((o.cancelStatus || {}).cancelState || '') === 'CANCELED'; const refunded = String(o.orderPaymentStatus || '') === 'FULLY_REFUNDED';
  const fstat = String(o.orderFulfillmentStatus || ''); const shipped = fstat === 'FULFILLED' || tracking.length > 0;
  const shipBy = String(instr.shipByDate || ''), estMin = String(instr.minEstimatedDeliveryDate || ''), estMax = String(instr.maxEstimatedDeliveryDate || '');
  const shippedAt = tracking.map(t => t.shippedDate).filter(Boolean).sort()[0] || '';
  // After the promised window: a week to act ('check'), then it's history ('past'); eBay gives no delivery scan.
  const over = estMax ? (now - Date.parse(estMax)) / 864e5 : -1;
  const stage = cancelled ? 'cancelled' : refunded ? 'refunded' : shipped ? (over > 8 ? 'past' : over > 1 ? 'check' : 'transit') : 'toship';
  const flags = [];
  if (stage === 'toship' && shipBy && now > Date.parse(shipBy)) flags.push('lateShip');
  else if (stage === 'toship' && shipBy && Date.parse(shipBy) - now < 864e5) flags.push('shipToday');
  if (stage === 'check') flags.push('pastWindow');
  return {
    orderId: String(o.orderId || ''), created: String(o.creationDate || ''), buyer: String((o.buyer || {}).username || ''),
    shipTo: [addr.city, addr.stateOrProvince].filter(Boolean).join(', '),
    items: li.map(l => ({ title: String(l.title || ''), qty: +l.quantity || 1, itemId: String(l.legacyItemId || ''), sku: String(l.sku || '') })),
    total: +(((o.pricingSummary || {}).total || {}).value || 0), stage, flags, shipBy, estMin, estMax, shippedAt, tracking
  };
}
module.exports = { shipmentOf, carrierOf, trackUrl };

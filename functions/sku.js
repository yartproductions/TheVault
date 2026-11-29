function vaultSku(code) {
  const sku = String(code || '').trim().toUpperCase();
  if (!/^VR-\d{5}$/.test(sku)) throw new Error('A valid VR record code is required.');
  return sku;
}

// The units a listing covers: always the listing's own record first, then
// any other valid VR codes, de-duplicated, capped at 100.
function listingUnits(main, units) {
  const sku = vaultSku(main);
  const out = [sku];
  for (const code of Array.isArray(units) ? units : []) {
    let c; try { c = vaultSku(code); } catch (e) { continue; }
    if (!out.includes(c)) out.push(c);
    if (out.length >= 100) break;
  }
  return out;
}

// eBay custom label: the Vault code with the storage location on the end, e.g. VR-00043-A-01.
// Without a location it is just the Vault code.
function ebaySkuFor(code, bin) {
  const sku = vaultSku(code);
  const loc = String(bin || '').trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
  return loc ? `${sku}-${loc}` : sku;
}

// The Vault code at the start of an eBay SKU: 'VR-00043-A-01' → 'VR-00043'. '' when it isn't one of ours.
function vaultCodeOf(sku) {
  const m = /^(VR-\d{5})(?:-|$)/i.exec(String(sku || '').trim());
  return m ? m[1].toUpperCase() : '';
}

module.exports = { vaultSku, listingUnits, ebaySkuFor, vaultCodeOf };

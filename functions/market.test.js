const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const m = require('./market');

test('model key and query keep storage, drop color', () => {
  assert.equal(m.marketQuery('Apple iPhone 14 Pro', '128GB · Midnight'), 'Apple iPhone 14 Pro 128GB');
  assert.equal(m.marketQuery('Apple iPhone 14 Pro 128GB', '128 gb black'), 'Apple iPhone 14 Pro 128GB');
  assert.equal(m.marketKey('Apple iPhone 14 Pro', '128GB · Midnight', 'Good'), 'apple-iphone-14-pro-128gb--used');
  assert.equal(m.marketKey('Apple iPhone 14 Pro', '128GB', 'For Parts'), 'apple-iphone-14-pro-128gb--parts');
  assert.equal(m.marketKey('  ', '', 'Good'), '');
});

test('the Vault page computes the same key as the backend', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const src = html.match(/\/\/ market-key:start([\s\S]*?)\/\/ market-key:end/);
  assert.ok(src, 'index.html must contain the market-key block');
  const clientKey = new Function(`${src[1]}; return marketKeyOf;`)();
  for (const [t, s, c] of [['Lot of 4 | SKhynix 64GB', '', 'Good'], ['Lot of 2 | Dell EMC 240GB', 'SAS', 'For Parts'], ['Apple iPhone 14 Pro', '128GB · Midnight', 'Good'], ['Samsung Galaxy S23 Ultra', '256 gb', 'For Parts'], ['iPad 9th gen', '', 'Fair'], ['MacBook Air M2 512GB', '512GB', 'Excellent']]) {
    assert.equal(clientKey({ title: t, specs: s, condition: c }), m.marketKey(t, s, c));
  }
});

test('categories are eBay leaf categories', () => {
  assert.equal(m.ebayCategory('Smartphone', 'iPhone'), '9355');
  assert.equal(m.ebayCategory('Laptop', 'Apple MacBook Pro'), '111422');
  assert.equal(m.ebayCategory('Laptop', 'Dell XPS'), '177');
  assert.equal(m.ebayCategory('Audio', 'AirPods'), '');
  assert.match(m.ebayFilter('parts'), /conditionIds:\{7000\}/);
  assert.match(m.ebayFilter('used', '9355'), /conditions:\{USED\},buyingOptions/);
  assert.doesNotMatch(m.ebayFilter('used', ''), /buyingOptions/);
});

test('landed price adds shipping', () => {
  assert.equal(m.landedPrice({ price: { value: '400.00' }, shippingOptions: [{ shippingCost: { value: '9.99' } }] }), 409.99);
  assert.equal(m.landedPrice({ price: { value: '400.00' } }), 400);
  assert.equal(m.landedPrice({ price: { value: '0' } }), null);
});

test('price stats drop accessories and silly outliers', () => {
  const s = m.priceStats([15, 20, 380, 400, 410, 420, 450, 5000]);
  assert.equal(s.n, 5);
  assert.equal(s.low, 380);
  assert.equal(s.median, 410);
  assert.equal(s.high, 450);
  assert.deepEqual(m.priceStats([]).median, null);
});

test('listing diff counts gone and new', () => {
  assert.deepEqual(m.diffListings(['a', 'b', 'c'], ['b', 'c', 'd', 'e']), { gone: 1, added: 2 });
  assert.deepEqual(m.diffListings(null, ['a']), { gone: 0, added: 1 });
});

test('weekly gone uses only complete recent snapshots', () => {
  const now = Date.parse('2026-11-15T00:00:00Z');
  const h = [
    { t: '2026-11-01T00:00:00Z', gone: 99 },
    { t: '2026-11-08T00:00:00Z', gone: null },
    { t: '2026-11-08T00:00:00Z', gone: 0 },
    { t: '2026-11-11T12:00:00Z', gone: 4 },
    { t: '2026-11-14T00:00:00Z', gone: 3 }
  ];
  assert.equal(m.weeklyGone(h, now), 3.5);
  assert.equal(m.weeklyGone([{ t: '2026-11-14T00:00:00Z', gone: 3 }], now), null);
});

test('eBay challenge response is sha256(code + token + endpoint)', () => {
  const expected = crypto.createHash('sha256').update('abc' + 'tok' + 'https://x/y').digest('hex');
  assert.equal(m.ebayChallengeResponse('abc', 'tok', 'https://x/y'), expected);
});

test('junk titles are dropped (parts listings keep broken phones)', () => {
  assert.equal(m.junkTitle('Apple iPhone 14 Pro 128GB Unlocked Deep Purple', 'used'), false);
  assert.equal(m.junkTitle('Clear Case for iPhone 14 Pro', 'used'), true);
  assert.equal(m.junkTitle('iPhone 14 Pro 128GB iCloud Locked for parts', 'used'), true);
  assert.equal(m.junkTitle('iPhone 14 Pro 128GB cracked screen for parts', 'parts'), false);
  assert.equal(m.junkTitle('iPhone 14 Pro box only', 'parts'), true);
  assert.equal(m.junkTitle('ASUS ROG Motherboard Z790', 'used', '1244'), false);
  assert.equal(m.junkTitle('Lot of 4 SK hynix 64GB DDR4 server RAM', 'used', '11211'), false);
});

test('lots are detected and stripped from the search', () => {
  assert.equal(m.lotSize('Lot of 4 | SKhynix 64GB'), 4);
  assert.equal(m.lotSize('Lot of (10) Samsung 32GB DDR4'), 10);
  assert.equal(m.lotSize('Kingston 2x16GB DDR4 kit'), 2);
  assert.equal(m.lotSize('Dell EMC 240GB SSD 5 pcs'), 5);
  assert.equal(m.lotSize('Apple iPhone 14 Pro 128GB'), 1);
  assert.equal(m.marketQuery('Lot of 2 | Dell EMC 240GB', ''), 'Dell EMC 240GB');
  assert.equal(m.marketKey('Lot of 2 | Dell EMC 240GB', '', 'Good'), m.marketKey('Dell EMC 240GB', '', 'Good'));
});

test('picks the eBay Model value that matches the Vault title', () => {
  const dist = [
    { localizedAspectName: 'Model', aspectValueDistributions: [
      { localizedAspectValue: 'Apple iPhone 14 Pro Max', matchCount: 900 },
      { localizedAspectValue: 'Apple iPhone 14 Pro', matchCount: 700 },
      { localizedAspectValue: 'Apple iPhone 14', matchCount: 1200 },
      { localizedAspectValue: 'Unknown', matchCount: 50 }] },
    { localizedAspectName: 'Storage Capacity', aspectValueDistributions: [
      { localizedAspectValue: '256 GB', matchCount: 400 }, { localizedAspectValue: '128 GB', matchCount: 500 }] },
    { localizedAspectName: 'Network', aspectValueDistributions: [
      { localizedAspectValue: 'Unlocked', matchCount: 800 }, { localizedAspectValue: 'Verizon', matchCount: 200 }] }
  ];
  assert.equal(m.pickAspect(dist, /^model$/i, 'Apple iPhone 14 Pro').value, 'Apple iPhone 14 Pro');
  assert.equal(m.pickAspect(dist, /^model$/i, 'Apple iPhone 14 Pro Max 256').value, 'Apple iPhone 14 Pro Max');
  assert.equal(m.pickAspect(dist, /^model$/i, 'iPhone 14').value, '');
  assert.ok(!m.pickAspect(dist, /^model$/i, 'x').options.includes('Unknown'));
  assert.equal(m.pickStorage(dist, '128GB · Black', '').value, '128 GB');
  assert.equal(m.pickNetwork(dist, '128GB Unlocked').value, 'Unlocked');
  assert.equal(m.pickNetwork(dist, '128GB').value, '');
});

test('aspect filter escapes values and names the category', () => {
  assert.equal(m.aspectFilter('9355', { model: 'Apple iPhone 14 Pro', storage: '128 GB' }), 'categoryId:9355,Model:{Apple iPhone 14 Pro},Storage Capacity:{128 GB}');
  assert.equal(m.aspectFilter('9355', { model: 'A|B' }), 'categoryId:9355,Model:{A\\|B}');
  assert.equal(m.aspectFilter('', { model: 'x' }), '');
});

test('part numbers are found, sizes and speeds are not', () => {
  assert.deepEqual(m.partNumbers('Lot of 4 | SK hynix 64GB HMA84GR7AFR4N-VK DDR4 2933MHz'), ['HMA84GR7AFR4N-VK']);
  assert.deepEqual(m.partNumbers('Dell EMC 240GB SSD 0RVDT9 MZ-7KH240'), ['0RVDT9', 'MZ-7KH240']);
  assert.deepEqual(m.partNumbers('Apple iPhone 14 Pro 128GB'), []);
});

test('identifying details are read from the title and specs', () => {
  const dist = [
    { localizedAspectName: 'Type', aspectValueDistributions: [{ localizedAspectValue: 'DDR4 SDRAM' }, { localizedAspectValue: 'DDR4' }, { localizedAspectValue: 'DDR3' }] },
    { localizedAspectName: 'Speed', aspectValueDistributions: [{ localizedAspectValue: 'PC4-23400 (DDR4-2933)' }, { localizedAspectValue: '2933 MHz' }, { localizedAspectValue: '3200 MHz' }] },
    { localizedAspectName: 'Form Factor', aspectValueDistributions: [{ localizedAspectValue: 'RDIMM' }, { localizedAspectValue: 'SO-DIMM' }] },
    { localizedAspectName: 'Color', aspectValueDistributions: [{ localizedAspectValue: 'Green' }] }
  ];
  const picks = m.pickDetails(dist, 'SK hynix 64GB DDR4 2933MHz RDIMM green');
  assert.deepEqual(picks, [{ name: 'Type', value: 'DDR4' }, { name: 'Speed', value: '2933 MHz' }, { name: 'Form Factor', value: 'RDIMM' }]);
  assert.equal(m.detailScore({ storage: '64 GB', extra: picks }), 4);
  assert.equal(m.detailScore({ mpn: 'HMA84GR7AFR4N-VK' }), 3);
  assert.equal(m.aspectFilter('11211', { storage: '64 GB', storageName: 'Capacity per Module', extra: [{ name: 'Type', value: 'DDR4' }] }), 'categoryId:11211,Capacity per Module:{64 GB},Type:{DDR4}');
});

test('price lookup can ask for new, used or for-parts listings', () => {
  assert.match(m.ebayFilter('new', ''), /^conditions:\{NEW\}/);
  assert.match(m.ebayFilter('used', '56083'), /^conditions:\{USED\},buyingOptions/);
  assert.match(m.ebayFilter('parts', ''), /^conditionIds:\{7000\}/);
});

test('hot list: every model has a unique market key and a usable query', () => {
  const keys = m.HOT_LIST.map(h => m.marketKey(h.title, h.specs, h.condition));
  assert.ok(m.HOT_LIST.length >= 25);
  assert.equal(new Set(keys).size, keys.length);
  for (const k of keys) assert.match(k, /--used$/);
  for (const h of m.HOT_LIST) assert.ok(m.marketQuery(h.title, h.specs).length >= 6);
});

const test = require('node:test'); const assert = require('assert');
const { matchSuggestion } = require('./ebaysell'); const A = require('./aspectsai');
test('eBay spelling match', () => {
  assert.equal(matchSuggestion('SKhynix', ['Samsung', 'SK Hynix', 'Micron']), 'SK Hynix');
  assert.equal(matchSuggestion('PC4-2933Y', ['PC4-21300 (DDR4-2666)', 'PC4-23400 (DDR4-2933)', 'PC4-25600 (DDR4-3200)']), 'PC4-23400 (DDR4-2933)');
  assert.equal(matchSuggestion('480GB', ['240 GB', '480 GB', '960 GB']), '480 GB');
  assert.equal(matchSuggestion('Blue', ['Black', 'White']), '');
});
test('AI answers are checked', () => {
  const aspects = [{ name: 'Number of Pins', options: ['240', '260', '288'], selectOnly: true }, { name: 'Brand', options: ['SK Hynix'], selectOnly: false }, { name: 'Voltage', options: [], selectOnly: false }, { name: 'Color', options: ['Black'], selectOnly: true }];
  const out = A.parseAspectAnswer('Here: {"Number of Pins":"288","Brand":"SKhynix","Voltage":"1.2V","Color":"Green"}', aspects);
  assert.deepEqual(out, { 'Number of Pins': '288', Brand: 'SK Hynix', Voltage: '1.2V' });
  const p = A.buildAspectPrompt({ title: 'X', rows: [{ label: 'a', value: 'b' }] }, aspects);
  assert.match(p.user, /Number of Pins — pick one of: 240 \| 260 \| 288/);
});

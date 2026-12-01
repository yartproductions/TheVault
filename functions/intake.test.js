const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('./intake');

test('intake prompt carries the chosen category and the note', () => {
  const p = I.buildIntakePrompt('iphone 14 pro 128 purple', 'Smartphone');
  assert.match(p.user, /Chosen category: Smartphone/);
  assert.match(p.user, /iphone 14 pro 128 purple/);
  assert.match(I.buildIntakePrompt('x', 'Bogus').user, /Chosen category: Other/);
});

test('model output is cleaned into safe records', () => {
  const r = I.normalizeIntake({ items: [
    { category: 'Smartphone', title: ' Apple iPhone 14 Pro ', specs: '128GB · Deep Purple', serial: '3582', condition: 'good', defect: 'Light scratch.', qty: 3, cost: '$300', resale: 450 },
    { category: 'Spaceship', title: 'Nintendo Switch OLED', condition: 'mint', qty: 500, cost: null, resale: 'n/a' },
    { title: '' }
  ], notes: ['Battery health not mentioned.', '', 'a', 'b', 'c', 'd'] }, 'Console');
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[0], { category: 'Smartphone', title: 'Apple iPhone 14 Pro', specs: '128GB · Deep Purple', serial: '3582', condition: 'Good', defect: 'Light scratch.', qty: 1, cost: 300, resale: 450 });
  assert.equal(r.items[1].category, 'Console');
  assert.equal(r.items[1].condition, 'Good');
  assert.equal(r.items[1].qty, 100);
  assert.equal(r.items[1].cost, null);
  assert.equal(r.items[1].resale, null);
  assert.equal(r.notes.length, 4);
});

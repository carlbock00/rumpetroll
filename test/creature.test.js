const test = require('node:test');
const assert = require('node:assert/strict');
const Creature = require('../creature');

const clean = (more) => Creature.clean({ id: 'a', type: 'cell', x: 0, y: 0, ...more });

test('a report is cut down to what the game allows', () => {
  const c = clean({ health: 1e9, food: 1e9, radius: 1e9, cellHealthLevel: 99, cellStrengthLevel: -4, items: { silica: 2.7, enzyme: 1e9, gold: 5, plankton: 3 }, perks: ['jet', 'jet', '<b>', 7], job: 'king', isAdmin: true, ownerName: 'x' });
  assert.equal(c.cellHealthLevel, 3);
  assert.equal(c.cellStrengthLevel, 0);
  assert.equal(c.health, c.maxHealth);
  assert.equal(c.food, Creature.mostFood(c));
  assert.ok(c.radius <= 45);
  assert.deepEqual(c.items, { silica: 2, enzyme: 60 });
  assert.deepEqual(c.perks, ['jet']);
  assert.equal(c.job, null);
  assert.ok(!('isAdmin' in c) && !('ownerName' in c));
});

test('a creature without a place or a name is none', () => {
  for (const bad of [null, 5, 'a', {}, { id: 'a' }, { id: 'a', x: 1 }, { id: 'a', x: 1, y: NaN }, { id: '', x: 1, y: 1 }, { id: 'x'.repeat(99), x: 1, y: 1 }]) assert.equal(Creature.clean(bad), null, JSON.stringify(bad));
});

test('news about a creature leaves the rest as it was', () => {
  const before = clean({ food: 12, items: { lime: 1 } }), after = Creature.clean({ id: 'a', x: 5 }, before);
  assert.deepEqual([after.x, after.y, after.food, after.items.lime], [5, 0, 12, 1]);
  assert.equal(before.x, 0);
});

test('saving and waking up again changes nothing', () => {
  const c = clean({ food: 12, items: { lime: 1 }, perks: ['jet'], job: 'wall', body: { id: 'b', q: 1, r: -1, turn: 0 }, cellHealthLevel: 1, hasProtector: true });
  const [again] = Creature.cleanAll([JSON.parse(JSON.stringify(Creature.forSaving(c)))]);
  for (const key of Object.keys(c)) if (key !== 'angle') assert.deepEqual(again[key] ?? null, c[key] ?? null, key);
});

test('leaving in the middle of something costs nothing', () => {
  const wake = (c) => Creature.cleanAll([Creature.forSaving(c)])[0];
  assert.equal(wake(clean({ type: 'tadpole', act: ['turn', 0.5, 3000] })).type, 'cell');
  assert.equal(wake(clean({ act: ['sleep', 0.5, 3000] })).items.nucleotide, 1);
  assert.equal(wake(clean({ food: 5, act: ['split', 0.5, 3200] })).food, 20);
});

test('saves of older versions', () => {
  const list = Creature.cleanAll([{ id: 'a', type: 'cell', x: 1, y: 2, nucleotides: 1, health: 0 }, null, { id: 'a', x: 3, y: 4 }, { x: 'far' }]);
  assert.equal(list.length, 2);
  assert.equal(list[0].items.nucleotide, 1);
  assert.equal(list[0].health, list[0].maxHealth);
  assert.notEqual(list[0].id, list[1].id);
});

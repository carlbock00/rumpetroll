const test = require('node:test');
const assert = require('node:assert/strict');
const Structures = require('../public/structures');
const Creature = require('../creature');

const clean = (more) => Creature.clean({ id: 'a', type: 'cell', x: 0, y: 0, ...more });

test('a report is cut down to what the game allows', () => {
  const c = clean({ health: 1e9, food: 1e9, radius: 1e9, cellHealthLevel: 99, cellStrengthLevel: -4, items: { silica: 2.7, enzyme: 5, gold: 5, plankton: 3 }, perks: ['jet', 'jet', '<b>', 7], job: 'king', isAdmin: true, ownerName: 'x' });
  assert.equal(c.cellHealthLevel, 3);
  assert.equal(c.cellStrengthLevel, 0);
  assert.equal(c.health, c.maxHealth);
  assert.equal(c.food, 30 - 7); // Beside its items
  assert.ok(c.radius <= 45);
  assert.deepEqual(c.items, { silica: 2, enzyme: 5 });
  assert.deepEqual(c.perks, ['jet']);
  assert.equal(c.job, null);
  assert.ok(!('isAdmin' in c) && !('ownerName' in c));
});

test('plankton and items share one room', () => {
  const full = clean({ food: 30 }), report = (before, more) => Creature.clean({ id: 'a', ...more }, before);
  assert.equal(Creature.roomOf(full), 30);
  assert.equal(full.food, 30);
  assert.deepEqual(clean({ items: { silica: 40 } }).items, {}, 'more than it can hold');
  const swapped = report(full, { food: 28, items: { silica: 2 } }); // Two items came, two plankton went
  assert.deepEqual([swapped.food, swapped.items], [28, { silica: 2 }]);
  assert.equal(report(full, { items: { silica: 5 }, food: 30 }).food, 30, 'what it had already it keeps');
  assert.equal(report(swapped, { food: 30 }).food, 28, 'but no more comes in');
  assert.equal(Creature.roomOf(clean({ cellCapacityLevel: 2 })), 60);
  assert.equal(Creature.roomOf(clean({ type: 'tadpole', capacityLevel: 3 })), 30);
  assert.equal(Creature.roomOf(clean({ type: 'bacteria', capacityLevel: 2 })), 50);
  assert.equal(Creature.roomOf(clean({ job: 'storage', jobLevel: 2, cellCapacityLevel: 3 })), 260);
  assert.equal(Creature.roomOf(clean({ job: 'storage' })), 150);
});

test('nobody loses what they had saved when creatures could hold more', () => {
  const [old] = Creature.cleanAll([{ id: 'a', type: 'cell', x: 0, y: 0, food: 50, items: { lipid: 9, silica: 3 } }]);
  assert.deepEqual([old.food, old.items], [50, { lipid: 9, silica: 3 }]);
  const later = Creature.clean({ id: 'a', food: 44, items: { lipid: 7, silica: 3 } }, old);
  assert.deepEqual([later.food, later.items.lipid], [44, 7]);
  assert.equal(Creature.clean({ id: 'a', food: 50 }, later).food, 44);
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
  const c = clean({ food: 12, items: { lime: 1 }, perks: ['jet'], job: 'wall', body: { id: 'b', col: 1, row: -1, turn: 3 }, cellHealthLevel: 1, hasProtector: true });
  const [again] = Creature.cleanAll([JSON.parse(JSON.stringify(Creature.forSaving(c)))]);
  for (const key of Object.keys(c)) if (key !== 'angle') assert.deepEqual(again[key] ?? null, c[key] ?? null, key);
});

test('leaving in the middle of something costs nothing', () => {
  const wake = (c) => Creature.cleanAll([Creature.forSaving(c)])[0];
  assert.equal(wake(clean({ type: 'tadpole', act: ['turn', 0.5, 3000] })).type, 'cell');
  assert.equal(wake(clean({ act: ['sleep', 0.5, 3000] })).items.nucleotide, 1);
  const back = wake(clean({ food: 2, act: ['split', 0.5, 3200] }));
  assert.deepEqual([back.food, back.items], [27, { nucleotide: 1, lipid: 2 }]);
});

test('a Protector is frail without its bubble, and that is not what is kept of it', () => {
  const strong = clean({ hasProtector: true, circle: 150, health: 1e4 }), frail = clean({ ...strong, circle: 0, health: 1e4 }), [again] = Creature.cleanAll([Creature.forSaving({ ...frail, health: frail.maxHealth / 2 })]);
  assert.deepEqual([strong.maxHealth, frail.maxHealth], [420, 60]);
  assert.deepEqual([again.maxHealth, again.health], [420, 210]);
  const p = { ...strong };
  Structures.setCircle(p, 0);
  assert.ok(Math.abs(p.health - 60) < 1e-6 && p.maxHealth === 60);
  Structures.setCircle(p, 90);
  assert.ok(Math.abs(p.health - 420) < 1e-6 && p.maxHealth === 420);
});

test('saves of older versions', () => {
  const list = Creature.cleanAll([{ id: 'a', type: 'cell', x: 1, y: 2, nucleotides: 1, health: 0 }, null, { id: 'a', x: 3, y: 4 }, { x: 'far' }]);
  assert.equal(list.length, 2);
  assert.equal(list[0].items.nucleotide, 1);
  assert.equal(list[0].health, list[0].maxHealth);
  assert.notEqual(list[0].id, list[1].id);
});

test('a cell grows in what it does, and what it had learnt before that still counts', () => {
  const plain = clean({}), health = (more) => clean({ ...more }).maxHealth;
  assert.equal(plain.maxHealth, 120);
  assert.deepEqual([1, 2, 3].map(jobLevel => health({ job: 'wall', jobLevel })), [840, 1152, 1530]); // Tougher, and that many times
  assert.equal(health({ jobLevel: 3 }), 120, 'nothing without a job');
  assert.equal(health({ hasSword: true, cellStrengthLevel: 4 }), 200);
  assert.equal(health({ cellStrengthLevel: 4 }), 120);
  assert.equal(health({ cellHealthLevel: 2 }), 180, 'learnt before');
  assert.equal(health({ job: 'power', jobLevel: 1, cellHealthLevel: 3 }), 252, 'the better of both');
  assert.equal(Creature.damage(clean({ cellStrengthLevel: 2 })), 66);
  assert.equal(clean({ job: 'gland', jobLevel: 99 }).jobLevel, 3);
  const Structures = require('../public/structures');
  assert.deepEqual([undefined, 1, 7].map(jobLevel => Structures.grown({ job: 'gland', jobLevel }, 'range')), [330, 370, 460]);
});

test('bacteria have levels like tadpoles', () => {
  const c = clean({ type: 'bacteria', healthLevel: 5, strengthLevel: 1, perks: ['capsule'] });
  assert.equal(c.maxHealth, 60 + 75 + 60); // There are three of them
  assert.equal(Creature.damage(c), 22);
});

test('where a creature is going is kept, if it is a place', () => {
  const known = Creature.clean({ id: 'a', type: 'cell', x: 1, y: 2, goes: [5000.4, -700] });
  assert.deepEqual(known.goes, [5000, -700]);
  assert.equal(Creature.clean({ id: 'a', goes: ['north', null] }, known).goes, null);
  assert.equal(Creature.clean({ id: 'a', goes: null }, known).goes, null);
});

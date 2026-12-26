// One base, one purse: whose ATP belongs together, and what only goes through nanotubes
const test = require('node:test');
const assert = require('node:assert/strict');
const Base = require('../public/base');
const Structures = require('../public/structures');

const protector = (x, more = {}) => ({ id: `p${x}`, type: 'cell', hasProtector: true, x, y: 0, health: 100, ...more });
const cell = (id, x, more = {}) => ({ id, type: 'cell', x, y: 0, health: 100, ...more });
const names = (pools) => pools.map(pool => pool.map(c => c.id).sort().join(' ')).sort();

test('everybody in a bubble shares its ATP, and bubbles that overlap are one base', () => {
  const near = cell('near', 140), between = cell('between', 160), far = cell('far', 900), all = [protector(0), near, between, protector(290), far, protector(2000), cell('other', 2100)];
  assert.deepEqual(names(Base.poolsOf(all)), ['between near p0 p290', 'far', 'other p2000']);
  assert.deepEqual(names(Base.poolsOf([protector(0), protector(301)])), ['p0', 'p301']); // They don't touch
  assert.deepEqual(names(Base.poolsOf([protector(0), protector(150), protector(290), protector(430)])), ['p0 p150 p290 p430']); // One leads to the next
  assert.deepEqual(names(Base.poolsOf([protector(0, { open: 0 }), near])), ['near', 'p0']); // On the move
  assert.deepEqual(names(Base.poolsOf([protector(0, { atp: 0, circle: 0, ebb: 1 }), near])), ['near p0']); // Without ATP it is still their home, or they could never help it up again
});

test('a nanotube leads in from outside, being joined does not', () => {
  const inside = cell('in', 100, { lines: ['t'], body: { id: 'b', col: 0, row: 0, turn: 0 } }), linked = cell('linked', 700, { lines: ['t'] }), joined = cell('joined', 151, { body: { id: 'b', col: 1, row: 0, turn: 0 } });
  assert.deepEqual(names(Base.poolsOf([protector(0), inside, linked, joined])), ['in linked p0', 'joined']);
  assert.deepEqual(names(Structures.networks([inside, linked, joined])), ['in linked', 'joined']);
});

test('all are as full as the others, and one takes from what all have', () => {
  const p = protector(0, { atp: 12 }), store = cell('s', 50, { job: 'storage', atp: 0 }), plain = cell('c', 60), pool = Base.poolOf(p, [p, store, plain]), holds = Structures.atpHeld(p) + Structures.atpHeld(store);
  Structures.level(pool);
  assert.ok(Math.abs(p.atp / Structures.atpHeld(p) - store.atp / Structures.atpHeld(store)) < 1e-9 && Math.abs(Structures.atpOf(pool) - 12) < 1e-9);
  assert.equal(Structures.holdOf(pool), holds);
  assert.ok(Structures.takeAtp(pool, 8));
  assert.ok(Math.abs(Structures.atpOf(pool) - 4) < 1e-9);
  assert.equal(Structures.takeAtp(pool, 5), false);
  assert.ok(Structures.takeAtp(pool, 4) && Structures.atpOf(pool) === 0);
  assert.equal(plain.atp, undefined);
});

test('plankton only goes through nanotubes, also between joined cells, and the ATP made of it is there for all', () => {
  const run = (lines) => {
    const farmer = { id: 'f', type: 'bacteria', isFarming: true, x: 40, y: 0, food: 20, health: 50, body: { id: 'b', col: 0, row: 0, turn: 0 }, lines }, power = cell('w', 89, { job: 'power', body: { id: 'b', col: 1, row: 0, turn: 0 }, lines }), p = protector(0, { atp: 0 }), gland = cell('g', -60, { job: 'gland' });
    const all = [p, farmer, power, gland], shift = Structures.shiftOf(all, Base.poolsOf(all)), made = {}, told = [];
    for (let i = 0; i < 65; i++) Structures.workStep(shift, made, () => 1, (from, to, kind) => told.push(`${from.id}>${to?.id ?? 'all'} ${kind}`));
    return { farmer, power, p, gland, made, told: [...new Set(told)] };
  };
  const apart = run([]);
  assert.deepEqual([apart.farmer.food, apart.made, apart.told], [20, {}, []]);
  const linked = run(['t']);
  assert.deepEqual([linked.made, linked.told], [{ atp: 2 }, ['f>w plankton', 'w>all atp']]);
  assert.ok(linked.farmer.food < 17 && linked.p.atp > 0 && linked.gland.atp > 0);
  assert.equal(Base.hoursOf(linked.p, [linked.p, linked.farmer, linked.power], () => 108), Infinity);
  assert.ok(Base.hoursOf(apart.p, [apart.p, apart.farmer, apart.power], () => 108) < 1);
});

test('nobody burns plankton for ATP there is no room for', () => {
  const p = protector(0, { atp: Structures.atpHeld(protector(0)) }), power = cell('w', 60, { job: 'power', food: 20, atp: 3 }), all = [p, power], shift = Structures.shiftOf(all, Base.poolsOf(all));
  for (let i = 0; i < 300; i++) { p.atp -= 1 / 3600; Structures.workStep(shift, {}, () => 1); } // Five minutes of a Protector's life
  assert.equal(power.food, 20);
  Structures.takeAtp(Base.poolOf(p, all), 1);
  for (let i = 0; i < 61; i++) Structures.workStep(shift, {}, () => 1);
  assert.equal(power.food, 18); // One round, for what somebody has used
});

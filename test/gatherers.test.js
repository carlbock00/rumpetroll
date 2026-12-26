// What those who gather for a base do, and whom they bring it to. See planGatherers() in public/base.js
const test = require('node:test');
const assert = require('node:assert/strict');
const Base = require('../public/base');

const home = (x = 0, y = 0, more = {}) => ({ id: `p${x}`, type: 'cell', hasProtector: true, x, y, circle: 150, atp: 5, health: 100, ...more });
const one = (i, x, y, more = {}) => ({ id: `g${i}`, type: 'tadpole', gathers: 'p0', x, y, food: 0, room: 12, health: 70, ...more });
const cell = (id, x, y, more = {}) => ({ id, type: 'cell', x, y, food: 0, room: 30, health: 100, ...more });
const meal = (id, x, y, n = 1) => ({ id, x, y, n });
const plan = (gatherers, { homes = [home()], meals = [], foes = [], pool = homes, was = new Map(), ...more } = {}) => Base.planGatherers(homes, gatherers, {
  meals, foes, pool, held: (g) => g.food, room: (g) => g.room - g.food, roomIn: (c) => c.room - c.food || 0, was: (g) => was.get(g), ...more
});

test('each goes for the plankton closest to it, no two for the same, and none too far out or next to danger', () => {
  const a = one(0, 200, 0), b = one(1, 180, 60), meals = [meal('near', 300, 0), meal('next', 300, 120), meal('far', 1200, 0), meal('risky', 0, 400)];
  const task = plan([a, b], { meals, foes: [{ x: 0, y: 500, scare: 190 }] });
  assert.deepEqual([task.get(a).meal.id, task.get(b).meal.id], ['near', 'next']);
  const alone = plan([a], { meals: [meals[2], meals[3]], foes: [{ x: 0, y: 500, scare: 190 }] }).get(a);
  assert.equal(alone.why, 'look');
  assert.equal(plan([a], { meals: [meals[0]], sees: () => false }).get(a).why, 'look'); // Behind rock
  assert.equal(plan([a], { meals: [meal('single', 260, 0), meal('pile', 290, 0, 60)] }).get(a).meal.id, 'pile');
});

test('they bring it to an empty Powerhouse first, then to a Vacuole, then to whoever has room', () => {
  const g = one(0, 0, 100, { food: 12 }), power = cell('power', 60, 0, { job: 'power' }), store = cell('store', 0, 60, { job: 'storage' }), plain = cell('plain', 0, 90);
  const taker = (...pool) => { const t = plan([g], { pool: [home(), ...pool] }).get(g); return t.taker?.id || t.why; };
  assert.equal(taker(power, store, plain), 'power');
  power.food = 10; // It has enough for now
  assert.equal(taker(power, store, plain), 'store');
  store.food = 30;
  assert.equal(taker(power, store, plain), 'power');
  power.food = 30;
  assert.equal(taker(power, store, plain), 'plain');
  assert.equal(taker(power, store), 'full');
  assert.equal(taker({ ...one(1, 0, 90), room: 12 }), 'full'); // Not to another one like it
});

test('whoever is bringing something brings it, and nobody turns back for a single plankton', () => {
  const store = cell('store', 60, 0, { job: 'storage' }), pool = [home(), store], g = one(0, 300, 0, { food: 5 }), meals = [meal('m', 380, 0)];
  assert.equal(plan([g], { pool, meals }).get(g).why, 'fetch');
  assert.equal(plan([g], { pool, meals, was: new Map([[g, { why: 'bring', taker: store }]]) }).get(g).why, 'bring');
  g.food = 9; // Nearly full, and nothing closer than home
  assert.equal(plan([g], { pool, meals: [meal('m', 700, 0)] }).get(g).why, 'bring');
  assert.equal(plan([g], { pool, meals }).get(g).why, 'fetch');
  assert.equal(plan([g], { pool }).get(g).why, 'bring'); // Nothing left out there
});

test('for a single plankton nobody swims home, unless somebody waits for it or nothing more turns up', () => {
  const store = cell('store', 60, 0, { job: 'storage' }), power = cell('power', -60, 0, { job: 'power', food: 1 }), g = one(0, 300, 0, { food: 1 }), looking = plan([g], { pool: [home(), store], now: 5000 }).get(g);
  assert.equal(looking.why, 'look');
  const later = (now) => plan([g], { pool: [home(), store], now, was: new Map([[g, looking]]) }).get(g).why;
  assert.deepEqual([later(20000), later(26000)], ['look', 'bring']);
  assert.equal(plan([g], { pool: [home(), store, power] }).get(g).taker?.id, 'power');
});

test('danger sends them into the bubble, and they stay until it is really gone', () => {
  const g = one(0, 500, 0), meals = [meal('m', 520, 0)], hunter = { x: 800, y: 0, scare: 330 };
  const task = plan([g], { meals, foes: [hunter] }).get(g);
  assert.equal(task.why, 'hide');
  assert.ok(Math.hypot(task.to.x, task.to.y) < 150);
  hunter.x = 880;
  assert.equal(plan([g], { meals, foes: [hunter], was: new Map([[g, task]]) }).get(g).why, 'hide');
  assert.equal(plan([g], { meals, foes: [hunter] }).get(g).why, 'fetch');
  assert.equal(plan([g], { meals, isFit: () => false }).get(g).why, 'hide'); // Badly hurt
  const spots = [0, 1, 2, 3].map(i => one(i, 400, 10 * i)), all = plan(spots, { isFit: () => false }), at = spots.map(s => all.get(s).to);
  for (const [i, p] of at.entries()) for (const q of at.slice(i + 1)) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > 25, 'each has a place of its own');
});

test('while there is nothing to fetch, each keeps a lookout in its own part of the water', () => {
  const team = [0, 1, 2].map(i => one(i, 0, 100)), at = (now, foes) => { const all = plan(team, { now, foes }); return team.map(g => all.get(g)); }, turn = ({ to }) => Math.atan2(to.y, to.x);
  for (const now of [0, 20000, 90000]) {
    const tasks = at(now), turns = tasks.map(turn).sort((a, b) => a - b);
    for (const { why, to } of tasks) assert.ok(why === 'look' && Math.hypot(to.x, to.y) > 270 && Math.hypot(to.x, to.y) < 540, `${why} ${Math.hypot(to.x, to.y)}`);
    assert.ok(turns.every((a, i) => (i ? a - turns[i - 1] : a - turns.at(-1) + 2 * Math.PI) > 1.9), `${turns}`);
  }
  assert.ok(Math.abs(turn(at(0)[1]) - turn(at(15000)[1])) > 0.4); // They swim round
  const { x, y } = at(0)[0].to;
  assert.equal(at(0, [{ x: x + 200, y, scare: 330 }])[0].why, 'hide'); // Not where a hunter waits
});

test('what they are afraid of', () => {
  const wild = (more) => Base.scareOf({ type: 'tadpole', health: 50, ...more });
  assert.deepEqual([wild({}), wild({ variant: 'grazer', calm: true }), wild({ variant: 'golden' }), wild({ variant: 'hunter', health: 0 })], [0, 0, 0, 0]);
  assert.ok(wild({ variant: 'boss' }) > wild({ variant: 'hunter' }) && wild({ variant: 'hunter' }) > wild({ type: 'cell' }) && wild({ provoked: true }) > 0);
});

test('what they find feeds the Powerhouses, but the sea has only so much to give', () => {
  const p = home(0, 0, { atp: 10 }), power = cell('power', 60, 0, { job: 'power' }), team = (n) => Array.from({ length: n }, (_, i) => one(i, 0, 100));
  assert.deepEqual([0, 1, 2, 3, 4].map(n => Base.broughtTo([p], [p, ...team(n)])), [0, 45, 90, 120, 120]);
  assert.equal(Base.broughtTo([p], [p, ...team(1)], 0.6), 27);
  assert.ok(Base.hoursOf(p, [p, power]) < 100);
  assert.equal(Base.hoursOf(p, [p, power, ...team(1)]), Infinity);
  assert.ok(Base.hoursOf(p, [p, ...team(4)]) < 100); // Without a Powerhouse it is only plankton
});

// Nanotubes are belts: things go in one by one, travel behind each other, and the first one stops all the others if nobody
// wants it. What turns into what is in the recipes of the workshops. All by the rules alone, as the server runs them
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Structures = require('../public/structures');
const Base = require('../public/base');
const Creature = require('../creature');

const { BELT, MADE } = Structures;
const cell = (id, job, x, y, more = {}) => ({ id, type: 'cell', radius: 30, health: 100, job, x, y, food: 0, items: {}, lines: [], outs: [], ...more });
const link = (id, a, b) => { a.lines.push(id); a.outs.push(id); b.lines.push(id); };
const home = (more = {}) => cell('home', null, 0, 0, { hasProtector: true, atp: 90, cellHealthLevel: 3, open: 1, ...more });
// So many seconds of it. feed: what stays as full as it was
function run(cells, seconds, { made = {}, feed = [], told = null, paceAt = () => 1 } = {}) {
  const shift = Structures.shiftOf(cells, Base.poolsOf(cells)), kept = feed.map(c => [c, c.food]);
  for (let i = 0; i < seconds; i++) { for (const [c, food] of kept) c.food = food; Structures.workStep(shift, made, paceAt, told && ((...news) => told.push(news)), (c) => Creature.roomForFood(c)); }
  return { made, tubes: shift.tubes, belt: (id) => Structures.beltOf(shift.tubes.find(t => t.id === id)) };
}

test('things travel one by one, behind each other, and take the longer the further it is', () => {
  const at = (x) => { const a = cell('a', 'storage', 0, 0, { items: { iron: 50 } }), b = cell('b', 'storage', x, 0); link('t', a, b); let n = 0; while (!b.items.iron && n < 60) { run([a, b], 1); n++; } return { a, b, n }; };
  const near = at(150), far = at(420);
  assert.ok(near.n <= 3 && far.n >= 7, `${near.n} and ${far.n} seconds`);
  const { belt } = run([far.a, far.b], 5), places = belt('t').map(thing => thing.at);
  assert.ok(places.length >= 12, 'the tube is full');
  for (let i = 1; i < places.length; i++) assert.ok(places[i - 1] - places[i] >= BELT.gap - 0.01, 'they keep their distance');
  const before = far.b.items.iron;
  run([far.a, far.b], 10);
  assert.ok(Math.abs(far.b.items.iron - before - 10 * BELT.speed / BELT.gap) <= 2, 'about two a second come out');
  // Nothing is lost on the way
  assert.equal((far.a.items.iron || 0) + far.b.items.iron + (far.a.cargo[0] || 't').split(' ').length - 1, 50);
});

test('the first one stops all behind it, if nobody at the end wants it', () => {
  // Iron in front, and the forge has enough of it. The lipid it waits for is stuck behind
  const forge = cell('f', 'forge', 200, 0, { items: { iron: 8 } }), a = cell('a', null, 0, 0, { items: { iron: 5, lipid: 5 }, cargo: ['t iron iron lipid lipid'] });
  link('t', a, forge);
  const { belt } = run([home({ x: 100 }), a, forge], 30);
  assert.deepEqual([belt('t')[0].kind, forge.items.lipid || 0], ['iron', 0]);
  // By a tube of its own it gets there
  const b = cell('b', null, 200, 150, { items: { lipid: 5 } });
  link('u', b, forge);
  const { made } = run([home({ x: 100 }), a, b, forge], 60);
  assert.ok(made.scale >= 4, `${made.scale}`);
});

test('a Vacuole sends a workshop what it is short of, and nothing it has no use for', () => {
  const store = cell('v', 'storage', -150, 0, { jobLevel: 3, items: { iron: 100, lipid: 60, sulfur: 40, ore: 30 } }), forge = cell('f', 'forge', 50, 0), out = cell('o', 'storage', 200, 0, { jobLevel: 3 });
  link('in', store, forge);
  link('out', forge, out);
  const { made } = run([home(), store, forge, out], 600);
  assert.ok(made.scale >= 49 && out.items.scale >= 46, `${made.scale} made, ${out.items.scale} there`);
  assert.deepEqual([store.items.sulfur, store.items.ore], [40, 30]);
});

test('a tube can be for one thing only', () => {
  const a = cell('a', 'storage', 0, 0, { items: { iron: 10, ore: 10 }, filters: ['t ore'] }), b = cell('b', 'storage', 200, 0);
  link('t', a, b);
  run([a, b], 40);
  assert.deepEqual([a.items, b.items], [{ iron: 10 }, { ore: 10 }]);
});

test('a tube that is taken away gives back what was in it, and after a night all goes on', () => {
  const a = cell('a', 'storage', 0, 0, { items: { iron: 20 } }), b = cell('b', 'storage', 400, 0);
  link('t', a, b);
  run([a, b], 4);
  const inTube = a.cargo[0].split(' ').length - 1;
  assert.ok(inTube >= 6);
  // Saved and read in again: what is in the tube is not lost
  const again = [a, b].map(c => Object.assign(Creature.clean(JSON.parse(JSON.stringify(c)), null, true), { lines: [...c.lines], outs: [...c.outs] }));
  assert.equal(again[0].cargo[0], a.cargo[0]);
  run(again, 30);
  assert.equal(again[1].items.iron, 20);
  a.lines = []; a.outs = []; b.lines = [];
  Structures.emptyBelts(a, []);
  assert.deepEqual([a.items.iron + (b.items.iron || 0), a.cargo], [20, []]);
});

test('ore becomes iron, iron and fat become scales, by the hundred', () => {
  const d = [cell('d1', 'drill', -260, -90), cell('d2', 'drill', -260, 90)], s = [cell('s1', 'smelter', -120, -100), cell('s2', 'smelter', -120, 100)], larder = cell('l', 'storage', 40, 210, { food: 150 });
  const press = cell('p', 'press', 110, 130), forge = cell('f', 'forge', 90, 0), store = cell('v', 'storage', 230, 0, { jobLevel: 3, atp: 130 });
  link('1', d[0], s[0]); link('2', d[1], s[1]); link('3', s[0], forge); link('4', s[1], forge); link('5', larder, press); link('6', press, forge); link('7', forge, store);
  const all = [home(), ...d, ...s, larder, press, forge, store], { made } = run(all, 1200, { feed: [larder] });
  assert.ok(made.ore >= 470 && made.iron >= 230 && made.lipid >= 110 && made.scale >= 112, JSON.stringify(made));
  assert.ok(store.items.scale >= 105);
  // All of it lives on ATP
  const dry = cell('s', 'smelter', 60, 0, { items: { ore: 8 } });
  assert.deepEqual(run([home({ atp: 0 }), dry], 60).made, {});
});

test('a workshop stops once nobody takes what it makes, and a drill where there is no ore', () => {
  const smelter = cell('s', 'smelter', 50, 0, { items: { ore: 60 } }), { made } = run([home(), smelter], 900);
  assert.deepEqual([made.iron, smelter.items.iron], [MADE, MADE]);
  assert.deepEqual(run([home(), cell('d', 'drill', 60, 0)], 120, { paceAt: () => 0 }).made, {});
  assert.equal(run([home(), cell('d', 'drill', 60, 0)], 40, { paceAt: () => 1.5 }).made.ore, MADE);
});

test('a Vacuole keeps some room for other things, however much of one comes', () => {
  const a = cell('a', 'storage', 0, 0, { jobLevel: 3, items: { ore: 300 } }), b = cell('b', 'storage', 200, 0);
  link('t', a, b);
  run([a, b], 200);
  assert.ok(b.items.ore >= 125 && b.items.ore <= 135, `${b.items.ore} of ${Structures.grown(b, 'room')}`);
});

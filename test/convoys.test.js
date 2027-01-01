// Carriers: tadpoles that bring goods from one base to another (public/convoys.js), and what that does while their player is away
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rumpetroll-convoys-'));
const ticking = global.setInterval, clocks = [];
global.setInterval = (...what) => { const clock = ticking(...what).unref(); clocks.push(clock); return clock; };
const createColonies = require('../colonies');
const Creature = require('../creature');
const Base = require('../public/base');
const { db } = require('../db');
after(() => { clocks.forEach(clearInterval); db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const FAR = 3000, home = (id, x) => ({ id, type: 'cell', hasProtector: true, cellHealthLevel: 1, atp: 30, circle: 200, x, y: 0 }), store = (id, x, items = {}) => ({ id, type: 'cell', job: 'storage', jobLevel: 3, x, y: 60, items });
const carrier = { id: 'c', type: 'tadpole', perks: ['carry'], capacityLevel: 3, x: 0, y: -80, route: 'A B' };
const total = (cells, kind) => cells.reduce((sum, c) => sum + (c.items?.[kind] || 0), 0);

// So many seconds of work by these, while nobody is here
function away(creatures, seconds) {
  const cells = Creature.cleanAll(creatures).map(c => ({ ...c, ownerName: 'Ann', isIdlePlayer: true, asleepSince: Date.now(), originalCreatureId: c.id, id: `idle_${c.id}` })), npcs = Object.fromEntries(cells.map(c => [c.id, c]));
  const colonies = createColonies({
    io: { emit() {} }, npcs: () => npcs, players: () => ({}), activePlayers: () => [], tell() {}, tellNear() {}, strike() {}, food: () => ({}), eat: () => false, beginnerTime: 0, sleepersOf: () => Object.values(npcs), farmRate: () => 1, filterRate: () => 0, handleNPCDeath() {}
  });
  const shift = colonies.shiftOf(cells);
  for (let i = 0; i < seconds; i++) colonies.workAway('Ann', cells, Date.now(), shift);
  return Object.fromEntries(cells.map(c => [c.originalCreatureId, c]));
}

test('a route is the ids of two creatures, and nothing else', () => {
  const routeOf = (route) => Creature.clean({ ...carrier, route }).route || null;
  assert.equal(routeOf('A B'), 'A B');
  for (const bad of ['A', 'A B C', '__proto__ A', 'constructor A', 7, null, { a: 1 }, 'A ', `A ${'x'.repeat(500)}`]) assert.equal(routeOf(bad), null, JSON.stringify(bad));
});

test('while the player is away the goods go on to the other base, the best first', () => {
  const base = [home('A', 0), store('S', 60, { ore: 100, iron: 60, silica: 5 }), home('B', FAR), store('T', FAR + 60), carrier];
  const some = away(base, 100), more = away(base, 3600);
  assert.ok(some.T.items.iron > 20 && !some.T.items.ore, JSON.stringify(some.T.items));
  assert.equal(total([some.S, some.T], 'iron'), 60);
  assert.deepEqual(more.T.items, { iron: 60, ore: 100 });
  assert.deepEqual(more.S.items, { silica: 5 }, 'what isn\'t for carrying stays');
  const near = away(base.map(c => (c.x >= FAR ? { ...c, x: c.x - 2000 } : c)), 100);
  assert.ok(near.T.items.iron + (near.T.items.ore || 0) > some.T.items.iron * 1.8, 'a shorter way, more of it');
});

test('a store that is full takes nothing more, and a base that is gone ends it', () => {
  const full = away([home('A', 0), store('S', 60, { iron: 330 }), home('B', FAR), { ...store('T', FAR + 60, { iron: 90 }), jobLevel: 0 }, carrier], 3600);
  assert.equal(total([full.S, full.T], 'iron'), 420);
  assert.ok(full.T.items.iron >= 140 && full.T.items.iron <= 150, `${full.T.items.iron}`);
  const gone = away([home('A', 0), store('S', 60, { iron: 30 }), carrier], 600);
  assert.equal(gone.S.items.iron, 30);
});

test('wild creatures leave a carrier alone, wherever it is', () => {
  const others = [{ id: 'x', type: 'tadpole', x: 900, y: 0 }], safe = Base.leftAlone(Creature.cleanAll([{ ...carrier, x: 1500 }, ...others]));
  assert.deepEqual([...safe], ['c']);
  assert.equal(Base.leftAlone(Creature.cleanAll(others)), null);
});

// Wild raiders and colonies whose owners are away: raids that somebody near sees, raids that
// nobody sees (worked out by colonies.js), and nights the server itself slept through
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer, sleep, until } = require('./helpers');

const dataDir = process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rumpetroll-raids-'));
const ticking = global.setInterval, clocks = [];
global.setInterval = (...what) => { const clock = ticking(...what).unref(); clocks.push(clock); return clock; }; // The colonies' clocks must not keep the tests running
const createColonies = require('../colonies');
const Creature = require('../creature');
const { db, saves } = require('../db');
after(() => { clocks.forEach(clearInterval); db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

// The colonies alone, without a sea around them
function sea(creatures, savedAt, more = {}) {
  const npcs = {}, told = [];
  creatures.forEach((c, i) => { npcs[`c${i}`] = Object.assign(Creature.clean({ id: `c${i}`, type: 'cell', x: i * 70, y: 0, ...c }), { ownerName: 'A', isIdlePlayer: true, lastHit: 0, asleepSince: savedAt || Date.now() }); });
  if (savedAt) saves.put('work', '*', { at: savedAt, away: {}, nextRaid: {} });
  const sleepersOf = (name) => Object.values(npcs).filter(c => c.ownerName === name);
  const colonies = createColonies({
    io: { emit() {} }, npcs: () => npcs, players: () => ({}), activePlayers: () => [], tell: (...what) => told.push(what), tellNear() {}, strike() {}, food: () => ({}), eat: () => false,
    beginnerTime: 0, sleepersOf, farmRate: () => 1, filterRate: (x) => (x === 420 ? 1 : 0), // There is a vent there
    handleNPCDeath(c) { delete npcs[c.id]; colonies.sleeperLost(c); if (!sleepersOf('A').length) colonies.colonyLost('A'); }, ...more
  });
  return { colonies, cells: () => sleepersOf('A') };
}
const VACUOLES = Array(4).fill({ job: 'storage', food: 30 });

test('a raid nobody sees: those who can fight drive it off, helpless ones lose somebody', () => {
  const strong = sea([...VACUOLES, {}, {}, {}]);
  strong.colonies.resolveRaid('A', strong.cells());
  assert.equal(strong.cells().length, 7);
  const weak = sea(Array(6).fill({ job: 'wall', health: 60 }));
  weak.colonies.resolveRaid('A', weak.cells());
  assert.ok(weak.cells().length < 6);
});

test('raiders look for whoever holds a great vent, however small that colony is', async () => {
  for (const holdsVent of [false, true]) {
    saves.drop('work', '*');
    const { colonies } = sea([{ hasProtector: true, atp: 12 }], 0, { holdsVent: () => holdsVent });
    await sleep(1200);
    colonies.save();
    assert.equal('A' in saves.get('work', '*').nextRaid, holdsVent);
  }
  saves.drop('work', '*');
});

const night = 8 * 3600000;
test('after a night the server slept through, whoever slept in the circle is alive, and its ATP was used', () => {
  const { colonies, cells } = sea([{ hasProtector: true, atp: 12 }, ...VACUOLES.map((c, i) => ({ ...c, x: 60 * Math.cos(i * 1.5), y: 60 * Math.sin(i * 1.5) }))], Date.now() - night);
  colonies.catchUp();
  assert.equal(cells().length, 5);
  const left = cells().reduce((sum, c) => sum + (c.atp || 0), 0); // All of them keep a part of it
  assert.ok(Math.abs(left - 4) < 0.1, `${left}`);
});

test('a bacterium and a Powerhouse keep a large Protector going, if a nanotube links the two', () => {
  const large = { hasProtector: true, cellHealthLevel: 3, atp: 5 }, farmer = { type: 'bacteria', isFarming: true };
  const slot = (col) => ({ body: { id: 'B', col, row: 0, turn: 0 } });
  for (const [how, creatures, isGoing] of [
    ['linked in the bubble', [large, { job: 'power', lines: ['1'] }, { ...farmer, lines: ['1'] }], true],
    ['linked from outside', [{ ...large, lines: ['1'] }, { job: 'power', x: 500, lines: ['1', '2'] }, { ...farmer, x: 550, lines: ['2'] }], true],
    ['joined and linked', [{ ...large, ...slot(0) }, { job: 'power', ...slot(1), lines: ['1'] }, { ...farmer, ...slot(2), lines: ['1'] }], true],
    ['only joined', [{ ...large, ...slot(0) }, { job: 'power', ...slot(1) }, { ...farmer, ...slot(2) }], false],
    ['not linked', [large, { job: 'power' }, farmer], false],
    ['outside', [large, { job: 'power', x: 500, lines: ['1'] }, { ...farmer, x: 550, lines: ['1'] }], false]
  ]) {
    const { colonies, cells } = sea(creatures, Date.now() - night);
    colonies.catchUp();
    const [p] = cells();
    assert.equal(p.circle > 0, isGoing, `${how}: ${p.circle}`);
    if (isGoing) assert.ok(p.atp > 20, `${how}: ${p.atp}`);
  }
});

test('a collar cell above a vent keeps a base going, all by itself', () => {
  const after = (x, lines = ['1']) => {
    const { colonies, cells } = sea([{ hasProtector: true, atp: 3 }, { job: 'power', x: 60, lines }, { job: 'collector', x, lines, outs: lines }], Date.now() - night);
    colonies.catchUp();
    return cells()[0];
  };
  assert.ok(after(420).circle > 0 && after(420).atp > 10);
  assert.equal(after(300).circle, 0); // Beside the vent it catches nothing
  assert.equal(after(420, []).circle, 0); // And without a nanotube it keeps all of it
});

test('gatherers go on bringing plankton home, as much as the sea there holds', () => {
  const gatherer = { type: 'tadpole', gathers: 'c0', perks: ['gather'] }, base = [{ hasProtector: true, atp: 5 }, { job: 'power', x: 60 }, { job: 'storage', x: -60 }], hours = 8;
  const after = (...more) => {
    const { colonies, cells } = sea([...base, ...more], Date.now() - hours * 3600000), told = [];
    colonies.catchUp();
    const [p, power, store] = cells(), atp = cells().reduce((sum, c) => sum + (c.atp || 0), 0);
    return { circle: p.circle, atp, store: Math.round(store.food), power: Math.round(power.food), told };
  };
  const alone = after(), one = after({ ...gatherer, x: 400 }), two = after({ ...gatherer, x: 400 }, { ...gatherer, y: 500 });
  assert.equal(alone.circle, 0); // 5 ATP are gone after five hours
  assert.ok(one.circle > 0 && one.atp > 70, `${one.atp} ATP`); // 45 plankton an hour are far more than the Protector needs
  assert.ok(one.store > 100, `${one.store} in the Vacuole`); // So the rest is kept, as there is no more room for ATP
  assert.ok(two.store + two.power > one.store, `${two.store} with two of them`);
  assert.equal(after({ ...gatherer, gathers: 'gone' }).circle, 0); // Nobody it belongs to
});

// A server on which the next raid on this colony is due as soon as it has started again
async function raided(isProtected, look) {
  const server = await startServer();
  try {
    const browser = server.browser(), y = 305000;
    await browser.ask('session');
    let window = await browser.play();
    const name = window.me.you.name;
    const c = [{ x: 0, hasProtector: isProtected, cellHealthLevel: 3, atp: 90 }, ...VACUOLES.map((v, i) => ({ ...v, x: 65 + i * 65 })), { type: 'tadpole', x: -60 }, { type: 'tadpole', x: -90 }]
      .map((more, i) => ({ type: 'cell', health: 1000, id: i ? `c${i}` : window.me.creatures[0].id, y, ...more }));
    window.say('report', { ids: c.map(o => o.id), c });
    await sleep(150);
    await window.close();
    await sleep(1200); // Saved a second later
    await server.restart();
    const due = path.join(server.dataDir, 'due.js');
    fs.writeFileSync(due, `const db = new (require(${JSON.stringify(require.resolve('better-sqlite3'))}))(${JSON.stringify(path.join(server.dataDir, 'rumpetroll.db'))});
      const state = JSON.parse(db.prepare("SELECT data FROM saves WHERE kind = 'work'").get().data);
      state.nextRaid[${JSON.stringify(name)}] = Date.now() + 4000;
      db.prepare("UPDATE saves SET data = ? WHERE kind = 'work'").run(JSON.stringify(state));
      db.close();`);
    await server.restart({ NODE_OPTIONS: `--require ${due}` });
    const other = await server.browser().play(), stay = setInterval(() => other.put(100, y + 900), 200);
    const seen = (test) => [...other.inSight.values()].filter(test), colony = () => seen(o => o.ownerName === name), raiders = () => seen(o => o.variant === 'raider');
    await until(() => raiders().length, 'raiders', 20000);
    await look({ other, colony, raiders });
    clearInterval(stay);
    window = await browser.play();
    const report = await window.next('raidReport');
    assert.equal(window.me.creatures.length, c.length);
    assert.equal(report.story.length, 1);
    assert.equal(report.story[0].who, ''); // Wild ones
    return { report, moved: window.me.creatures.map((o, i) => Math.hypot(o.x - c[i].x, o.y - c[i].y)) };
  } finally { await server.stop(); }
}

test('raiders leave those in a circle alone and hardly hurt their Protector, which stays where it is, and its owner hears of it', { concurrency: true }, async (t) => {
  await Promise.all([
    t.test('with a Protector', async () => {
      const { report, moved } = await raided(true, async ({ other, colony, raiders }) => {
        const home = colony().find(c => c.hasProtector).id, bites = () => other.heard.map(h => h.event === 'npcDamaged' && h.message).filter(b => b && colony().some(c => c.id === b.npcId));
        await until(() => bites().length && !raiders().length, 'the raiders to bite it and lose', 60000);
        assert.ok(bites().every(b => b.npcId === home && b.damage < 8), `${bites().map(b => `${b.npcId} ${b.damage}`)}`); // They go for nobody in its circle. A fifth of 10, or a lucky blow
      });
      assert.deepEqual([report.story[0].held, report.lost, report.left], [true, 0, 7]);
      assert.ok(moved[0] < 1 && Math.max(...moved.slice(0, 5)) < 150, `moved ${moved.map(Math.round)}`); // The Protector stays. The others went for the raiders, and are on their way back; tadpoles go further
    }),
    t.test('without one they are fought off', async () => {
      const { report } = await raided(false, ({ raiders }) => until(() => !raiders().length, 'the raiders to lose', 100000));
      assert.deepEqual([report.story[0].held, report.lost], [undefined, 0]);
    })
  ]);
});

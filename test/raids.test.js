// Wild raiders and colonies whose owners are away: raids that somebody near sees, raids that
// nobody sees (worked out by colonies.js), and nights the server itself slept through
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer, sleep, until } = require('./helpers');

const dataDir = process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rumpetroll-raids-'));
const ticking = global.setInterval;
global.setInterval = (...what) => ticking(...what).unref(); // The colonies' clocks must not keep the tests running
const createColonies = require('../colonies');
const Creature = require('../creature');
const { db, saves } = require('../db');
after(() => { db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

// The colonies alone, without a sea around them
function sea(creatures, savedAt) {
  const npcs = {}, told = [];
  creatures.forEach((c, i) => { npcs[`c${i}`] = Object.assign(Creature.clean({ id: `c${i}`, type: 'cell', x: i * 70, y: 0, ...c }), { ownerName: 'A', isIdlePlayer: true, lastHit: 0, asleepSince: savedAt || Date.now() }); });
  if (savedAt) saves.put('work', '*', { at: savedAt, away: {}, nextRaid: {} });
  const sleepersOf = (name) => Object.values(npcs).filter(c => c.ownerName === name);
  const colonies = createColonies({
    io: { emit() {} }, npcs: () => npcs, players: () => ({}), activePlayers: () => [], tell: (...what) => told.push(what), tellNear() {}, strike() {},
    beginnerTime: 0, shieldDelay: 60000, sleepersOf, farmRate: () => 1,
    handleNPCDeath(c) { delete npcs[c.id]; colonies.sleeperLost(c); if (!sleepersOf('A').length) colonies.colonyLost('A'); }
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

test('after a night the server slept through, a shielded colony is whole and has eaten its plankton', () => {
  const at = Date.now() - 8 * 3600000, { colonies, cells } = sea([...VACUOLES, { hasProtector: true, food: 40 }], at);
  const before = cells().reduce((sum, c) => sum + c.food, 0);
  colonies.catchUp();
  assert.equal(cells().length, 5);
  assert.ok(cells().every(c => c.health === c.maxHealth), 'nobody hurt');
  const eaten = before - cells().reduce((sum, c) => sum + c.food, 0);
  assert.ok(Math.abs(eaten - 40) < 0.5, `${eaten}`);
});

// A server on which the next raid on this colony is due as soon as it has started again
async function raided(isShielded, look) {
  const server = await startServer({ env: { SHIELD_SECONDS: '1' } });
  try {
    const browser = server.browser(), y = 305000;
    await browser.ask('session');
    let window = await browser.play();
    const name = window.me.you.name;
    const c = [{ x: 0, hasProtector: isShielded, food: 50 }, ...VACUOLES.map((v, i) => ({ ...v, x: 75 + i * 75 })), { type: 'tadpole', x: -60 }, { type: 'tadpole', x: -90 }]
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

test('raiders at a shield hurt and move nobody, and its owner hears of it', { concurrency: true }, async (t) => {
  await Promise.all([
    t.test('with a shield', async () => {
      const { report, moved } = await raided(true, async ({ other, colony }) => {
        await until(() => other.heard.filter(h => h.event === 'shieldHit').length > 8, 'bites at the shield', 60000);
        assert.ok(colony().every(o => o.health === o.maxHealth));
      });
      assert.deepEqual([report.story[0].held, report.lost, report.left], [true, 0, 7]);
      assert.ok(Math.max(...moved) < 65, `moved ${moved.map(Math.round)}`); // They swim about a little by themselves, but nobody shoves them
    }),
    t.test('without one they are fought off', async () => {
      const { report } = await raided(false, ({ raiders }) => until(() => !raiders().length, 'the raiders to lose', 100000));
      assert.deepEqual([report.story[0].held, report.lost], [undefined, 0]);
    })
  ]);
});

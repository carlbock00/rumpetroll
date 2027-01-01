// The great vents: where they are, who gets one, who loses it, and what it gives
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rumpetroll-vents-'));
const GreatVents = require('../public/greatvents');
const Landmarks = require('../public/landmarks');
const Terrain = require('../public/terrain');
const createVents = require('../vents');
const { db } = require('../db');
const Database = require('better-sqlite3');
const { startServer, sleep, until } = require('./helpers');
after(() => { db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const [vent, other] = GreatVents.near(0, 0, 14000);
const protector = (at, dx = 200, more = {}) => ({ id: `p${dx}`, type: 'cell', hasProtector: true, circle: 150, health: 420, x: at.x + dx, y: at.y, ...more });

// The vents alone. colonies: name → { online, cells }, to be changed as one goes along
function sea(colonies) {
  const news = [], placed = [], told = [], gave = [], counted = {}, safe = new Set();
  const vents = createVents({
    isTest: true, io: { emit: (event, data) => event === 'ventNews' && news.push(`${data.what} ${data.name}`) }, owners: () => new Map(Object.entries(colonies).map(([name, c]) => [name, { online: c.online === false ? null : { name }, cells: c.cells }])),
    isSafe: (name) => safe.has(name), place: (kind, x, y) => placed.push({ kind, x, y }), tell: (name, event, data) => told.push([name, data.what]), count: (name, what, n = 1) => { counted[name] = (counted[name] || 0) + n; }, gave: (name, kind) => gave.push(kind)
  });
  vents.vents.clear(); // Of the test before
  const pass = (seconds) => { for (let i = 0; i < seconds; i++) vents.step(); }, holder = (l = vent) => vents.vents.get(l.id)?.holder || null;
  return { vents, news, placed, told, gave, counted, safe, pass, holder };
}

test('there is one in most wide stretches of the sea, none next to the start, and always room beside it', () => {
  const all = GreatVents.near(0, 0, 26000);
  assert.ok(all.length > 12, `${all.length}`);
  assert.ok(Math.hypot(vent.x, vent.y) > 2400 && Math.hypot(vent.x, vent.y) < 6000);
  for (const l of all) {
    assert.ok(GreatVents.isGreat(l) && l.kind === 'vent' && GreatVents.byId(l.id) === l);
    assert.ok([...Array(12)].filter((_, i) => Terrain.distanceAt(l.x + Math.cos(i / 6 * Math.PI) * 250, l.y + Math.sin(i / 6 * Math.PI) * 250) > 80).length >= 4);
  }
  assert.equal(GreatVents.byId('0,0'), null); // The reef at the start
  // Collar cells live twice as well there
  const small = Landmarks.landmarksNear(0, 0, 9000).find(l => l.kind === 'vent' && !GreatVents.isGreat(l));
  assert.deepEqual([vent, small].map(l => Landmarks.ventFiltering(l.x, l.y)), [2, 1]);
});

test('it goes to whoever settles beside it with an open bubble, after a minute', () => {
  const colonies = { A: { cells: [protector(vent)] } }, { pass, holder, news } = sea(colonies);
  pass(59);
  assert.equal(holder(), null);
  pass(1);
  assert.deepEqual([holder(), news], ['A', ['taken A']]);
  for (const cells of [[protector(vent, 200, { circle: 0 })], [protector(vent, 380)], [{ ...protector(vent), hasProtector: false }], []]) {
    const s = sea({ A: { cells } });
    s.pass(80);
    assert.equal(s.holder(), null);
  }
});

test('the bubble of whoever holds it covers all of its ring, and is one with the rest of the base', () => {
  const Base = require('../public/base'), R = GreatVents.REACH, p = protector(vent, 250, { open: 1, atp: 50 });
  p.circle = Base.reachOf(p);
  const around = Array.from({ length: 24 }, (_, i) => ({ id: `c${i}`, type: 'cell', x: vent.x + Math.cos(i / 12 * Math.PI) * (R - 20), y: vent.y + Math.sin(i / 12 * Math.PI) * (R - 20) }));
  const inside = (all) => around.filter(c => Base.coverOf(c, all)).length, { vents, pass } = sea({ A: { cells: [p] }, B: { cells: [] } });
  assert.ok(inside([p]) < 12, 'its own bubble alone is smaller');
  pass(70);
  assert.equal(vents.heldBy('A', p)?.id, vent.id);
  assert.equal(vents.heldBy('B', p), null);
  p.span = Base.spanFor(p, vents.heldBy('A', p));
  assert.equal(inside([p]), 24);
  assert.ok(Base.coverOf({ x: p.x + p.circle - 10, y: p.y }, [p]) && !Base.coverOf({ x: vent.x - R - 20, y: vent.y }, [p]));
  assert.equal(Base.poolsOf([p, ...around]).length, 1);
  assert.deepEqual(Base.bubbleOf(around[12], [p, ...around]), { x: vent.x, y: vent.y, r: R });
  assert.equal(Base.spanFor({ ...p, circle: 0 }, vent), 0); // No bubble, nothing to spread
  const other = { ...p, id: 'q', x: vent.x - R - 150, y: vent.y, span: 0 }; // Another one on the far side of the vent: joined through it
  assert.equal(Base.poolsOf([p, other]).length, 1);
  assert.equal(Base.partsOf(Base.shapeOf([p, other])).length, 1);
});

test('those who can not be attacked yet can not hold one, and nobody can hold two', () => {
  const s = sea({ A: { cells: [protector(vent), protector(other, 210)] } });
  s.safe.add('A');
  s.pass(80);
  assert.equal(s.holder(), null);
  s.safe.clear();
  s.pass(80);
  assert.deepEqual([s.holder(vent), s.holder(other)].filter(Boolean), ['A']);
  assert.equal(s.vents.holds('A') !== null, true);
});

test('others have to break its Protector first, and then stay for a minute themselves', () => {
  const colonies = { A: { cells: [protector(vent)] }, B: { cells: [protector(vent, -200)] } }, s = sea(colonies);
  s.pass(100); // Both at once: neither gets it
  assert.equal(s.holder(), null);
  const { B } = colonies;
  delete colonies.B;
  s.pass(60);
  assert.equal(s.holder(), 'A');
  colonies.B = B;
  s.pass(300);
  assert.equal(s.holder(), 'A');
  colonies.A.cells = [];
  s.pass(20);
  assert.equal(s.holder(), 'A'); // It might have flickered for a moment only
  s.pass(1);
  assert.equal(s.holder(), null);
  s.pass(60);
  assert.deepEqual([s.holder(), s.news], ['B', ['taken A', 'free A', 'taken B']]);
});

test('it gives something rare every twenty minutes, but not while somebody else wants it', () => {
  const colonies = { A: { cells: [protector(vent)] } }, s = sea(colonies);
  s.pass(60 + GreatVents.GIVES_EVERY - 1);
  assert.equal(s.placed.length, 0);
  s.pass(1);
  assert.equal(s.placed.length, 1);
  assert.ok(Object.hasOwn(GreatVents.GIFTS, s.placed[0].kind) && Object.keys(GreatVents.GIFTS).every(kind => Landmarks.ITEMS[kind]));
  assert.ok(Math.hypot(s.placed[0].x - vent.x - 200, s.placed[0].y - vent.y) < 150); // In its bubble
  colonies.B = { cells: [protector(vent, -200)] };
  s.pass(GreatVents.GIVES_EVERY);
  assert.equal(s.placed.length, 1);
  delete colonies.B;
  s.pass(GreatVents.GIVES_EVERY);
  assert.equal(s.placed.length, 2);
  assert.ok(Math.abs(s.counted.A - 40) <= 1, `${s.counted.A} minutes`);
});

test('to those who sleep it goes into their stores, a few at most', () => {
  const store = { id: 's', type: 'cell', job: 'storage', health: 240, food: 0, items: {}, x: vent.x + 260, y: vent.y }, colonies = { A: { online: false, cells: [protector(vent), store] } }, s = sea(colonies);
  s.pass(60 + GreatVents.GIVES_EVERY * 9);
  const held = Object.values(store.items).reduce((a, b) => a + b, 0);
  assert.deepEqual([held, s.gave.length, s.placed.length], [GreatVents.KEEPS, GreatVents.KEEPS, 0]);
  colonies.A.online = true; // Back again: the next one lies in the bubble, and then it begins anew
  s.pass(GreatVents.GIVES_EVERY);
  assert.equal(s.placed.length, 1);
  colonies.A.online = false;
  s.pass(GreatVents.GIVES_EVERY);
  assert.equal(s.gave.length, GreatVents.KEEPS + 1);
});

test('it is remembered, also under another name', () => {
  const colonies = { 'Guest 5': { cells: [protector(vent)] } }, s = sea(colonies);
  s.pass(60);
  s.vents.rename('Guest 5', 'Wanderer');
  assert.deepEqual([s.holder(), s.vents.holds('Wanderer'), s.vents.all()[vent.id].holder], ['Wanderer', vent.id, 'Wanderer']);
  s.vents.save();
  const again = createVents({ isTest: true, io: { emit() {} }, owners: () => new Map(), isSafe: () => false });
  assert.equal(again.holds('Wanderer'), vent.id);
  again.forget('Wanderer');
  assert.equal(again.holds('Wanderer'), null);
});

test('in the sea: a colony that sleeps beside one holds it, everybody hears of it, and a restart changes nothing', async () => {
  const server = await startServer();
  try {
    const browser = server.browser(), at = { x: vent.x + 200, y: vent.y };
    await browser.ask('session');
    let window = await browser.play();
    const { name } = window.me.you, [{ id }] = window.me.creatures;
    window.say('report', { ids: [id], c: [{ id, ...at, type: 'cell', hasProtector: true, atp: 10 }] });
    await sleep(100);
    await window.close();
    const other = await server.browser().play();
    const { claim } = (await other.next('greatVents', all => all[vent.id]?.claim))[vent.id];
    assert.deepEqual([claim.by, claim.isStuck, claim.left > 50], [name, false, true]);
    await other.close();
    await server.restart({}, (dir) => { // As if the minute was over
      const file = new Database(path.join(dir, 'rumpetroll.db'));
      file.prepare("INSERT OR REPLACE INTO saves (kind, name, data, at) VALUES ('vents', '*', ?, ?)").run(JSON.stringify({ [vent.id]: { holder: name, since: 1, left: 1, kept: 0 } }), Date.now());
      file.close();
    });
    window = await browser.play(); // Its owner is back, and finds something: the vent gave it at once
    assert.equal((await window.next('greatVents', all => all[vent.id]))[vent.id].holder, name);
    const [mine] = window.me.creatures;
    window.put(mine.x, mine.y, { circle: 150 }); // Its browser says how far its bubble has opened
    assert.ok(Math.hypot(mine.x - at.x, mine.y - at.y) < 5);
    const own = Object.keys(mine.items || {}).find(kind => GreatVents.GIFTS[kind]);
    if (!own) assert.ok(await window.next('ventNews', n => n.what === 'gift', 4000)); // It was back before that
    await window.close();
  } finally {
    await server.stop();
  }
});

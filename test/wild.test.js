// Wild colonies on the ore fields: what one looks like, when it is in the sea, and what happens when somebody beats it
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer, sleep, until } = require('./helpers');

const dataDir = process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rumpetroll-wild-'));
const Ores = require('../public/ores');
const Terrain = require('../public/terrain');
const Creature = require('../creature');
const createWild = require('../wild');
const { db } = require('../db');
after(() => { db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const MINUTE = 60000, FIELDS = Ores.near(0, 0, 45000), ofLevel = (level) => FIELDS.find(f => f.level === level);
const closest = (level) => FIELDS.filter(f => f.level === level).sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))[0];

test('a base of its own for every level, always the same for the same field', () => {
  let before = 0;
  for (let level = 1; level <= 9; level++) {
    const field = ofLevel(level), cells = createWild.layoutOf(field);
    assert.deepEqual(cells, createWild.layoutOf(field));
    assert.equal(Creature.cleanAll(cells).length, cells.length, 'all of them are creatures as a player could have them');
    const [home] = cells.filter(c => c.hasProtector), drills = cells.filter(c => c.job === 'drill');
    assert.ok(home && Math.hypot(home.x - field.x, home.y - field.y) < 30);
    assert.ok(drills.length && drills.every(c => Ores.paceAt(c.x, c.y) > 0), 'its drills stand on the ore');
    assert.ok(cells.every(c => Terrain.distanceAt(c.x, c.y) > 0), 'nobody sits in rock');
    assert.ok(cells.length >= before, `level ${level} has ${cells.length}, the one before ${before}`);
    before = cells.length;
  }
  assert.ok(before > 40);
});

// The module alone, with a sea that is no more than a list
function sea() {
  const npcs = {}, told = [], counted = [], players = {}, places = [];
  const sleepersOf = (name) => Object.values(npcs).filter(c => c.ownerName === name);
  const wild = createWild({
    io: { emit: (event, news) => told.push(['everybody', event, news]) }, npcs: () => npcs, players: () => players, places: () => places, sleepersOf,
    putInSea(name, creatures) { for (const c of creatures) { const npc = { ...Creature.clean(c), ownerName: name, isIdlePlayer: true, circle: c.hasProtector ? 150 : 0 }; npcs[npc.id] = Object.assign(npc, { maxHealth: npc.health }); } },
    atHome: (cells) => cells.map(c => Creature.forSaving(c)), shiftOf: () => null, work() {}, rise() {}, credit() {}, tell: (...what) => told.push(what), count: (...what) => counted.push(what)
  });
  wild.survey(new Map());
  const kill = (npc, by) => { npc.health = 0; npc.struckBy = by; delete npcs[npc.id]; wild.died(npc); };
  return { wild, npcs, told, counted, players, places, kill, cells: (field) => Object.values(npcs).filter(c => c.wildOf === field.id) };
}

test('it is in the sea while somebody is near, and remembers for a while who was killed', () => {
  const { wild, places, cells, kill } = sea(), field = ofLevel(4), all = createWild.layoutOf(field).length, now = Date.now();
  places.push({ x: field.x + 2900, y: field.y });
  wild.step(now);
  assert.equal(cells(field).length, 0, 'too far away');
  places[0].x = field.x + 1800;
  wild.step(now);
  assert.equal(cells(field).length, all);
  assert.ok(cells(field).every(c => c.isWild && c.level === 4 && c.ownerName === field.name));
  kill(cells(field).find(c => c.type === 'tadpole'));
  places.length = 0;
  wild.step(now + 15000);
  assert.equal(cells(field).length, all - 1, 'somebody may come back at once');
  wild.step(now + 25000);
  assert.equal(cells(field).length, 0);
  places.push({ x: field.x, y: field.y });
  wild.step(now + 5 * MINUTE);
  assert.equal(cells(field).length, all - 1, 'as they left it');
  places.length = 0;
  wild.step(now + 6 * MINUTE);
  places.push({ x: field.x, y: field.y });
  wild.step(now + 20 * MINUTE);
  assert.equal(cells(field).length, all, 'healed');
});

test('with its last Protector its workers come over, its fighters go wild, and the field is free', () => {
  const { wild, npcs, told, counted, players, places, cells, kill } = sea(), field = ofLevel(5), now = Date.now();
  players.s1 = { id: 's1', name: 'Ann', creatures: [] };
  places.push({ x: field.x, y: field.y });
  wild.step(now);
  const protectors = cells(field).filter(c => c.hasProtector), workers = cells(field).filter(c => ['drill', 'smelter', 'storage'].includes(c.job)).length;
  assert.ok(protectors.length > 1 && workers > 2);
  for (const p of protectors.slice(1)) kill(p, 's1');
  assert.ok(wild.lives(field) && !told.some(([, event]) => event === 'wildFell'), 'one Protector is left');
  kill(protectors[0], 's1');
  const [, , news] = told.find(([name, event]) => name === 'Ann' && event === 'wildFell');
  assert.equal(news.id, field.id);
  assert.ok(news.creatures.length >= workers && news.creatures.every(c => c.type === 'cell' && c.job && !c.body));
  assert.equal(Creature.cleanAll(news.creatures).length, news.creatures.length);
  assert.ok(news.creatures.find(c => c.job === 'storage').items.iron > 0, 'with all that is in the store');
  assert.deepEqual(counted, [['Ann', 'fields']]);
  const left = Object.values(npcs);
  assert.ok(left.length && left.every(c => !c.isWild && !c.isIdlePlayer && !c.ownerName && !c.job));
  const { by, left: time } = wild.all()[field.id];
  assert.ok(by === null && time > 55 * MINUTE);
  wild.step(now + 1000);
  assert.equal(cells(field).length, 0, 'no other brood yet');
});

test('whoever settles there holds it, and an hour after the last one another brood comes', () => {
  const { wild, places, cells, kill } = sea(), field = ofLevel(3), now = Date.now(), home = { type: 'cell', hasProtector: true, circle: 200, x: field.x + 90, y: field.y };
  const at = { x: field.x, y: field.y };
  places.push(at);
  wild.step(now - 60000);
  places.length = 0;
  wild.step(now - 30000);
  wild.survey(new Map([['Ann', { cells: [home] }]]), now - 29000);
  assert.ok(!wild.all()[field.id], 'nobody gets it by lying down beside them while they aren\'t in the sea');
  places.push(at);
  wild.step(now - 28000);
  for (const p of cells(field).filter(c => c.hasProtector)) kill(p, null);
  places.length = 0;
  wild.survey(new Map([['Ann', { cells: [{ ...home, circle: 0 }] }]]), now - 1000);
  assert.equal(wild.all()[field.id].by, null, 'not without a bubble');
  wild.survey(new Map([['Ann', { cells: [home] }]]), now);
  assert.equal(wild.all()[field.id].by, 'Ann');
  wild.survey(new Map([['Bob', { cells: [{ ...home, x: field.x - 200 }] }], ['Ann', { cells: [home] }]]), now + 3000);
  assert.equal(wild.all()[field.id].by, 'Ann', 'who was there first');
  wild.rename('Ann', 'Anna');
  assert.equal(wild.all()[field.id].by, 'Anna');
  wild.survey(new Map([['Bob', { cells: [home] }], ['Anna', { cells: [] }]]), now + 6000);
  assert.equal(wild.all()[field.id].by, 'Bob', 'once she has lost her Protector');
  wild.survey(new Map(), now + 2 * 60 * MINUTE);
  places.push({ x: field.x, y: field.y });
  wild.step(now + 2.9 * 60 * MINUTE);
  assert.equal(cells(field).length, 0);
  wild.save();
  assert.equal(sea().wild.lives(field, now + 2.9 * 60 * MINUTE), false, 'also after the server was started again');
  wild.survey(new Map(), now + 3.1 * 60 * MINUTE);
  wild.step(now + 3.1 * 60 * MINUTE);
  assert.ok(cells(field).length > 5 && !wild.all()[field.id]);
});

test('nobody settles on top of somebody\'s base, however long the server was off', () => {
  const field = ofLevel(6), day = 24 * 60 * MINUTE, now = Date.now(), home = { type: 'cell', hasProtector: true, circle: 200, x: field.x, y: field.y + 60 }, first = sea();
  first.wild.survey(new Map([['Ann', { cells: [home] }]]), now - day);
  first.wild.save();
  const put = [], wild = createWild({ io: { emit() {} }, npcs: () => ({}), players: () => ({}), places: () => [home], sleepersOf: () => [], putInSea: (name) => put.push(name), atHome: () => [], shiftOf: () => null, work() {}, rise() {}, credit() {}, tell() {}, count() {} });
  wild.step(now);
  assert.deepEqual(put, [], 'not before it is known who is where');
  wild.survey(new Map([['Ann', { cells: [home] }]]), now + 1000);
  wild.step(now + 1500);
  assert.deepEqual(put, []);
  assert.equal(wild.all()[field.id].by, 'Ann');
});

describe('in the real sea', () => {
  let server;
  before(async () => { server = await startServer(); });
  after(() => server.stop());
  test('one comes, strikes, and takes it', { timeout: 60000 }, async () => {
    const field = closest(1), window = await server.browser().play(), id = window.me.creatures[0].id, fighter = { type: 'cell', radius: 30, hasSword: true, cellStrengthLevel: 4, health: 300 }, isTheirs = (c) => c.isWild && c.wildOf === field.id;
    window.put(field.x - 700, field.y);
    const home = await until(() => window.sees(c => isTheirs(c) && c.hasProtector && c.circle > 0), 'its Protector', 9000);
    assert.equal(home.level, 1);
    assert.ok(window.sees(c => isTheirs(c) && c.job === 'drill'));
    window.put(home.x - home.circle - 90, home.y);
    await sleep(1500);
    assert.ok(!window.sees(c => isTheirs(c) && c.provoked), 'a tadpole is nothing to them');
    window.put(home.x - home.circle - 90, home.y, fighter);
    await until(() => window.sees(c => isTheirs(c) && c.provoked), 'them to go for a cell');
    window.put(home.x - 75, home.y, fighter);
    window.say('attackNPC', { npcId: home.id, damage: 1, attackerId: id });
    await until(() => window.sees(c => isTheirs(c) && c.provoked && c.hasSword), 'those who defend it');
    const blows = setInterval(() => window.say('attackNPC', { npcId: home.id, damage: 90, attackerId: id }), 260);
    const { creatures, xp } = await window.next('wildFell', () => true, 30000);
    clearInterval(blows);
    assert.ok(xp >= 60 && creatures.some(c => c.job === 'drill'));
    assert.deepEqual(await window.next('wildNews'), { id: field.id, by: window.me.you.name });
    const news = await window.next('oreFields', (m) => m[field.id]);
    assert.equal(news[field.id].by, null);
    assert.ok((await window.next('badges', (b) => b.n.fields === 1)).earned.fields);
    await until(() => !window.sees(isTheirs), 'the others to go wild');
    await window.close();
  });
});

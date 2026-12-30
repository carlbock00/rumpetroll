// Safe to sleep: beginners, a Protector's circle, its guards, sleepers that fight back, and what their owner hears of it
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, sleep, until } = require('./helpers');
const Base = require('../public/base');
const Structures = require('../public/structures');
const Biomes = require('../public/biomes');
const Terrain = require('../public/terrain');

describe('the circle', () => {
  const HOUR = 3600, protector = (more) => ({ id: 'p', type: 'cell', hasProtector: true, health: 120, x: 0, y: 0, atp: 10, ebb: 0, ...more });
  // Hours until it has gone out, looking every ten seconds
  function lasts(p, guards = 0) { let t = 0; while (!Base.live(p, guards, 10) && t < 100 * HOUR) t += 10; return t / HOUR; }

  test('lasts a night on 10 ATP, then fades in half an hour, and is back as soon as there is some', () => {
    const p = protector();
    for (let i = 0; i < 9.9 * HOUR; i += 10) Base.live(p, 0, 10);
    assert.equal(Base.reachOf(p), 150);
    for (let i = 0; i < 0.35 * HOUR; i += 10) Base.live(p, 0, 10);
    assert.ok(Base.reachOf(p) > 0 && Base.reachOf(p) < 150, `fading: ${Base.reachOf(p)}`);
    assert.ok(Math.abs(lasts(protector()) - 10.5) < 0.05);
    for (let i = 0; i < 0.5 * HOUR; i += 10) Base.live(p, 0, 10);
    assert.deepEqual([Base.reachOf(p), p.atp], [0, 0]);
    p.atp = 1;
    for (let i = 0; i < 6; i++) Base.live(p, 0, 1);
    assert.equal(Base.reachOf(p), 150);
  });
  test('gets wider with every level, and takes more ATP, as each guard does', () => {
    const at = (level) => protector({ cellHealthLevel: level });
    assert.deepEqual([0, 1, 2, 3].map(level => Base.reachOf(at(level))), [150, 200, 250, 300]);
    assert.ok(Math.abs(lasts(at(1)) - 3) < 0.05 && Math.abs(lasts(protector(), 4) - (10 / 9 + 0.5)) < 0.05);
  });
  test('softens blows for all in it. Its Protector has its armour only as long as it is open', () => {
    const p = protector({ circle: 150 }), other = protector({ id: 'q', x: 60, circle: 0 }), near = { id: 'a', type: 'cell', x: 0, y: 149 }, far = { id: 'b', type: 'cell', x: 0, y: 151 }, all = [p, other, near, far];
    assert.deepEqual(all.map(c => Base.softness(c, all)), [Structures.ARMOUR, 0.1, 0.1, 1]);
    assert.deepEqual([...Base.leftAlone([p, other, near, far])].sort(), ['a', 'p', 'q']); // Wild creatures go for none of those
    assert.deepEqual([...Base.leftAlone([p, other, { ...near, bare: true }, far])], ['p', 'q']); // It has just attacked somebody
    p.circle = 0;
    assert.equal(Base.leftAlone([p, other, near, far]), null);
    assert.deepEqual(all.map(c => Base.softness(c, all)), [1, 1, 1, 1]);
  });
  test('says how long it will last with what there is, and what is made', () => {
    const p = protector({ cellHealthLevel: 3, atp: 60, lines: ['1'] }), power = { id: 'w', type: 'cell', job: 'power', lines: ['1', '2'] }, farmer = { id: 'f', type: 'bacteria', isFarming: true, lines: ['2'] };
    assert.equal(Base.hoursOf(p, [p]), 2);
    assert.equal(Base.hoursOf(p, [p, power, farmer], () => 108), Infinity);
    assert.ok(Math.abs(Base.hoursOf(p, [p, power, farmer], () => 20) - 3) < 0.01); // It makes 10 of the 30
    assert.equal(Base.hoursOf(p, [p, power, { ...farmer, lines: [] }], () => 108), 2);
  });
});

let lane = 0;
// Another place for each, far from all others: clear water without rock around
function nextLane() {
  const y = 200000 + 5000 * ++lane, places = Array.from({ length: 12 * 9 }, (_, i) => [(i % 12) * 60 - 230, y + Math.floor(i / 12) * 60 - 240]);
  return places.every(([x, y]) => Terrain.distanceAt(x, y) > 60 && Biomes.valueAt('sight', x, y) === 1) ? y : nextLane();
}
async function colony(server, creatures, y) {
  const browser = server.browser();
  await browser.ask('session');
  const window = await browser.play(), first = window.me.creatures[0].id;
  const c = creatures.map((creature, i) => ({ id: i ? `c${i}` : first, y, ...creature }));
  window.say('report', { ids: c.map(o => o.id), c });
  await sleep(100);
  await window.close();
  return { browser, name: window.me.you.name };
}
const sleeper = (window, name) => until(() => window.sees(c => c.isIdlePlayer && c.ownerName === name), 'a sleeper');
const strike = (window, target, x, y, damage = 30) => window.say('attackNPC', { npcId: target.id, damage, attackerId: window.me.creatures[0].id, attackerX: x, attackerY: y });

describe('in the sea', () => {
  let server;
  before(async () => { server = await startServer(); });
  after(() => server.stop());

  test('in the circle a blow does a tenth of what it does outside, and the owner hears who came', async () => {
    const y = nextLane(), { browser, name } = await colony(server, [{ type: 'cell', x: 0, hasProtector: true, atp: 6 }, { type: 'tadpole', x: 60 }, { type: 'tadpole', x: 260 }], y);
    const raider = await server.browser().play();
    raider.put(130, y);
    await until(() => raider.sees(c => c.ownerName === name && c.circle === 150), 'the circle');
    const [inside, outside] = [...raider.inSight.values()].filter(c => c.ownerName === name && c.type === 'tadpole').sort((a, b) => a.x - b.x);
    strike(raider, inside, 130, y);
    const one = await raider.next('npcDamaged', d => d.npcId === inside.id);
    assert.deepEqual([one.isCovered, Math.round(one.damage * 10), Math.round((70 - one.health) * 10)], [true, 30, 30]);
    strike(raider, outside, 200, y);
    const other = await raider.next('npcDamaged', d => d.npcId === outside.id);
    assert.deepEqual([other.isCovered, Math.round(other.damage)], [false, 30]);
    const window = await browser.play(), report = await window.next('raidReport');
    assert.equal(window.me.creatures.length, 3);
    assert.ok(Math.abs(window.me.creatures[0].atp - 6) < 0.1);
    assert.deepEqual(report.story.map(c => [c.who, c.held, c.broke, c.times]), [[raider.me.you.name, true, undefined, 1]]);
    assert.deepEqual([report.lost, report.left, Math.round(report.hours)], [0, 3, 6]);
    await window.close();
    await raider.close();
  });

  test('whoever attacked somebody right before leaving is not protected either', async () => {
    const y = nextLane(), { name } = await colony(server, [{ type: 'cell', x: 0, hasProtector: true, atp: 6 }, { type: 'cell', x: 80, bare: true }], y);
    const raider = await server.browser().play();
    raider.put(150, y);
    const victim = await until(() => raider.sees(c => c.ownerName === name && c.bare), 'the one without a bubble');
    await until(() => raider.sees(c => c.ownerName === name && c.circle === 150), 'the circle');
    strike(raider, victim, 150, y);
    const blow = await raider.next('npcDamaged', d => d.npcId === victim.id);
    assert.deepEqual([blow.isCovered, Math.round(blow.damage)], [false, 30]);
    await raider.close();
  });

  test('nobody can lure a Protector away, nor a creature it is part of', async () => {
    const y = nextLane(), body = (col) => ({ body: { id: 'B', col, row: 0, turn: 0 } });
    const { name } = await colony(server, [{ type: 'cell', x: 0, hasProtector: true, atp: 6, ...body(0) }, { type: 'cell', x: 49, hasSword: true, ...body(1) }], y);
    const raider = await server.browser().play();
    raider.put(-70, y);
    const home = await until(() => raider.sees(c => c.ownerName === name && c.circle === 150), 'the circle');
    for (let i = 0; i < 8; i++) { // Always a bit further off
      raider.put(-75 - i * 15, y);
      strike(raider, home, -75 - i * 15, y, 5);
      await sleep(400);
    }
    assert.ok(raider.heard.some(h => h.event === 'strike'), 'it strikes back');
    assert.ok(Math.hypot(home.x, home.y - y) < 1, `${home.x}, ${home.y - y}`);
    await raider.close();
  });

  test('without one, all who are near fight back', async () => {
    const y = nextLane(), { name } = await colony(server, [{ type: 'tadpole', x: 0 }, { type: 'tadpole', x: 200 }, { type: 'tadpole', x: -200 }], y);
    const raider = await server.browser().play(), me = raider.me.creatures[0].id;
    raider.put(60, y);
    const victim = await until(() => raider.sees(c => c.ownerName === name && Math.abs(c.x) < 20), 'the one in the middle');
    assert.equal(raider.heard.filter(h => h.event === 'strike').length, 0);
    strike(raider, victim, 60, y, 5);
    await until(() => new Set(raider.heard.filter(h => h.event === 'strike' && h.message.to === me).map(h => h.message.id)).size >= 3, 'all three to strike', 15000);
    await raider.close();
  });

  test('they strike back from within the circle as well', async () => {
    const y = nextLane(), { name } = await colony(server, [{ type: 'cell', x: 0, hasProtector: true, atp: 5 }, { type: 'cell', x: 70, hasSword: true }], y);
    const raider = await server.browser().play(), me = raider.me.creatures[0].id;
    raider.put(150, y);
    const victim = await until(() => raider.sees(c => c.ownerName === name && c.hasSword), 'the Stinger');
    await sleep(1100);
    strike(raider, victim, 150, y, 14);
    const blow = await raider.next('strike', (s) => s.to === me, 9000);
    assert.ok(blow.damage > 0);
    await raider.close();
  });

  test('a toxin gland shoots at the player who attacks, and at nobody else', async () => {
    const y = nextLane(), { name } = await colony(server, [{ type: 'cell', job: 'gland', atp: 6, x: 0 }, { type: 'tadpole', x: 120, health: 60 }], y);
    const raider = await server.browser().play(), passer = await server.browser().play();
    passer.put(-150, y);
    raider.put(190, y);
    const victim = await until(() => raider.sees(c => c.ownerName === name && c.type === 'tadpole'), 'the tadpole');
    await sleep(500);
    assert.equal(raider.heard.filter(h => h.event === 'playerAttacked').length, 0);
    strike(raider, victim, 190, y, 5);
    const hit = await raider.next('playerAttacked');
    assert.deepEqual([hit.creatureId, hit.damage], [raider.me.creatures[0].id, 15]);
    assert.equal(passer.heard.filter(h => h.event === 'playerAttacked').length, 0);
    await passer.close();
    await raider.close();
  });

  test('a destroyed colony is reported too', async () => {
    const y = nextLane(), { browser, name } = await colony(server, [{ type: 'tadpole', x: 0, health: 20, food: 3 }], y);
    const raider = await server.browser().play();
    raider.put(60, y);
    const victim = await sleeper(raider, name), at = victim.x + 50; // It may have drifted
    raider.put(at, victim.y);
    for (let i = 0; i < 3; i++) strike(raider, victim, at, victim.y);
    await raider.next('idlePlayerDied', d => d.id === victim.id);
    let window = await browser.play();
    const report = window.me.died, { story: [chapter], fallen } = report;
    assert.deepEqual([report.isDestroyed, report.hours, report.lost, report.had.level], [true, 0, 1, 1]);
    assert.deepEqual([chapter.who, chapter.fallen, fallen], [raider.me.you.name, ['tadpole'], [{ radius: 9, type: 'tadpole' }]]);
    assert.ok(report.since <= chapter.at && chapter.until <= report.at);
    await window.close();
    window = await browser.play(); // It can be read again, until its owner goes on
    assert.deepEqual(window.me.died, report);
    window.say('startAgain');
    const next = await window.next('init');
    assert.deepEqual([next.died, next.isNew, next.creatures.length], [false, true, 1]);
    window.put(50, y, { food: 2 });
    await sleep(100);
    await window.close();
    window = await browser.play();
    assert.deepEqual([window.me.died, window.me.creatures[0].food], [false, 2]);
    await window.close();
    await raider.close();
  });
});

describe('beginners', () => {
  let server;
  before(async () => { server = await startServer({ env: { BEGINNER_MINUTES: '60' } }); });
  after(() => server.stop());

  test('nobody can attack them for an hour, asleep or awake', async () => {
    const y = nextLane(), { browser, name } = await colony(server, [{ type: 'tadpole', x: 0, food: 3 }], y);
    const raider = await server.browser().play();
    raider.put(60, y);
    const victim = await sleeper(raider, name), at = victim.x + 50; // It may have drifted
    raider.put(at, victim.y);
    for (let i = 0; i < 3; i++) strike(raider, victim, at, victim.y);
    assert.match((await raider.next('colonyNews')).text, /safe for (59|60) more min/);
    assert.equal(raider.sees(c => c.id === victim.id).health, victim.health);

    const window = await browser.play();
    assert.ok(window.me.safeFor > 3500000 && window.me.safeFor <= 3600000);
    const mine = window.me.creatures[0].id;
    const awake = await until(() => raider.sees(c => c.kind === 2 && c.id === mine), 'it awake');
    raider.say('attackPlayer', { targetId: window.me.id, creatureId: awake.id, damage: 20, attackerId: raider.me.creatures[0].id, x: 60, y });
    await sleep(400);
    assert.equal(window.heard.filter(h => h.event === 'playerAttacked').length, 0);
    await window.close();
    await raider.close();
  });

  test('whoever dies and starts again has the whole hour before them', async () => {
    const { browser } = await colony(server, [{ type: 'tadpole', x: 0, food: 3 }], nextLane()), HOUR = 3600000;
    await sleep(1500);
    let window = await browser.play();
    const die = () => { for (const { id } of window.me.creatures) window.say('creatureDied', { creatureId: id }); window.say('playerDied'); };
    assert.ok(window.me.safeFor < HOUR - 1400, `it has run on: ${window.me.safeFor}`);
    die();
    await sleep(200);
    window.heard = [];
    window.say('startAgain');
    window.me = await window.next('init');
    assert.ok(window.me.isNew && window.me.safeFor > HOUR - 200, `starting again: ${window.me.safeFor}`);
    await sleep(1200);
    die();
    await sleep(200);
    await window.close();
    window = await browser.play(); // The page was loaded again instead
    assert.ok(window.me.isNew && window.me.safeFor > HOUR - 200, `with a new page: ${window.me.safeFor}`);
    await window.close();
  });

  test('the time runs on while the server is off and the owner away', async () => {
    const y = nextLane(), { browser } = await colony(server, [{ type: 'tadpole', x: 0, food: 3 }], y);
    await server.restart();
    await sleep(1500);
    const window = await browser.play();
    assert.ok(window.me.safeFor > 0 && window.me.safeFor < 3598500, `${window.me.safeFor}`);
    await window.close();
  });
});

describe('new here, and attacking', () => {
  let server;
  before(async () => { server = await startServer({ env: { BEGINNER_MINUTES: '0.2' } }); }); // 12 seconds
  after(() => server.stop());

  test('whoever strikes at another player can be attacked back by that one, and by nobody else', async () => {
    const y = nextLane(), { browser, name } = await colony(server, [{ type: 'cell', x: 0, food: 3 }], y), old = await server.browser().play();
    old.put(400, y);
    await sleep(12200);
    const newcomer = server.browser();
    await newcomer.ask('session');
    let fresh = await newcomer.play();
    const mine = fresh.me.creatures[0].id;
    fresh.put(60, y, { food: 3 }); // Whoever has got nothing yet begins anew every time
    old.put(130, y);
    const attackFresh = (who, x) => who.say('attackPlayer', { targetId: fresh.me.id, creatureId: mine, damage: 5, attackerId: who.me.creatures[0].id, x, y });
    const wasHit = () => fresh.heard.filter(h => h.event === 'playerAttacked').length;
    await until(() => old.sees(c => c.id === mine), 'the newcomer');
    attackFresh(old, 130);
    assert.match((await old.next('colonyNews')).text, /is new here/);

    strike(fresh, await sleeper(fresh, name), 60, y, 5);
    assert.deepEqual(await fresh.next('foes'), { foes: [name], whom: name });
    for (let i = 0; i < 3; i++) { attackFresh(old, 130); await sleep(100); } // Not the one who only looked on
    assert.equal(wasHit(), 0);
    const victim = await browser.play();
    victim.put(0, y);
    await until(() => victim.sees(c => c.id === mine), 'whoever that was');
    attackFresh(victim, 0);
    assert.equal((await fresh.next('playerAttacked')).creatureId, mine);

    await fresh.close(); // It is the same with a new page
    fresh = await newcomer.play();
    assert.deepEqual([fresh.me.foes, fresh.me.safeFor > 0], [[name], true]);
    await Promise.all([fresh, old, victim].map(w => w.close()));
  });

  test('that is over with the hour, or with the colony, and knows whom by a new name', () => {
    const told = [], state = {}, night = require('../night')({ state, beginnerTime: 3600000, npcs: () => ({}), sleepersOf: () => [], tell: (...what) => told.push(what) });
    night.colonyBegan('new');
    night.provoke('new', 'Guest 1');
    night.provoke('new', 'Guest 1');
    night.provoke('old', 'Guest 1');
    assert.deepEqual(told, [['new', 'foes', { foes: ['Guest 1'], whom: 'Guest 1' }]]);
    night.rename('Guest 1', 'Ann');
    night.rename('new', 'Bob');
    assert.deepEqual([night.safeFrom('Bob', 'Ann'), night.safeFrom('Bob', 'Guest 1') > 0, night.safeFrom('Bob', 'constructor') > 0, night.safeFrom('constructor', 'Ann')], [0, true, true, 0]);
    night.colonyBegan('Bob');
    assert.ok(night.safeFrom('Bob', 'Ann') > 0);
    night.provoke('Bob', 'Ann');
    state.born.Bob -= 3600001;
    assert.deepEqual([night.foesOf('Bob'), night.safeFor('Bob')], [[], 0]);
  });
});

describe('with everything allowed', () => {
  let server;
  before(async () => { server = await startServer({ env: { CHEATS: 'on' } }); });
  after(() => server.stop());

  test('whoever slept in the circle spills a tenth of what it held, others all of it', async () => {
    const y = nextLane(), full = { type: 'cell', job: 'storage', food: 100 }, { name } = await colony(server, [{ type: 'cell', x: 0, hasProtector: true, atp: 5 }, { ...full, x: 70 }, { ...full, x: 400 }], y);
    const raider = await server.browser().play();
    raider.put(200, y);
    await until(() => raider.sees(c => c.ownerName === name && c.circle), 'the circle');
    await sleep(1100);
    const spilt = [];
    for (const x of [70, 400]) {
      const victim = raider.sees(c => c.ownerName === name && Math.abs(c.x - x) < 40);
      raider.put(x + 90, y);
      await sleep(100);
      raider.heard = [];
      strike(raider, victim, x + 90, y, 1e5);
      const item = await raider.next('itemSpawned', i => i.kind === 'plankton');
      spilt.push(item.n);
    }
    assert.ok(spilt[0] <= 11 && spilt[1] >= 99, `${spilt}`);
    await raider.close();
  });

  test('a guard swims round its Protector, and goes for what is angry', async () => {
    const y = nextLane(), browser = server.browser();
    await browser.ask('session');
    const owner = await browser.play(), first = owner.me.creatures[0].id, c = [{ id: first, type: 'cell', x: 0, y, hasProtector: true, atp: 10 }, { id: 'g', type: 'tadpole', x: 100, y, guards: first, perks: ['guard'] }];
    owner.say('report', { ids: c.map(o => o.id), c });
    await sleep(100);
    await owner.close();
    const name = owner.me.you.name, other = await server.browser().play(), stay = setInterval(() => other.put(0, y + 260), 200);
    const guard = () => other.sees(o => o.ownerName === name && o.guards === first);
    const way = [], from = await until(guard, 'the guard'), angle = () => { const g = guard(); return g && Math.atan2(g.easedY - y, g.easedX); };
    const turned = () => way.slice(-11).reduce((sum, a, i) => sum + (i ? Math.atan2(Math.sin(a - way.slice(-11)[i - 1]), Math.cos(a - way.slice(-11)[i - 1])) : 0), 0);
    await until(async () => { await sleep(500); way.push(angle()); return way.length > 10 && turned() > 0.5; }, 'the guard to go round', 25000); // First it has to get to where its round is by now
    other.say('spawnEvent', 'swarm');
    const blow = await other.next('strike', s => s.id === from.id, 25000);
    assert.ok(blow.to);
    clearInterval(stay);
    await other.close();
  });

  test('a gatherer swims out while somebody watches from afar, and is off home when they come close', async () => {
    const y = nextLane(), browser = server.browser();
    await browser.ask('session');
    const owner = await browser.play(), first = owner.me.creatures[0].id, c = [{ id: first, type: 'cell', x: 0, y, hasProtector: true, atp: 10 }, { id: 'v', type: 'cell', x: 70, y, job: 'storage' }, { id: 'h', type: 'tadpole', x: -500, y, gathers: first, perks: ['gather'] }];
    owner.say('report', { ids: c.map(o => o.id), c });
    await sleep(100);
    await owner.close();
    const name = owner.me.you.name, other = await server.browser().play(), at = { x: 1000, y: y + 300 }, stay = setInterval(() => other.put(at.x, at.y), 150);
    const far = () => { const g = other.sees(o => o.ownerName === name && o.gathers === first); return g ? Math.hypot(g.easedX, g.easedY - y) : 0; };
    await until(() => far() > 220, 'it to swim out for plankton', 25000);
    const g = other.sees(o => o.ownerName === name && o.gathers === first);
    Object.assign(at, { x: g.easedX + 150, y: g.easedY }); // Now right behind it
    await until(() => far() > 0 && far() < 150, 'it to get home', 12000);
    clearInterval(stay);
    await other.close();
  });

  test('a Protector from before there were circles starts out full', async () => {
    const y = nextLane(), { browser } = await colony(server, [{ type: 'cell', x: 0, hasProtector: true, cellHealthLevel: 1, food: 20 }, { type: 'tadpole', x: 60 }], y), Database = require('better-sqlite3');
    await server.restart({}, (dir) => { const db = new Database(`${dir}/rumpetroll.db`); db.prepare("DELETE FROM saves WHERE kind = 'meta' AND name = 'bases'").run(); db.close(); });
    const window = await browser.play(), [p, tadpole] = window.me.creatures;
    assert.ok(p.atp > 29 && p.atp <= 30, `${p.atp}`);
    assert.equal(tadpole.atp || 0, 0);
    await window.close();
  });
});

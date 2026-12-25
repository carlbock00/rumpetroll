// Safe to sleep: beginners, shields, sleepers that fight back, and what their owner hears of it
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, sleep, until } = require('./helpers');
const { newShield, stepShield, hitShield, strengthOf } = require('../night');
const Terrain = require('../public/terrain');

const HOUR = 3600, DELAY = 60000;
const protector = (more) => ({ id: 'p', type: 'cell', hasProtector: true, health: 120, food: 50, ...more });
// Lets time pass, a second at a time
function pass(s, cells, from, seconds) {
  for (let i = 1; i <= seconds; i++) stepShield(s, cells, from + i * 1000, 1, DELAY);
  return from + seconds * 1000;
}

describe('the shield', () => {
  test('closes after a minute, lasts a night on 50 plankton, then fades in half an hour', () => {
    const cells = [protector()], s = newShield(cells, 0);
    let now = pass(s, cells, 0, 59);
    assert.equal(s.isUp, false);
    now = pass(s, cells, now, 1);
    assert.equal(s.isUp, true);
    now = pass(s, cells, now, 9.9 * HOUR);
    assert.equal(s.hp, strengthOf(cells));
    now = pass(s, cells, now, 0.35 * HOUR);
    assert.ok(s.isUp && s.hp < strengthOf(cells), 'fading');
    pass(s, cells, now, 0.5 * HOUR);
    assert.equal(s.isUp, false);
    assert.ok(cells[0].health > 0 && cells[0].food < 0.01);
  });
  test('more Protectors make it stronger, and it lasts as long', () => {
    const one = [protector()], three = [protector({ food: 50 }), protector({ food: 0 }), protector({ food: 0 })];
    assert.equal(strengthOf(three), 3 * strengthOf(one));
    for (const cells of [one, three]) {
      const s = newShield(cells, 0);
      pass(s, cells, 0, 5 * HOUR);
      assert.ok(Math.abs(cells[0].food - 25) < 0.2, `${cells[0].food}`);
    }
  });
  test('does not live on what is farmed meanwhile', () => {
    const cells = [protector({ food: 5 }), { id: 'b', type: 'bacteria', health: 60, food: 0 }], s = newShield(cells, 0);
    let now = 0;
    for (let i = 0; i < 20; i++) { cells[1].food = 30; now = pass(s, cells, now, 360); }
    assert.equal(s.isUp, false);
  });
  test('breaks, stays open while they are at it, and closes again weaker', () => {
    const cells = [protector()], s = newShield(cells, 0);
    let now = pass(s, cells, 0, 61);
    assert.equal(hitShield(s, strengthOf(cells) - 1, now), 0);
    assert.equal(s.isUp, true);
    assert.equal(hitShield(s, 50, now), 0);
    assert.equal(s.isUp, false);
    assert.equal(hitShield(s, 50, now), 50);
    now = pass(s, cells, now, 30);
    cells[0].lastHit = now;
    now = pass(s, cells, now, 59);
    assert.equal(s.isUp, false);
    pass(s, cells, now, 1);
    assert.ok(s.isUp && s.hp < strengthOf(cells) * 0.3);
  });
  test('needs a Protector', () => {
    const cells = [protector({ hasProtector: false })], s = newShield(cells, 0);
    pass(s, cells, 0, 200);
    assert.equal(s.isUp, false);
  });
});

let lane = 0;
// Another place for each, far from all others, without rock in between
function nextLane() {
  const y = 200000 + 5000 * ++lane;
  return Array.from({ length: 24 }, (_, i) => i * 30 - 230).every(x => Terrain.distanceAt(x, y) > 60) ? y : nextLane();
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
  before(async () => { server = await startServer({ env: { SHIELD_SECONDS: '1' } }); });
  after(() => server.stop());

  test('raiders get at nobody through a shield, and its owner hears who tried', async () => {
    const y = nextLane(), { browser, name } = await colony(server, [{ type: 'cell', x: 0, hasProtector: true, food: 40 }, { type: 'tadpole', x: 60 }], y);
    const raider = await server.browser().play();
    raider.put(130, y);
    await until(() => raider.sees(c => c.ownerName === name && c.shield === 1), 'the shield');
    const victim = raider.sees(c => c.ownerName === name && c.type === 'tadpole');
    for (let i = 0; i < 5; i++) strike(raider, victim, 130, y);
    await raider.next('shieldHit');
    await sleep(300);
    assert.equal(raider.sees(c => c.id === victim.id).health, victim.health);
    const window = await browser.play(), report = await window.next('raidReport');
    assert.equal(window.me.creatures.length, 2);
    assert.deepEqual(report.story.map(c => [c.who, c.held, c.broke, c.times]), [[raider.me.you.name, true, undefined, 1]]);
    assert.deepEqual([report.lost, report.left], [0, 2]);
    assert.ok(report.hours === 6 && Date.now() - report.since < 60000, `${report.hours}`); // A cell holds 30 plankton
    await window.close();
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

  test('they strike back at a player from behind their shield as well, and see it wear off', async () => {
    const y = nextLane(), { name } = await colony(server, [{ type: 'cell', x: 0, hasProtector: true, food: 30 }, { type: 'cell', x: 70, hasSword: true }], y);
    const raider = await server.browser().play(), me = raider.me.creatures[0].id;
    raider.put(150, y);
    const victim = await until(() => raider.sees(c => c.ownerName === name && c.hasSword && c.shield === 1), 'the shield');
    strike(raider, victim, 150, y, 14);
    assert.ok((await raider.next('shieldHit')).left < 100);
    const blow = await raider.next('strike', (s) => s.to === me, 9000);
    assert.ok(blow.damage > 0);
    assert.equal(raider.sees(c => c.id === victim.id).health, victim.health);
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
  before(async () => { server = await startServer({ env: { BEGINNER_MINUTES: '0.1' } }); }); // 6 seconds
  after(() => server.stop());

  test('whoever strikes at another player can be attacked from then on', async () => {
    const y = nextLane(), { name } = await colony(server, [{ type: 'cell', x: 0, food: 3 }], y), old = await server.browser().play();
    old.put(400, y);
    await sleep(6200);
    const fresh = await server.browser().play(), mine = fresh.me.creatures[0].id;
    fresh.put(60, y);
    old.put(130, y);
    const attackFresh = () => old.say('attackPlayer', { targetId: fresh.me.id, creatureId: mine, damage: 5, attackerId: old.me.creatures[0].id, x: 130, y });
    await until(() => old.sees(c => c.id === mine), 'the newcomer');
    attackFresh();
    assert.match((await old.next('colonyNews')).text, /is new here/);
    assert.equal(fresh.heard.filter(h => h.event === 'playerAttacked').length, 0);

    strike(fresh, await sleeper(fresh, name), 60, y, 5);
    assert.equal((await fresh.next('safetyOver')).whom, name);
    attackFresh();
    assert.equal((await fresh.next('playerAttacked')).creatureId, mine);
    await fresh.close();
    await old.close();
  });
});

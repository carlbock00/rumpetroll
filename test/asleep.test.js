const test = require('node:test');
const assert = require('node:assert/strict');
const { SLOT } = require('../public/structures');
const { startServer, sleep, until } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server.stop());

const FAR = 40000;
let lane = 0;
// Two players side by side, away from all others
async function pair() {
  const y = FAR + 5000 * ++lane, a = await server.browser().play(), b = await server.browser().play();
  a.put(0, y);
  b.put(60, y);
  const isAt = (window, x) => (c) => c.id === window.me.creatures[0].id && c.x === x && Math.abs(c.y - y) < 1;
  await until(() => a.sees(isAt(b, 60)) && b.sees(isAt(a, 0)), 'them to see each other');
  return { a, b, y };
}
const closeAll = (...windows) => Promise.all(windows.map(w => w.close()));

test('a colony sleeps in the sea while its player is away, and wakes up as it was', async () => {
  const browser = server.browser(), y = -FAR;
  await browser.ask('session');
  const window = await browser.play(), name = window.me.you.name, first = window.me.creatures[0];
  window.say('report', { ids: [first.id, 'second'], c: [{ id: first.id, x: 0, y, food: 4 }, { id: 'second', type: 'cell', x: 90, y, job: 'wall', items: { silica: 2 } }] });
  await sleep(100);
  await window.close();

  const other = await server.browser().play();
  other.put(50, y + 300);
  await until(() => other.sees(c => c.isIdlePlayer && c.ownerName === name && c.type === 'cell'), 'the sleeping cell');
  const { me } = await browser.play();
  assert.deepEqual(me.creatures.map(c => [c.id, c.type, c.job || null, c.items?.silica || 0]), [[first.id, 'tadpole', null, 0], ['second', 'cell', 'wall', 2]]);
  await until(() => !other.sees(c => c.isIdlePlayer && c.ownerName === name), 'it to wake up');
  await other.close();
});

test('a sleeping colony can be raided, one creature after the other', async () => {
  const browser = server.browser(), y = FAR + 90000;
  await browser.ask('session');
  let window = await browser.play();
  const name = window.me.you.name, first = window.me.creatures[0];
  window.say('report', { ids: [first.id, 'second'], c: [{ id: first.id, x: 0, y, health: 40, food: 3 }, { id: 'second', type: 'tadpole', x: 400, y, health: 40, items: { silica: 1 } }] });
  await sleep(100);
  await window.close();

  const raider = await server.browser().play();
  const kill = async (x) => {
    raider.put(x + 60, y);
    const victim = await until(() => raider.sees(c => c.isIdlePlayer && c.ownerName === name && Math.abs(c.x - x) < 40), 'a sleeper');
    for (let i = 0; i < 3; i++) raider.say('attackNPC', { npcId: victim.id, damage: 30, attackerId: raider.me.creatures[0].id, attackerX: x + 60, attackerY: y });
    await raider.next('idlePlayerDied', d => d.id === victim.id);
  };
  await kill(400);
  assert.ok(await raider.next('itemSpawned', i => i.kind === 'silica'));
  window = await browser.play();
  assert.deepEqual(window.me.creatures.map(c => c.id), [first.id]); // The other one is left
  assert.equal(window.me.died, false);
  const report = await window.next('raidReport');
  assert.deepEqual([report.lost, report.left, report.story.map(c => c.who)], [1, 1, [raider.me.you.name]]);
  await window.close();

  await sleep(1500); // Until the raider can strike again
  await kill(0);
  window = await browser.play();
  assert.deepEqual(window.me.died.story.map(c => [c.who, c.fallen]), [[raider.me.you.name, ['tadpole']]]);
  const again = await browser.play();
  assert.equal(again.me.isSecondary, true);
  await again.close();
  window.say('startAgain');
  assert.equal((await window.next('init')).isNew, true); // A new life
  await window.close();
  await closeAll(window, raider);
});

test('a second window only watches, and goes on when the first one closes', async () => {
  const browser = server.browser();
  await browser.ask('session');
  const one = await browser.play();
  one.put(3000, FAR, { food: 6 });
  const two = await browser.play();
  assert.equal(two.me.isSecondary, true);
  two.put(9000, FAR); // Has no say
  await sleep(150);
  await one.close();
  await two.next('primaryChanged');
  const three = await browser.play({ was: two.me.id }); // What the page does then: it loads again
  assert.equal(three.me.creatures[0].x, 3000);
  await closeAll(two, three);
});

test('nothing is lost when the server starts again', async () => {
  const browser = server.browser();
  await browser.ask('session');
  const window = await browser.play();
  window.put(-3000, FAR, { food: 9, strengthLevel: 1 });
  await sleep(100);
  await server.restart();
  const { me } = await browser.play();
  assert.deepEqual([me.creatures[0].x, me.creatures[0].food, me.creatures[0].strengthLevel], [-3000, 9, 1]);
});

test('joined cells of a sleeping colony stay one body, whoever bumps into it or strikes it', async () => {
  const browser = server.browser(), y = -2 * FAR;
  await browser.ask('session');
  let window = await browser.play();
  const first = window.me.creatures[0].id, apart = SLOT, ids = [first, 'b', 'c'];
  window.say('report', { ids, c: ids.map((id, col) => ({ id, type: 'cell', x: col * apart, y, body: { id: 'B', col, row: 0, turn: 0 } })) });
  await sleep(100);
  await window.close();
  await sleep(1500); // Nobody is near
  const guest = await server.browser().play();
  guest.put(apart, y + 500);
  const cells = () => [...guest.inSight.values()].filter(c => c.isIdlePlayer && !c.isWild && Math.abs(c.y - y) < 200).sort((a, b) => a.x - b.x);
  await until(() => cells().length === 3, 'the cells');
  const isWhole = (what) => {
    const found = cells();
    assert.equal(found.length, 3, what);
    found.forEach((c, q) => assert.ok(Math.abs(c.x - found[0].x - q * apart) < 1 && Math.abs(c.y - found[0].y) < 1, `${what}: ${found.map(o => `${Math.round(o.x)},${Math.round(o.y)}`).join(' ')}`));
    return { ...found[0] };
  };
  isWhole('left alone');
  const at = { x: cells()[2].x + 20, y: cells()[2].y + 25 }; // Into the last one
  guest.put(at.x, at.y);
  await until(() => Math.hypot(cells()[2].x - at.x, cells()[2].y - at.y) > 36, 'the body to give way', 4000);
  isWhole('bumped into');
  guest.say('attackNPC', { npcId: cells()[2].id, damage: 10, x: cells()[2].x + 40, y: cells()[2].y });
  await sleep(400);
  isWhole('struck');
  await guest.close();
});

const TREE = { level: 1, xp: 0, picks: 0, tech: ['nucleus', 'adhesion'], mutations: { bigger: 1 }, found: ['place:arch'] };

test('what a colony has researched dies with its last creature, not before', async () => {
  const browser = server.browser();
  await browser.ask('session');
  let window = await browser.play();
  const first = window.me.creatures[0].id;
  window.say('report', { ids: [first, 'second'], c: [{ id: first, x: 0, y: FAR + 120000 }, { id: 'second', type: 'tadpole', x: 60, y: FAR + 120000 }] });
  window.say('colonySync', TREE);
  window.say('syncExploredRegions', { regions: ['1,1', '2,1'] });
  window.say('creatureDied', { creatureId: first });
  assert.deepEqual((await window.ask('colonyLoad')).colony.tech, TREE.tech);
  window.say('creatureDied', { creatureId: 'second' });
  window.say('playerDied');
  window.say('colonySync', TREE); // Too late
  assert.equal((await window.ask('colonyLoad')).colony, null);
  window.say('startAgain'); // An ordinary death: it goes on right here
  assert.equal((await window.next('init')).isNew, true);
  await window.close();
  await server.restart();
  window = await browser.play();
  assert.equal(window.me.isNew, true);
  await sleep(100);
  assert.ok(!window.heard.some(h => h.event === 'restoreExploredRegions'), 'the map is dark again');
  assert.equal((await window.ask('colonyLoad')).colony, null);
  await window.close();
});

test('it dies with them too when they are killed asleep', async () => {
  const browser = server.browser(), y = FAR + 150000;
  await browser.ask('session');
  let window = await browser.play();
  const name = window.me.you.name;
  window.put(0, y, { health: 40, food: 3 });
  window.say('colonySync', TREE);
  window.say('syncExploredRegions', { regions: ['5,5'] });
  await sleep(100);
  await window.close();
  window = await browser.play();
  assert.deepEqual((await window.ask('colonyLoad')).colony.tech, TREE.tech); // Only slept
  assert.deepEqual((await window.next('restoreExploredRegions')).regions, ['5,5']);
  await window.close();

  const raider = await server.browser().play();
  raider.put(60, y);
  const victim = await until(() => raider.sees(c => c.isIdlePlayer && c.ownerName === name), 'the sleeper');
  for (let i = 0; i < 3; i++) raider.say('attackNPC', { npcId: victim.id, damage: 30, attackerId: raider.me.creatures[0].id, attackerX: 60, attackerY: y });
  await raider.next('idlePlayerDied', d => d.id === victim.id);
  window = await browser.play();
  assert.deepEqual([window.me.died.had.level, window.me.died.had.tech], [1, 2]); // Only a memory of it
  await sleep(100);
  assert.ok(!window.heard.some(h => h.event === 'restoreExploredRegions'), 'and no map');
  assert.equal((await window.ask('colonyLoad')).colony, null);
  await Promise.all([window, raider].map(w => w.close()));
});

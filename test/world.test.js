const test = require('node:test');
const assert = require('node:assert/strict');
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

test('players see each other when they are near, and only then', async () => {
  const { a, b, y } = await pair(), id = b.me.creatures[0].id;
  const owner = a.sees(p => p.kind === 1 && p.id === b.me.id);
  assert.equal(owner.name, b.me.you.name);
  b.put(400, y);
  await until(() => a.sees(c => c.id === id && c.x === 400), 'the movement');
  b.put(FAR, -FAR);
  await until(() => !a.sees(c => c.id === id), 'the other to be out of sight');
  await closeAll(a, b);
});

test('a creature that is struck hears by how much, and only its owner decides', async () => {
  const { a, b, y } = await pair();
  a.say('attackPlayer', { targetId: b.me.id, creatureId: b.me.creatures[0].id, attackerId: a.me.creatures[0].id, damage: 1e9, x: 0, y });
  const blow = await b.next('playerAttacked');
  assert.equal(blow.creatureId, b.me.creatures[0].id);
  assert.ok(blow.damage > 0 && blow.damage < 45, `${blow.damage}`); // 14 is what a tadpole deals
  // From too far away it is nothing
  a.put(1500, y);
  await sleep(150);
  a.say('attackPlayer', { targetId: b.me.id, creatureId: b.me.creatures[0].id, attackerId: a.me.creatures[0].id, damage: 14, x: 60, y });
  await assert.rejects(b.next('playerAttacked', undefined, 500));
  await closeAll(a, b);
});

test('a strike is seen coming, and whoever misses is open for a moment', async () => {
  const { a, b } = await pair(), [mine, yours] = [a, b].map(w => w.me.creatures[0].id), ours = (m) => m.id === mine || m.id === yours; // Wild ones may be fighting next to them
  b.say('missed', { id: mine }); // Nobody has struck yet
  await assert.rejects(a.next('opened', ours, 400));
  a.say('strike', { id: mine, to: yours });
  assert.deepEqual(await b.next('strike', ours), { id: mine, to: yours });
  b.say('dodge', { id: yours, angle: 1 });
  assert.deepEqual(await a.next('dodge', ours), { id: yours, angle: 1 });
  b.say('missed', { id: mine });
  assert.equal((await a.next('opened', ours)).id, mine);
  b.say('missed', { id: mine }); // Once for every strike
  await assert.rejects(a.next('opened', ours, 400));
  a.say('strike', { id: yours, to: mine }); // Not in the name of somebody else's creature
  for (const to of ['__proto__', 'nobody', mine, 5]) a.say('strike', { id: mine, to }); // Nor at what isn't there
  await assert.rejects(b.next('strike', ours, 400));
  await closeAll(a, b);
});

test('blows cannot come faster than a creature can strike', async () => {
  const { a, b, y } = await pair();
  for (let i = 0; i < 60; i++) a.say('attackPlayer', { targetId: b.me.id, creatureId: b.me.creatures[0].id, attackerId: a.me.creatures[0].id, damage: 14, x: 0, y });
  await sleep(400);
  const total = b.heard.filter(h => h.event === 'playerAttacked').reduce((sum, h) => sum + h.message.damage, 0);
  assert.ok(total < 160, `${total} in an instant`);
  await closeAll(a, b);
});

test('nobody can speak in the name of somebody else', async () => {
  const { a, b } = await pair();
  a.say('chat', { message: 'hello <b>there</b>', name: b.me.you.name, username: b.me.you.name });
  const said = await b.next('chat', m => JSON.stringify(m).includes('hello'));
  assert.ok(JSON.stringify(said).includes(a.me.you.name));
  assert.ok(!JSON.stringify(said).includes(b.me.you.name));
  await closeAll(a, b);
});

test('a level that was not earned does not count', async () => {
  const window = await server.browser().play();
  window.say('colonySync', { level: 150, xp: 0, picks: 149, tech: [], mutations: {}, found: [] });
  await sleep(100);
  const { colony } = await window.ask('colonyLoad');
  assert.ok(!colony || colony.level === 1, JSON.stringify(colony));
  await window.close();
});

test('cheats are only for those who may', async () => {
  const window = await server.browser().play();
  assert.equal(window.me.you.cheats, false);
  window.say('spawnEvent', 'boss');
  window.say('resetWorld');
  window.say('raidMe');
  await assert.rejects(window.next('worldEvent', undefined, 700));
  await window.close();
});

test('others hear only what their browsers can draw', async () => {
  const { a, b, y } = await pair(), mine = a.me.creatures[0].id, friend = `${mine}_2`;
  const tell = (id, more) => a.say('report', { ids: [mine, id], c: [{ id, type: 'cell', x: 10, y, ...more }] });
  tell('__proto__', {}); // Every object has something of that name
  tell('constructor', {});
  tell(friend, { act: ['birth', 7, -1, 'x', 1e9, 1e9], body: { id: 'b', col: 0.4, row: 1e9, turn: -2.6 } });
  await until(() => b.sees(c => c.id === friend), 'the friend');
  const { act, body } = b.sees(c => c.id === friend);
  assert.deepEqual(act, ['birth', 1, 100, 0, 4, 45]);
  assert.deepEqual(body, { id: 'b', col: 0, row: 100, turn: 3 });
  assert.ok(!b.sees(c => c.id === '__proto__' || c.id === 'constructor'));
  tell(friend, { act: ['nothing', 0.5, 100], body: { id: '__proto__', col: 0, row: 0, turn: 0 } });
  await until(() => !b.sees(c => c.id === friend).act, 'the end of the birth');
  assert.ok(!b.sees(c => c.id === friend).body);
  await closeAll(a, b);
});

test('nonsense brings nothing down', async () => {
  const window = await server.browser().play(), { url } = server;
  const events = ['move', 'report', 'strike', 'dodge', 'missed', 'attackNPC', 'attackPlayer', 'areaAttack', 'glandShoot', 'hitObject', 'eatFood', 'takeItem', 'dropItems', 'getItems', 'colonySync', 'colonyLoad', 'chat', 'syncExploredRegions', 'creatureDied', 'playerActive', 'playerInactive', 'noSuchThing', '__proto__', 'constructor'];
  const nonsense = [undefined, null, 0, -1, 1e308, '', 'x'.repeat(5000), '__proto__', [], [[]], [null], {}, { x: 'a', y: {} }, { x: null }, { c: 5 }, { c: [null, 1, 'a', {}] }, { ids: [{}, null], c: {} }, { npcId: '__proto__' }, { targetId: 'constructor', creatureId: 'constructor' }, { id: '__proto__', damage: NaN }, { items: { plankton: 1e9, silica: -5 }, x: 0, y: 0 }, { regions: [1, {}, 'a,b'] }, { message: {} }, { message: 'x'.repeat(9999) }, true];
  for (const event of events) for (const data of nonsense) window.say(event, data, data);
  for (const raw of ['42', '42[]', '42{}', '4', '9', '42["move"', '451-["x",{"_placeholder":true,"num":0}]']) {
    const w = await server.browser().play();
    w.ws.send(raw);
  }
  await sleep(500);
  assert.equal((await fetch(`${url}/healthz`)).status, 200);
  const after = await server.browser().play();
  assert.ok(after.me.creatures.length === 1);
  assert.ok(!server.log().includes('Stopping because of an error'), server.log().slice(-2000));
});

test('online, nobody gets across the sea in one leap', async () => {
  const live = await startServer({ env: { NODE_ENV: 'production' } });
  try {
    const { version } = await (await fetch(`${live.url}/healthz`)).json(), window = await live.browser().play({ version }), { x, y } = window.me.creatures[0];
    for (let i = 1; i <= 10; i++) { window.put(x + i * 60, y); await sleep(100); } // Swimming is fine
    await assert.rejects(window.next('init', undefined, 100));
    window.put(x + 30000, y);
    const { creatures } = await window.next('init');
    assert.equal(Math.round(creatures[0].x - x), 600);
  } finally {
    await live.stop();
  }
});

test('browsers keep the files of a version, and never an old page', async () => {
  const live = await startServer({ env: { NODE_ENV: 'production' } });
  try {
    const page = await fetch(live.url), html = await page.text(), script = /src="(game\.js\?v=\w+)"/.exec(html)?.[1];
    assert.match(page.headers.get('cache-control'), /no-store/);
    assert.ok(script && /href="style\.css\?v=/.test(html) && /src="loading\.js\?v=/.test(html));
    const kept = async (what) => /immutable/.test((await fetch(`${live.url}/${what}`)).headers.get('cache-control'));
    assert.ok(await kept(script));
    assert.ok(!await kept('game.js'));
    assert.ok(!await kept('game.js?v=old'));
  } finally {
    await live.stop();
  }
});

test('a page from before an update is told to load again, but not over and over', async () => {
  const live = await startServer({ env: { NODE_ENV: 'production' } });
  try {
    const { version } = await (await fetch(`${live.url}/healthz`)).json(), browser = live.browser(), told = [];
    for (let i = 0; i < 12; i++) { // As if something on the way kept the old page
      const window = browser.open(i % 2 ? { version: 'old' } : {}), first = await until(() => window.heard.find(h => ['init', 'goodbye'].includes(h.event)), 'an answer');
      told.push(first.event === 'init' ? 'in' : first.message.why);
      await window.close();
    }
    assert.equal(told[0], 'updated');
    assert.equal(told.at(-1), 'in'); // Better an old page than none
    const fresh = await browser.play({ version });
    assert.equal(fresh.me.version, version);
    await fresh.close();
  } finally {
    await live.stop();
  }
});

test('a swarm hunts and bites without being provoked', async () => {
  const wild = await startServer({ env: { CHEATS: 'on' } });
  try {
    const window = await wild.browser().play(), { id: mine, x, y } = window.me.creatures[0];
    window.put(x, y);
    window.say('spawnEvent', 'swarm');
    await until(() => { window.put(x, y); return window.heard.some(h => h.event === 'strike' && h.message.to === mine); }, 'a bite', 20000);
    const { id, damage } = await window.next('strike', m => m.to === mine);
    assert.equal(window.sees(c => c.id === id)?.variant, 'swarm');
    assert.ok(damage > 0);
  } finally {
    await wild.stop();
  }
});

test('nobody can flood the sea with items', async () => {
  const { a, b, y } = await pair();
  for (let i = 0; i < 40; i++) a.say('dropItems', { items: { silica: 30, enzyme: 30 }, x: 0, y });
  await sleep(500);
  const came = b.heard.filter(h => h.event === 'itemSpawned').length;
  assert.ok(came > 20 && came <= 205, `${came}`);
  await closeAll(a, b);
});

test('a new colony finds something to eat within reach, which fades if nobody wants it', async () => {
  const window = await server.browser().play(), { x, y } = window.me.creatures[0];
  const meals = () => window.heard.filter(h => h.event === 'sight').flatMap(h => h.message.f || []).filter(f => f.ttl && Math.hypot(f.x - x, f.y - y) < 130);
  await until(() => meals().length >= 3, 'three plankton', 8000);
  for (const f of meals()) assert.ok(f.type === 'plankton' && f.ttl <= 180000);
  await window.close();
});

// Which plankton a browser has by now, near this spot
function platesNear(window, x, y, range) {
  const all = new Map();
  for (const { event, message } of window.heard) {
    if (event === 'sight') for (const f of message.f || []) all.set(f.id, f);
    else if (event === 'foodSpawned') all.set(message.id, message);
    else if (event === 'foodEaten') all.delete(message.foodId);
  }
  return [...all.values()].filter(f => Math.hypot(f.x - x, f.y - y) < range);
}

test('the sea is alive around all of a colony, however far apart its creatures are', async () => {
  const window = await server.browser().play(), y = FAR + 5000 * ++lane, ids = [window.me.creatures[0].id, 'scout', 'far1', 'far2', 'far3'], at = [0, 7000, 14000, 21000, 28000];
  const tell = () => { window.say('report', { ids, c: ids.map((id, i) => ({ id, type: 'tadpole', x: at[i], y })) }); window.say('move', { x: 0, y, vx: 0, vy: 0 }); };
  tell();
  await until(() => at.every(x => platesNear(window, x, y, 1800).length >= 4), 'plankton around everybody', 12000);
  // Which of them the player looks at makes no difference, and nothing vanishes from around the others
  const before = at.map(x => platesNear(window, x, y, 1800).length);
  for (let i = 0; i < 12; i++) { window.say('move', { x: at[i % 5], y, vx: 0, vy: 0 }); await sleep(300); }
  const after = at.map(x => platesNear(window, x, y, 1800).length);
  assert.ok(after.every((n, i) => n >= before[i] - 2), `${before} before, ${after} after`);
  const animals = (x) => [...window.inSight.values()].filter(c => c.kind === 0 && Math.hypot(c.x - x, c.y - y) < 2100).length;
  await until(() => animals(0) >= 5 && animals(7000) >= 5, 'wild creatures around both', 12000);
  await window.close();
});

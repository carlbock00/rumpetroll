const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, sleep } = require('./helpers');

let server;
test.before(async () => {
  server = await startServer({ env: { CHEATS: 'on' } }); // They may say how far they are
  await veteran('Third', 2);
  await veteran('First', 9, { type: 'cell', food: 7, items: { silica: 3 }, hasSword: true });
  await veteran('Second', 4);
});
test.after(() => server.stop());

const PASSWORD = 'correct horse', browsers = {};
// Somebody with an account who has come this far, and has left again
async function veteran(name, level, creature = {}) {
  const browser = browsers[name] = server.browser();
  assert.equal((await browser.post('register', { username: name, email: `${name}@example.com`, password: PASSWORD })).error, undefined);
  const window = await browser.play();
  window.say('colonySync', { level, xp: 1, picks: 0, tech: [], mutations: {}, found: [] });
  window.put(100, 200, creature);
  await sleep(100);
  await window.close();
}

test('the ranks go by level, and everybody with an account has a place', async () => {
  const window = await browsers.Second.play(), { rows, mine } = await window.ask('ranks', 'level');
  assert.deepEqual(rows.map(r => [r.name, r.value, r.isHere]), [['First', '9', false], ['Second', '4', true], ['Third', '2', false]]);
  assert.deepEqual(mine, { place: 2, value: '4' });
  for (const by of ['kills', 'creatures', 'seconds']) assert.equal((await window.ask('ranks', by)).rows.length, 3, by);
  await window.close();
});

test('the own level is up to date from the first moment', async () => {
  const window = await browsers.Third.play();
  window.say('colonySync', { level: 3, xp: 1, picks: 0, tech: [], mutations: {}, found: [] });
  assert.deepEqual((await window.ask('ranks', 'level')).mine, { place: 3, value: '3' });
  await window.close();
});

test('guests see the ranks but are not in them', async () => {
  const window = await server.browser().play(), { rows, mine } = await window.ask('ranks', 'level');
  assert.equal(rows.length, 3);
  assert.equal(mine, null);
  assert.equal(await window.ask('profile', window.me.you.name), null);
  await window.close();
});

test('a colony shows what it looks like, not where it is or what it carries', async () => {
  const window = await server.browser().play(), first = await window.ask('profile', 'First');
  assert.equal(first.name, 'First');
  assert.deepEqual(first.creatures, [{ radius: 30, type: 'cell', hasSword: true }]);
  assert.deepEqual(first.numbers.slice(0, 2), [['Level', '9', false], ['Rank', '#1']]);
  assert.ok(!JSON.stringify(first).includes('@'));
  assert.deepEqual((await window.ask('ranks', 'level')).rows[0].creatures, first.creatures);
  await window.close();
});

test('the list at the edge counts colonies whose players are away, too', async () => {
  const window = await server.browser().play(), guest = window.me.you.name;
  const board = await window.next('leaderboard', (b) => b.some(e => e.name === guest));
  assert.deepEqual(board.slice(0, 2), [{ name: 'First', level: 9, isAsleep: true }, { name: 'Second', level: 4, isAsleep: true }]);
  assert.equal(board.find(e => e.name === 'Third').isAsleep, true);
  assert.equal(board.find(e => e.name === guest).isAsleep, false);
  assert.ok(board.length <= 5);
  const second = await browsers.Second.play();
  await window.next('leaderboard', (b) => b.some(e => e.name === 'Second' && !e.isAsleep));
  await second.close();
  await window.close();
});

test('strange questions do no harm', async () => {
  const window = await server.browser().play();
  for (const what of [null, {}, [], 7, '__proto__', 'constructor', 'x'.repeat(9999)]) {
    assert.equal((await window.ask('ranks', what)).by, 'level');
    assert.equal(await window.ask('profile', what), null);
  }
  window.say('ranks', 'level'); // Doesn't wait for an answer
  window.say('profile');
  await sleep(100);
  assert.ok(window.isOpen);
  assert.ok(!server.log().includes('Error'), server.log());
  await window.close();
});

test('the old address of the ranks leads to the window in the game', async () => {
  const answer = await server.browser().fetch('/leaderboard?by=kills');
  assert.equal(answer.status, 302);
  assert.equal(answer.headers.get('location'), '/#ranks');
});

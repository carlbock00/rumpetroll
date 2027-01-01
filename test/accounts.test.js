const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, sleep, until } = require('./helpers');

let server; // A new one each time: only so many accounts an hour can come from one address
test.beforeEach(async () => { server = await startServer(); });
test.afterEach(() => server.stop());

const PASSWORD = 'correct horse';
async function member(name) {
  const browser = server.browser();
  const result = await browser.post('register', { username: name, email: `${name}@example.com`, password: PASSWORD });
  assert.equal(result.error, undefined);
  return browser;
}

test('a guest keeps the same name in the same browser', async () => {
  const guest = server.browser(), first = await guest.ask('session');
  assert.match(first.name, /^Guest \d{4,}$/);
  assert.equal((await guest.ask('session')).name, first.name);
  assert.notEqual((await server.browser().ask('session')).name, first.name);
});

test('a guest who never pressed anything leaves nothing behind, even if the tadpole ate something while it drifted about', async () => {
  const asleep = async () => (await fetch(`${server.url}/healthz`)).json().then(h => h.asleep), before = await asleep();
  for (const isByHand of [false, true]) {
    const browser = server.browser();
    await browser.ask('session');
    const window = await browser.play(undefined, { isByHand }), [{ id }] = window.me.creatures;
    window.say('report', { c: [{ id, food: 3 }] });
    window.say('colonySync', { level: 1, xp: 5, picks: 0, tech: [], mutations: {}, found: ['creature:tadpole'] });
    await sleep(200);
    await window.close();
    assert.equal(await asleep(), before + (isByHand ? 1 : 0));
    const again = await browser.play();
    assert.equal(!!again.me.isNew, !isByHand);
    assert.equal(again.me.creatures[0].food, isByHand ? 3 : 0);
    await again.close();
  }
});
test("signing up takes the guest's colony along", async () => {
  const browser = server.browser();
  await browser.ask('session');
  const window = await browser.play();
  assert.equal(window.me.you.isGuest, true);
  window.put(100, 200, { food: 8, healthLevel: 2 });
  await sleep(100);
  await browser.post('register', { username: 'Settler', email: 'settler@example.com', password: PASSWORD });
  assert.equal((await window.next('you')).name, 'Settler'); // The open window goes on under the new name
  await window.close();

  const elsewhere = server.browser();
  assert.equal((await elsewhere.post('login', { who: 'settler@example.com', password: PASSWORD })).success, true);
  const { me } = await elsewhere.play();
  assert.equal(me.you.name, 'Settler');
  assert.equal(me.creatures[0].food, 8);
  assert.equal(me.creatures[0].healthLevel, 2);
});

test('names and emails are taken only once, whatever their case', async () => {
  await member('Unique');
  const sign = (username, email) => server.browser().post('register', { username, email, password: PASSWORD });
  assert.equal((await sign('uNIQUE', 'other@example.com')).field, 'username');
  assert.equal((await sign('Other', 'UNIQUE@example.com')).field, 'email');
});

test('names that could mislead or do harm are refused', async () => {
  for (const username of ['admin', 'Guest_12', 'moderator', 'ab', 'x'.repeat(21), '<b>hi</b>', 'constructor', '__proto__', '', null, 7, { a: 1 }]) {
    const { status } = await server.browser().post('register', { username, email: 'x@example.com', password: PASSWORD });
    assert.equal(status, 400, JSON.stringify(username));
  }
});

test('a wrong password and an unknown name look the same', async () => {
  await member('Known');
  const wrong = await server.browser().post('login', { who: 'Known', password: 'something else' });
  const unknown = await server.browser().post('login', { who: 'Unknown', password: 'something else' });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong, unknown);
});

test('nobody can try passwords for long', async () => {
  await member('Target');
  const answers = [];
  for (let i = 0; i < 16; i++) answers.push((await server.browser().post('login', { who: 'Target', password: `guess ${i}` })).status);
  assert.ok(answers.includes(429), answers.join());
});

test('other sites cannot act for somebody who is logged in here', async () => {
  const browser = await member('Careful');
  const { status } = await browser.post('logout-everywhere', {}, { origin: 'https://elsewhere.example' });
  assert.equal(status, 403);
  assert.equal((await browser.ask('session')).loggedIn, true);
});

test('a forgotten password can be replaced once, with the link from the mail', async () => {
  const before = await member('Forgetful');
  assert.equal((await server.browser().post('forgot', { email: 'nobody@example.com' })).success, true); // Doesn't tell who has an account
  assert.equal((await server.browser().post('forgot', { email: 'forgetful@example.com' })).success, true);
  const token = await until(() => /\/reset#([\w-]+)/.exec(server.log())?.[1], 'the mail');

  const browser = server.browser();
  assert.equal((await browser.post('reset', { token: 'made-up', password: 'a new password' })).status, 400);
  assert.equal((await browser.post('reset', { token, password: 'a new password' })).success, true);
  assert.equal((await browser.ask('session')).user.username, 'Forgetful');
  assert.equal((await browser.post('reset', { token, password: 'yet another one' })).status, 400);
  assert.equal((await before.ask('session')).loggedIn, false); // Whoever was logged in is out
  assert.equal((await server.browser().post('login', { who: 'Forgetful', password: PASSWORD })).status, 401);
});

test('changing the name, email and password', async () => {
  const browser = await member('Changing'), elsewhere = server.browser();
  await elsewhere.post('login', { who: 'Changing', password: PASSWORD });
  assert.equal((await browser.post('email', { newEmail: 'new@example.com', password: 'wrong one' })).status, 403);
  assert.equal((await browser.post('email', { newEmail: 'new@example.com', password: PASSWORD })).success, true);
  assert.equal((await browser.post('name', { username: 'Changed' })).success, true);
  assert.equal((await browser.post('password', { password: PASSWORD, newPassword: 'another password' })).success, true);
  assert.equal((await browser.ask('session')).user.username, 'Changed');
  assert.equal((await elsewhere.ask('session')).loggedIn, false);
  assert.equal((await server.browser().post('login', { who: 'new@example.com', password: 'another password' })).success, true);
  assert.equal((await browser.page('/u/Changed')).status, 200);
  assert.equal((await browser.page('/u/Changing')).status, 404);
});

test('a profile shows the numbers but never the email', async () => {
  await member('Public');
  const { status, text } = await server.browser().page('/u/Public');
  assert.equal(status, 200);
  assert.ok(text.includes('Public'));
  assert.ok(!text.includes('public@example.com'));
  assert.equal((await server.browser().page('/u/public')).status, 301);
});

test('deleting an account leaves nothing behind', async () => {
  const browser = await member('Leaving'), window = await browser.play();
  window.put(500, 500, { food: 5 });
  assert.equal((await browser.post('delete', { password: 'wrong one' })).status, 403);
  const mine = await (await browser.fetch('/api/auth/export')).json();
  assert.equal(mine.account.email, 'leaving@example.com');
  assert.equal((await browser.post('delete', { password: PASSWORD })).success, true);
  await until(() => !window.isOpen, 'the window to be sent away');
  assert.equal((await browser.ask('session')).loggedIn, false);
  assert.equal((await browser.page('/u/Leaving')).status, 404);
  assert.equal((await browser.post('login', { who: 'Leaving', password: PASSWORD })).status, 401);
  assert.equal((await browser.post('register', { username: 'Leaving', email: 'leaving@example.com', password: PASSWORD })).success, true);
});

test('every page can be opened, and strange addresses do no harm', async () => {
  const browser = server.browser();
  for (const where of ['/', '/account', '/privacy', '/reset']) assert.equal((await browser.page(where)).status, 200, where);
  for (const where of ['/nothing', '/u/nobody', '/u/%3Cscript%3E', '/server.js', '/../config.js', '/.git/config', '/rumpetroll.db']) assert.equal((await browser.page(where)).status, 404, where);
  assert.equal((await browser.page('/u/%E0%A4%A')).status, 400);
});

test('only an account from before can be made an admin', async () => {
  const chief = await member('Chief');
  assert.equal((await chief.ask('session')).user.isAdmin, false);
  await server.restart({ ADMIN_EMAILS: 'chief@example.com, second@example.com' });
  assert.equal((await chief.ask('session')).user.isAdmin, true);
  // Nobody has the other address yet, and nobody can prove it is theirs
  const thief = await server.browser().post('register', { username: 'Thief', email: 'SECOND@example.com', password: PASSWORD });
  assert.equal(thief.field, 'email');
  const plain = await member('Plain');
  assert.equal((await plain.post('email', { newEmail: 'second@example.com', password: PASSWORD })).field, 'email');
  assert.equal((await plain.ask('session')).user.isAdmin, false);
});

test('logging out also stops the other windows of this browser, but not those elsewhere', async () => {
  const here = await member('Traveller'), elsewhere = server.browser();
  await elsewhere.post('login', { who: 'Traveller', password: PASSWORD });
  const away = await elsewhere.play(), one = await here.play(), two = await here.play();
  await here.post('logout');
  for (const window of [one, two]) {
    assert.equal((await window.next('goodbye')).why, 'loggedOut');
    await until(() => !window.isOpen, 'it to close');
  }
  await sleep(100);
  assert.ok(away.isOpen);
  await away.close();
});

test('who logs out leaves the colony asleep in the sea, where it can be seen as a guest', async () => {
  const here = await member('Sleeper'), window = await here.play();
  window.put(100, 200, { food: 5 });
  await sleep(150);
  await here.post('logout');
  await until(() => !window.isOpen, 'the window to close');
  const later = await here.play(); // The same browser, now nobody in particular
  assert.equal(later.me.you.isGuest, true);
  later.put(180, 200);
  await until(() => later.sees(c => c.isIdlePlayer && c.ownerName === 'Sleeper'), 'the colony');
  assert.ok((await later.next('leaderboard')).some(e => e.name === 'Sleeper' && e.isAsleep));
  await later.close();
});

test('the highest level stays in the numbers of an account whose colony died', async () => {
  await server.stop();
  server = await startServer({ env: { CHEATS: 'on' } });
  const browser = await member('Climber'), window = await browser.play();
  window.say('colonySync', { level: 12, xp: 3, picks: 2, tech: ['nucleus'], mutations: {}, found: [] });
  window.say('playerDied');
  assert.equal((await window.ask('colonyLoad')).colony, null);
  await window.close();
  const mine = await (await browser.fetch('/api/auth/export')).json();
  assert.deepEqual([mine.level, mine.numbers.level], [1, 12]);
});

// The password in front of the game (door.js)
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, until } = require('./helpers');

const isGame = (text) => text.includes('game.js'), isDoor = (text) => text.includes('action="/enter"');
const enter = async (browser, password) => {
  const answer = await browser.fetch('/enter', { method: 'POST', body: new URLSearchParams({ password }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  return { status: answer.status, to: answer.headers.get('location'), text: await answer.text() };
};
const health = async (server) => (await fetch(`${server.url}/healthz`)).json();

test('without a password the game is open', async () => {
  const server = await startServer();
  const browser = server.browser(), { status, text } = await browser.page('/');
  assert.ok(status === 200 && isGame(text) && !isDoor(text));
  assert.equal((await enter(browser, 'whatever')).to, '/');
  assert.equal(browser.cookies.has('door'), false);
  await server.stop();
});

describe('with a password', () => {
  let server;
  before(async () => { server = await startServer({ env: { GAME_PASSWORD: ' 70815 ' } }); });
  after(() => server.stop());

  test('nobody gets in without it', async () => {
    const browser = server.browser(), { status, text } = await browser.page('/');
    assert.ok(status === 200 && isDoor(text) && !isGame(text));
    assert.ok(text.includes('inputmode="numeric"') && text.includes('og:image') && !text.includes('70815'));
    const wrong = await enter(browser, '1234');
    assert.ok(wrong.status === 200 && wrong.text.includes('That isn&#39;t it'));
    assert.equal(browser.cookies.has('door'), false);
    browser.cookies.set('door', 'a'.repeat(40));
    assert.ok(isDoor((await browser.page('/')).text), 'a cookie of one\'s own making doesn\'t help');
  });

  test('a page that is open already is told to load again, and nobody plays', async () => {
    const window = server.browser().open();
    assert.deepEqual(await window.next('goodbye'), { why: 'password' });
    await until(() => !window.isOpen, 'the line to be cut');
    assert.ok(!window.heard.some(h => h.event === 'init'));
    const { players, asleep } = await health(server);
    assert.deepEqual([players, asleep], [0, 0]);
  });

  test('the pages around it stay open', async () => {
    const browser = server.browser();
    for (const where of ['/healthz', '/privacy', '/account', '/preview.jpg', '/site.css']) assert.equal((await browser.page(where)).status, 200, where);
    assert.match((await browser.page('/privacy')).text, /two cookies/);
  });

  test('who knows it gets in, and is remembered', async () => {
    const browser = server.browser(), right = await enter(browser, '70815 ');
    assert.deepEqual([right.status, right.to], [303, '/']);
    assert.ok(isGame((await browser.page('/')).text));
    const window = await browser.play();
    assert.equal((await health(server)).players, 1);
    await window.close();
    const proof = browser.cookies.get('door');
    await server.restart();
    assert.ok(isGame((await browser.page('/')).text), 'also after the server was started again');
    await server.restart({ GAME_PASSWORD: 'another' });
    assert.equal(browser.cookies.get('door'), proof);
    assert.ok(isDoor((await browser.page('/')).text), 'but not once the password has changed');
  });

  test('nobody can try one after the other', async () => {
    const browser = server.browser(), answers = [];
    for (let i = 0; i < 14; i++) answers.push((await enter(browser, `${1000 + i}`)).status);
    assert.ok(answers.includes(200) && answers.at(-1) === 429, answers.join());
    assert.equal((await enter(browser, 'another')).status, 429, 'nor does the right one help then');
  });
});

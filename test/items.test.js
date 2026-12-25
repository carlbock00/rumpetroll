// Things in the sea: what somebody throws stays together, what a creature spills lies all around
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, sleep } = require('./helpers');

let server;
before(async () => { server = await startServer(); });
after(() => server.stop());

async function arrive() {
  const window = await server.browser().play(), { x, y } = window.me.creatures[0];
  await sleep(150);
  const fallen = () => window.heard.filter(h => h.event === 'itemSpawned').map(h => h.message).filter(i => Math.hypot(i.x - x, i.y - y) < 250); // Not what forms in some soup meanwhile
  const drop = async (items, thrown) => { window.heard = []; window.say('dropItems', { x, y, items, thrown }); await sleep(250); return fallen(); };
  return { window, drop };
}

test('a stack that is thrown is one thing, and can be taken in parts', async () => {
  const { window, drop } = await arrive(), items = await drop({ lipid: 6 }, true);
  assert.deepEqual(items.map(i => [i.kind, i.n, i.owner]), [['lipid', 6, window.me.id]]);
  const take = (room) => new Promise(done => { window.replies.set(window.asked, (...answer) => done(answer)); window.ws.send(`42${window.asked++}${JSON.stringify(['takeItem', items[0].id, room])}`); });
  assert.deepEqual(await take(4), ['lipid', 4]); // As many as there is room for
  assert.equal((await window.next('itemLeft')).n, 2);
  assert.deepEqual(await take(9), ['lipid', 2]);
  assert.equal(await window.next('itemGone', id => id === items[0].id), items[0].id);
  await window.close();
});

test('a big pile of plankton lasts long, and what is left of it even longer', async () => {
  const { window, drop } = await arrive(), [big, small] = [(await drop({ plankton: 120 }))[0], (await drop({ plankton: 1 }))[0]], minutes = (item) => Math.round(item.left / 60000);
  assert.deepEqual([minutes(big), minutes(small)], [15, 1]);
  await sleep(600);
  const take = (room) => new Promise(done => { window.replies.set(window.asked, (...answer) => done(answer)); window.ws.send(`42${window.asked++}${JSON.stringify(['takeItem', big.id, room])}`); });
  assert.deepEqual(await take(8), ['plankton', 8]); // A tadpole with little room
  const left = await window.next('itemLeft');
  assert.deepEqual([left.n, minutes(left)], [112, 15]);
  assert.ok(left.left > big.left - 200, `${left.left}`); // It starts anew
  await window.close();
});

test('nobody can throw more than a creature could spill, except plankton', async () => {
  const { window, drop } = await arrive();
  assert.deepEqual((await drop({ silica: 500, enzyme: 500, plankton: 200 }, true)).map(i => [i.kind, i.n]).sort(), [['plankton', 200], ['silica', 30]]);
  assert.deepEqual(await drop({ silica: -3, nothing: 5 }, true), []);
  await window.close();
});

test('what a creature spills lies all around, one by one', async () => {
  const { window, drop } = await arrive(), items = await drop({ lipid: 3, plankton: 12 });
  assert.deepEqual(items.map(i => [i.kind, i.n]).sort(), [['lipid', 1], ['lipid', 1], ['lipid', 1], ['plankton', 12]]);
  assert.equal(new Set(items.map(i => `${i.x},${i.y}`)).size, 4);
  await window.close();
});

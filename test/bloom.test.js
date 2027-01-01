// Bloom vents: always in the same places, they puff out plankton all the time, and nobody can break one
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Landmarks = require('../public/landmarks');
const Terrain = require('../public/terrain');
const { startServer, sleep, until } = require('./helpers');

test('there is one close to where colonies begin, and others all over the sea', () => {
  const all = Landmarks.bloomsNear(0, 0, 20000), far = (b) => Math.hypot(b.x, b.y);
  assert.ok(Math.min(...all.map(far)) < 1400 && Math.min(...all.map(far)) > 400);
  assert.ok(all.length > 60, `${all.length}`);
  for (const b of all) {
    assert.deepEqual(Landmarks.objectById(b.id), b);
    assert.ok(Terrain.distanceAt(b.x, b.y) > 84, 'never in rock');
    assert.ok(!Landmarks.landmarksNear(b.x, b.y, 0).some(l => l.kind !== 'current' && Math.hypot(l.x - b.x, l.y - b.y) < l.radius), 'nor in a landmark');
  }
});

test('collar cells and bacteria live best right above one', () => {
  const [b] = Landmarks.bloomsNear(0, 0, 3000), vent = Landmarks.landmarksNear(0, 0, 9000).find(l => l.kind === 'vent' && Landmarks.ventFiltering(l.x, l.y) === 1);
  assert.equal(Landmarks.ventFiltering(b.x, b.y), 3);
  assert.ok(Landmarks.ventFiltering(b.x + 200, b.y) < 2 && Landmarks.ventFiltering(b.x + 260, b.y) < 1);
  assert.deepEqual([b, vent].map(at => Landmarks.ventFeeding(at.x, at.y)), [3, 2]);
});

test('plankton rises from it as long as somebody is there, and no blow harms it', async () => {
  const [b] = Landmarks.bloomsNear(0, 0, 3000).sort((p, q) => Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y)), server = await startServer();
  try {
    const a = await server.browser().play();
    for (let x = 0, y = 0; Math.hypot(b.x - x, b.y - y) > 60;) { // Nobody gets there in one leap
      const way = Math.atan2(b.y - y, b.x - x), far = Math.min(90, Math.hypot(b.x - x, b.y - y));
      a.put(x += Math.cos(way) * far, y += Math.sin(way) * far);
      await sleep(250);
    }
    const isFrom = (h) => h.event === 'foodSpawned' && h.message.vent === b.id;
    await until(() => a.heard.filter(isFrom).length >= 5, 'it puffs out plankton', 9000);
    assert.ok(a.heard.filter(isFrom).every(({ message: f }) => Math.hypot(f.x - b.x, f.y - b.y) < 260));
    a.say('hitObject', { id: b.id, damage: 20, attackerId: a.me.creatures[0].id, x: b.x + 30, y: b.y });
    await sleep(600);
    assert.ok(!a.heard.some(h => h.event === 'objectState' && h.message.id === b.id));
  } finally { await server.stop(); }
});

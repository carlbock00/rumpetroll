const test = require('node:test');
const assert = require('node:assert/strict');
const Biomes = require('../public/biomes');
const Terrain = require('../public/terrain');

// The great structure of a biome that is closest to the start
function giantOf(kind) {
  for (let ring = 0; ring < 60; ring++) {
    for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
      const heart = Terrain.heartsNear(i * 1500, j * 1500, 1100).find(h => h.id[0] === 'g' && Biomes.idAt(h.x, h.y) === Terrain.KINDS[kind].biome);
      if (heart) return heart;
    }
  }
  return null;
}

// Swims from the heart in all directions, in small steps: does somebody this big get out of there?
function getsOut(heart, radius, away) {
  const STEP = 6, seen = new Set(['0,0']), next = [[0, 0]];
  while (next.length) {
    const [i, j] = next.pop();
    if (Math.hypot(i, j) * STEP > away) return true;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj, key = a + ',' + b;
      if (seen.has(key)) continue;
      seen.add(key);
      if (Terrain.distanceAt(heart.x + a * STEP, heart.y + b * STEP) > radius) next.push([a, b]);
    }
  }
  return false;
}

test('every biome is somewhere, and has rock and things of its own', () => {
  const ids = Object.keys(Biomes.BIOMES), rock = Object.values(Terrain.KINDS).map(k => k.biome);
  const found = new Set();
  for (let i = -40; i <= 40; i++) for (let j = -40; j <= 40; j++) found.add(Biomes.idAt(i * 1500, j * 1500));
  assert.deepEqual([...found].sort(), [...ids].sort());
  for (const id of ids) {
    assert.ok(rock.includes(id), `rock in ${id}`);
    const { x, y } = Biomes.nearest(id, 0, 0);
    for (const key of ['speed', 'heal', 'food', 'tadpoles', 'cells', 'loot', 'danger', 'sight']) assert.ok(Number.isFinite(Biomes.valueAt(key, x, y)), `${key} in ${id}`);
  }
});

test('a tadpole can get to the heart of every great structure', () => {
  for (const kind in Terrain.KINDS) {
    const heart = giantOf(kind);
    assert.ok(heart, `a great ${kind}`);
    assert.ok(getsOut(heart, 9, Terrain.KINDS[kind].size), `a way into ${Terrain.KINDS[kind].name}`);
  }
});

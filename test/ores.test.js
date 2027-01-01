// Ore fields (public/ores.js), and the table in which most of them are written down (public/orespots.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const Ores = require('../public/ores');
const OreSpots = require('../public/orespots');
const Terrain = require('../public/terrain');
const Landmarks = require('../public/landmarks');

test('the table says what a search would find. If not: node tools/orespots.js', () => {
  const { SIDE } = OreSpots, stretches = [[0, 0], [1, -3], [-SIDE, -SIDE], [SIDE, SIDE], [-SIDE, SIDE]];
  while (stretches.length < 45) stretches.push([0, 0].map(() => Math.floor(Math.random() * (2 * SIDE + 1)) - SIDE)); // Others every time
  for (const [sx, sy] of stretches) assert.deepEqual(OreSpots.of(sx, sy), Ores.lookFor(sx, sy), `stretch ${sx},${sy}`);
  assert.equal(OreSpots.of(SIDE + 1, 0), undefined);
});

test('fields can be had in no time where players are', () => {
  const from = performance.now(), fields = Ores.near(5558, -11587, 14000); // As much as the large map shows
  assert.ok(performance.now() - from < 60, `${performance.now() - from} ms`);
  assert.ok(fields.length > 15);
});

test('every field lies in open water, away from the start, with a bloom vent close by', () => {
  for (const f of Ores.near(0, 0, 30000)) {
    assert.ok(Math.hypot(f.x, f.y) >= 2600 && Terrain.distanceAt(f.x, f.y) > 80, f.id);
    assert.ok(f.level >= 1 && f.level <= 9 && Ores.paceAt(f.x, f.y) >= 1, f.id);
    if (!f.vent) continue;
    const far = Math.hypot(f.vent.x - f.x, f.vent.y - f.y);
    assert.ok(far > 400 && far < 660, `${f.id}: ${far}`);
    assert.ok(Landmarks.bloomsNear(f.vent.x, f.vent.y, 50).some(b => b.id === f.vent.id));
  }
  assert.equal(Ores.paceAt(0, 0), 0);
});

test('outside of the table they are still found', () => {
  const far = (OreSpots.SIDE + 3) * Ores.STRETCH;
  assert.ok(Ores.near(far, 0, 9000).length > 1);
});

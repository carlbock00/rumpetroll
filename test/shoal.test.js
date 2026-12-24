// A shoal gives way to whoever comes, without a jolt: over a long line every jolt looks like a leap
const test = require('node:test');
const assert = require('node:assert/strict');
const createWildlife = require('../wildlife');

test('a shoal parts smoothly, keeps its distance and closes again', () => {
  const npcs = {}, realNow = Date.now;
  let now = realNow(), n = 0;
  Date.now = () => now;
  try {
    const cell = { id: 'c', type: 'cell', x: 1e5, y: 1e5, radius: 30, health: 100, maxHealth: 100 }, player = { id: 'p', name: 'p', x: 3000, y: 0, creatures: [cell], realm: { left: -1e9, right: 1e9, top: -1e9, bottom: 1e9 } };
    const wildlife = createWildlife({
      combat: {}, npcs: () => npcs, players: () => ({ p: player }), food: () => ({}), isSheltered: () => false, sightOf: () => 1, withCell: () => new Set(), pushApart() {}, drift() {}, isClear: () => true, radiusOf: () => 5.5, levelOf: () => 9,
      spawnVariant(variant, x, y) { const c = { id: `f${n++}`, variant, x, y, vx: 0, vy: 0, radius: 5.5, health: 8, maxHealth: 8, lastHit: 0, calm: true }; return npcs[c.id] = c; }
    });
    const fish = () => Object.values(npcs), middle = (axis) => fish().reduce((sum, c) => sum + c[axis], 0) / fish().length;
    let jolt = 0, nearest = Infinity, widest = 0;
    const swim = (seconds, where) => {
      jolt = widest = 0;
      nearest = Infinity;
      for (let i = 0; i < seconds * 30; i++) {
        now += 1000 / 30;
        if (where) Object.assign(cell, where(i / 30));
        for (const c of fish()) {
          const { vx, vy } = c;
          wildlife.step(c, now);
          jolt = Math.max(jolt, Math.hypot(c.vx - vx, c.vy - vy) * 30); // Pixels a second, gained in one step
          if (i > 60) nearest = Math.min(nearest, Math.hypot(c.x - cell.x, c.y - cell.y));
          widest = Math.max(widest, Math.hypot(c.x - middle('x'), c.y - middle('y')));
        }
      }
    };
    wildlife.call(player, 'glimmer');
    swim(6);
    assert.ok(fish().length >= 7 && widest < 90, `${widest}`);
    swim(8, () => ({ x: middle('x') + 100, y: middle('y') }));
    assert.ok(jolt < 16, `${jolt} px/s in a step`);
    assert.ok(nearest > 70, `${nearest}`);
    swim(8, (s) => ({ x: middle('x') + Math.sin(s) * 160, y: middle('y') }));
    assert.ok(jolt < 16, `${jolt} px/s in a step`);
    swim(8, () => ({ x: 1e5, y: 1e5 }));
    swim(2);
    assert.ok(widest < 90, `together again: ${widest}`);
  } finally {
    Date.now = realNow;
  }
});

// Everybody finds their way round the rock, however large they are. Distances to rock are only known up to Terrain.FAR, and
// whoever asked for more room than that used to stay where it was
const test = require('node:test'), assert = require('node:assert/strict');
const Terrain = require('../public/terrain');

let seed;
const roll = () => (seed = seed * 16807 % 2147483647) / 2147483647;
// Places with a goal in open water. isGood(distance to rock): which of them will do
function trips(count, isGood) {
  const found = [];
  for (seed = 7; found.length < count;) {
    const x = (roll() - 0.5) * 24000, y = (roll() - 0.5) * 24000, way = roll() * Math.PI * 2, far = 300 + roll() * 500, goal = { x: x + Math.cos(way) * far, y: y + Math.sin(way) * far };
    if (isGood(Terrain.distanceAt(x, y)) && Terrain.distanceAt(goal.x, goal.y) >= Terrain.FAR) found.push({ x, y, goal });
  }
  return found;
}
// Swims there, three pixels at a time, as the game does
function arrives({ x, y, goal }, size) {
  const me = { x, y };
  for (let step = 0; step < 1500; step++) {
    const left = Math.hypot(goal.x - me.x, goal.y - me.y);
    if (left < 12) return true;
    const to = Terrain.headFor(me, goal, size, undefined, 1e6 + step * 16);
    if (Terrain.atDeadEnd(me)) return false;
    const far = Math.hypot(to.x - me.x, to.y - me.y) || 1;
    me.x += (to.x - me.x) / far * Math.min(3, far);
    me.y += (to.y - me.y) / far * Math.min(3, far);
  }
  return false;
}

test('large creatures find their way just as small ones do', () => {
  const all = trips(40, d => d >= Terrain.FAR);
  for (const size of [30, 57, 82, 95, 110]) {
    const there = all.filter(trip => arrives(trip, size)).length;
    assert.ok(there >= 38, `only ${there} of 40 arrive with a size of ${size}`);
  }
});

// Except for the few who are larger than every way out
test('whoever is in a narrow place gets out of it', () => {
  const all = trips(40, d => d > 40 && d < 80);
  for (const size of [30, 82, 110]) {
    const there = all.filter(trip => arrives(trip, size)).length;
    assert.ok(there >= 32, `only ${there} of 40 get out with a size of ${size}`);
  }
});

test('a journey right across the sea is found at once, and leads there', () => {
  for (const [size, far] of [[9, 9000], [82, 9000], [110, 15000]]) {
    seed = 5;
    for (let n = 0; n < 8;) {
      const x = (roll() - 0.5) * 50000, y = (roll() - 0.5) * 50000, way = roll() * Math.PI * 2, goal = { x: x + Math.cos(way) * far, y: y + Math.sin(way) * far };
      if (Terrain.distanceAt(x, y) < Terrain.FAR || Terrain.distanceAt(goal.x, goal.y) < Terrain.FAR) continue;
      n++;
      const corners = Terrain.journeyTo(x, y, goal.x, goal.y, size);
      assert.ok(corners, 'there is a way');
      let at = { x, y };
      for (const next of [...corners, goal]) {
        assert.ok(arrives({ ...at, goal: next }, size) || Math.hypot(next.x - at.x, next.y - at.y) > 4400, 'from one corner to the next'); // So far arrives() swims
        at = next;
      }
    }
  }
});

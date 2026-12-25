// How the guards of a base share their work. See planGuards() in public/base.js
const test = require('node:test');
const assert = require('node:assert/strict');
const Base = require('../public/base');

const home = (x, y = 0, more = {}) => ({ id: `p${x}`, hasProtector: true, x, y, circle: 150, atp: 5, health: 100, ...more });
const guard = (i, x, y, more = {}) => ({ id: `g${i}`, type: 'tadpole', guards: 'p0', x, y, radius: 9, health: 70, ...more });
const foe = (x, y, more = {}) => ({ id: `f${x}`, type: 'cell', x, y, radius: 30, health: 80, ...more });
const angles = (plan, guards) => guards.map(g => plan.get(g).to).filter(Boolean).map(({ x, y }) => Math.atan2(y, x)).sort((a, b) => a - b);

test('in calm water they are spread evenly along the inside of the wall, and swim round', () => {
  const guards = [0, 1, 2, 3].map(i => guard(i, 20 * i, 10)), at = angles(Base.planGuards([home(0)], guards, [], 0), guards), later = angles(Base.planGuards([home(0)], guards, [], 9000), guards);
  const gaps = at.map((a, i) => (i ? a - at[i - 1] : a - at.at(-1) + 2 * Math.PI));
  assert.ok(gaps.every(gap => Math.abs(gap - Math.PI / 2) < 0.35), `${gaps}`);
  for (const { to } of Base.planGuards([home(0)], guards, [], 0).values()) assert.ok(Math.abs(Math.hypot(to.x, to.y) - 124) < 1);
  assert.ok(at.every((a, i) => Math.abs(a - later[i]) > 0.1));
});

test('they gather on the side where danger is, but never all of them', () => {
  const guards = [0, 1, 2, 3, 4].map(i => guard(i, 100 * Math.cos(i), 100 * Math.sin(i))), plan = Base.planGuards([home(0)], guards, [foe(420, 0)], 3000);
  const near = guards.filter(g => plan.get(g).to?.x > 60).length;
  assert.ok(near >= 3, `${near} of 5`);
  assert.ok(guards.every(g => !plan.get(g).foe)); // It is 270 pixels off
});

test('whoever comes close is attacked by as many as it takes, the nearest first, while one stays back', () => {
  const guards = [guard(0, 120, 0), guard(1, 110, 40), guard(2, -120, 0), guard(3, 0, -120)];
  const weak = Base.planGuards([home(0)], guards, [foe(230, 0)], 0), strong = Base.planGuards([home(0)], guards, [foe(230, 0, { health: 200 })], 0), boss = Base.planGuards([home(0)], guards, [foe(230, 0, { variant: 'boss', health: 2000 })], 0);
  const fighting = (plan) => guards.filter(g => plan.get(g).foe).map(g => g.id).join();
  assert.deepEqual([fighting(weak), fighting(strong), fighting(boss).split(',').length], ['g0', 'g0,g1', 3]);
  assert.equal(fighting(Base.planGuards([home(0, 0, { atp: 0 })], guards, [foe(230, 0)], 0)), ''); // Without ATP they only look after themselves
});

test('the badly hurt keep to the middle', () => {
  const guards = [guard(0, 120, 0, { health: 9 }), guard(1, 0, 120)], plan = Base.planGuards([home(0)], guards, [foe(200, 0)], 0, { isFit: (g) => g.health > 20 });
  assert.ok(Math.hypot(plan.get(guards[0]).to.x, plan.get(guards[0]).to.y) < 60);
  assert.equal(plan.get(guards[1]).foe?.id, 'f200');
});

test('two bubbles that overlap have one edge, and nobody is sent into one of ours that rests there', () => {
  const homes = [home(0), home(220)], guards = [0, 1, 2, 3, 4, 5].map(i => guard(i, 40 * i, 20)), others = [{ x: 0, y: -124, radius: 30 }, { x: 220, y: 124, radius: 30 }];
  for (let now = 0; now < 60000; now += 2500) for (const { to } of Base.planGuards(homes, guards, [], now, { others }).values()) {
    assert.ok(!homes.some(p => Math.hypot(to.x - p.x, to.y - p.y) < 85), 'not in the middle');
    assert.ok(others.every(o => Math.hypot(to.x - o.x, to.y - o.y) >= 49), 'beside whoever rests');
  }
  const past = Base.pastOthers({ x: 0, y: 0 }, { x: 200, y: 0 }, [{ x: 80, y: 5, radius: 30 }]);
  assert.ok(Math.hypot(past.x - 80, past.y - 5) >= 46 && past.y < 0, 'past the shorter side');
  assert.deepEqual(Base.pastOthers({ x: 0, y: 0 }, { x: 200, y: 0 }, [{ x: 80, y: 90, radius: 30 }]), { x: 200, y: 0 });
});

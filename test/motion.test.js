// Others are shown where they are now, over whatever line. With a clock and a line made up here
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const Motion = require('../public/motion');
const { createMemory } = require('../public/memory');
const Terrain = require('../public/terrain');

let seed = 3;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
// Everything arrives in order, some of it late, and after a loss nothing for a while
function lineOf({ base, jitter, loss }) {
  let last = 0;
  return (sentAt) => (last = Math.max(last, sentAt + base + random() * jitter + (random() < loss ? 400 : 0)));
}
const SERVER_AHEAD = 81234;
function clockOver(line, seconds) {
  let here = 0;
  const clock = Motion.createClock(() => here), there = lineOf(line), back = lineOf(line);
  for (let asked = 0; asked < seconds * 1000; asked += 400) {
    const answered = there(asked);
    here = back(answered);
    clock.answer(asked, answered + SERVER_AHEAD);
  }
  return { clock, at: (ms) => { here = ms; return clock.now(); } };
}

describe('the clock of the server', () => {
  test('is known to a few ms, over a long and uneven line', () => {
    const { clock, at } = clockOver({ base: 85, jitter: 40, loss: 0.05 }, 12);
    assert.ok(clock.trip > 165 && clock.trip < 215, `${clock.trip}`);
    assert.ok(Math.abs(at(13000) - 13000 - SERVER_AHEAD) < 12, `${at(13000) - 13000 - SERVER_AHEAD}`);
  });
  test('is found again after a laptop was shut', () => {
    let here = 1000;
    const clock = Motion.createClock(() => here);
    for (let i = 0; i < 12; i++) { here += 100; clock.answer(here - 20, here - 10 + 500); }
    here += 100;
    clock.answer(here - 60, here - 30 + 3600500); // An hour has passed there and not here
    assert.ok(Math.abs(clock.now() - here - 3600500) < 30);
  });
  test('never lies before the news', () => {
    let here = 0;
    const clock = Motion.createClock(() => here);
    clock.heard(5000);
    assert.equal(clock.now(), 5000);
    here = 40;
    clock.heard(5025);
    assert.ok(clock.now() >= 5040);
  });
});

describe('others', () => {
  // One that swims in bends, told as the server does it, seen as a browser sees it. Silence: no news from the 3rd second on, for so long
  function watch(line, silence = 0) {
    const { at: clockAt } = clockOver(line, 6), arrive = lineOf(line), news = [], path = [];
    let x = 0, y = 0, vx = 0, vy = 0, told = null;
    for (let i = 0; i < 300; i++) {
      const now = i * Motion.STEP, way = 1.4 * Math.sin(i / 34), was = [vx, vy];
      vx = (vx + Math.cos(way) * 0.034) * 0.988;
      vy = (vy + Math.sin(way) * 0.034) * 0.988;
      x += vx;
      y += vy;
      path.push([x, y]);
      if (told && !Motion.isOff(told, x, y, now, 0.75)) continue;
      told = Motion.lineOf(x, y, vx, vy, vx - was[0], vy - was[1], now, Motion.STEP);
      if (now < 3000 || now > 3000 + silence) news.push([arrive(now), told]);
    }
    const one = {}, off = [], steps = [];
    let next = 0;
    for (let ms = 0; ms < 290 * Motion.STEP; ms += Motion.PICTURE) {
      const now = clockAt(ms) - SERVER_AHEAD;
      for (; next < news.length && news[next][0] <= ms; next++) Motion.tell(one, news[next][1], now);
      if (!one.line) continue;
      const before = one.easedX;
      Motion.follow(one, now, Motion.STEP);
      const [rx, ry] = path[Math.round(ms / Motion.STEP)];
      if (ms > 1500) { off.push(Math.hypot(one.easedX - rx, one.easedY - ry)); steps.push(Math.abs(one.easedX - before)); }
    }
    return { off: off.sort((a, b) => a - b), steps, news: news.length };
  }
  test('are shown where they are, not where they were', () => {
    const { off, news } = watch({ base: 85, jitter: 20, loss: 0.01 }); // Meanwhile it has swum some 9 pixels
    assert.ok(off[off.length >> 1] < 1.5, `off by ${off[off.length >> 1]}`);
    assert.ok(off.at(-1) < 9, `at most ${off.at(-1)}`);
    assert.ok(news < 90, `told ${news} times in ten seconds`);
  });
  test('swim on when the line falls silent, and nothing jerks when it is back', () => {
    const { steps } = watch({ base: 40, jitter: 10, loss: 0 }, 700);
    assert.ok(Math.min(...steps.slice(60, 160)) > 0.2, 'stood still');
    assert.ok(Math.max(...steps) < 6, `leapt ${Math.max(...steps)}`);
  });
  test('come to rest when nothing is heard of them any more', () => {
    const line = Motion.lineOf(0, 0, 2, 0, 0, 0, 0, Motion.STEP), at = (ms) => Motion.onLine(line, ms).x;
    assert.ok(at(900) > at(800) + 5);
    assert.ok(at(9000) - at(8000) < 0.1);
    assert.deepEqual(Motion.speedOn(line, 5000, Motion.STEP), { vx: 0, vy: 0 });
  });
  test('do not slide across the sea when they turn up somewhere else', () => {
    const one = {};
    Motion.tell(one, Motion.lineOf(0, 0, 0, 0, 0, 0, 0, 1), 0);
    Motion.tell(one, Motion.lineOf(40, 0, 0, 0, 0, 0, 10, 1), 10);
    assert.equal(one.easedX, 0);
    Motion.tell(one, Motion.lineOf(4000, 0, 0, 0, 0, 0, 20, 1), 20);
    assert.equal(one.easedX, 4000);
  });
});

describe('what was worked out', () => {
  test('is kept as long as it is in use, however much there is', () => {
    const memory = createMemory(10);
    memory.set('mine', 'a');
    memory.set('nothing', null);
    for (let i = 0; i < 500; i++) { memory.set(i, i); assert.equal(memory.get('mine'), 'a'); assert.equal(memory.get('nothing'), null); }
    assert.equal(memory.get(3), undefined);
    assert.ok(memory.size <= 20);
  });
  // Colonies in many places at once once brought the server to its knees: it built the same rocks over and over
  test('rock is not built again while somebody is there', () => {
    const places = Array.from({ length: 60 }, (_, i) => ({ x: Math.cos(i * 2.4) * 9000 * Math.sqrt(i + 1), y: Math.sin(i * 2.4) * 9000 * Math.sqrt(i + 1) }));
    const look = () => places.map(p => Terrain.structuresNear(p.x, p.y, 700));
    const first = look();
    assert.ok(first.flat().length > 40);
    for (let round = 0; round < 3; round++) look().forEach((found, i) => found.forEach((s, k) => assert.ok(s === first[i][k], `${s.id} was built again`)));
  });
});

// Cells join in squares. Bodies from before that, which were honeycombs, are laid out anew when they are loaded
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Database = require('better-sqlite3');
const Creature = require('../creature');
const { startServer, sleep } = require('./helpers');
const { SIDES, SLOT, stepsApart, keepsFree, wayOut } = require('../public/structures');

const HONEYCOMB = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
const old = (id, q, r, turn, more) => ({ id, type: 'cell', body: { id: 'B', q, r, turn }, ...more });
// As they lay in the water: at a heading, around a place
function afloat(cells, heading = 0.7, at = { x: 1000, y: -500 }) {
  for (const c of cells) {
    const { q, r, turn } = c.body, x = 29 * Math.sqrt(3) * (q + r / 2), y = 29 * 1.5 * r;
    Object.assign(c, { x: at.x + x * Math.cos(heading) - y * Math.sin(heading), y: at.y + x * Math.sin(heading) + y * Math.cos(heading), angle: heading + turn * Math.PI / 3 });
  }
  return cells;
}
const middleOf = (list) => ['x', 'y'].map(k => list.reduce((n, c) => n + c[k], 0) / list.length);

function checkBody(cells, what) {
  const slots = new Map(cells.map(c => [`${c.body.col},${c.body.row}`, c]));
  assert.equal(slots.size, cells.length, `${what}: one slot each`);
  const reached = new Set([cells[0]]);
  for (const c of reached) for (const o of cells) if (stepsApart(c.body, o.body) === 1) reached.add(o);
  assert.equal(reached.size, cells.length, `${what}: nobody falls off`);
  for (const c of cells) for (const side of keepsFree(c)) {
    const [dc, dr] = SIDES[(side + c.body.turn) % 4];
    assert.ok(!slots.has(`${c.body.col + dc},${c.body.row + dr}`), `${what}: nothing in the way of the stinger or tail of ${c.id}`);
  }
}

test('a body from before keeps all its cells, its place and its heading', () => {
  // As in the game: four cells with two stingers in front and two tails behind
  const cells = afloat([old('a', 0, 0, 0, { hasSword: true }), old('b', 0, 1, 0, { hasSword: true }), old('c', -1, 0, 0, { hasCellTail: true }), old('d', -1, 1, 0, { hasCellTail: true })]);
  const before = middleOf(cells), now = Creature.cleanAll(cells);
  checkBody(now, 'four cells');
  middleOf(now).forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 0.01));
  for (const c of now) assert.ok(Math.abs(c.angle - 0.7) < 1e-9, 'all of them still look ahead');
  const cols = now.map(c => c.body.col), rows = now.map(c => c.body.row);
  assert.deepEqual([Math.max(...cols) - Math.min(...cols), Math.max(...rows) - Math.min(...rows)], [1, 1], 'they make a square');
  for (const a of now) for (const b of now) assert.ok(Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - SLOT * Math.hypot(a.body.col - b.body.col, a.body.row - b.body.row)) < 0.01);
  assert.deepEqual(Creature.cleanAll(JSON.parse(JSON.stringify(now))).map(c => c.body), now.map(c => c.body), 'and it only happens once');
});

test('a new stinger or tail points out of the body, and best the way the others do', () => {
  const cell = (id, col, row, turn, more) => ({ id, type: 'cell', body: { id: 'B', col, row, turn }, ...more }), TAIL = { hasCellTail: true }, STING = { hasSword: true };
  const three = [cell('a', 0, 0, 0, TAIL), cell('b', 1, 0, 2, STING), cell('c', 0, 1, 0, TAIL)]; // It used to grow into a
  assert.equal(wayOut(three[1], three), 0);
  const row = [cell('a', 0, 0, 0), cell('b', 1, 0, 0, TAIL), cell('c', 2, 0, 0)];
  assert.ok([1, 3].includes(wayOut(row[1], row)));
  const pair = [cell('a', 0, 0, 0, TAIL), cell('b', 0, 1, 1, TAIL)];
  assert.equal(wayOut(pair[1], pair), 0, 'both push the same way');
  const cross = [cell('m', 0, 0, 1, STING), ...SIDES.map(([col, row], i) => cell(`n${i}`, col, row, 0))];
  assert.equal(wayOut(cross[0], cross), null, 'no side is free');
  for (let n = 0; n < 200; n++) { // Any body: whoever can turn it out does, and is then clear of everybody
    const cells = [cell('x', 0, 0, 0)];
    while (cells.length < 9) {
      const by = cells[(n * 7 + cells.length * 5) % cells.length].body, [dc, dr] = SIDES[(n + cells.length * 3) % 4], col = by.col + dc, spot = [col, by.row + dr];
      if (cells.some(c => c.body.col === spot[0] && c.body.row === spot[1])) { n += 0.25; continue; }
      cells.push(cell(`y${cells.length}`, ...spot, (n + cells.length) % 4 | 0, [{}, TAIL, STING, { ...TAIL, ...STING }][(n * 3 + cells.length) % 4 | 0]));
    }
    for (const c of cells) {
      const turn = wayOut(c, cells), blocked = (t) => keepsFree(c).some(side => { const [dc, dr] = SIDES[(side + t) % 4]; return stepsApart({ col: c.body.col + dc, row: c.body.row + dr }, c.body) === 1 && cells.some(o => o.body.col === c.body.col + dc && o.body.row === c.body.row + dr); });
      assert.equal(turn === null, [0, 1, 2, 3].every(blocked));
      if (turn !== null) assert.ok(!blocked(turn));
    }
  }
});

test('whatever somebody has built, nobody falls off', () => {
  let seed = 7;
  const dice = () => (seed = (seed * 48271) % 2147483647) / 2147483647, pick = (list) => list[Math.floor(dice() * list.length)];
  for (let n = 0; n < 400; n++) {
    const taken = new Map([['0,0', [0, 0]]]), many = 2 + Math.floor(dice() * 29);
    while (taken.size < many) { const [q, r] = pick([...taken.values()]), [dq, dr] = pick(HONEYCOMB); taken.set(`${q + dq},${r + dr}`, [q + dq, r + dr]); }
    const kinds = [{}, {}, { job: 'wall' }, { hasSword: true }, { hasCellTail: true }, { hasSword: true, hasCellTail: true }, { type: 'tadpole' }, { type: 'bacteria' }];
    const cells = afloat([...taken.values()].map(([q, r], i) => old(`c${i}`, q, r, Math.floor(dice() * 6), pick(kinds))), dice() * 6);
    const before = middleOf(cells), now = Creature.cleanAll(cells);
    assert.equal(now.filter(c => c.body).length, many, `body ${n}`);
    checkBody(now, `body ${n}`);
    middleOf(now).forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 0.1));
  }
});

test('two old bodies stay two, and a new one is left as it is', () => {
  const [a, b, c, d, e, f] = Creature.cleanAll([old('a', 0, 0, 0), old('b', 1, 0, 0), { ...old('c', 0, 0, 1), body: { id: 'C', q: 0, r: 0, turn: 1 } }, { ...old('d', 0, 1, 4), body: { id: 'C', q: 0, r: 1, turn: 4 } },
    { id: 'e', type: 'cell', body: { id: 'N', col: 3, row: 5, turn: 3 } }, { id: 'f', type: 'cell', body: { id: 'N', col: 3, row: 6, turn: 0 } }].map((o, i) => ({ x: i * 50, y: 0, ...o })));
  assert.deepEqual([a, b, c, d, e, f].map(o => o.body.id), ['B', 'B', 'C', 'C', 'N', 'N']);
  assert.deepEqual([e.body, f.body], [{ id: 'N', col: 3, row: 5, turn: 3 }, { id: 'N', col: 3, row: 6, turn: 0 }]);
});

test('a page that still thinks in honeycombs changes no body', () => {
  const known = Creature.clean({ id: 'a', type: 'cell', x: 0, y: 0, body: { id: 'N', col: 1, row: 2, turn: 0 } });
  assert.deepEqual(Creature.clean({ id: 'a', x: 5, body: { id: 'N', q: 4, r: 4, turn: 5 } }, known).body, known.body);
  assert.equal(Creature.clean({ id: 'b', type: 'cell', x: 0, y: 0, body: { id: 'N', q: 4, r: 4, turn: 5 } }).body, null);
});

test('who comes back to a colony that was saved as a honeycomb finds all of it, in one piece', async () => {
  const server = await startServer();
  try {
    const browser = server.browser(), at = { x: -52000, y: 31000 };
    await browser.ask('session');
    let window = await browser.play();
    const { name } = window.me.you;
    window.put(at.x, at.y, { food: 5 });
    await sleep(200);
    await window.close();
    const cells = afloat([old('a', 0, 0, 0, { hasSword: true, food: 3 }), old('b', 0, 1, 0, { hasSword: true }), old('c', -1, 0, 0, { job: 'wall' }), old('d', -1, 1, 0), old('e', -2, 1, 0, { hasCellTail: true }), old('f', -1, -1, 5, { hasProtector: true })], 0.4, at);
    await server.restart({}, (dir) => {
      const db = new Database(path.join(dir, 'rumpetroll.db')), saved = JSON.parse(db.prepare("SELECT data FROM saves WHERE kind = 'colony' AND name = ?").get(name).data);
      db.prepare("UPDATE saves SET data = ? WHERE kind = 'colony' AND name = ?").run(JSON.stringify({ ...saved, creatures: cells }), name);
      db.close();
    });
    window = await browser.play();
    const now = window.me.creatures;
    assert.deepEqual(now.map(c => c.id).sort(), ['a', 'b', 'c', 'd', 'e', 'f']);
    checkBody(now, 'the colony');
    assert.equal(now.find(c => c.id === 'a').food, 3);
    for (const a of now) for (const b of now) assert.ok(Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - SLOT * Math.hypot(a.body.col - b.body.col, a.body.row - b.body.row)) < 2, 'it lies there as it is joined');
    await window.close();
  } finally {
    await server.stop();
  }
});

// Creatures whose player is away swim about a little, and stay where they belong
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, sleep, until } = require('./helpers');
const Idling = require('../public/idling');
const { speedOf } = require('../public/structures');

const settle = (c, mates = [c]) => Idling.settle({ x: 500, y: 500, ...c }, mates, speedOf);

test('each goes its own way and never far', () => {
  const homes = ['a1', 'a2'].map(id => settle({ id, type: 'tadpole' })), swimmers = homes.map(() => ({ x: 500, y: 500, vx: 0, vy: 0 }));
  let farthest = 0, apart = 0, way = 0;
  for (let step = 0; step < 30 * 600; step++) { // Ten minutes
    swimmers.forEach((c, i) => {
      Object.assign(c, Idling.drift(c, Idling.goalOf(homes[i], step * 1000 / 30), 2));
      c.x += c.vx;
      c.y += c.vy;
      way += Math.hypot(c.vx, c.vy);
      farthest = Math.max(farthest, Math.hypot(c.x - 500, c.y - 500));
    });
    apart = Math.max(apart, Math.hypot(swimmers[0].x - swimmers[1].x, swimmers[0].y - swimmers[1].y));
  }
  assert.ok(farthest > 25 && farthest < Idling.ROOM.tadpole * 1.45, `${farthest}`);
  assert.ok(apart > 40, `${apart}`); // Ids that are nearly alike don't make them swim alike
  const speed = way / 2 / 600;
  assert.ok(speed > 8 && speed < 40, `${speed} px/s`);
});

test('joined cells want the same, and what holds still stays put', () => {
  const body = ['a', 'b', 'c'].map((id, col) => ({ id, type: 'cell', x: col * 49, y: 0, body: { id: 'B', col, row: 0, turn: 0 } }));
  const off = body.map(c => { const home = settle(c, body), goal = Idling.goalOf(home, 123456); return [goal.x - c.x, goal.y - c.y].map(n => n.toFixed(6)).join(); });
  assert.equal(new Set(off).size, 1);
  assert.equal(settle({ id: 'w', type: 'cell', job: 'wall' }).room, 0);
  body[1].job = 'wall';
  assert.equal(settle(body[0], body).room, 0); // Nor does what is joined to a wall
});

test('sleepers swim about when somebody is near, and lie where they were left after the server has started again', async () => {
  const server = await startServer();
  try {
    const browser = server.browser(), y = 70000;
    await browser.ask('session');
    const window = await browser.play(), name = window.me.you.name, first = window.me.creatures[0].id;
    window.say('report', { ids: [first, 'wall'], c: [{ id: first, x: 0, y, food: 3 }, { id: 'wall', type: 'cell', job: 'wall', x: 300, y, food: 1 }] });
    await sleep(100);
    await window.close();
    const other = await server.browser().play(), sleeper = (type) => other.sees(c => c.isIdlePlayer && c.ownerName === name && c.type === type);
    other.put(100, y + 900); // At the edge of a wide screen
    await until(() => sleeper('tadpole') && sleeper('cell'), 'the sleepers');
    const ways = [];
    for (let i = 0; i < 40; i++) { ways.push(Math.hypot(sleeper('tadpole').x, sleeper('tadpole').y - y)); await sleep(100); }
    assert.ok(Math.max(...ways) > 12 && Math.max(...ways) < 70, `${ways.map(Math.round)}`);
    assert.ok(Math.hypot(sleeper('cell').x - 300, sleeper('cell').y - y) < 1);
    assert.equal(sleeper('tadpole').home, undefined); // Nobody else's business
    await other.close();
    await sleep(300);
    await server.restart();
    const { me } = await browser.play();
    assert.deepEqual(me.creatures.map(c => [Math.round(c.x), Math.round(c.y)]), [[0, y], [300, y]]);
  } finally {
    await server.stop();
  }
});

test('nobody shoves a sleeping wall about, however many crowd around it', async () => {
  const server = await startServer({ env: { CHEATS: 'on' } });
  try {
    const browser = server.browser(), y = 70000;
    await browser.ask('session');
    const window = await browser.play(), name = window.me.you.name, first = window.me.creatures[0].id;
    window.say('report', { ids: [first, 'wall'], c: [{ id: first, x: -400, y, food: 3 }, { id: 'wall', type: 'cell', job: 'wall', x: 300, y, food: 1 }] });
    await sleep(100);
    await window.close();
    // Somebody swims round and round it, with swarms at their heels
    const other = await server.browser().play(), wall = () => other.sees(c => c.ownerName === name && c.job === 'wall');
    const swim = setInterval(() => { const a = Date.now() / 900; other.put(300 + 52 * Math.cos(a), y + 52 * Math.sin(a), { health: 60 }); }, 100);
    await until(wall, 'the wall');
    for (let i = 0; i < 3; i++) { other.say('spawnEvent', 'swarm'); await sleep(300); }
    await until(() => [...other.inSight.values()].some(c => c.variant === 'swarm' && Math.hypot(c.x - 300, c.y - y) < 60), 'the first at the wall', 20000);
    await sleep(3000);
    clearInterval(swim);
    assert.ok(Math.hypot(wall().x - 300, wall().y - y) < 1, `${wall().x - 300}, ${wall().y - y}`);
    await other.close();
  } finally {
    await server.stop();
  }
});

// What each player gets to see. A browser is told only about creatures, players and plankton
// within reach of its own creatures, and about those only what it can't know by itself: a
// creature that swims on as it did needs no words (public/motion.js). After every step of the
// sea everyone is told what is new. public/net.js puts the pieces together again.
const Motion = require('./public/motion');
const Biomes = require('./public/biomes');
const Landmarks = require('./public/landmarks');

const REACH = 2100, LOSE = 2400;     // Things come into sight this close, and go out of it this far
const CLOSE = 1300;                  // On most screens. Further off, news comes every eighth time
const LAZY = 8;
const LOOK_EVERY = 10;               // Steps between looks around for what has come or gone
const BACKED_UP = 12;                // Messages still waiting on a slow line: it gets the next one later, with all the news
const NEAR_ENOUGH = 0.75;            // Pixels browsers may be wrong by before they are told
const TURNED = 0.05;                 // The same for angles
const WATER_FOR = 300;               // So long the water around a wild creature counts as the same, in ms
const GAINS = 0.1;                   // Speed a wild creature can gain in a step by swimming

const NPC = 0, PLAYER = 1, CREATURE = 2;
// Of the moment: checked every tick. The other fields change rarely and are checked now and then
const LIVELY = ['health', 'provoked', 'calm', 'isTired', 'isSprinting', 'venomed', 'angle', 'act', 'grip', 'held', 'isTense', 'fuse', 'pulse', 'guards', 'mends'];
// Nobody else's business
const INTERNAL = new Set(['x', 'y', 'vx', 'vy', 'moveTarget', 'targetChangeTime', 'attackTarget', 'provokedBy', 'lastAttack', 'lastHit', 'lastMoveTime', 'chaseEnergy', 'maxChaseEnergy', 'tiredStartTime', 'expiresAt', 'asleepSince', 'originalCreatureId', 'spikedAt', 'group', 'jobWork', 'jobBusy', 'canHibernate', 'cellCapacityLevel', 'capacityLevel', 'line', 'home', 'hurtBy', 'ebb', 'isCovered', 'coveredAt', 'bareUntil']);

const isSame = (a, b) => a === b || (typeof a === 'object' && typeof b === 'object' && a && b && JSON.stringify(a) === JSON.stringify(b));
const short = (v, key) => (typeof v !== 'number' ? v : key === 'health' ? Math.ceil(v) : Math.round(v * 100) / 100);
const tenth = (v) => Math.round(v * 10) / 10, hundredth = (v) => Math.round(v * 100) / 100, thousandth = (v) => Math.round(v * 1000) / 1000;

module.exports = function createSight({ io, players, npcs, food, playerOf }) {
  const viewers = new Map(); // socket id → viewer
  const things = new Map();  // npc, player or creature → what was last told of it, and when
  let tick = 1, lastNumber = 0;

  // ---------- Things ----------
  function thingOf(key, kind, source, owner) {
    let t = things.get(key);
    if (!t) things.set(key, t = { key, kind, n: ++lastNumber, told: {}, at: {}, changed: 0, moved: 0, line: null, angle: 0, owner, checked: 0, usedAt: tick });
    t.source = source;
    return t;
  }
  function set(t, key, value) {
    if (value === false || value === null || value === 0 || value === '') value = undefined;
    if (isSame(t.told[key], value)) return;
    if (value === undefined) delete t.told[key];
    else t.told[key] = value;
    t.at[key] = t.changed = tick;
  }
  // How wild creatures get on: as fast as they swim, but in some waters it is harder, and currents carry them
  const waters = new WeakMap();
  const STILL = { pace: 1, x: 0, y: 0 };
  function waterAround(npc, time) {
    if (npc.variant === 'raider') return STILL; // Nothing stops those, see colonies.js
    let w = waters.get(npc);
    if (!w || time > w.until) {
      const flow = Landmarks.currentAt(npc.x, npc.y);
      waters.set(npc, w = { pace: Biomes.valueAt('speed', npc.x, npc.y), x: flow.x, y: flow.y, until: time + WATER_FOR });
    }
    return w;
  }
  // t.speeds: what it swam at in this step and the two before
  function lineOf(t, npc, time) {
    const w = waterAround(npc, time), [now, , before] = t.speeds;
    const [ax, ay] = Motion.swims((now[0] - before[0]) / 2, (now[1] - before[1]) / 2, GAINS);
    return Motion.lineOf(tenth(npc.x), tenth(npc.y), hundredth(now[0] * w.pace + w.x), hundredth(now[1] * w.pace + w.y), thousandth(ax * w.pace), thousandth(ay * w.pace), time, Motion.STEP);
  }
  // Where it is by now, for someone who hears of it only at this moment: x, y, speed, and what it
  // gains. Creatures of players have that per step of a browser, wild ones per step of the sea
  function placeOf({ line, kind }, time) {
    const step = kind === CREATURE ? Motion.PICTURE : Motion.STEP, { x, y } = Motion.onLine(line, time), { vx, vy } = Motion.speedOn(line, time, step);
    const isBent = time - line.at < Motion.BEND / 2, gain = (a) => (isBent ? thousandth(a * step * step) : 0);
    return [tenth(x), tenth(y), hundredth(vx), hundredth(vy), gain(line.ax), gain(line.ay)];
  }

  // Notes what is new about a thing, once a step at most
  function check(t, time) {
    if (t.checked === tick) return;
    const isFirst = !t.checked, all = isFirst || (tick + t.n) % LOOK_EVERY === 0;
    const s = t.source;
    t.checked = tick;
    if (t.kind === CREATURE) {
      if (t.seen === s && !isFirst) return; // Creatures are replaced as a whole when their browser reports
      t.seen = s;
      s.line ||= Motion.lineOf(s.x, s.y, 0, 0, 0, 0, time, 1);
      const angle = s.angle || 0, hasMoved = isFirst || s.line !== t.line; // Its browser only tells what others can't know
      if (hasMoved || Math.abs(angle - t.angle) > TURNED) Object.assign(t, { line: s.line, angle: hundredth(angle), moved: tick });
    } else if (t.kind === NPC) {
      const speed = [s.vx || 0, s.vy || 0];
      t.speeds = isFirst || time - t.checkedAt > 2 * Motion.STEP ? [speed, speed, speed] : [speed, t.speeds[0], t.speeds[1]];
      t.checkedAt = time;
      if (isFirst || Motion.isOff(t.line, s.x, s.y, time, NEAR_ENOUGH)) Object.assign(t, { line: lineOf(t, s, time), moved: tick });
    }
    if (t.kind === PLAYER) {
      if (!all) return;
      set(t, 'id', t.key.slice(0, -1)); // Not s.id: someone who goes on in another window has got a new one by then
      set(t, 'name', s.name);
      return;
    }
    if (all || t.kind === CREATURE) {
      for (const key in s) if (!INTERNAL.has(key) && !(t.kind === CREATURE && key === 'angle')) set(t, key, short(s[key], key));
      for (const key in t.told) if (!(key in s) && key !== 'of' && key !== 'i') set(t, key, undefined);
    } else for (const key of LIVELY) set(t, key, short(s[key], key));
  }

  // ---------- Viewers ----------
  const playerFor = (socket) => players[socket.id] || playerOf(socket.data.me.name);

  function join(socket) {
    viewers.set(socket.id, { socket, turn: viewers.size % LOOK_EVERY, eyes: [], near: new Map(), sent: new Map(), food: new Set(), isNew: true });
  }
  const leave = (socket) => viewers.delete(socket.id);

  // Where a player looks from: its creatures, those close together counted once
  function eyesOf(viewer) {
    const player = playerFor(viewer.socket);
    if (!player) return viewer.eyes;
    const spots = new Map([[`${Math.round(player.x / 300)},${Math.round(player.y / 300)}`, player]]);
    for (const c of player.creatures) {
      const key = `${Math.round(c.x / 300)},${Math.round(c.y / 300)}`;
      if (!spots.has(key)) spots.set(key, c);
    }
    return [...spots.values()].map(({ x, y }) => ({ x, y }));
  }
  const distanceTo = (eyes, x, y) => {
    let best = Infinity;
    for (const e of eyes) best = Math.min(best, Math.hypot(e.x - x, e.y - y));
    return best;
  };

  function lookAround(viewer) {
    viewer.eyes = eyesOf(viewer);
    const { eyes, sent } = viewer, near = new Map(), mine = playerFor(viewer.socket);
    const sees = (key, x, y) => {
      const d = distanceTo(eyes, x, y);
      return d < (sent.has(key) ? LOSE : REACH) && (d < CLOSE ? 2 : 1);
    };
    for (const id in npcs) {
      const npc = npcs[id], how = sees(id, npc.x, npc.y);
      if (how) near.set(id, [thingOf(id, NPC, npc), how]);
    }
    for (const id in players) {
      const p = players[id];
      if (p.isInactive || p.isDead || (p === mine && !viewer.socket.data.watches)) continue; // It knows its own best
      let front = null;
      p.creatures.forEach((c, i) => {
        const key = `${id}/${c.id}`, how = p === mine ? 2 : sees(key, c.x, c.y);
        if (!how) return;
        if (!front) near.set(`${id}/`, front = [thingOf(`${id}/`, PLAYER, p), 2]);
        const t = thingOf(key, CREATURE, c, front[0]);
        t.told.of = front[0].n;
        if (t.told.i !== i) { t.told.i = i; t.at.i = t.changed = tick; }
        near.set(key, [t, how]);
      });
    }
    viewer.near = near;
  }

  function lookForFood(viewer, message) {
    const { eyes } = viewer, gone = [], come = [];
    for (const id of viewer.food) {
      const f = food[id];
      if (f && distanceTo(eyes, f.x, f.y) < LOSE) continue;
      viewer.food.delete(id);
      gone.push(id);
    }
    for (const id in food) {
      if (viewer.food.has(id) || distanceTo(eyes, food[id].x, food[id].y) > REACH) continue;
      viewer.food.add(id);
      come.push(briefFood(food[id]));
    }
    if (come.length) message.f = come;
    if (gone.length) message.e = gone;
  }
  const briefFood = ({ spawnTime, rooted, ...f }) => ({ ...f, x: tenth(f.x), y: tenth(f.y), radius: short(f.radius), ...(f.ttl ? { ttl: Math.max(0, Math.round(f.ttl - (Date.now() - spawnTime))) } : {}) });

  // ---------- Telling ----------
  function tell(viewer, time) {
    const { socket, sent } = viewer, message = {};
    if (socket.conn.writeBuffer.length > BACKED_UP || !playerFor(socket)) return; // Its creatures are asleep: nobody is looking
    if (viewer.isNew || (tick + viewer.turn) % LOOK_EVERY === 0) {
      lookAround(viewer);
      lookForFood(viewer, message);
    }
    if (viewer.isNew) message.r = 1; // Forget what you knew
    viewer.isNew = false;

    const isLazy = (tick + viewer.turn) % LAZY !== 0;
    const come = [], moves = [], turns = [], news = [], gone = [];
    for (const [key, [t, how]] of viewer.near) {
      const last = sent.get(key);
      if (last?.t === t && how === 1 && isLazy) continue;
      if (t.kind === NPC ? npcs[key] !== t.source : t.kind === CREATURE && !players[key.slice(0, key.indexOf('/'))]) {
        const now = t.kind === NPC && npcs[key];
        if (!now) { viewer.near.delete(key); continue; }
        t.source = now;
      }
      if (t.kind === CREATURE) { // The latest report of it
        const c = players[key.slice(0, key.indexOf('/'))].creatures[t.told.i];
        if (c && key.endsWith(`/${c.id}`)) t.source = c;
      }
      check(t, time);
      t.usedAt = tick;
      if (last?.t !== t) {
        const [x, y, vx, vy, ax, ay] = t.line ? placeOf(t, time) : [];
        come.push([t.n, t.kind, { ...t.told, ...(t.line && { x, y, vx, vy, ax, ay }), ...(t.kind === CREATURE && { angle: t.angle }) }]);
      } else {
        if (t.moved > last.at) t.kind === CREATURE ? turns.push(t.n, ...placeOf(t, time), t.angle) : moves.push(t.n, ...placeOf(t, time));
        if (t.changed > last.at) {
          const now = {}, not = [];
          for (const k in t.at) if (t.at[k] > last.at) k in t.told ? now[k] = t.told[k] : not.push(k);
          news.push(not.length ? [t.n, now, not] : [t.n, now]);
        }
      }
      if (last && last.t === t) last.at = tick;
      else sent.set(key, { t, at: tick });
    }
    for (const [key, { t }] of sent) {
      if (viewer.near.has(key)) continue;
      sent.delete(key);
      gone.push(t.n);
    }
    if (come.length) message.a = come;
    if (moves.length) message.m = moves;
    if (turns.length) message.t = turns;
    if (news.length) message.c = news;
    if (gone.length) message.g = gone;
    for (const _ in message) return void socket.emit('sight', Object.assign(message, { s: Math.round(time) })); // s: when all that was so
  }

  // time: of the last step of the sea
  function look(time) {
    tick++;
    for (const viewer of viewers.values()) tell(viewer, time);
    if (tick % 900 === 0) for (const [key, t] of things) if (tick - t.usedAt > 200) things.delete(key);
  }

  // ---------- Things that happen somewhere ----------
  // Told to those who could see it
  function near(x, y, event, data, except) {
    for (const v of viewers.values()) if (v.socket !== except && distanceTo(v.eyes, x, y) < LOSE) v.socket.emit(event, data);
  }
  function foodCame(item) {
    const brief = briefFood(item);
    for (const v of viewers.values()) {
      if (v.isNew || distanceTo(v.eyes, item.x, item.y) > REACH) continue;
      v.food.add(item.id);
      v.socket.emit('foodSpawned', brief);
    }
  }
  function foodWent(data) {
    for (const v of viewers.values()) if (v.food.delete(data.foodId)) v.socket.emit('foodEaten', data);
  }
  function foodDrifted(moved) {
    for (const v of viewers.values()) {
      const seen = moved.filter(([id]) => v.food.has(id));
      if (seen.length) v.socket.emit('foodDrift', seen);
    }
  }

  function itemsDrifted(moved) {
    for (const v of viewers.values()) {
      const seen = moved.filter(([, x, y]) => distanceTo(v.eyes, x, y) < LOSE);
      if (seen.length) v.socket.emit('itemDrift', seen);
    }
  }

  return { join, leave, look, near, foodCame, foodWent, foodDrifted, itemsDrifted };
};

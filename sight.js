// What each player gets to see. A browser is told only about creatures, players and plankton
// within reach of its own creatures, and about those only what has changed since it was last
// told. public/net.js puts the pieces together again.
const TICK = 66;                     // Fifteen times a second
const REACH = 2100, LOSE = 2400;     // Things come into sight this close, and go out of it this far
const CLOSE = 1300;                  // On most screens. Further off, news comes every fourth time
const LOOK_EVERY = 5;                // Ticks between looks around for what has come or gone
const BACKED_UP = 6;                 // Messages still waiting on a slow line: it gets the next one later, with all the news

const NPC = 0, PLAYER = 1, CREATURE = 2;
// Of the moment: checked every tick. The other fields change rarely and are checked now and then
const LIVELY = ['health', 'provoked', 'isTired', 'isSprinting', 'venomed', 'angle', 'act', 'grip', 'isTense', 'fuse'];
// Nobody else's business
const INTERNAL = new Set(['x', 'y', 'vx', 'vy', 'moveTarget', 'targetChangeTime', 'attackTarget', 'provokedBy', 'lastAttack', 'lastHit', 'lastMoveTime', 'chaseEnergy', 'maxChaseEnergy', 'tiredStartTime', 'expiresAt', 'asleepSince', 'originalCreatureId', 'spikedAt', 'group', 'jobWork', 'jobBusy', 'canHibernate', 'cellCapacityLevel', 'capacityLevel']);

const isSame = (a, b) => a === b || (typeof a === 'object' && typeof b === 'object' && a && b && JSON.stringify(a) === JSON.stringify(b));
const short = (v, key) => (typeof v !== 'number' ? v : key === 'health' ? Math.ceil(v) : Math.round(v * 100) / 100);
const tenth = (v) => Math.round(v * 10) / 10;

module.exports = function createSight({ io, players, npcs, food, playerOf }) {
  const viewers = new Map(); // socket id → viewer
  const things = new Map();  // npc, player or creature → what was last told of it, and when
  let tick = 1, lastNumber = 0;

  // ---------- Things ----------
  function thingOf(key, kind, source, owner) {
    let t = things.get(key);
    if (!t) things.set(key, t = { key, kind, n: ++lastNumber, told: {}, at: {}, changed: 0, moved: 0, x: 0, y: 0, a: 0, b: 0, owner, checked: 0, usedAt: tick });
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
  // Notes what is new about a thing, once a tick at most
  function check(t) {
    if (t.checked === tick) return;
    const isFirst = !t.checked, all = isFirst || (tick + t.n) % LOOK_EVERY === 0;
    const s = t.source;
    t.checked = tick;
    if (t.kind === CREATURE) {
      const x = tenth(s.x), y = tenth(s.y), a = short(s.angle || 0);
      if (x !== t.x || y !== t.y || a !== t.a) { t.x = x; t.y = y; t.a = a; t.moved = tick; }
      if (t.seen === s && !isFirst) return; // Creatures are replaced as a whole when their browser reports
      t.seen = s;
    } else {
      const x = Math.round(s.x), y = Math.round(s.y), a = short(s.vx || 0), b = short(s.vy || 0);
      if (x !== t.x || y !== t.y || a !== t.a || b !== t.b) { t.x = x; t.y = y; t.a = a; t.b = b; t.moved = tick; }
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
  function tell(viewer) {
    const { socket, sent } = viewer, message = {};
    if (socket.conn.writeBuffer.length > BACKED_UP || !playerFor(socket)) return; // Its creatures are asleep: nobody is looking
    if (viewer.isNew || (tick + viewer.turn) % LOOK_EVERY === 0) {
      lookAround(viewer);
      lookForFood(viewer, message);
    }
    if (viewer.isNew) message.r = 1; // Forget what you knew
    viewer.isNew = false;

    const isLazy = (tick + viewer.turn) % 4 !== 0;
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
      check(t);
      t.usedAt = tick;
      if (last?.t !== t) {
        come.push([t.n, t.kind, { ...t.told, x: t.x, y: t.y, ...(t.kind === CREATURE ? { angle: t.a } : { vx: t.a, vy: t.b }) }]);
      } else {
        if (t.moved > last.at) t.kind === CREATURE ? turns.push(t.n, t.x, t.y, t.a) : moves.push(t.n, t.x, t.y, t.a, t.b);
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
    for (const _ in message) return void socket.emit('sight', message);
  }

  function look() {
    tick++;
    for (const viewer of viewers.values()) tell(viewer);
    if (tick % 450 === 0) for (const [key, t] of things) if (tick - t.usedAt > 100) things.delete(key);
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

  return { TICK, join, leave, look, near, foodCame, foodWent, foodDrifted, itemsDrifted };
};

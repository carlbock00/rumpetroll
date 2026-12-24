// Landmarks on the server: vents grow plankton, soup pools grow a guarded
// ribozyme (see guards.js).
// Where landmarks are comes from public/landmarks.js, shared with the browser.
const Landmarks = require('./public/landmarks');
const Terrain = require('./public/terrain');

const ACTIVE_RANGE = 1300;   // Landmarks this close to a player are "awake"
const VENT_MAX_FOOD = 6;     // Plankton a vent keeps around it
const VENT_START_FOOD = 4;   // ...and has waiting when someone comes near

// Vents must feed you slower than swimming around does (plankton in open water
// comes back at about 6 a minute), or camping beside one would be the best plan.
const VENT_PUFF = 20000;     // A hydrothermal vent makes one plankton this often
const BLOOM_PUFF = 15000;    // A bloom vent, too, after its opening burst
const BLOOM_BURST = 5;
const BLOOM_LIFE = 120000;   // Then it runs dry
const BLOOM_FOOD_TTL = 35000;
const TICK = 1000;

const LAIR_WAKE = 1400;
const FIRST_HEART = 's0,0';

module.exports = function createWorld(ctx) {
  const { io } = ctx;
  const blooms = new Map(); // object id → { x, y, nextAt, closesAt }
  const vents = new Map();  // landmark id → when it next makes plankton
  let nextBloom = 1;
  const soups = new Map(); // landmark id → { readyAt, itemId }
  const lairs = new Map();    // Heart id → its place, as guards.js wants it

  function awakeLandmarks() {
    const seen = new Map();
    for (const p of Object.values(ctx.players())) {
      if (p.isInactive || p.isIdle) continue;
      for (const l of Landmarks.landmarksNear(p.x || 0, p.y || 0, ACTIVE_RANGE)) seen.set(l.id, l);
    }
    return [...seen.values()];
  }

  function spawn(item) {
    const id = ctx.nextFoodId();
    ctx.food()[id] = { id, spawnTime: Date.now(), ...item };
    io.emit('foodSpawned', ctx.food()[id]);
    return id;
  }

  function puff(id, b) {
    const angle = Math.random() * Math.PI * 2, dist = 60 + Math.random() * 120;
    spawn({
      ...Terrain.clearSpot(b.x + Math.cos(angle) * dist, b.y + Math.sin(angle) * dist, 10), fromX: b.x, fromY: b.y,
      radius: 3 + Math.random() * 2, type: 'plankton', vent: id, ttl: BLOOM_FOOD_TTL * (0.8 + Math.random() * 0.4)
    });
  }

  // A bloom: a vent opens, bursts with plankton, then trickles until it runs dry
  // or someone breaks it for the mineral inside
  function openBloom(x, y) {
    const id = `b:${nextBloom++}`, closesAt = Date.now() + BLOOM_LIFE;
    const mineral = ['pyrite', 'sulfur', 'lime'][Math.floor(Math.random() * 3)];
    ctx.items.addObject({ id, kind: 'bloomVent', x, y, radius: 28, hp: 80, drops: { [mineral]: 1 }, seed: nextBloom * 37 % 1000, closesAt });
    const b = { x, y, nextAt: Date.now() + BLOOM_PUFF, closesAt };
    blooms.set(id, b);
    for (let i = 0; i < BLOOM_BURST; i++) puff(id, b);
    return { objectId: id, duration: BLOOM_LIFE };
  }

  // Room for something new: no rock, landmark, current, object or other bloom in the way
  const isClear = (x, y) => Terrain.distanceAt(x, y) > 70 && ![...blooms.values()].some(b => Math.hypot(b.x - x, b.y - y) < 700) && !Landmarks.objectsNear(x, y, 110).length && !Landmarks.landmarksNear(x, y, 0).some(l =>
    l.kind === 'current' ? Landmarks.currentPull(l, x, y) > 0 : Math.hypot(x - l.x, y - l.y) < (l.radius || 250) + 80);

  setInterval(() => {
    const now = Date.now();
    const food = ctx.food();
    const awake = awakeLandmarks();
    const soupState = {};

    for (const l of awake) {
      if (l.kind === 'vent') {
        const around = Object.values(food).filter(f => f.vent === l.id).length;
        const first = !vents.has(l.id);
        if (!first && now < vents.get(l.id)) continue;
        vents.set(l.id, now + VENT_PUFF);
        for (let i = around; i < (first ? VENT_START_FOOD : Math.min(around + 1, VENT_MAX_FOOD)); i++) {
          const angle = Math.random() * Math.PI * 2;
          const dist = Landmarks.KINDS.vent.plume + 25 + Math.random() * (Landmarks.KINDS.vent.feed - 90);
          spawn({
            ...Terrain.clearSpot(l.x + Math.cos(angle) * dist, l.y + Math.sin(angle) * dist, 10),
            fromX: l.x, fromY: l.y,
            radius: 3.5 + Math.random() * 2, type: 'plankton', vent: l.id, ttl: 90000
          });
        }
      } else if (l.kind === 'soup') {
        // One is waiting on the first visit; the next takes minutes, whether you stay or not
        if (!soups.has(l.id)) soups.set(l.id, { readyAt: now, itemId: null });
        const state = soups.get(l.id);
        if (state.itemId && !ctx.items.isLoose(state.itemId)) {
          state.itemId = null;
          state.readyAt = now + Landmarks.KINDS.soup.formTime;
        }
        if (ctx.items.isBroken(`${l.id}:n0`)) { // Beaten for good: no more guards, and nothing more to guard
          if (state.itemId) soupState[l.id] = 0;
          continue;
        }
        if (!state.itemId && now >= state.readyAt) {
          ctx.guards.revive(l.id);
          state.itemId = ctx.items.place('ribozyme', l.x, l.y, 60 * 60000, true);
        }
        ctx.guards.keep(l, now);
        if (state.itemId && ctx.guards.isCleared(l.id)) ctx.items.unseal(state.itemId);
        soupState[l.id] = state.itemId ? 0 : state.readyAt - now;
      }
    }
    // Whoever lives at the hearts of the great structures around the players
    const homes = new Set();
    for (const p of Object.values(ctx.players())) {
      if (p.isInactive || p.isIdle) continue;
      for (const h of Terrain.heartsNear(p.x, p.y, LAIR_WAKE)) {
        if (h.id === FIRST_HEART || h.kind === 'atoll') continue; // The first one is a gift, and only tadpoles fit into an atoll
        homes.add(h.id);
        if (!lairs.has(h.id)) lairs.set(h.id, { id: `heart:${h.id}`, kind: 'heart', x: h.x, y: h.y, radius: 34, aggro: 240, leash: 640, regroup: 120000 });
        ctx.guards.keep(lairs.get(h.id), now);
      }
    }
    for (const [id, l] of lairs) if (!homes.has(id)) {
      ctx.guards.rest(l.id);
      lairs.delete(id);
    }

    const awakeIds = new Set(awake.map(l => l.id));
    for (const id of soups.keys()) if (!awakeIds.has(id)) ctx.guards.rest(id);
    for (const id of vents.keys()) if (!awakeIds.has(id)) vents.delete(id);

    for (const [id, b] of blooms) {
      if (ctx.items.isBroken(id)) { // items.js clears the rubble
        blooms.delete(id);
      } else if (now >= b.closesAt) {
        blooms.delete(id);
        ctx.items.removeObject(id);
      } else if (now >= b.nextAt) {
        b.nextAt = now + BLOOM_PUFF;
        puff(id, b);
      }
    }

    // Plankton from vents decays on time (the normal clean-up only runs every 10 seconds)
    for (const item of Object.values(food)) {
      if (!item.vent || now < item.spawnTime + item.ttl) continue;
      delete food[item.id];
      io.emit('foodEaten', { foodId: item.id });
    }

    io.emit('soupState', soupState);
  }, TICK);

  // Currents carry plankton and other food. Browsers move it smoothly every
  // frame; once a second the server sends the true positions of what drifts.
  const DRIFT_TICK = 100;
  const FRAMES_PER_TICK = 60 * DRIFT_TICK / 1000; // Drift speeds are per 60fps frame
  let driftTicks = 0;
  setInterval(() => {
    const moved = [], isTold = ++driftTicks % 10 === 0;
    for (const item of Object.values(ctx.food())) {
      const flow = Landmarks.currentAt(item.x, item.y);
      if (!flow.x && !flow.y) continue;
      item.x += flow.x * FRAMES_PER_TICK;
      item.y += flow.y * FRAMES_PER_TICK;
      if (Terrain.distanceAt(item.x, item.y) < 9) Terrain.collide(item, 9);
      if (isTold) moved.push([item.id, Math.round(item.x * 10) / 10, Math.round(item.y * 10) / 10]);
    }
    if (moved.length) io.emit('foodDrift', moved);
  }, DRIFT_TICK);

  const isInReef = (x, y) => {
    const reef = Landmarks.reefAt(x, y);
    return !!reef && ctx.reefStands(reef);
  };

  return {
    openBloom,
    isClear,
    // Hunters (except the Leviathan) leave creatures in a reef alone
    isSheltered: (x, y, npc) => npc.variant !== 'boss' && isInReef(x, y),
    // Currents carry NPCs too
    // home: of a sleeper. Currents take that along, or it would swim against them all night
    drift(npc, home = npc.home) {
      const { x, y } = home || npc, flow = Landmarks.currentAt(x, y);
      npc.x += flow.x;
      npc.y += flow.y;
      if (home) { home.x += flow.x; home.y += flow.y; }
    }
  };
};

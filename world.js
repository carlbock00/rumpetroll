// Landmarks on the server: vents grow plankton, and now and then a bloom vent erupts; soup
// pools grow a guarded ribozyme (see guards.js).
// Where landmarks are comes from public/landmarks.js, shared with the browser.
const Landmarks = require('./public/landmarks');
const Terrain = require('./public/terrain');

const ACTIVE_RANGE = 1300;   // Landmarks this close to a player are "awake"
const VENT_MAX_FOOD = 6;     // Plankton a vent keeps around it
const VENT_START_FOOD = 4;   // ...and has waiting when someone comes near

// Vents must feed you slower than swimming around does (plankton in open water
// comes back at about 6 a minute), or camping beside one would be the best plan.
const VENT_PUFF = 20000;     // A hydrothermal vent makes one plankton this often
const BLOOM_PUFF = 15000;    // A bloom vent this often
const BLOOM_START = 5, BLOOM_MAX = 8; // So much is waiting around it, and that is the most
const BLOOM_TTL = 90000;
const ERUPTS_FOR = 120000, ERUPTION_PUFF = 2500; // While it erupts
const TICK = 1000;

const LAIR_WAKE = 1400;
const FIRST_HEART = 's0,0';

module.exports = function createWorld(ctx) {
  const { io } = ctx;
  const blooms = new Map(); // id → { x, y, nextAt, until: it erupts that long }, those with somebody near
  const vents = new Map();  // landmark id → when it next makes plankton
  const soups = new Map(); // landmark id → { readyAt, itemId }
  const lairs = new Map();    // Heart id → its place, as guards.js wants it

  function awakeLandmarks() {
    const seen = new Map();
    for (const p of ctx.places()) for (const l of Landmarks.landmarksNear(p.x, p.y, ACTIVE_RANGE)) seen.set(l.id, l);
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
      radius: 3 + Math.random() * 2, type: 'plankton', vent: id, ttl: BLOOM_TTL * (0.8 + Math.random() * 0.4)
    });
  }

  // A bloom: the closest bloom vent bursts with plankton for two minutes. null if there is none within reach
  function erupt({ x, y }) {
    const far = (b) => Math.hypot(b.x - x, b.y - y), b = Landmarks.bloomsNear(x, y, 3600).sort((a, b) => far(a) - far(b))[0];
    if (!b) return null;
    blooms.set(b.id, { x: b.x, y: b.y, nextAt: 0, until: Date.now() + ERUPTS_FOR });
    return { x: b.x, y: b.y, duration: ERUPTS_FOR };
  }
  function runBlooms(food, now) {
    const awake = new Set();
    for (const p of ctx.places()) for (const { id, x, y } of Landmarks.bloomsNear(p.x, p.y, ACTIVE_RANGE)) {
      awake.add(id);
      if (!blooms.has(id)) blooms.set(id, { x, y, nextAt: 0, isNew: true });
    }
    for (const [id, b] of blooms) {
      const isErupting = now < (b.until || 0);
      if (!awake.has(id)) { if (!isErupting) blooms.delete(id); continue; }
      if (now < b.nextAt) continue;
      b.nextAt = now + (isErupting ? ERUPTION_PUFF : BLOOM_PUFF);
      const around = Object.values(food).filter(f => f.vent === id).length;
      for (let i = around; i < (b.isNew ? BLOOM_START : isErupting ? around + 1 : Math.min(around + 1, BLOOM_MAX)); i++) puff(id, b);
      b.isNew = false;
    }
  }

  // Room for something new: no rock, landmark, current or object in the way
  const isClear = (x, y) => Terrain.distanceAt(x, y) > 70 && !Landmarks.bloomsNear(x, y, 500).length && !Landmarks.objectsNear(x, y, 110).length && !Landmarks.landmarksNear(x, y, 0).some(l =>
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
        if (ctx.items.isBroken(`${l.id}:n0`)) { // Until it has grown again there are no guards, and nothing to guard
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
    for (const p of ctx.places()) {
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

    runBlooms(food, now);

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
    erupt,
    isClear,
    // Hunters (except the Leviathan and an angry Behemoth) leave creatures in a reef alone
    isSheltered: (x, y, npc) => !['boss', 'behemoth', 'outrider'].includes(npc.variant) && isInReef(x, y),
    // Currents carry NPCs too
    // home: of a sleeper. Currents take that along, or it would swim against them all night
    drift(npc, home = npc.home) {
      if (npc.isCovered || npc.circle) return; // In a bubble the water is still
      const { x, y } = home || npc, flow = Landmarks.currentAt(x, y);
      npc.x += flow.x;
      npc.y += flow.y;
      if (home) { home.x += flow.x; home.y += flow.y; }
    }
  };
};

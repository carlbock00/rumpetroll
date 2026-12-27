// Guards. A soup pool has phages that gang up and two big sentinels. They circle
// their pool, attack together when a creature comes close, and lose interest when it
// gets away. A nest in the pool breeds them, and once they are all dead it can be
// broken. A few hours later it has grown again, and they with it. What they guard is placed by world.js.
// At the heart of a great structure lives a single Dickinsonia. It is slower than a
// tadpole and only hunts what it sees, so it can be lured off and slipped past.
const Terrain = require('./public/terrain');

const AGGRO = 320;            // Coming this close to the middle of a pool angers all its guards
const LEASH = 680;            // They hunt no further from it than this
const REGROUP = 30000;        // Dead guards return once the pool has been left alone this long
const PHAGES = 10;
const POSTS = { soup: [...Array(PHAGES).fill('phage'), 'sentinel', 'sentinel'], heart: ['dickinsonia'] };
const TRAIL = 2500;           // It searches this long for what slipped behind a rock
const STYLE = {
  phage: { speed: 1.5, orbit: 60, contact: 14 },
  sentinel: { speed: 1.05, orbit: 20, contact: 24, pierce: true }, // Bites through a Protector's armour
  dickinsonia: { speed: 0.88, contact: 24 }
};

module.exports = function createGuards(ctx) {
  const pools = new Map();    // landmark or heart id → { l, posts: [{ kind, id, dead }], angry, sawAt, quietSince }
  const postOf = new Map();   // guard id → { pool, post, index }

  // Creatures the guards may hunt. A reef hides them, as from any hunter, and in the circle of a Protector they are
  // left alone, unless their player has just struck one of the garrison
  function preyNear(l, pool) {
    const prey = [];
    for (const [playerId, p] of Object.entries(ctx.players())) {
      if (p.isInactive || p.isIdle || p.isDead || p.testMode) continue;
      for (const c of p.creatures?.length ? p.creatures : [p]) {
        if (Math.hypot(c.x - l.x, c.y - l.y) < (l.leash || LEASH) && !ctx.isSheltered(c.x, c.y, {}) && !ctx.leavesAlone(pool?.struck || {}, p, c.id)) prey.push({ playerId, c });
      }
    }
    return prey;
  }

  // Once a second for a pool with players around
  function keep(l, now) {
    let pool = pools.get(l.id);
    if (!pool) {
      pool = { l, posts: POSTS[l.kind].map(kind => ({ kind, id: null, dead: false })), angry: false, sawAt: 0, quietSince: now };
      pools.set(l.id, pool);
    }
    if (pool.angry || preyNear(l, pool).length) pool.quietSince = now;
    if ((l.kind === 'heart' || !isCleared(l.id)) && now - pool.quietSince > (l.regroup || REGROUP)) pool.posts.forEach(p => { p.dead = false; });
    pool.posts.forEach((post, index) => {
      if (post.dead || ctx.npcs()[post.id]) return;
      const at = station(pool, post, index, now);
      const npc = ctx.spawnVariant(post.kind, at.x, at.y);
      npc.pool = l.id;
      post.id = npc.id;
      postOf.set(npc.id, { pool, post, index });
    });
  }

  // No one is around: put them away. A half-beaten garrison is whole next time
  function rest(poolId) {
    const pool = pools.get(poolId);
    if (!pool) return;
    const cleared = isCleared(poolId);
    for (const post of pool.posts) {
      delete ctx.npcs()[post.id];
      postOf.delete(post.id);
      post.id = null;
      if (!cleared) post.dead = false;
    }
    pool.angry = false;
  }

  const isCleared = (poolId) => !!pools.get(poolId) && pools.get(poolId).posts.every(p => p.dead);
  function revive(poolId) {
    pools.get(poolId)?.posts.forEach(p => { p.dead = false; });
  }

  // A Dickinsonia drifts to and fro beside the strand it lives with, clear of rock and lava
  function bedOf(l, now) {
    if (!l.beds) {
      const round = [...Array(16)].map((_, k) => ({ x: l.x + Math.cos(k / 8 * Math.PI) * 48, y: l.y + Math.sin(k / 8 * Math.PI) * 48 }));
      const fits = round.map(p => Terrain.distanceAt(p.x, p.y) >= 34 && Terrain.heatAt(p.x, p.y) < 0.12);
      const first = Math.max(0, fits.findIndex((ok, k) => ok && !fits[(k + 15) % 16])); // Start of a stretch without gaps
      l.beds = [];
      for (let k = 0; k < 16 && fits[(first + k) % 16]; k++) l.beds.push(round[(first + k) % 16]);
      if (!l.beds.length) l.beds.push(Terrain.clearSpot(l.x, l.y, 34));
    }
    const n = l.beds.length, at = Math.floor(now / 2600) % (2 * n);
    return l.beds[at < n ? at : 2 * n - 1 - at];
  }

  // Where a guard belongs when nothing is going on: slowly circling the pool
  function station(pool, post, index, now) {
    if (post.kind === 'dickinsonia') return bedOf(pool.l, now);
    const sentinel = post.kind === 'sentinel';
    const angle = sentinel ? index * Math.PI + now / 9000 : index / PHAGES * Math.PI * 2 - now / 5000;
    const dist = pool.l.radius + STYLE[post.kind].orbit + (sentinel ? 0 : (index % 2) * 30);
    return { x: pool.l.x + Math.cos(angle) * dist, y: pool.l.y + Math.sin(angle) * dist };
  }

  // One step of a guard, in place of the normal creature behaviour
  function step(npc, now) {
    const entry = postOf.get(npc.id);
    if (!entry) {
      delete ctx.npcs()[npc.id];
      return;
    }
    const { pool, post, index } = entry, { l } = pool, style = STYLE[post.kind];

    // The whole garrison shares its mood
    const isStruck = now - npc.lastHit < 300 || npc.lastHit > (pool.struck?.lastHit || 0); // Also if the server was held up just then
    if (npc.lastHit > (pool.struck?.lastHit || 0)) pool.struck = { provokedBy: npc.provokedBy, lastHit: npc.lastHit };
    const prey = preyNear(l, pool), lair = l.kind === 'heart';
    const seen = (c, range) => Math.hypot(c.x - npc.x, c.y - npc.y) < range && Terrain.sees(npc, c);
    if (isStruck) pool.angry = true;
    else if (!pool.angry) pool.angry = prey.some(({ c }) => (lair ? seen(c, l.aggro) : Math.hypot(c.x - l.x, c.y - l.y) < AGGRO));
    if (lair && pool.angry) {
      if (isStruck || prey.some(({ c }) => seen(c, l.leash))) pool.sawAt = now;
      else if (now - pool.sawAt > TRAIL) pool.angry = false;
    }
    if (!prey.length) pool.angry = false;
    npc.provoked = pool.angry;

    let target = null, best = Infinity;
    if (pool.angry) for (const p of prey) {
      const dist = Math.hypot(p.c.x - npc.x, p.c.y - npc.y);
      if (dist < best) { best = dist; target = p; }
    }

    const speed = ctx.moveSpeed * style.speed;
    if (target) {
      const { c, playerId } = target;
      const via = Terrain.headFor(npc, c, npc.radius, 400, now);
      const course = Math.atan2(via.y - npc.y, via.x - npc.x);
      const touching = npc.radius + (c.radius || 9) + style.contact;
      if (best > touching * 0.8) {
        npc.vx += Math.cos(course) * speed;
        npc.vy += Math.sin(course) * speed;
      }
      if (best < touching) ctx.strike(npc, c, { of: playerId, damage: ctx.damageOf(npc) * (c.type === 'cell' ? ctx.cellResistance : 1), pierce: style.pierce, reach: touching });
    } else {
      const at = station(pool, post, index, now);
      const dx = at.x - npc.x, dy = at.y - npc.y, dist = Math.hypot(dx, dy) || 1;
      const push = speed * Math.min(1, dist / 60);
      npc.vx += dx / dist * push;
      npc.vy += dy / dist * push;
      if (dist < 60) { npc.vx *= 0.95; npc.vy *= 0.95; }
      npc.health = Math.min(npc.maxHealth, npc.health + npc.maxHealth * 0.01);
    }

    // Keep from piling up on one spot, so they surround you
    for (const other of pool.posts) {
      const o = other.id !== npc.id && ctx.npcs()[other.id];
      if (!o) continue;
      const dx = npc.x - o.x, dy = npc.y - o.y, dist = Math.hypot(dx, dy) || 1, room = npc.radius + o.radius + 5;
      if (dist < room) {
        npc.x += dx / dist * (room - dist) * 0.4;
        npc.y += dy / dist * (room - dist) * 0.4;
      }
    }

    npc.vx *= ctx.friction;
    npc.vy *= ctx.friction;
    const pace = ctx.paceAt(npc.x, npc.y);
    npc.x += npc.vx * pace;
    npc.y += npc.vy * pace;
  }

  function died(npc) {
    const entry = postOf.get(npc.id);
    if (!entry) return;
    entry.post.dead = true;
    entry.post.id = null;
    postOf.delete(npc.id);
  }

  return { keep, rest, step, died, isCleared, revive };
};

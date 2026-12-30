// Wild animals with ways of their own. Some are dangerous: one hunts cells, bites and is gone
// again, one shoots from a distance, one lies in wait on the rocks, one bursts, one is peaceful
// until it is struck, and splits when it is beaten. Others harm nobody. Here is which of them
// live where, and what they do each step.
// Their bodies are in expansion.js (VARIANTS), their strikes in public/strikes.js, their looks
// in public/wildlife.js. What they do to a player's creature is decided in its owner's browser.
const Biomes = require('./public/biomes');
const Terrain = require('./public/terrain');
const Strikes = require('./public/strikes');
const createBehemoth = require('./behemoth');

const { PI, sin, cos, atan2, hypot, min, max, floor, sqrt, random } = Math, TAU = PI * 2;
const STEP = 1 / 30;              // Seconds, as in public/motion.js
const REGROWTH = 0.015;           // Health per step, like other wild creatures

// ---------- Who lives where ----------
const RANGE = 1800;               // A player's neighbourhood
const UNSEEN = 950, FARTHEST = 1500; // Newcomers turn up this far from the players
const NOVICE = 3;                 // Up to this colony level the open ocean holds none of the dangerous ones
// Groups in a neighbourhood, and how often it is which kind. Hunters only come where there are cells
const HOMES = {
  open: { calm: 2, foes: 2, hunters: 1, kinds: { grazer: 2, glimmer: 3, bell: 2, cleaner: 1, burster: 2, snare: 2, amoeba: 1, harpooner: 1 } },
  shallows: { calm: 3, foes: 2, hunters: 1, kinds: { grazer: 3, glimmer: 3, cleaner: 2, bell: 1, snare: 3, burster: 2, amoeba: 1 } },
  rift: { calm: 1, foes: 3, hunters: 0, kinds: { grazer: 1, glimmer: 1, burster: 4, harpooner: 2 } }, // Wounds hardly heal there
  ice: { calm: 2, foes: 2, hunters: 1, kinds: { bell: 3, grazer: 2, harpooner: 3, snare: 1, amoeba: 1 } },
  abyss: { calm: 2, foes: 3, hunters: 1, kinds: { bell: 4, glimmer: 3, amoeba: 3, harpooner: 2, burster: 1 } },
  lostcity: { calm: 2, foes: 2, hunters: 1, kinds: { cleaner: 3, glimmer: 2, bell: 1, snare: 3, harpooner: 2 } },
  gardens: { calm: 3, foes: 2, hunters: 1, kinds: { grazer: 3, cleaner: 2, glimmer: 2, bell: 1, amoeba: 3, snare: 2 } },
  iron: { calm: 1, foes: 3, hunters: 1, kinds: { grazer: 2, bell: 1, burster: 3, harpooner: 2, amoeba: 2 } },
  anemones: { calm: 4, foes: 2, hunters: 1, kinds: { cleaner: 4, glimmer: 4, grazer: 1, snare: 3, amoeba: 1, burster: 1 } }
};
const SIZES = { burster: [1, 2], grazer: [3, 4], glimmer: [7, 9], cleaner: [3, 4] }; // Of a group. The others live alone
const CALM = ['grazer', 'glimmer', 'bell', 'cleaner'], FOES = ['burster', 'snare', 'amoeba', 'harpooner'];
const KINDS = [...CALM, ...FOES, 'hunter'];
const sideOf = (kind) => (CALM.includes(kind) ? 'calm' : kind === 'hunter' ? 'hunters' : kind === 'behemoth' ? 'giants' : 'foes');
const EMPTY = { calm: 60000, foes: 75000, hunters: 240000, giants: 0 }; // Once a group is dead, nobody takes its place for so long
const HUNTERS_COME = Number(process.env.HUNTERS_COME || 0.4); // Often no hunter comes where there is room for one, and it stays empty for that time

// ---------- What they do ----------
// Speeds in pixels a second. A player's tadpole does 168, a plain cell 67.
// The hunter darts in from where a cell can't strike at it, and bites. It hangs on for a moment, in
// ms: whoever strikes back at once often gets it. Then it is off. If it misses it reels. Its bites come
// so far apart that a plain cell slowly loses, while one that heals better makes up for them in between
const HUNT = { sees: 560, loses: 950, ring: 245, roam: 42, stalk: 130, charge: 250, dart: 106, hangsOn: [0, 370], off: 300, away: 240, flight: 1000, every: [4900, 5500], patience: 3500, heals: 0.04 };
const CRAWL = { amoeba: { sees: 460, loses: 460, speed: 52 }, amoebaHalf: { sees: 500, loses: 500, speed: 66 }, amoebaQuarter: { sees: 520, loses: 520, speed: 88 } };
const TEMPER = 12000; // So long after the last blow an amoeba is still angry
const SPLITS = { amoeba: 'amoebaHalf', amoebaHalf: 'amoebaQuarter' };
const SHOOT = { sees: 470, loses: 700, near: 230, far: 340, speed: 52, draw: 620, every: [2700, 3500], lead: [0.2, 1] };
const DART = { speed: 200, reach: 560 };
const SNARE = { reach: 76, tense: 380, hold: 9000, rest: 3600, far: 170 };
// It stops to swell up. A tadpole is slow to get going, but if it leaves within a second, it gets away
const BURST = { sees: 430, loses: 640, speed: 98, near: 94, fuse: 1800, radius: 100, wild: 46, chain: 700 };
const GRAZE = { speed: 24, flee: 122, panic: 5500, spread: 95, bite: 5000, full: 52000 };
const SHOAL = { speed: 34, shy: 115, flight: 270, gains: 0.42 }; // gains: how much faster it can get in a step
const CLEAN = { sees: 330, below: 0.9, scared: 9000 };

const between = ([from, to]) => from + random() * (to - from);
const angleTo = (a, b) => atan2(b.y - a.y, b.x - a.x);
const distanceBetween = (a, b) => hypot(a.x - b.x, a.y - b.y);

module.exports = function createWildlife(ctx) {
  const { combat } = ctx;
  const minds = new Map();        // npc id → what it is up to. Not on the npc, which browsers get to see
  const groups = new Set();       // { kind, side, x, y, members: [npc ids] }
  let graves = [];                // Places that stay empty for now: { side, x, y, until }

  function join(group, npc) {
    const mind = { group, seed: random() * TAU, lookAt: 0 };
    group.members.push(npc.id);
    minds.set(npc.id, mind);
    return mind;
  }
  const newGroup = (kind, { x, y }) => { const g = { kind, side: sideOf(kind), x, y, members: [] }; groups.add(g); return g; };
  function leave(npc) {
    const m = minds.get(npc.id);
    if (!m) return;
    m.group.members = m.group.members.filter(id => id !== npc.id);
    minds.delete(npc.id);
    release(npc, m);
    if (m.group.members.length || !groups.delete(m.group)) return;
    graves.push({ side: m.group.side, x: npc.x, y: npc.y, until: Date.now() + EMPTY[m.group.side] * (0.8 + random() * 0.5) });
  }

  // ---------- Settling ----------
  function pick(side, biome) {
    const kinds = Object.entries(HOMES[biome].kinds).filter(([kind]) => sideOf(kind) === side);
    let left = random() * kinds.reduce((sum, [, often]) => sum + often, 0);
    return kinds.find(([, often]) => (left -= often) < 0)?.[0];
  }
  // A place on the edge of a rock, and which way is off it
  function ledgeNear(at, room, tries = 26, wide = 400) {
    for (let i = 0; i < tries; i++) {
      const p = { x: at.x + (random() * 2 - 1) * wide, y: at.y + (random() * 2 - 1) * wide };
      for (let k = 0; k < 10; k++) {
        const d = Terrain.distanceAt(p.x, p.y), n = d < Terrain.FAR && Terrain.normalAt(p.x, p.y);
        if (!n) break;
        if (Math.abs(d - room) < 1.5) {
          if (Terrain.heatAt(p.x, p.y) > 0.1 || !Terrain.freeLine(p.x, p.y, p.x + n.x * 90, p.y + n.y * 90, 12)) break;
          return { ...p, angle: atan2(n.y, n.x) };
        }
        p.x += n.x * (room - d);
        p.y += n.y * (room - d);
      }
    }
    return null;
  }

  function place(kind, at) {
    const group = newGroup(kind, at), size = Math.round(between(SIZES[kind] || [1, 1]));
    for (let i = 0; i < size; i++) {
      const far = 26 * sqrt(i), spot = i ? Terrain.clearSpot(at.x + cos(i * 2.4) * far, at.y + sin(i * 2.4) * far, 20) : at;
      const npc = ctx.spawnVariant(kind, spot.x, spot.y);
      if (at.angle !== undefined) npc.angle = at.angle;
      join(group, npc);
    }
    return group;
  }
  function settle(side, player, players, isArriving) {
    const nearest = isArriving && side !== 'hunters' ? (side === 'calm' ? 420 : 750) : UNSEEN;
    for (let i = 0; i < 16; i++) {
      const a = random() * TAU, far = nearest + random() * (FARTHEST - nearest);
      let at = Terrain.clearSpot(player.x + cos(a) * far, player.y + sin(a) * far, 60);
      const kind = side === 'hunters' ? 'hunter' : pick(side, Biomes.idAt(at.x, at.y));
      if (!kind || (kind !== 'snare' && !ctx.isClear(at.x, at.y))) continue;
      if (kind === 'snare') at = ledgeNear(at, ctx.radiusOf(kind) + 1);
      if (at && players.every(p => distanceBetween(p, at) >= (p === player ? nearest : UNSEEN))) return place(kind, at);
    }
    return null;
  }
  const hasCells = (player) => player.creatures.some(c => c.type === 'cell');
  function wanted(side, player, players) {
    const biome = Biomes.idAt(player.x, player.y);
    if (side === 'hunters' && !hasCells(player)) return 0;
    if (side === 'foes' && biome === 'open' && players.some(p => distanceBetween(p, player) < RANGE && ctx.levelOf(p.name) <= NOVICE)) return 0;
    return HOMES[biome][side];
  }

  // Every few seconds. arriving: players who were somewhere else a moment ago
  function tend(players, arriving) {
    const now = Date.now(), npcs = ctx.npcs();
    for (const id of minds.keys()) if (!npcs[id]) minds.delete(id);
    for (const g of groups) {
      g.members = g.members.filter(id => npcs[id]);
      if (!g.members.length) groups.delete(g);
      else for (const axis of ['x', 'y']) g[axis] = g.members.reduce((sum, id) => sum + npcs[id][axis], 0) / g.members.length;
    }
    graves = graves.filter(g => g.until > now);
    for (const player of players) {
      const isArriving = arriving.has(player);
      for (const side of ['calm', 'foes', 'hunters']) {
        const here = [...groups, ...graves].filter(g => g.side === side && distanceBetween(g, player) < RANGE).length;
        for (let left = min(isArriving ? 9 : 1, wanted(side, player, players) - here); left > 0; left--) {
          if (side === 'hunters' && random() > HUNTERS_COME) graves.push({ side, x: player.x, y: player.y, until: now + EMPTY.hunters * (0.6 + random() * 0.8) });
          else settle(side, player, players, isArriving);
        }
      }
    }
    giants.tend(players);
  }

  // A cheat: one of these, close by
  function call(player, kind) {
    if (kind === 'behemoth') return giants.comeBy(player, 480, 640);
    if (!KINDS.includes(kind)) return;
    const a = random() * TAU, near = { x: player.x + cos(a) * 400, y: player.y + sin(a) * 400 };
    let at = kind !== 'snare' && Terrain.clearSpot(near.x, near.y, 60);
    for (let wide = 300; !at && wide < 5000; wide *= 1.7) at = ledgeNear(player, ctx.radiusOf(kind) + 1, 60, wide); // The nearest rock
    if (at) place(kind, at);
  }

  // ---------- Swimming ----------
  // Bends its way towards an angle. grip: how quickly it does
  function steer(npc, angle, speed, grip) {
    npc.vx += (cos(angle) * speed * STEP - npc.vx) * grip;
    npc.vy += (sin(angle) * speed * STEP - npc.vy) * grip;
  }
  const swimTo = (npc, goal, speed, grip, now) => steer(npc, angleTo(npc, Terrain.headFor(npc, goal, npc.radius, 500, now)), speed, grip);
  // The same towards a speed along x and y. most: what it can gain in a step. Whoever watches from
  // far away sees where it will be, but no sudden leap can be foreseen (public/motion.js)
  function glide(npc, vx, vy, grip, most) {
    const gx = (vx * STEP - npc.vx) * grip, gy = (vy * STEP - npc.vy) * grip, k = min(1, most / max(1e-9, hypot(gx, gy)));
    npc.vx += gx * k;
    npc.vy += gy * k;
  }
  function coast(npc, drag = 0.94) {
    npc.vx *= drag;
    npc.vy *= drag;
  }
  // Whether somebody has struck it since it last looked. Not by how long ago that was: the server may have been held up
  function wasStruck(npc, m) {
    if (!(npc.lastHit > (m.noticed || 0))) return false;
    m.noticed = npc.lastHit;
    return true;
  }
  function roam(npc, m, now, speed) {
    if (!m.goal || now > m.goalUntil || distanceBetween(npc, m.goal) < 30) {
      for (let i = 0; i < 6; i++) {
        const a = random() * TAU, far = 120 + random() * 240;
        m.goal = { x: npc.x + cos(a) * far, y: npc.y + sin(a) * far };
        if (Terrain.freeLine(npc.x, npc.y, m.goal.x, m.goal.y, npc.radius)) break;
      }
      m.goalUntil = now + 5000 + random() * 5000;
    }
    steer(npc, angleTo(npc, m.goal), speed, 0.05);
  }
  // It has bumped into something it can't get through: on it goes, another way
  function turnAway(npc, to, now) {
    const m = minds.get(npc.id);
    if (!m) return;
    const way = angleTo(npc, to);
    Object.assign(m, { goal: to, goalUntil: now + 4000, way, turnAt: now + 1500 });
    if (m.group.way !== undefined) Object.assign(m.group, { way, turnAt: now + 1500 });
  }
  // Straight on, a little to and fro, and round whatever is in the way
  function wander(thing, m, now, radius) {
    if (now < (m.turnAt || 0)) return;
    m.turnAt = now + 700 + random() * 900;
    m.way = Terrain.openAngle(thing.x, thing.y, (m.way ?? random() * TAU) + (random() - 0.5) * 0.9, 170, radius);
  }

  // ---------- Players' creatures ----------
  // The nearest within range that fits, and whose it is. A reef hides them, as from any hunter, and in the circle
  // of a Protector they are left alone
  function nearest(npc, range, fits) {
    let best = null;
    const players = ctx.players();
    for (const playerId in players) {
      const p = players[playerId], realm = p.realm;
      if (p.isInactive || p.isIdle || p.isDead || p.testMode || !realm) continue;
      if (npc.x < realm.left || npc.x > realm.right || npc.y < realm.top || npc.y > realm.bottom) continue;
      for (const c of p.creatures) {
        const dist = distanceBetween(c, npc);
        if (dist < range && (!best || dist < best.dist) && (!fits || fits(c, playerId, p)) && !ctx.isSheltered(c.x, c.y, npc) && !ctx.leavesAlone(npc, p, c.id)) best = { c, playerId, dist };
      }
    }
    return best;
  }
  const creatureOf = ({ playerId, id }) => ctx.players()[playerId]?.creatures.find(c => c.id === id);
  // Whoever goes with a cell is left alone, as by wild cells. The cell itself is not
  const isFairGame = (c, playerId, player) => c.type === 'cell' || !ctx.withCell(player.creatures).has(c.id);
  // The nearest it can make out. It doesn't see far in murky water, nor into a thicket
  const makesOut = (npc, range, now, fits) => nearest(npc, range * ctx.sightOf(npc, now), (c, playerId, player) => distanceBetween(c, npc) < range * ctx.sightOf(c, now) && fits(c, playerId, player));
  // Whom it is after. It keeps on for a while when that one slips behind a rock
  function preyOf(npc, m, now, { sees, loses }, fits = isFairGame) {
    const prey = makesOut(npc, m.isAfter ? loses : sees, now, fits);
    if (prey && Terrain.sees(npc, prey.c)) m.sawAt = now;
    m.isAfter = !!prey && now - (m.sawAt || 0) < 2500;
    return m.isAfter ? prey : null;
  }

  // ---------- The hunter ----------
  // Only one at a time goes for a cell, or for a body of joined cells
  const hunted = new Map(); // body or cell → the hunter's id
  const keyOf = (c, playerId) => `${playerId}/${c.body?.id || c.id}`;
  function release(npc, m) {
    if (m.key && hunted.get(m.key) === npc.id) hunted.delete(m.key);
    m.key = null;
  }
  const isFree = (key, npc) => { const by = hunted.get(key); return !by || by === npc.id || !ctx.npcs()[by]; };

  function hunter(npc, m, now) {
    const isCornered = now - npc.lastHit < 5000; // Then it bites whoever is there
    const fits = (c, playerId) => (c.type === 'cell' || isCornered) && (m.key ? keyOf(c, playerId) === m.key : isFree(keyOf(c, playerId), npc));
    let prey = null;
    if (m.key || now > m.lookAt) prey = makesOut(npc, m.key ? HUNT.loses : HUNT.sees, now, fits);
    if (!m.key) {
      if (now > m.lookAt) m.lookAt = now + 350;
      if (!prey || !Terrain.sees(npc, prey.c)) return roam(npc, m, now, HUNT.roam);
      m.key = keyOf(prey.c, prey.playerId);
      hunted.set(m.key, npc.id);
      Object.assign(m, { sawAt: now, biteAt: now + 900 + random() * 900, landsAt: 0, awayUntil: 0, spin: random() < 0.5 ? -1 : 1 });
    }
    if (prey && Terrain.sees(npc, prey.c)) m.sawAt = now;
    if (!prey || now - m.sawAt > 4000) {
      release(npc, m);
      return roam(npc, m, now, HUNT.roam);
    }
    const { c, playerId, dist } = prey, touching = npc.radius + (c.radius || 9);
    if (combat.isBusy(npc)) return coast(npc);            // Reeling after a miss, or getting out of the way
    if (now < m.landsAt) return coast(npc, 0.82);         // Coils up. The dart itself is up to combat.js
    if (now < m.offAt) return coast(npc, 0.82);           // Hangs on
    if (now < m.awayUntil) {
      if (!m.isOff) Object.assign(npc, { vx: cos(m.awayWay) * HUNT.off * STEP, vy: sin(m.awayWay) * HUNT.off * STEP });
      m.isOff = true;
      return steer(npc, m.awayWay, HUNT.away, 0.06);
    }
    if (now < m.biteAt) {                                 // Circles, out of reach
      const a = angleTo(c, npc) + m.spin * 0.55, goal = { x: c.x + cos(a) * HUNT.ring, y: c.y + sin(a) * HUNT.ring };
      m.chargedAt = 0;
      return swimTo(npc, goal, HUNT.stalk, 0.08, now);
    }
    m.chargedAt ||= now;
    if (now - m.chargedAt > HUNT.patience) {              // It can't get at this one
      release(npc, m);
      m.lookAt = now + 2500;
      return;
    }
    swimTo(npc, c, HUNT.charge, 0.16, now);
    if (dist > touching + HUNT.dart || !Terrain.sees(npc, c)) return;
    const landsAt = combat.strike(npc, c, { of: playerId, damage: ctx.damageOf(npc) * (c.type === 'cell' ? ctx.cellResistance : 1), reach: touching + HUNT.dart });
    if (!landsAt) return;                                 // Not ready yet
    const impact = Strikes.impactOf(Strikes.styleOf(npc, true)), way = angleTo(c, npc) + (random() - 0.5) * 1.2;
    m.landsAt = landsAt;
    m.isOff = false;
    m.offAt = m.landsAt + between(HUNT.hangsOn);
    m.awayUntil = m.offAt + HUNT.flight;
    m.awayWay = Terrain.openAngle(npc.x, npc.y, way, HUNT.ring, npc.radius);
    m.biteAt = m.landsAt + between(HUNT.every) - impact - 750; // So long it needs from its ring to the next bite
    if (random() < 0.4) m.spin = -m.spin;
  }

  // ---------- The amoeba ----------
  // It leaves everybody alone until it is struck. Then it goes for whoever did that, and so do the
  // pieces it falls into
  function isAngry(npc, m, now, temper = TEMPER) {
    const g = m.group;
    if (!g.foes || (g.foes.size && now > g.angryUntil)) g.foes = new Set();
    if (npc.lastHit > (m.hitAt || 0)) {
      m.hitAt = npc.lastHit;
      g.angryUntil = now + temper;
      if (npc.provokedBy) g.foes.add(npc.provokedBy);
    }
    npc.provoked = now < (g.angryUntil || 0);
    npc.calm = !npc.provoked;
    return npc.provoked;
  }
  function amoeba(npc, m, now) {
    const way = CRAWL[npc.variant], flow = 0.7 + 0.3 * sin(now / 520 + m.seed); // It moves in surges
    const isFoe = (c, playerId, player) => m.group.foes.has(playerId) && isFairGame(c, playerId, player);
    const prey = isAngry(npc, m, now) && preyOf(npc, m, now, way, isFoe);
    if (!prey) return roam(npc, m, now, way.speed * 0.4 * flow);
    const { c, playerId, dist } = prey, reach = npc.radius + (c.radius || 9) + 34;
    if (combat.isBusy(npc)) return coast(npc, 0.9);
    if (dist > reach * 0.72) swimTo(npc, c, way.speed * flow, 0.06, now);
    else coast(npc, 0.9);
    if (dist < reach && Terrain.sees(npc, c) && combat.strike(npc, c, { of: playerId, damage: ctx.damageOf(npc) * (c.type === 'cell' ? ctx.cellResistance : 1), reach })) m.group.angryUntil = now + TEMPER;
  }
  // Beaten, it falls apart into two smaller ones, across the way the blow came
  function split(npc, m) {
    isAngry(npc, m, Date.now()); // A single blow may have been enough
    const across = random() * PI;
    for (const side of [-1, 1]) {
      const a = across + (side < 0 ? PI : 0), half = ctx.spawnVariant(SPLITS[npc.variant], npc.x + cos(a) * npc.radius * 0.45, npc.y + sin(a) * npc.radius * 0.45);
      Object.assign(half, { vx: cos(a) * 3.2, vy: sin(a) * 3.2 });
      join(m.group, half);
    }
  }

  // ---------- The harpooner ----------
  function harpooner(npc, m, now) {
    const prey = preyOf(npc, m, now, SHOOT);
    if (!prey) {
      m.shootAt = 0;
      return roam(npc, m, now, SHOOT.speed * 0.5);
    }
    const { c, dist } = prey, toIt = angleTo(npc, c), sees = Terrain.sees(npc, c);
    if (combat.isBusy(npc)) coast(npc);
    else if (dist < SHOOT.near) steer(npc, Terrain.openAngle(npc.x, npc.y, toIt + PI, 90, npc.radius), SHOOT.speed, 0.08);
    else if (dist > SHOOT.far || !sees) swimTo(npc, c, SHOOT.speed, 0.08, now);
    else steer(npc, toIt + PI / 2 * (m.seed > PI ? 1 : -1), SHOOT.speed * 0.4, 0.05);
    m.shootAt ||= now + between(SHOOT.every) * 0.5;
    if (!m.aimsAt && now > m.shootAt && sees && dist < SHOOT.sees) {
      Object.assign(m, { aimsAt: { playerId: prey.playerId, id: c.id }, fireAt: now + SHOOT.draw });
      npc.lastAttack = now;
      ctx.tellNear(npc.x, npc.y, 'aim', { id: npc.id, to: c.id, time: SHOOT.draw });
    }
    if (!m.aimsAt || now < m.fireAt) return;
    const at = creatureOf(m.aimsAt), whose = ctx.players()[m.aimsAt.playerId], { crit, times } = Strikes.luck();
    m.aimsAt = null;
    m.shootAt = now + between(SHOOT.every);
    if (!at || ctx.leavesAlone(npc, whose, at.id)) return; // It has made it into the circle
    const flight = min(1.6, distanceBetween(npc, at) / DART.speed) * between(SHOOT.lead) * 60; // Players' speeds are per picture
    const angle = atan2(at.y + (at.vy || 0) * flight - npc.y, at.x + (at.vx || 0) * flight - npc.x), out = npc.radius + 4;
    npc.vx -= cos(angle) * 1.6; // It is thrown back a little
    npc.vy -= sin(angle) * 1.6;
    ctx.tellNear(npc.x, npc.y, 'dart', { id: npc.id, x: npc.x + cos(angle) * out, y: npc.y + sin(angle) * out, angle, ...DART, damage: Math.round(ctx.damageOf(npc) * times * 10) / 10, crit });
  }

  // ---------- The snare ----------
  function letGo(npc, m, now) {
    npc.grip = null;
    m.held = null;
    m.restUntil = now + SNARE.rest;
  }
  function snare(npc, m, now) {
    npc.vx = npc.vy = 0;
    if (m.held) {
      const c = creatureOf(m.held);
      if (!c || now > m.holdUntil || distanceBetween(c, npc) > SNARE.far + (c.radius || 9)) letGo(npc, m, now);
      else npc.lastAttack = now;
      return;
    }
    if (now < (m.restUntil || 0)) return;
    const prey = nearest(npc, SNARE.reach + 45, (c) => distanceBetween(c, npc) < SNARE.reach + (c.radius || 9) * 0.8);
    if (!prey || !Terrain.sees(npc, prey.c)) {
      m.tenseAt = 0;
      npc.isTense = false;
      return;
    }
    m.tenseAt ||= now;
    npc.isTense = true;
    if (now - m.tenseAt < SNARE.tense) return;
    Object.assign(m, { held: { playerId: prey.playerId, id: prey.c.id }, holdUntil: now + SNARE.hold, tenseAt: 0 });
    npc.isTense = false;
    npc.grip = prey.c.id;
  }
  // A creature tears itself away
  function tornLoose(creatureId) {
    for (const [id, m] of minds) if (m.held?.id === creatureId && ctx.npcs()[id]) letGo(ctx.npcs()[id], m, Date.now());
  }

  // ---------- The burster ----------
  function burster(npc, m, now) {
    if (m.burstAt) {
      return now >= m.burstAt ? burst(npc, m) : coast(npc, 0.8);
    }
    const prey = preyOf(npc, m, now, BURST);
    if (!prey) return roam(npc, m, now, BURST.speed * 0.4);
    swimTo(npc, prey.c, BURST.speed, 0.05, now);
    m.after = { playerId: prey.playerId, id: prey.c.id };
    if (prey.dist < BURST.near + (prey.c.radius || 9) && Terrain.sees(npc, prey.c)) light(npc, m, now + BURST.fuse);
  }
  function light(npc, m, at) {
    m.burstAt = at;
    npc.fuse = max(1, at - Date.now()); // Browsers show it swelling for so long
  }
  function burst(npc, m) {
    const { x, y } = npc, by = m.after?.playerId || null;
    leave(npc);
    delete ctx.npcs()[npc.id];
    ctx.tellNear(x, y, 'burst', { id: npc.id, x, y, radius: BURST.radius, damage: ctx.damageOf(npc) });
    // Other wild creatures feel it too, and it sets off its like
    for (const other of ctx.around(x, y, BURST.radius)) {
      const mind = minds.get(other.id), dist = distanceBetween(other, npc) - other.radius;
      if (other.isIdlePlayer || other.health <= 0 || dist > BURST.radius) continue;
      if (other.variant !== 'burster') ctx.damageNPC(other, BURST.wild * (dist < BURST.radius * 0.8 ? 1 : 0.5), by);
      else if (mind && !mind.burstAt) light(other, Object.assign(mind, { after: m.after }), Date.now() + BURST.chain);
    }
  }

  // ---------- Those who harm nobody ----------
  function awayFrom(npc, range) { // Which way is off the players' creatures around, and how close they are (0 to 1)
    let ax = 0, ay = 0, fright = 0;
    nearest(npc, range, (c) => {
      const dx = npc.x - c.x, dy = npc.y - c.y, dist = max(1, hypot(dx, dy) - (c.radius || 9) * 0.6), k = 1 - dist / range;
      if (k <= 0) return false;
      ax += dx / dist * k;
      ay += dy / dist * k;
      fright = max(fright, k);
      return false;
    });
    return { angle: atan2(ay, ax), fright };
  }

  // Herds of shelled grazers. When one is hurt, all flee
  function grazer(npc, m, now) {
    const g = m.group;
    if (wasStruck(npc, m)) g.panicUntil = now + GRAZE.panic;
    if (now < (g.panicUntil || 0)) {
      const { angle, fright } = awayFrom(npc, 620);
      if (now > (m.fleeAt || 0)) Object.assign(m, { fleeAt: now + 300, fleeWay: Terrain.openAngle(npc.x, npc.y, (fright ? angle : m.fleeWay ?? m.seed) + (m.seed / PI - 1) * 0.35, 130, npc.radius) });
      return steer(npc, m.fleeWay, GRAZE.flee, 0.1);
    }
    if (!m.meal || !ctx.food()[m.meal.id] || now > m.mealUntil) {
      m.meal = null;
      if (now > (m.hungryAt || 0) && now > m.lookAt) {
        m.lookAt = now + 1500 + random() * 1000;
        let best = 240;
        for (const f of Object.values(ctx.food())) {
          const dist = distanceBetween(f, npc);
          if (dist < best && distanceBetween(f, g) < 330 && Terrain.sees(npc, f)) { best = dist; m.meal = f; }
        }
        m.mealUntil = now + 25000;
        m.atMeal = 0;
      }
    }
    if (m.meal) {
      if (distanceBetween(npc, m.meal) > npc.radius + 8) return steer(npc, angleTo(npc, m.meal), GRAZE.speed, 0.05);
      m.atMeal ||= now;
      if (now - m.atMeal > GRAZE.bite) { // They eat little, so there is plenty left for others
        ctx.eat(m.meal);
        m.meal = null;
        m.hungryAt = now + GRAZE.full * (0.8 + random() * 0.5);
      }
      return coast(npc, 0.92);
    }
    if (!m.goal || now > m.goalUntil || distanceBetween(npc, m.goal) < 20) {
      wander(g, g, 0, 40); // The herd as a whole moves on slowly
      const a = random() * TAU, far = random() * GRAZE.spread;
      m.goal = Terrain.clearSpot(g.x + cos(g.way ?? 0) * 70 + cos(a) * far, g.y + sin(g.way ?? 0) * 70 + sin(a) * far, npc.radius + 4);
      m.goalUntil = now + 7000 + random() * 7000;
    }
    steer(npc, angleTo(npc, m.goal), GRAZE.speed * (0.65 + 0.35 * sin(now / 900 + m.seed)), 0.04);
  }

  // A shoal parts for whoever swims through, and closes again behind them. Everyone has a place in
  // it. Where somebody is in the way, the place itself moves aside: or they would flee and come
  // back, flee and come back, many times a second
  function glimmer(npc, m, now) {
    const g = m.group;
    m.place ??= g.places = (g.places || 0) + 1;
    if (g.movedAt !== now) {
      wander(g, g, now, 40);
      g.x += cos(g.way) * SHOAL.speed * STEP;
      g.y += sin(g.way) * SHOAL.speed * STEP;
      g.movedAt = now;
    }
    const far = 15 + 13 * sqrt(m.place), a = m.place * 2.4 + now / 2300, goal = { x: g.x + cos(a) * far * 1.25, y: g.y + sin(a) * far };
    nearest(goal, SHOAL.shy + 60, (c) => {
      const room = SHOAL.shy + (c.radius || 9) * 0.6, dx = goal.x - c.x, dy = goal.y - c.y, dist = hypot(dx, dy) || 1;
      if (dist < room) Object.assign(goal, { x: c.x + dx / dist * room, y: c.y + dy / dist * room });
      return false;
    });
    const { angle: off, fright } = awayFrom(npc, SHOAL.shy), k = fright * fright * (3 - 2 * fright);
    const to = angleTo(npc, goal), speed = min(150, 14 + distanceBetween(npc, goal) * 2.2) * (1 - k);
    glide(npc, cos(to) * speed + cos(off) * SHOAL.flight * k, sin(to) * speed + sin(off) * SHOAL.flight * k, 0.1 + 0.18 * k, SHOAL.gains);
  }

  // Large and slow. It swims in strokes. pulse: when they began (as clocks in browsers count) and how far they are apart, so
  // that one sees them just when they drive it. A blow sets off the next one at once
  function bell(npc, m, now) {
    const at = performance.now(), isAlarmed = now - npc.lastHit < 6000, isHit = wasStruck(npc, m), every = isAlarmed ? 1150 : 2900;
    if (npc.pulse?.[1] !== every || (isHit && at - npc.pulse[0] > 450)) npc.pulse = [Math.round(npc.pulse ? at : at - random() * every), every];
    const beat = (at - npc.pulse[0]) % every;
    if (isHit) Object.assign(m, { way: Terrain.openAngle(npc.x, npc.y, awayFrom(npc, 700).angle, 170, npc.radius), turnAt: now + 2000 });
    else wander(npc, m, now, npc.radius);
    if (beat < 520) steer(npc, m.way, isAlarmed ? 175 : 68, 0.02 + 0.1 * sin(PI * beat / 520));
    else coast(npc, 0.978);
  }

  // Cleaners look after whoever comes hurt and stays with them
  function cleaner(npc, m, now) {
    const g = m.group;
    g.home ||= { x: g.x, y: g.y };
    if (wasStruck(npc, m)) g.scaredUntil = now + CLEAN.scared;
    if (now < (g.scaredUntil || 0)) {
      const { angle, fright } = awayFrom(npc, 260);
      return fright ? steer(npc, angle, 190, 0.2) : coast(npc);
    }
    if (now > (g.lookAt || 0)) {
      g.lookAt = now + 400;
      const hurt = nearest(g.home, CLEAN.sees, (c) => c.health < c.maxHealth * CLEAN.below && Terrain.sees(g.home, c));
      g.patient = hurt && { playerId: hurt.playerId, id: hurt.c.id };
    }
    const c = g.patient && creatureOf(g.patient), at = c || g.home, i = g.members.indexOf(npc.id);
    const a = m.seed + i * TAU / g.members.length + now / (c ? 1500 : 3800), far = c ? (c.radius || 9) + 11 + 4 * sin(now / 170 + m.seed) : 26 + 9 * i;
    const goal = { x: at.x + cos(a) * far, y: at.y + sin(a) * far }, dist = distanceBetween(npc, goal);
    steer(npc, angleTo(npc, goal), min(215, 8 + dist * 3.4), 0.18);
  }

  const giants = createBehemoth(ctx, { groups, minds, join, newGroup, leave, steer, swimTo, glide, coast, preyOf, nearest, awayFrom, isAngry, isFairGame });
  const WAYS = { behemoth: giants.behemoth, outrider: giants.outrider, hunter, amoeba, amoebaHalf: amoeba, amoebaQuarter: amoeba, harpooner, snare, burster, grazer, glimmer, bell, cleaner };

  // One step, in place of the ordinary behaviour (see updateNPC in server.js)
  function step(npc, now) {
    const m = minds.get(npc.id) || join(newGroup(npc.variant, npc), npc);
    if (npc.calm) npc.provoked = false;
    WAYS[npc.variant](npc, m, now);
    if (ctx.npcs()[npc.id] !== npc) return;
    if (npc.variant !== 'snare') {
      if (!['glimmer', 'cleaner', 'behemoth', 'outrider'].includes(npc.variant)) ctx.pushApart(npc);
      const pace = Biomes.valueAt('speed', npc.x, npc.y);
      npc.x += npc.vx * pace;
      npc.y += npc.vy * pace;
      ctx.drift(npc);
    }
    if (now - npc.lastHit > 1000) npc.health = min(npc.maxHealth, npc.health + (npc.variant === 'hunter' ? HUNT.heals : REGROWTH));
  }

  function died(npc) {
    const m = minds.get(npc.id);
    if (m && SPLITS[npc.variant]) split(npc, m);
    leave(npc);
  }

  return { step, died, tend, call, turnAway, tornLoose, softness: giants.softness, isOfHerd: giants.isOfHerd, splits: (npc) => !!SPLITS[npc.variant], KINDS };
};

// Expansion: world events, special creatures, venom, area attacks, colony
// levels and the leaderboard. server.js owns the world state and hands it over
// through ctx getters, because it reassigns `players`, `npcs` and `food`.
const Biomes = require('./public/biomes');
const Terrain = require('./public/terrain');
const { accounts, saves } = require('./db');
const { bucket } = require('./gate');

const VARIANTS = {
  golden: { type: 'tadpole', color: '#ffd54a', radius: 10, health: 50, damage: 0, xp: 25, plankton: 8, life: 75000 },
  swarm: { type: 'tadpole', color: '#e0567a', radius: 7.5, health: 20, damage: 2.3, speed: 0.92, xp: 4, plankton: 1, life: 90000 },
  boss: { type: 'cell', color: '#6b2d5c', radius: 72, health: 2800, damage: 56, xp: 60, plankton: 14, life: 300000 },
  // Comes for a colony (colonies.js)
  raider: { type: 'tadpole', color: '#e08a4a', radius: 9, health: 45, damage: 10, xp: 5, plankton: 1, life: 180000 },
  // Guards of the soup pools (guards.js)
  phage: { type: 'tadpole', color: '#b9e07a', radius: 8, health: 60, damage: 7, xp: 4, plankton: 1, life: Infinity },
  sentinel: { type: 'cell', color: '#7a4fb0', radius: 30, health: 600, damage: 32, xp: 25, plankton: 5, life: Infinity },
  // Lives at the heart of a great structure (guards.js)
  dickinsonia: { type: 'cell', color: '#b98a6a', radius: 34, health: 680, damage: 36, xp: 40, plankton: 5, life: Infinity },
  // Animals with ways of their own (wildlife.js). calm: harms nobody
  hunter: { type: 'tadpole', color: '#e8895a', radius: 14, health: 70, damage: 12.5, xp: 14, plankton: 2, life: Infinity },
  // A cell that hasn't been upgraded beats the first one, but loses to what that falls into. A Stinger mostly wins
  amoeba: { type: 'cell', color: '#7fb0a2', radius: 50, health: 210, damage: 29, xp: 8, plankton: 0, life: Infinity, calm: true },
  amoebaHalf: { type: 'cell', color: '#7fb0a2', radius: 34, health: 100, damage: 26, xp: 5, plankton: 1, life: Infinity },
  amoebaQuarter: { type: 'cell', color: '#7fb0a2', radius: 22, health: 58, damage: 18, xp: 3, plankton: 2, life: Infinity },
  harpooner: { type: 'cell', color: '#c86a9a', radius: 18, health: 58, damage: 14, xp: 14, plankton: 2, life: Infinity },
  snare: { type: 'cell', color: '#d8a05a', radius: 22, health: 130, damage: 6, xp: 18, plankton: 4, life: Infinity },
  burster: { type: 'tadpole', color: '#e0b040', radius: 15, health: 26, damage: 30, xp: 8, plankton: 1, life: Infinity },
  grazer: { type: 'cell', color: '#9c8f78', radius: 18, health: 260, damage: 0, xp: 8, plankton: 5, life: Infinity, calm: true },
  glimmer: { type: 'tadpole', color: '#8fe8ff', radius: 5.5, health: 8, damage: 0, xp: 1, plankton: 1, life: Infinity, calm: true },
  bell: { type: 'cell', color: '#a9b8ff', radius: 44, health: 300, damage: 0, xp: 9, plankton: 7, life: Infinity, calm: true },
  cleaner: { type: 'tadpole', color: '#5ad0e8', radius: 6, health: 14, damage: 0, xp: 1, plankton: 1, life: Infinity, calm: true },
  // Peaceful too, until somebody strikes one of them (behemoth.js). Made to be a match for a joined fighter with Stingers
  behemoth: { type: 'cell', color: '#8fb6c4', radius: 92, health: 14000, damage: 38, xp: 250, plankton: 24, life: Infinity, calm: true },
  outrider: { type: 'tadpole', color: '#e8c878', radius: 13, health: 380, damage: 12, xp: 4, plankton: 1, life: Infinity, calm: true }
};
const KILL_XP = { tadpole: 6, cell: 20, bacteria: 6 };
const EVENT_KINDS = ['bloom', 'golden', 'swarm', 'boss'];

const FIRST_EVENT_DELAY = 30000;
const EVENT_GAP_MIN = 60000;
const EVENT_GAP_RANGE = 45000;
const BOSS_GAP = 240000;
const SWARM_MIN_LEVEL = 4;
const SWARM_SIZE = 5; // Swarmers are a little slower than a tadpole (speed below), so you can just outrun them
const BOSS_MIN_LEVEL = 15; // About 800 XP: a late-game colony

// A golden tadpole outswims a plain tadpole (168 px/s), but not one that keeps
// using Jet Burst or a cell with a Motor Tail (both about 218)
const GOLDEN_SPEED = 192;
const GOLDEN_TIRED = 178;  // What it slows down to after GOLDEN_STAMINA ms of fleeing
const GOLDEN_STAMINA = 25000;
const GOLDEN_ALARM = 330;  // Flees when a creature comes this close...
const GOLDEN_CALM = 520;   // ...until all of them are this far away
const GOLDEN_TURN = 0.8;   // Radians a second it can turn, so a pursuer can keep up
const GOLDEN_DART = 2.3;   // How much faster it slips out when surrounded

const VENOM_TICK = 500;
const VENOM_DURATION = 4000;
const SLAM_RADIUS = 95;
const SLAM_DELAY = 1200;
const SLAM_COOLDOWN = 6000;
const SLAM_DAMAGE = 35;
const MAX_LEVEL = 200;
const HELD_FOR = 1300, HELD_AGAIN = 3500, HOLDS_UP_TO = 45; // Sticky arms: how long they hold an enemy, how soon again, and how large it may be

const xpNeeded = (level) => Math.round(6 + 4 * level + 0.3 * level * level); // As in public/expansion.js
const MOST_STREAK = 3;     // Kills in a row count up to three times
const MOST_FIND_XP = 12, MOST_DANGER = 2.5;

const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

module.exports = function createExpansion(ctx) {
  const { io } = ctx;

  // Per-NPC bookkeeping lives here, not on the NPC, because whole NPC objects
  // are broadcast 30 times a second.
  const meta = new Map();
  const metaFor = (npc) => {
    if (!meta.has(npc.id)) meta.set(npc.id, { attackers: new Set(), venom: null, lastSlam: 0 });
    return meta.get(npc.id);
  };

  let nextEventAt = 0;
  let lastBossAt = 0;
  let idCounter = 0;

  // ---------- Colony progress (saved by name) ----------
  const colonies = Object.fromEntries(saves.all('tree'));
  const changed = new Set();
  function save() {
    if (changed.size) saves.together(() => {
      for (const name of changed) colonies[name] ? saves.put('tree', name, colonies[name]) : saves.drop('tree', name);
    });
    changed.clear();
  }
  setInterval(save, 10000);
  const colonyOf = (name) => (Object.hasOwn(colonies, name) ? colonies[name] : null);
  const levelOf = (name) => colonyOf(name)?.level || 1;
  function rename(from, to) {
    forget(to);
    if (colonyOf(from)) { colonies[to] = colonies[from]; changed.add(to); }
    forget(from);
  }
  function forget(name) {
    delete colonies[name];
    credits.delete(name);
    changed.add(name);
  }

  // Browsers add up their XP themselves. The server keeps count of the most each colony can
  // have earned since its last report, and cuts anything beyond that down to it
  const FIND_RATE = [1 / 6, 15]; // Things found: one in six seconds, 15 at once
  const credits = new Map();     // name → { xp, mayFind }
  const creditOf = (name) => {
    if (!credits.has(name)) credits.set(name, { xp: 0, mayFind: bucket(...FIND_RATE) });
    return credits.get(name);
  };
  const credit = (name, xp) => { creditOf(name).xp += xp; };
  const totalXp = ({ level, xp }) => {
    for (let l = 1; l < level; l++) xp += xpNeeded(l);
    return xp;
  };
  function keepHonest(name, colony) {
    const before = colonyOf(name) || { level: 1, xp: 0, found: [] }, known = new Set(before.found);
    const c = creditOf(name);
    for (const id of colony.found) {
      if (!known.has(id) && c.mayFind()) c.xp += id.startsWith('strand:') ? (18 + xpNeeded(colony.level) * 0.25) * MOST_DANGER : MOST_FIND_XP;
    }
    const had = totalXp(before), most = had + c.xp;
    if (totalXp(colony) > most) {
      let level = 1, xp = Math.floor(most);
      while (xp >= xpNeeded(level)) xp -= xpNeeded(level++);
      Object.assign(colony, { level, xp });
    }
    c.xp -= Math.max(0, totalXp(colony) - had);
  }

  function cleanColony(data) {
    if (!data || typeof data !== 'object') return null;
    const whole = (n, max) => (finite(n) ? clamp(Math.floor(n), 0, max) : 0);
    const mutations = {};
    for (const [key, count] of Object.entries(data.mutations || {}).slice(0, 40)) {
      if (/^[a-z]{1,20}$/.test(key) && whole(count, 10) > 0) mutations[key] = whole(count, 10);
    }
    const tech = Array.isArray(data.tech)
      ? [...new Set(data.tech.filter(id => typeof id === 'string' && /^[a-zA-Z]{1,24}$/.test(id)))].slice(0, 100)
      : [];
    return {
      level: Math.max(1, whole(data.level, MAX_LEVEL)),
      xp: whole(data.xp, 100000),
      picks: whole(data.picks, MAX_LEVEL),
      v: whole(data.v, 99), // By which rules it was founded (rememberTechs() in the browser)
      mutations,
      tech,
      // What it has discovered: kinds of landmarks, biomes, strands of ancient genes
      found: Array.isArray(data.found) ? [...new Set(data.found.filter(id => typeof id === 'string' && /^[a-z0-9:,-]{1,24}$/i.test(id)))].slice(0, 1000) : []
    };
  }

  // ---------- Helpers ----------
  const activePlayers = () => Object.values(ctx.players()).filter(
    p => !p.isInactive && !p.isIdle && !p.isDead && finite(p.x) && finite(p.y)
  );
  const randomOf = (list) => list[Math.floor(Math.random() * list.length)];
  const playerLevel = (p) => levelOf(p.name);

  function dropFood(x, y, type, spread, ttl) {
    const id = ctx.nextFoodId();
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.sqrt(Math.random()) * spread;
    const item = {
      id,
      ...Terrain.clearSpot(x + Math.cos(angle) * dist, y + Math.sin(angle) * dist, 8),
      radius: 3 + Math.random() * 2,
      type,
      spawnTime: Date.now(),
      ttl
    };
    ctx.food()[id] = item;
    io.emit('foodSpawned', item);
  }

  function pointNear(player, min, max, room = 40) {
    const angle = Math.random() * Math.PI * 2;
    const dist = min + Math.random() * (max - min);
    return Terrain.clearSpot(player.x + Math.cos(angle) * dist, player.y + Math.sin(angle) * dist, room);
  }

  function spawnVariant(variant, x, y) {
    const v = VARIANTS[variant];
    const id = `npc_${variant}_${idCounter++}`;
    const npc = {
      id, x, y, vx: 0, vy: 0,
      variant,
      expiresAt: Date.now() + v.life,
      color: v.color,
      calm: v.calm,
      radius: v.radius,
      health: v.health,
      maxHealth: v.health,
      lastHit: 0, lastAttack: 0,
      type: v.type,
      moveTarget: null, targetChangeTime: 0,
      provoked: variant === 'swarm',
      provokedBy: null, attackTarget: null,
      chaseEnergy: 100, maxChaseEnergy: 100,
      isTired: false, tiredStartTime: 0
    };
    ctx.npcs()[id] = npc;
    return npc;
  }

  // ---------- World events ----------
  // Only the Leviathan is announced in the chat (`text`); the others are for finding
  const EVENTS = {
    bloom: (player) => ctx.erupt(player),
    golden(player) {
      const at = pointNear(player, 350, 550);
      const npc = spawnVariant('golden', at.x, at.y);
      return { ...at, npcId: npc.id, duration: VARIANTS.golden.life };
    },
    swarm(player) {
      const at = pointNear(player, 550, 750);
      for (let i = 0; i < SWARM_SIZE; i++) spawnVariant('swarm', at.x + Math.random() * 80 - 40, at.y + Math.random() * 80 - 40);
      return { ...at, duration: VARIANTS.swarm.life };
    },
    boss(player) {
      lastBossAt = Date.now();
      const at = pointNear(player, 700, 900, Terrain.FAR);
      const npc = spawnVariant('boss', at.x, at.y);
      return { ...at, npcId: npc.id, duration: VARIANTS.boss.life, text: 'Leviathan' };
    }
  };

  function startEvent(kind, player) {
    const info = EVENTS[kind](player);
    if (!info) return;
    console.log(`World event: ${kind} near ${player.name}`);
    io.emit('worldEvent', { kind, ...info });
  }

  // Whoever could build a forge, had they the heart of a Leviathan. They are visited before anybody else
  const needsHeart = (p) => !!colonyOf(p.name)?.tech.includes('minerals') && !(p.creatures || []).some(c => c.job === 'forge' || c.items?.heart > 0);
  const bossAlive = () => Object.values(ctx.npcs()).some(n => n.variant === 'boss');

  setInterval(() => {
    const now = Date.now();
    const active = activePlayers();

    // Forget bookkeeping for NPCs that are gone
    for (const id of meta.keys()) if (!ctx.npcs()[id]) meta.delete(id);

    if (active.length === 0) {
      nextEventAt = 0;
      return;
    }
    if (!nextEventAt) {
      nextEventAt = now + FIRST_EVENT_DELAY;
      return;
    }
    if (now < nextEventAt) return;
    nextEventAt = now + EVENT_GAP_MIN + Math.random() * EVENT_GAP_RANGE;

    const isBossDue = now - lastBossAt > BOSS_GAP && !bossAlive(), seekers = isBossDue ? active.filter(needsHeart) : [];
    if (seekers.length) return startEvent('boss', randomOf(seekers));
    const player = randomOf(active);
    const level = playerLevel(player);
    const options = ['bloom', 'bloom', 'golden', 'golden'];
    if (level >= SWARM_MIN_LEVEL) options.push('swarm', 'swarm');
    if (level >= BOSS_MIN_LEVEL && isBossDue) options.push('boss', 'boss', 'boss');
    startEvent(randomOf(options), player);
  }, 2000);

  // ---------- Damage and kills ----------
  function kill(npc, attackerId) {
    const m = metaFor(npc);
    const v = VARIANTS[npc.variant];
    const xp = npc.isWild ? Math.round((KILL_XP[npc.type] || 0) * (0.5 + 0.25 * npc.level)) : npc.isIdlePlayer ? 0 : (v ? v.xp : Math.round((KILL_XP[npc.type] || 0) * Biomes.valueAt('danger', npc.x, npc.y)));
    for (const sid of m.attackers) {
      if (!sid) continue; // Hurt by a colony while its owner is away
      ctx.killed(sid, npc);
      if (ctx.usernameOf(sid)) credit(ctx.usernameOf(sid), xp * MOST_STREAK);
      io.to(sid).emit('killReward', {
        xp,
        type: npc.type,
        variant: npc.variant || null,
        x: npc.x,
        y: npc.y,
        attackerId: attackerId || null
      });
    }
    meta.delete(npc.id);
    if (npc.variant === 'boss' || npc.variant === 'behemoth') {
      const names = [...m.attackers].map(sid => ctx.players()[sid]?.name).filter(Boolean);
      io.emit('worldEvent', { kind: 'slain', text: [`${npc.variant === 'boss' ? 'Leviathan' : 'Behemoth'} slain`, names.join(', ')].filter(Boolean).join(': ') });
    }
    ctx.handleNPCDeath(npc);
  }

  // Every hit on an NPC outside the normal attack path goes through here
  function damageNPC(npc, amount, sid, attackerId) {
    amount *= npc.isWild ? ctx.softnessOf(npc) : ctx.wildlife().softness(npc);
    if (sid) npc.struckBy = sid;
    npc.health = Math.max(0, npc.health - amount);
    npc.lastHit = Date.now();
    npc.provoked = true;
    npc.provokedBy = sid;
    metaFor(npc).attackers.add(sid);
    io.emit('npcDamaged', { npcId: npc.id, health: npc.health, damage: amount, x: npc.x, y: npc.y });
    if (npc.health <= 0) kill(npc, attackerId);
  }

  setInterval(() => {
    const now = Date.now();
    for (const [id, m] of [...meta]) {
      const npc = ctx.npcs()[id];
      if (!m.venom || !npc) continue;
      if (now > m.venom.until) {
        m.venom = null;
        npc.venomed = false;
        continue;
      }
      damageNPC(npc, m.venom.damage, m.venom.sid, m.venom.attackerId);
    }
  }, VENOM_TICK);

  // ---------- Hooks called from updateNPC ----------
  // Returns true when the normal NPC behaviour should be skipped.
  function updateVariant(npc, now) {
    const m = meta.get(npc.id);
    if (npc.held) { // By somebody's sticky arms
      if (now > m.heldUntil) npc.held = false;
      else {
        npc.vx *= 0.7;
        npc.vy *= 0.7;
        npc.x += npc.vx;
        npc.y += npc.vy;
        return true;
      }
    }

    // Biofilm: hostile creatures near a biofilm bacteria are slowed
    if (!npc.isIdlePlayer) {
      for (const player of Object.values(ctx.players())) {
        if (!Array.isArray(player.creatures)) continue;
        for (const c of player.creatures) {
          if (c.type !== 'bacteria' || !Array.isArray(c.perks) || !c.perks.includes('biofilm')) continue;
          if (Math.hypot(c.x - npc.x, c.y - npc.y) < 220) {
            npc.vx *= 0.96;
            npc.vy *= 0.96;
          }
        }
      }
    }

    if (!npc.variant) return false;

    if (now > npc.expiresAt) {
      delete ctx.npcs()[npc.id];
      meta.delete(npc.id);
      return true;
    }

    if (npc.variant === 'raider') {
      ctx.colonies().stepRaider(npc, now);
      return true;
    }

    if (npc.variant === 'phage' || npc.variant === 'sentinel' || npc.variant === 'dickinsonia') {
      ctx.guards().step(npc, now);
      return true;
    }

    if (!['golden', 'swarm', 'boss'].includes(npc.variant)) {
      ctx.wildlife().step(npc, now);
      return true;
    }

    const near = nearestPlayer(npc, npc.variant !== 'golden'); // That one flees from everybody

    if (npc.variant === 'golden') {
      npc.provoked = false;
      const state = m || metaFor(npc);
      const seconds = Math.min(0.1, (now - (state.movedAt || now)) / 1000);
      state.movedAt = now;
      state.fleeing = !!near && near.dist < (state.fleeing ? GOLDEN_CALM : GOLDEN_ALARM);
      if (state.fleeing) {
        flee(npc, state, now, seconds);
        return true;
      }
      state.heading = undefined;
    } else if (npc.variant === 'swarm') {
      npc.provoked = true;
      if (near && near.dist > 250 && near.dist < 900) {
        npc.moveTarget = { x: near.x, y: near.y };
        npc.targetChangeTime = now;
      }
    } else if (npc.variant === 'boss' && near && near.dist < 420) {
      const state = m || metaFor(npc);
      if (now - state.lastSlam > SLAM_COOLDOWN) {
        state.lastSlam = now;
        const slam = { x: near.x, y: near.y, radius: SLAM_RADIUS, delay: SLAM_DELAY };
        io.emit('telegraph', slam);
        setTimeout(() => {
          if (ctx.npcs()[npc.id]) io.emit('slam', { ...slam, damage: SLAM_DAMAGE });
        }, SLAM_DELAY);
      }
    }
    return false;
  }

  // Swim away from every creature around, the closest counting most. When they
  // close in from all sides, dart out through the widest gap between them
  function flee(npc, state, now, seconds) {
    let awayX = 0, awayY = 0, closest = Infinity;
    const sides = [];
    for (const c of playerBodies()) {
      const dx = npc.x - c.x, dy = npc.y - c.y, dist = Math.max(1, Math.hypot(dx, dy));
      if (dist > GOLDEN_CALM) continue;
      closest = Math.min(closest, dist);
      awayX += dx / dist ** 3;
      awayY += dy / dist ** 3;
      sides.push(Math.atan2(-dy, -dx));
    }
    sides.sort((a, b) => a - b);
    let gap = 0, middle = 0;
    sides.forEach((side, i) => {
      const next = i + 1 < sides.length ? sides[i + 1] : sides[0] + Math.PI * 2;
      if (next - side > gap) { gap = next - side; middle = side + gap / 2; }
    });
    const surrounded = gap < Math.PI * 1.1;
    // Weaves a little, but holds its course once someone is on its tail: if both
    // kept turning, they would circle each other for ever
    const onTail = closest < 260;
    let want = surrounded ? middle : Math.atan2(awayY, awayX) + (onTail ? 0 : Math.sin(now / 500) * 0.25);
    const blocked = !Terrain.freeLine(npc.x, npc.y, npc.x + Math.cos(want) * 150, npc.y + Math.sin(want) * 150, npc.radius);
    if (blocked) want = Terrain.openAngle(npc.x, npc.y, want, 150, npc.radius); // Round the rocks
    let turn = Math.atan2(Math.sin(want - state.heading), Math.cos(want - state.heading));
    if (onTail && !blocked && Math.abs(turn) < 0.7) turn = 0;
    const most = GOLDEN_TURN * seconds * (blocked ? 3 : 1);
    state.heading = surrounded || state.heading === undefined ? want : state.heading + clamp(turn, -most, most);
    const angle = state.heading;
    state.fled = (state.fled || 0) + seconds * 1000;
    const speed = GOLDEN_SPEED - (GOLDEN_SPEED - GOLDEN_TIRED) * Math.min(1, state.fled / GOLDEN_STAMINA);
    const step = speed * (surrounded ? GOLDEN_DART : 1) * seconds;
    npc.vx += (Math.cos(angle) * step - npc.vx) * 0.2;
    npc.vy += (Math.sin(angle) * step - npc.vy) * 0.2;
    const pace = ctx.paceAt(npc.x, npc.y);
    npc.x += npc.vx * pace;
    npc.y += npc.vy * pace;
    ctx.drift(npc);
    npc.moveTarget = null;
    npc.targetChangeTime = now;
  }

  // hunter: a wild creature that is after them. In the circle of a Protector it leaves them alone
  function* playerBodies(hunter) {
    for (const p of activePlayers()) {
      if (p.testMode) continue;
      for (const c of Array.isArray(p.creatures) && p.creatures.length ? p.creatures : [p]) {
        if (finite(c.x) && finite(c.y) && !(hunter && ctx.leavesAlone(hunter, p, c.id))) yield c;
      }
    }
  }

  function nearestPlayer(npc, isHunting) {
    let best = null;
    for (const c of playerBodies(isHunting && npc)) {
      const dist = Math.hypot(c.x - npc.x, c.y - npc.y);
      if (!best || dist < best.dist) best = { x: c.x, y: c.y, dist };
    }
    return best;
  }

  // Special creatures don't respawn. Returns true when the death was handled here.
  function handleVariantDeath(npc) {
    const v = VARIANTS[npc.variant];
    if (!v) return false;
    ctx.guards().died(npc);
    ctx.wildlife().died(npc);
    const spread = 20 + npc.radius;
    for (let i = 0; i < v.plankton; i++) dropFood(npc.x, npc.y, 'plankton', spread, 60000);
    io.emit('npcDied', { id: npc.id, x: npc.x, y: npc.y, radius: npc.radius, splits: ctx.wildlife().splits(npc) });
    delete ctx.npcs()[npc.id];
    return true;
  }

  // Large creatures can't get as close as normal ones, so they need more reach
  const reach = (npc) => ctx.attackRange + Math.max(0, (npc.radius || 0) - 40);

  // Speed relative to a normal NPC of its type
  const speedOf = (npc) => VARIANTS[npc.variant]?.speed || 1;
  const npcDamage = (npc, fallback) => (VARIANTS[npc.variant] ? VARIANTS[npc.variant].damage : npc.isIdlePlayer ? fallback : fallback * Biomes.valueAt('danger', npc.x, npc.y));

  // ---------- Top colonies ----------
  // Every colony that lives has a place: those that are played, those that lie asleep in the sea, and
  // those of accounts whose owner has been away so long that the creatures have left it (people.js)
  const ON_BOARD = 5;
  function topColonies() {
    const played = new Set(Object.values(ctx.players()).filter(p => !p.isDead).map(p => p.name)), names = new Set(played);
    for (const n of Object.values(ctx.npcs())) if (n.isIdlePlayer && !n.isWild) names.add(n.ownerName);
    for (const name in colonies) if (!name.startsWith('Guest ')) names.add(name);
    const all = [...names].map(name => ({ name, level: levelOf(name), xp: colonyOf(name)?.xp || 0, isAsleep: !played.has(name) }));
    all.sort((a, b) => b.level - a.level || b.xp - a.xp || a.isAsleep - b.isAsleep);
    const board = [];
    for (const { name, level, isAsleep } of all) {
      if (board.length === ON_BOARD) break;
      const owner = isAsleep && accounts.byName(name);
      if (!owner || !accounts.isBanned(owner)) board.push({ name, level, isAsleep });
    }
    return board;
  }
  setInterval(() => {
    const board = topColonies();
    if (board.length) io.emit('leaderboard', board);
  }, 3000);

  // ---------- Socket events ----------
  function register(socket) {
    socket.on('colonySync', (data) => {
      const player = ctx.players()[socket.id];
      const username = ctx.usernameOf(socket.id);
      const colony = cleanColony(data);
      if (!player || player.isDead || !colony || !username) return;
      if (colony.level === 1 && !colony.xp && !colony.tech.length && !colonyOf(username)) return; // Nothing yet
      if (!ctx.mayCheat(socket)) keepHonest(username, colony);
      colonies[username] = colony;
      changed.add(username);
    });

    socket.on('colonyLoad', (reply) => {
      if (typeof reply !== 'function') return;
      const username = ctx.usernameOf(socket.id);
      reply({ colony: username ? colonyOf(username) : null });
    });

  }

  // A cheat: this event, now
  function spawnEvent(socketId, kind) {
    const player = ctx.players()[socketId];
    if (player) ctx.wildlife().call(player, kind);
    if (player && EVENT_KINDS.includes(kind) && !(kind === 'boss' && bossAlive())) startEvent(kind, player);
  }

  // Called after a normal attack landed
  function onAttack(npc, sid, data) {
    const m = metaFor(npc);
    m.attackers.add(sid);
    if (data.venom && npc.health > 0) {
      m.venom = { damage: 4, until: Date.now() + VENOM_DURATION, sid, attackerId: data.attackerId };
      npc.venomed = true;
    }
    // Not what is far larger, and nobody can be held all the time
    const now = Date.now();
    if (data.grip && npc.health > 0 && (!npc.isIdlePlayer || (npc.isWild && !npc.circle)) && npc.radius < HOLDS_UP_TO && now > (m.heldUntil || 0) + HELD_AGAIN) {
      m.heldUntil = now + HELD_FOR;
      npc.held = true;
    }
  }

  return { VARIANTS, spawnVariant, damageNPC, dropFood, activePlayers, playerBodies, register, updateVariant, handleVariantDeath, reach, npcDamage, speedOf, onAttack, kill, spawnEvent, save, colonyOf, levelOf, credit, rename, forget };
};
module.exports.VARIANTS = VARIANTS;

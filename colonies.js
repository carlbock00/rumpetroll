// Colonies on the server: cells with jobs while their owner is away (they keep
// working), toxin glands, walls and spines in the way of wild creatures, and raids.
// The job rules are in public/structures.js. While a player is online their creatures
// live in the browser; once they leave, every creature stays as an idle NPC (people.js)
// and is looked after here.
const Structures = require('./public/structures');
const Creature = require('./creature');
const Biomes = require('./public/biomes');
const Terrain = require('./public/terrain');
const { saves } = require('./db');
const createNight = require('./night');
const Absence = require('./absence');
const Shield = require('./public/shield');
const Goals = require('./public/goals');

const RAID_GRACE = 8 * 60000;           // Before the first one, once a colony is worth it
const RAID_GAP = 10 * 60000, RAID_VARIES = 5 * 60000;
const RAID_GAP_AWAY = 60 * 60000;       // Raids are rarer while the owner is away
const RAID_MIN_JOBS = 4;                // Not worth raiding below this
const RAIDER_BITE = 10, RAIDER_SPEED = 0.85;
const AWAY_LIMIT = 8 * 3600000;         // Most time caught up on after the server slept
const FARM_PER_SECOND = 0.03;           // A farming bacterium's food, as in the browser
const WORN_OUT = 45000;                 // So long raiders keep at a shield that holds
const ROUNDS = 15;                      // Of bites in a raid that nobody sees
const DEFENDER_BITES = 0.5;             // In each of them: strikes of a creature that fights back

module.exports = function createColonies(ctx) {
  const { io } = ctx;
  // at: when the server last ran. away: what happened to whom since they left (absence.js). nextRaid: owner → when
  const state = { at: Date.now(), away: {}, nextRaid: {}, ...saves.get('work', '*') };
  function save() {
    state.at = Date.now();
    saves.put('work', '*', state);
  }
  setInterval(save, 15000);
  const night = createNight({
    state, beginnerTime: ctx.beginnerTime, delay: ctx.shieldDelay, npcs: ctx.npcs, sleepersOf: ctx.sleepersOf, tellNear: ctx.tellNear,
    strike: ctx.strike, moveSpeed: ctx.moveSpeed,
    nextRaider(c) { // Whoever is left of the raid
      const near = [...raids].filter(([, owner]) => owner === c.ownerName).map(([id]) => ctx.npcs()[id]).filter(n => n?.health > 0 && Math.hypot(n.x - c.x, n.y - c.y) < 700);
      return near.sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0] || null;
    }
  });
  function forget(owner) {
    night.forget(owner);
    delete state.away[owner];
    delete state.nextRaid[owner];
  }
  function rename(from, to) {
    for (const part of [state.away, state.nextRaid]) if (Object.hasOwn(part, from)) part[to] = part[from];
    night.rename(from, to);
    forget(from);
    for (const [id, owner] of raids) if (owner === from) raids.set(id, to);
  }

  let caughtUpTo = 0; // The time it is for the colonies, while the server catches up
  const clock = () => caughtUpTo || Date.now();
  const raids = new Map();   // raider id → owner
  const shotAt = new Map();  // gland id → time

  // ---------- Who has what ----------
  const creaturesOf = (p) => (p.creatures?.length ? p.creatures : [p]);
  const idleCells = () => Object.values(ctx.npcs()).filter(n => n.isIdlePlayer && n.ownerName);
  function owners() {
    const map = new Map();
    for (const p of Object.values(ctx.players())) if (p.name) map.set(p.name, { online: p, cells: creaturesOf(p) });
    for (const n of idleCells()) {
      if (!map.has(n.ownerName)) map.set(n.ownerName, { online: null, cells: [] });
      const o = map.get(n.ownerName);
      if (!o.online) o.cells.push(n);
    }
    return map;
  }
  const say = (owner, text, kind = 'base') => ctx.tell(owner, 'colonyNews', { text, kind });
  function awayOf(owner) {
    let away = state.away[owner];
    if (!away?.story) away = state.away[owner] = { ...Absence.newAbsence(), ...(away && { made: away.made || {} }) }; // Older saves have none
    if (!away.since) {
      const cells = ctx.sleepersOf(owner);
      away.since = cells[0]?.asleepSince || clock();
      away.hours = cells.some(c => c.hasProtector) ? Shield.hoursFor(Shield.holds(cells)) : 0; // What the shield can live on
    }
    return away;
  }

  // Cells of one owner, body by body
  function bodies(cells) {
    const groups = new Map();
    for (const c of cells) {
      const id = c.body?.id || c.id;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(c);
    }
    return [...groups.values()];
  }

  // ---------- Work while away ----------
  function farm(c) {
    if (c.type !== 'bacteria' || !c.isFarming || (c.food || 0) >= Creature.roomForFood(c)) return;
    const perks = c.perks || [];
    const rate = FARM_PER_SECOND * ctx.farmRate(c.x, c.y) * (perks.includes('chloro') ? 3 : 1) * (perks.includes('thylakoid') ? 2 : 1);
    c.food = Math.min(Creature.roomForFood(c), (c.food || 0) + rate);
  }
  function workAway(owner, cells, now = Date.now()) {
    const away = awayOf(owner);
    if (night.step(owner, cells, now, 1)) Absence.faded(away, now);
    for (const c of cells) farm(c);
    for (const group of bodies(cells)) Structures.shareStep(group, away.made, (c) => Biomes.valueAt('atp', c.x, c.y));
  }

  // cells: those who are left
  function welcomeBack(owner, cells) {
    const away = state.away[owner];
    delete state.away[owner];
    if (!away?.story) return;
    const report = Absence.reportOf(away);
    if (!report.lost) { // For the badges
      if (Date.now() - away.since > Goals.NIGHT * 3600000) ctx.counted(owner, 'nights');
      if (report.story.some(c => c.held) && !report.story.some(c => c.broke)) ctx.counted(owner, 'held');
    }
    if (report.story.some(c => !c.faded)) ctx.tell(owner, 'raidReport', { ...report, left: cells.length });
    else if (report.made.length) setTimeout(() => say(owner, `Away: ${report.made.map(([what, n]) => `+${n} ${what === 'atp' ? 'ATP' : what}`).join(', ')}`, 'level'), 3000);
  }

  // ---------- Attacks on sleepers ----------
  // A blow at one of them. by: a wild creature, or a player. Returns true if the shield took it
  function guarded(cell, damage, by) {
    const owner = cell.ownerName, away = awayOf(owner), who = by?.isIdlePlayer ? '' : by?.name;
    cell.hurtBy = who;
    if (!night.takes(cell, damage, clock())) {
      Absence.attack(away, clock(), who);
      return false;
    }
    Absence[night.shieldOf(owner).isUp ? 'held' : 'broke'](away, clock(), who);
    return true;
  }
  const sleeperLost = (cell) => Absence.fell(awayOf(cell.ownerName), clock(), cell, cell.hurtBy);
  // Its last creature died. The next one of that name starts from nothing. had: what it had reached.
  // Returns what its owner should hear of it, if they were away
  function colonyLost(owner, had) {
    const away = state.away[owner], born = state.born[owner], at = clock();
    forget(owner);
    return away?.story ? { ...Absence.reportOf(away), isDestroyed: true, at, had: { ...had, born } } : null;
  }

  // ---------- Glands ----------
  const isFoe = (n) => !n.isIdlePlayer && !n.calm && n.variant !== 'golden' && n.health > 0 && (n.provoked || !!n.variant);
  function shoot(gland, foe, sid) {
    shotAt.set(gland.id, Date.now());
    io.emit('glandShot', { x: gland.x, y: gland.y, tx: foe.x, ty: foe.y });
    setTimeout(() => {
      if (ctx.npcs()[foe.id] && foe.health > 0) ctx.damageNPC(foe, Structures.grown(gland, 'poison') || 15, sid || null);
    }, 250);
  }
  // At a creature of another player. What the hit does to it is up to that player's browser
  function shootAt(gland, owner, prey) {
    shotAt.set(gland.id, Date.now());
    io.emit('glandShot', { x: gland.x, y: gland.y, tx: prey.x, ty: prey.y });
    setTimeout(() => ctx.tell(owner.name, 'playerAttacked', { by: gland.id, creatureId: prey.id, damage: Structures.grown(gland, 'poison') || 15, x: gland.x, y: gland.y }), 250);
  }
  const nearestTo = (gland, foes) => foes.map(foe => ({ foe, d: Math.hypot(foe.x - gland.x, foe.y - gland.y) }))
    .filter(({ d }) => d < Structures.grown(gland, 'range')).sort((a, b) => a.d - b.d).find(({ foe }) => Terrain.sees(gland, foe))?.foe;
  // Glands of idle colonies shoot by themselves: at wild foes, and at the player who attacks them
  setInterval(() => {
    const now = Date.now(), glands = idleCells().filter(c => c.job === 'gland' && (c.atp || 0) >= 1 && now - (shotAt.get(c.id) || 0) >= Structures.GLAND_COOLDOWN);
    if (!glands.length) return;
    const foes = Object.values(ctx.npcs()).filter(isFoe);
    for (const gland of glands) {
      const attacker = gland.provoked && gland.provokedBy && ctx.playerOf(gland.provokedBy), foe = nearestTo(gland, foes), prey = !foe && attacker && !attacker.isDead && nearestTo(gland, creaturesOf(attacker));
      if (!foe && !prey) continue;
      gland.atp -= 1;
      foe ? shoot(gland, foe, null) : shootAt(gland, attacker, prey);
    }
  }, 200);

  // ---------- Walls and spines ----------
  let solid = [], solidAt = 0;
  function solidCells() {
    if (Date.now() - solidAt < 150) return solid;
    solidAt = Date.now();
    solid = [];
    for (const p of Object.values(ctx.players())) for (const c of creaturesOf(p)) if (Structures.isSolid(c)) solid.push({ c, sid: p.id });
    for (const n of idleCells()) if (Structures.isSolid(n)) solid.push({ c: n, sid: null });
    return solid;
  }
  function block(npc) {
    if (npc.isIdlePlayer) return;
    const cells = solidCells();
    if (!cells.length) return;
    const touched = Structures.pushOut(npc, cells.map(s => s.c));
    if (touched?.job === 'spikes' && Date.now() - (npc.spikedAt || 0) > 1000) {
      npc.spikedAt = Date.now();
      ctx.damageNPC(npc, Structures.grown(touched, 'spikes'), cells.find(s => s.c === touched).sid);
    }
  }

  // ---------- Raids ----------
  const raidSize = (cells) => Math.min(9, 2 + Math.floor(cells.filter(c => c.job).length / 3));
  const centreOf = (cells) => {
    const jobs = cells.filter(c => c.job), list = jobs.length ? jobs : cells;
    return { x: list.reduce((s, c) => s + c.x, 0) / list.length, y: list.reduce((s, c) => s + c.y, 0) / list.length };
  };
  const watched = (at) => ctx.activePlayers().some(p => creaturesOf(p).some(c => Math.hypot(c.x - at.x, c.y - at.y) < 1600));

  function startRaid(owner, cells) {
    const n = raidSize(cells), at = centreOf(cells), angle = Math.random() * Math.PI * 2;
    const x = at.x + Math.cos(angle) * 900, y = at.y + Math.sin(angle) * 900;
    for (let i = 0; i < n; i++) {
      const npc = ctx.spawnVariant('raider', x + Math.random() * 120 - 60, y + Math.random() * 120 - 60);
      npc.provoked = true;
      raids.set(npc.id, owner);
    }
    if (cells[0].isIdlePlayer) Absence.attack(awayOf(owner), Date.now());
    say(owner, `${n} raiders`, 'swarm');
  }

  function hurtIdle(cell, damage, owner, by) {
    if (guarded(cell, damage, by)) {
      if (by?.variant === 'raider') by.expiresAt = Math.min(by.expiresAt, Date.now() + WORN_OUT);
      return;
    }
    cell.health -= damage;
    cell.lastHit = clock();
    io.emit('npcDamaged', { npcId: cell.id, health: Math.max(0, cell.health), damage, x: cell.x, y: cell.y, ...(by && { angle: Math.atan2(cell.y - by.y, cell.x - by.x) }) });
    if (by) night.rise(owner, cell, by);
    if (cell.health <= 0) ctx.handleNPCDeath(cell);
  }

  // Nobody there to see it: work out how the raid went
  function resolveRaid(owner, cells) {
    Absence.attack(awayOf(owner), clock());
    let threat = raidSize(cells) * 45;
    const shield = night.shieldOf(owner);
    if (shield?.isUp) { // They wear themselves out on it, or break it
      const force = Math.ceil(threat / 45) * ROUNDS * RAIDER_BITE, held = Math.min(1, shield.hp / force);
      guarded(cells[0], force);
      threat *= 1 - held;
      if (threat < 1) return;
    }
    // Raiders get hurt on spines, and break them
    for (const spikes of cells.filter(c => c.job === 'spikes').slice(0, 6)) {
      if (threat <= 0) break;
      threat -= 25;
      hurtIdle(spikes, 40, owner);
    }
    for (const gland of cells.filter(c => c.job === 'gland')) {
      const poison = Structures.grown(gland, 'poison');
      while (threat > 0 && gland.atp >= 1) { gland.atp--; threat -= poison; }
      // Its body's stores feed it
      for (const store of cells.filter(c => c.job === 'storage' && c.body?.id && c.body.id === gland.body?.id)) {
        while (threat > 0 && store.atp >= 1) { store.atp--; threat -= poison; }
      }
    }
    if (threat <= 0) return;
    // From the outside in: whatever sticks out takes the bites
    const at = centreOf(cells);
    // while everybody else strikes back
    for (let round = 0; round < ROUNDS && threat > 0; round++) {
      for (let bites = Math.ceil(threat / 45); bites > 0; bites--) {
        const outer = cells.filter(c => c.health > 0).sort((a, b) => Math.hypot(b.x - at.x, b.y - at.y) - Math.hypot(a.x - at.x, a.y - at.y))[0];
        if (!outer) return;
        hurtIdle(outer, RAIDER_BITE, owner);
      }
      threat -= cells.reduce((sum, c) => sum + (c.health > 0 && Structures.speedOf(c) > 0.1 ? Creature.damage(c) * DEFENDER_BITES : 0), 0);
    }
  }

  function considerRaids(now) {
    for (const [owner, { online, cells }] of owners()) {
      if (cells.filter(c => c.job).length < RAID_MIN_JOBS || night.safeFor(owner)) continue;
      state.nextRaid[owner] ??= now + RAID_GRACE + Math.random() * RAID_VARIES;
      if (now < state.nextRaid[owner]) continue;
      state.nextRaid[owner] = now + (online ? RAID_GAP + Math.random() * RAID_VARIES : RAID_GAP_AWAY);
      if (online || watched(centreOf(cells))) startRaid(owner, cells);
      else resolveRaid(owner, cells);
    }
  }

  // One tick of a raider, in place of the normal creature behaviour
  function stepRaider(npc, now) {
    const owner = raids.get(npc.id), colony = owner && owners().get(owner);
    if (!colony?.cells.length) {
      raids.delete(npc.id);
      delete ctx.npcs()[npc.id];
      return;
    }
    npc.provoked = true;
    // Whoever just hurt it gets bitten back, if close enough; otherwise the nearest of the colony, jobs first
    const prey = now - npc.lastHit < 4000 && ctx.closestCreature(npc, 260);
    let target = null, best = Infinity;
    for (const c of colony.cells) {
      if (c.health <= 0) continue;
      const d = Math.hypot(c.x - npc.x, c.y - npc.y) + (c.job ? 0 : 200);
      if (d < best) { best = d; target = c; }
    }
    const goal = prey ? prey.c : target;
    if (goal) {
      const via = Terrain.headFor(npc, goal, npc.radius, 900, now);
      const course = Math.atan2(via.y - npc.y, via.x - npc.x);
      npc.vx += Math.cos(course) * ctx.moveSpeed * RAIDER_SPEED;
      npc.vy += Math.sin(course) * ctx.moveSpeed * RAIDER_SPEED;
      const reach = npc.radius + (goal.radius || 9) + 14;
      if (Math.hypot(goal.x - npc.x, goal.y - npc.y) < reach) ctx.strike(npc, goal, { of: prey ? prey.playerId : colony.online?.id, damage: RAIDER_BITE, reach });
    }
    for (const [id, o] of raids) {
      const other = id !== npc.id && o === owner && ctx.npcs()[id];
      if (!other) continue;
      const dx = npc.x - other.x, dy = npc.y - other.y, dist = Math.hypot(dx, dy) || 1, room = npc.radius + other.radius + 4;
      if (dist < room) { npc.x += dx / dist * (room - dist) * 0.4; npc.y += dy / dist * (room - dist) * 0.4; }
    }
    npc.vx *= ctx.friction;
    npc.vy *= ctx.friction;
    npc.x += npc.vx;
    npc.y += npc.vy;
    block(npc);
  }

  // ---------- The clock ----------
  const wasAway = new Set();
  setInterval(() => {
    const now = Date.now();
    for (const [id] of raids) if (!ctx.npcs()[id]) raids.delete(id);
    for (const [owner, { online, cells }] of owners()) {
      if (online) {
        night.wake(owner);
        if (wasAway.delete(owner) || state.away[owner]) welcomeBack(owner, cells);
        continue;
      }
      wasAway.add(owner);
      workAway(owner, cells);
    }
    considerRaids(now);
  }, 1000);

  // The server may have slept (Render does when nobody plays): catch up. Called once the idle creatures are loaded
  function catchUp() {
    const seconds = Math.floor(Math.min(AWAY_LIMIT, Math.max(0, Date.now() - (state.at || Date.now()))) / 1000);
    const colonies = owners();
    const from = Date.now() - seconds * 1000;
    for (const [owner, { cells }] of colonies) {
      for (let i = 1; i <= seconds; i++) {
        caughtUpTo = from + i * 1000;
        workAway(owner, cells.filter(c => c.health > 0), caughtUpTo);
        if (i % 3600 || night.safeFor(owner, caughtUpTo)) continue;
        if (cells.filter(c => c.job && c.health > 0).length >= RAID_MIN_JOBS) resolveRaid(owner, cells.filter(c => c.health > 0));
      }
    }
    caughtUpTo = 0;
    if (seconds > 60) console.log(`Colonies caught up on ${Math.round(seconds / 60)} minutes`);
    save();
  }

  // ---------- What players do ----------
  function register(socket) {
    // A toxin gland in the browser fired: check it could, then hurt. At something wild (npcId), or a creature of another player (preyId)
    socket.on('glandShoot', (data) => {
      const p = ctx.playerOf(socket.id), owner = p && typeof data?.preyId === 'string' && Object.values(ctx.players()).find(o => o !== p && !o.isDead && !o.isInactive && creaturesOf(o).some(c => c.id === data.preyId));
      const foe = owner ? creaturesOf(owner).find(c => c.id === data.preyId) : data && typeof data.npcId === 'string' && ctx.npcs()[data.npcId];
      if (!p || !foe || !(owner ? !night.safeFor(owner.name) : isFoeOrWild(foe)) || typeof data.gland !== 'string') return;
      const gland = creaturesOf(p).find(c => c.id === data.gland && c.job === 'gland');
      if (!gland || !(Math.hypot(gland.x - data.x, gland.y - data.y) < 300)) return;
      if (!(Math.hypot(foe.x - data.x, foe.y - data.y) < Structures.grown(gland, 'range') + 80) || !Terrain.sees(gland, foe)) return;
      if (Date.now() - (shotAt.get(gland.id) || 0) < Structures.GLAND_COOLDOWN * 0.8) return;
      if (!owner) return shoot({ ...gland, x: data.x, y: data.y }, foe, p.id);
      night.forfeit(p.name);
      shootAt({ ...gland, x: data.x, y: data.y }, owner, foe);
    });
  }
  const isFoeOrWild = (n) => !n.isIdlePlayer && !n.calm && n.variant !== 'golden' && n.health > 0;

  // A cheat: a raid right now
  function raid(owner) {
    const colony = owners().get(owner);
    if (colony?.cells.length) startRaid(owner, colony.cells);
  }

  return { register, stepRaider, block, catchUp, save, hurtIdle, rename, forget, raid, owners, resolveRaid, workAway, guarded, sleeperLost, colonyLost, night }; // Also for tests
};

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
const Base = require('./public/base');
const Goals = require('./public/goals');
const Ores = require('./public/ores');

const RAID_GRACE = 8 * 60000;           // Before the first one, once a colony is worth it
const RAID_GAP = 10 * 60000, RAID_VARIES = 5 * 60000;
const RAID_GAP_AWAY = 60 * 60000;       // Raids are rarer while the owner is away
const RAID_MIN_JOBS = 4;                // Not worth raiding below this, unless the colony holds a great vent
const VENT_DRAWS = 0.6;                 // For those raids come after this share of the usual time
const RAIDER_BITE = 10, RAIDER_SPEED = 0.85;
const AWAY_LIMIT = 8 * 3600000;         // Most time caught up on after the server slept
const CARRIER_SPEED = 165;              // Pixels a second, as a tadpole swims in the browser
const FARM_PER_SECOND = 0.03;           // A farming bacterium's food, as in the browser
const WORN_OUT = 45000;                 // So long raiders keep at those they can hardly hurt
const ROUNDS = 15;                      // Of bites in a raid that nobody sees
const DEFENDER_BITES = 0.5;             // In each of them: strikes of a creature that fights back
const MOST_HOURS = 999;                 // Told of a Protector that never runs out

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
    state, beginnerTime: ctx.beginnerTime, npcs: ctx.npcs, sleepersOf: ctx.sleepersOf, tellNear: ctx.tellNear, tell: ctx.tell,
    strike: ctx.strike, moveSpeed: ctx.moveSpeed, players: ctx.players, food: ctx.food, eat: ctx.eat, ventOf: ctx.ventOf,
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
  const idleCells = () => Object.values(ctx.npcs()).filter(n => n.isIdlePlayer && n.ownerName); // Also those of wild colonies (wild.js)
  function owners() {
    const map = new Map();
    for (const p of Object.values(ctx.players())) if (p.name) map.set(p.name, { online: p, cells: creaturesOf(p) });
    for (const n of idleCells()) {
      if (n.isWild) continue;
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
      const home = Base.homeOf(cells);
      away.hours = home ? Math.min(MOST_HOURS, Base.hoursOf(home, cells, farmsOf, atpPace, richAt)) : 0; // How long its Protector has ATP
    }
    return away;
  }

  // ---------- Work while away ----------
  const farmsOf = (c) => (c.job === 'collector' ? Structures.grown(c, 'filters') * ctx.filterRate(c.x, c.y) : 3600 * FARM_PER_SECOND * ctx.farmRate(c.x, c.y)) * (c.perks?.includes('chloro') ? 3 : 1) * (c.perks?.includes('thylakoid') ? 2 : 1); // Plankton an hour
  const atpPace = (c) => (c.job === 'drill' ? Ores.paceAt(c.x, c.y) : Biomes.valueAt('atp', c.x, c.y)), richAt = (c) => Biomes.valueAt('food', c.x, c.y);
  const isEndless = (cells) => { const home = Base.homeOf(cells); return !!home && Base.hoursOf(home, cells, farmsOf, atpPace, richAt) === Infinity; };
  // What there is to be done every second by these: it stays the same as long as they do
  function shiftOf(cells) {
    const pools = Base.poolsOf(cells), gathered = pools.map(pool => { const homes = pool.filter(c => c.hasProtector && c.health > 0); return { pool, homes, rate: homes.length ? Base.broughtTo(homes, cells, richAt(homes[0])) / 3600 : 0 }; }).filter(base => base.rate);
    const paces = new Map(), pace = (c) => { if (!paces.has(c)) paces.set(c, atpPace(c)); return paces.get(c); };
    // Carriers go to and fro: so much of it they bring every second, as if it came evenly
    const carriers = cells.filter(Base.isCarrier).flatMap(c => {
      const [from, to] = c.route.split(' ').map(id => { const at = cells.find(o => Base.idOf(o) === id); return at && { at, stores: pools.find(pool => pool.includes(at)).filter(o => o.job === 'storage') }; });
      if (!from?.stores.length || !to?.stores.length) return [];
      const seconds = 2 * Math.hypot(from.at.x - to.at.x, from.at.y - to.at.y) * 1.08 / CARRIER_SPEED + 12;
      return [{ from: from.stores, to: to.stores, rate: Creature.roomOf(c) / seconds, due: 0 }];
    });
    return { n: cells.length, carriers, farmers: cells.filter(Structures.isFarmer).map(c => ({ c, rate: farmsOf(c) / 3600 })), work: Structures.shiftOf(cells, pools), gathered, pace };
  }
  const roomIn = (c) => (c.job === 'storage' ? Structures.storageRoom(c, 'plankton') : Creature.roomForFood(c) - (c.food || 0));
  // What gatherers bring home. It goes to one of them for a while, then to who needs it most by then
  function bringHome(base, made) {
    if (!base.to || !(base.to.health > 0) || --base.left < 0 || roomIn(base.to) < 1) Object.assign(base, { to: Base.takerFor(base.homes[0], base.pool, roomIn), left: 20 });
    if (!base.to) return;
    base.to.food = (base.to.food || 0) + base.rate;
    made.plankton = (made.plankton || 0) + base.rate;
  }
  function workAway(owner, cells, now = Date.now(), shift = shiftOf(cells)) {
    const away = awayOf(owner);
    if (night.step(owner, cells, now, 1)) Absence.faded(away, now);
    for (const { c, rate } of shift.farmers) if ((c.food || 0) < Creature.roomForFood(c)) c.food = Math.min(Creature.roomForFood(c), (c.food || 0) + rate);
    for (const base of shift.gathered) bringHome(base, away.made);
    Structures.workStep(shift.work, away.made, shift.pace, null, roomIn);
    for (const way of shift.carriers) carry(way);
  }
  function carry(way) {
    for (way.due += way.rate; way.due >= 1; way.due--) {
      const kind = Structures.CARGO.find(k => way.from.some(c => c.health > 0 && (c.items?.[k] || 0) >= 1) && way.to.some(c => c.health > 0 && Structures.storageRoom(c, k) >= 1));
      if (!kind) { way.due = 0; return; }
      const store = way.from.find(c => c.health > 0 && (c.items?.[kind] || 0) >= 1), into = way.to.find(c => c.health > 0 && Structures.storageRoom(c, kind) >= 1);
      store.items = { ...store.items, [kind]: store.items[kind] - 1 };
      if (!store.items[kind]) delete store.items[kind];
      into.items = { ...into.items, [kind]: (into.items?.[kind] || 0) + 1 };
    }
  }

  // The same for a wild colony, of which nobody is told anything
  function workWild(owner, cells, now, shift) {
    night.step(owner, cells, now, 1);
    for (const { c, rate } of shift.farmers) if ((c.food || 0) < Creature.roomForFood(c)) c.food = Math.min(Creature.roomForFood(c), (c.food || 0) + rate);
    Structures.workStep(shift.work, {}, shift.pace, null, roomIn);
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
    if (report.story.length) ctx.tell(owner, 'raidReport', { ...report, left: cells.length });
    else { // All of it in one line
      const homes = cells.filter(c => c.hasProtector), isDry = homes.length > 0 && !homes.some(p => p.atp > 0);
      const news = [report.made.length && `Away: ${report.made.map(([what, n]) => `+${n} ${what === 'atp' ? 'ATP' : what}`).join(', ')}`, isDry && 'Your Protector has run out of ATP'].filter(Boolean);
      if (news.length) setTimeout(() => say(owner, news.join('. '), isDry ? 'swarm' : 'level'), 3000);
    }
  }

  // ---------- Attacks on sleepers ----------
  // A blow at one of them is noted. by: a wild creature, or a player
  function struck(cell, by) {
    if (cell.isWild) return;
    const who = by?.isIdlePlayer ? '' : by?.name;
    cell.hurtBy = who;
    Absence[cell.isCovered || cell.circle ? 'held' : 'attack'](awayOf(cell.ownerName), clock(), who);
  }
  function sleeperLost(cell) {
    const away = awayOf(cell.ownerName);
    if (cell.circle) Absence.broke(away, clock(), cell.hurtBy); // It was the Protector
    Absence.fell(away, clock(), cell, cell.hurtBy);
  }
  // Its last creature died. The next one of that name starts from nothing. had: what it had reached.
  // Returns what its owner should hear of it, if they were away
  function colonyLost(owner, had) {
    const away = state.away[owner], born = state.born[owner], at = clock();
    forget(owner);
    return away?.story ? { ...Absence.reportOf(away), isDestroyed: true, at, had: { ...had, born } } : null;
  }

  // ---------- Glands ----------
  const isFoe = (n) => !n.isIdlePlayer && !n.calm && !['golden', 'behemoth', 'outrider'].includes(n.variant) && n.health > 0 && (n.provoked || !!n.variant);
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
    const now = Date.now(), glands = idleCells().filter(c => c.job === 'gland' && c.atp > 0 && now - (shotAt.get(c.id) || 0) >= Structures.GLAND_COOLDOWN);
    if (!glands.length) return;
    const foes = Object.values(ctx.npcs()).filter(isFoe);
    for (const gland of glands) {
      const attacker = gland.provoked && gland.provokedBy && ctx.playerOf(gland.provokedBy), foe = nearestTo(gland, foes), prey = !foe && attacker && !attacker.isDead && nearestTo(gland, creaturesOf(attacker));
      if ((!foe && !prey) || !Structures.takeAtp(Base.poolOf(gland, ctx.sleepersOf(gland.ownerName)), 1)) continue;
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
    struck(cell, by);
    if ((cell.isCovered || cell.circle) && by?.variant === 'raider') by.expiresAt = Math.min(by.expiresAt, Date.now() + WORN_OUT);
    damage *= night.softness(cell);
    cell.health -= damage;
    cell.lastHit = clock();
    io.emit('npcDamaged', { npcId: cell.id, health: Math.max(0, cell.health), damage, isCovered: !!cell.isCovered, x: cell.x, y: cell.y, ...(by && { angle: Math.atan2(cell.y - by.y, cell.x - by.x) }) });
    if (by) night.rise(owner, cell, by);
    if (cell.health <= 0) ctx.handleNPCDeath(cell);
  }

  // Nobody there to see it: work out how the raid went
  function resolveRaid(owner, cells) {
    Absence.attack(awayOf(owner), clock());
    let threat = raidSize(cells) * 45;
    // Raiders get hurt on spines, and break them
    for (const spikes of cells.filter(c => c.job === 'spikes').slice(0, 6)) {
      if (threat <= 0) break;
      threat -= 25;
      hurtIdle(spikes, 40, owner);
    }
    for (const pool of Base.poolsOf(cells)) for (const gland of pool.filter(c => c.job === 'gland')) while (threat > 0 && Structures.takeAtp(pool, 1)) threat -= Structures.grown(gland, 'poison');
    if (threat <= 0) return;
    // From the outside in: whatever sticks out takes the bites
    const at = centreOf(cells);
    // while everybody else strikes back
    for (let round = 0; round < ROUNDS && threat > 0; round++) {
      for (let bites = Math.ceil(threat / 45); bites > 0; bites--) {
        const outer = cells.filter(c => c.health > 0 && !c.isCovered).sort((a, b) => Math.hypot(b.x - at.x, b.y - at.y) - Math.hypot(a.x - at.x, a.y - at.y))[0];
        if (!outer) return;
        hurtIdle(outer, RAIDER_BITE, owner);
      }
      threat -= cells.reduce((sum, c) => sum + (c.health > 0 && Structures.speedOf(c) > 0.1 ? Creature.damage(c) * DEFENDER_BITES : 0), 0);
    }
  }

  function considerRaids(now) {
    for (const [owner, { online, cells }] of owners()) {
      const isKeeper = !!ctx.holdsVent?.(owner);
      if ((cells.filter(c => c.job).length < RAID_MIN_JOBS && !isKeeper) || night.safeFor(owner)) continue;
      state.nextRaid[owner] ??= now + RAID_GRACE + Math.random() * RAID_VARIES;
      if (now < state.nextRaid[owner]) continue;
      state.nextRaid[owner] = now + (online ? RAID_GAP + Math.random() * RAID_VARIES : RAID_GAP_AWAY) * (isKeeper ? VENT_DRAWS : 1);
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
    // Whoever is in the circle of a Protector they can hardly hurt: so they go for the Protector, or for those outside
    const safe = Base.leftAlone(colony.cells);
    let target = null, best = Infinity;
    for (const c of colony.cells) {
      if (c.health <= 0 || (safe?.has(c.id) && !c.hasProtector)) continue;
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
      let alive = cells.filter(c => c.health > 0), shift = shiftOf(alive);
      for (let i = 1; i <= seconds; i++) {
        caughtUpTo = from + i * 1000;
        workAway(owner, alive, caughtUpTo, shift);
        if (i % 3600 || night.safeFor(owner, caughtUpTo)) continue;
        for (const c of alive) c.health = c.maxHealth; // An hour is long enough for any wound
        if (alive.filter(c => c.job).length >= RAID_MIN_JOBS) resolveRaid(owner, alive);
        alive = cells.filter(c => c.health > 0);
        if (alive.length !== shift.n) shift = shiftOf(alive);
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
      if (!p || !foe || !(owner ? !night.safeFrom(owner.name, p.name) : isFoeOrWild(foe)) || typeof data.gland !== 'string') return;
      const gland = creaturesOf(p).find(c => c.id === data.gland && c.job === 'gland');
      if (!gland || !(Math.hypot(gland.x - data.x, gland.y - data.y) < 300)) return;
      if (!(Math.hypot(foe.x - data.x, foe.y - data.y) < Structures.grown(gland, 'range') + 80) || !Terrain.sees(gland, foe)) return;
      if (Date.now() - (shotAt.get(gland.id) || 0) < Structures.GLAND_COOLDOWN * 0.8) return;
      if (!owner) return shoot({ ...gland, x: data.x, y: data.y }, foe, p.id);
      night.provoke(p.name, owner.name);
      shootAt({ ...gland, x: data.x, y: data.y }, owner, foe);
    });
  }
  const isFoeOrWild = (n) => (!n.isIdlePlayer || n.isWild) && !n.calm && n.variant !== 'golden' && n.health > 0;

  // Something a colony has been given while its player is away (vents.js): for the story of that time
  function gave(owner, kind) { const { made } = awayOf(owner); made[kind] = (made[kind] || 0) + 1; }

  // A cheat: a raid right now
  function raid(owner) {
    const colony = owners().get(owner);
    if (colony?.cells.length) startRaid(owner, colony.cells);
  }

  return { register, gave, stepRaider, block, catchUp, save, hurtIdle, rename, forget, raid, owners, resolveRaid, workAway, workWild, shiftOf, struck, sleeperLost, colonyLost, night, isEndless }; // Also for tests
};

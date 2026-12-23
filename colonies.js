// Colonies on the server: cells with jobs while their owner is away (they keep
// working), toxin glands, walls and spines in the way of wild creatures, raids,
// and turning the old fixed bases into cells. The job rules are in public/structures.js.
// While a player is online their creatures live in the browser; once they leave,
// every creature stays as an idle NPC (server.js) and is looked after here.
const fs = require('fs');
const Structures = require('./public/structures');
const Biomes = require('./public/biomes');
const Terrain = require('./public/terrain');

const RAID_GRACE = 8 * 60000;           // A new colony is left alone for a while
const RAID_GAP = 10 * 60000, RAID_VARIES = 5 * 60000;
const RAID_GAP_AWAY = 60 * 60000;       // Raids are rarer while the owner is away
const RAID_MIN_JOBS = 4;                // Not worth raiding below this
const RAIDER_BITE = 10, RAIDER_RATE = 1000, RAIDER_SPEED = 0.85;
const AWAY_LIMIT = 8 * 3600000;         // Most time caught up on after the server slept
const FARM_PER_SECOND = 0.03;           // A farming bacterium's food, as in the browser
const BACTERIA_HOLDS = 30;

module.exports = function createColonies(ctx) {
  const { io, file } = ctx;
  let state = { at: Date.now(), away: {}, nextRaid: {}, grants: {} };
  try {
    state = { ...state, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Could not read colonies file:', error.message);
  }
  function save() {
    state.at = Date.now();
    try {
      fs.writeFileSync(file + '.new', JSON.stringify(state));
      fs.renameSync(file + '.new', file);
    } catch (error) {
      console.error('Could not save colonies file:', error.message);
    }
  }
  setInterval(save, 15000);
  process.on('exit', save);

  const raids = new Map();   // raider id → owner
  const shotAt = new Map();  // gland id → time

  // ---------- Who has what ----------
  const creaturesOf = (p) => (p.creatures?.length ? p.creatures : [p]);
  const onlinePlayer = (owner) => Object.values(ctx.players()).find(p => p.name === owner && !p.isInactive);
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
  const socketsOf = (owner) => [...io.sockets.sockets.values()].filter(s => ctx.usernameOf(s.id) === owner || ctx.players()[s.id]?.name === owner);
  const say = (owner, text, kind = 'base') => { for (const s of socketsOf(owner)) s.emit('colonyNews', { text, kind }); };
  const awayOf = (owner) => (state.away[owner] ||= { made: {}, lost: {}, raids: 0 });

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
    if (c.type !== 'bacteria' || !c.isFarming || (c.food || 0) >= BACTERIA_HOLDS) return;
    const perks = c.perks || [];
    const rate = FARM_PER_SECOND * ctx.farmRate(c.x, c.y) * (perks.includes('chloro') ? 3 : 1) * (perks.includes('thylakoid') ? 2 : 1);
    c.food = Math.min(BACTERIA_HOLDS, (c.food || 0) + rate);
  }
  function workAway(owner, cells) {
    const away = awayOf(owner);
    for (const c of cells) farm(c);
    for (const group of bodies(cells)) Structures.shareStep(group, away.made, (c) => Biomes.valueAt('atp', c.x, c.y));
    for (const c of cells) if (c.job === 'storage') c.food = Math.min(c.food || 0, Structures.STORAGE.plankton);
  }

  function welcomeBack(owner) {
    const away = state.away[owner];
    delete state.away[owner];
    if (!away) return;
    const list = (o, sign) => Object.entries(o).filter(([, n]) => n >= 1).map(([k, n]) => `${sign}${Math.floor(n)} ${k === 'atp' ? 'ATP' : k}`).join(', ');
    const lost = list(away.lost, '−');
    const parts = [away.raids && `${away.raids} raid${away.raids > 1 ? 's' : ''}`, lost, list(away.made, '+')].filter(Boolean);
    if (parts.length) setTimeout(() => say(owner, `Away: ${parts.join(', ')}`, lost ? 'swarm' : 'level'), 3000);
  }

  // ---------- Glands ----------
  const isFoe = (n) => !n.isIdlePlayer && n.variant !== 'golden' && n.health > 0 && (n.provoked || !!n.variant);
  function shoot(gland, foe, sid) {
    shotAt.set(gland.id, Date.now());
    io.emit('glandShot', { x: gland.x, y: gland.y, tx: foe.x, ty: foe.y });
    setTimeout(() => {
      if (ctx.npcs()[foe.id] && foe.health > 0) ctx.damageNPC(foe, Structures.GLAND_DAMAGE, sid || null);
    }, 250);
  }
  // Glands of idle colonies shoot by themselves
  setInterval(() => {
    const now = Date.now(), foes = Object.values(ctx.npcs()).filter(isFoe);
    if (!foes.length) return;
    for (const gland of idleCells()) {
      if (gland.job !== 'gland' || (gland.atp || 0) < 1 || now - (shotAt.get(gland.id) || 0) < Structures.GLAND_COOLDOWN) continue;
      let foe = null, best = Structures.GLAND_RANGE;
      for (const n of foes) {
        const d = Math.hypot(n.x - gland.x, n.y - gland.y);
        if (d < best && Terrain.sees(gland, n)) { best = d; foe = n; }
      }
      if (!foe) continue;
      gland.atp -= 1;
      shoot(gland, foe, null);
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
      ctx.damageNPC(npc, Structures.SPIKE_DAMAGE, cells.find(s => s.c === touched).sid);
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
    say(owner, `${n} raiders`, 'swarm');
  }

  function hurtIdle(cell, damage, owner) {
    cell.health -= damage;
    cell.lastHit = Date.now();
    io.emit('npcDamaged', { npcId: cell.id, health: Math.max(0, cell.health), damage, x: cell.x, y: cell.y });
    if (cell.health > 0) return;
    const away = awayOf(owner);
    const name = cell.job ? Structures.JOBS[cell.job].name.toLowerCase() : cell.type;
    away.lost[name] = (away.lost[name] || 0) + 1;
    ctx.handleNPCDeath(cell);
  }

  // Nobody there to see it: work out how the raid went
  function resolveRaid(owner, cells) {
    const away = awayOf(owner);
    away.raids++;
    let threat = raidSize(cells) * 45;
    // Raiders get hurt on spines, and break them
    for (const spikes of cells.filter(c => c.job === 'spikes').slice(0, 6)) {
      if (threat <= 0) break;
      threat -= 25;
      hurtIdle(spikes, 40, owner);
    }
    for (const gland of cells.filter(c => c.job === 'gland')) {
      while (threat > 0 && gland.atp >= 1) { gland.atp--; threat -= Structures.GLAND_DAMAGE; }
      // Its body's stores feed it
      for (const store of cells.filter(c => c.job === 'storage' && c.body?.id && c.body.id === gland.body?.id)) {
        while (threat > 0 && store.atp >= 1) { store.atp--; threat -= Structures.GLAND_DAMAGE; }
      }
    }
    if (threat <= 0) return;
    // From the outside in: whatever sticks out takes the bites
    const at = centreOf(cells);
    let bites = Math.ceil(threat / 45) * 15;
    while (bites-- > 0) {
      const outer = cells.filter(c => c.health > 0).sort((a, b) => Math.hypot(b.x - at.x, b.y - at.y) - Math.hypot(a.x - at.x, a.y - at.y))[0];
      if (!outer) return;
      hurtIdle(outer, RAIDER_BITE, owner);
    }
  }

  function considerRaids(now) {
    for (const [owner, { online, cells }] of owners()) {
      if (cells.filter(c => c.job).length < RAID_MIN_JOBS) continue;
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
      const angle = Math.atan2(goal.y - npc.y, goal.x - npc.x), via = Terrain.headFor(npc, goal, npc.radius, 900, now);
      const course = Math.atan2(via.y - npc.y, via.x - npc.x);
      npc.vx += Math.cos(course) * ctx.moveSpeed * RAIDER_SPEED;
      npc.vy += Math.sin(course) * ctx.moveSpeed * RAIDER_SPEED;
      const touching = Math.hypot(goal.x - npc.x, goal.y - npc.y) < npc.radius + (goal.radius || 9) + 14;
      if (touching && now - npc.lastAttack > RAIDER_RATE) {
        npc.lastAttack = npc.attackLungeTime = now;
        npc.attackLungeAngle = angle;
        if (prey) ctx.hurtPlayer(prey.playerId, npc, RAIDER_BITE);
        else if (colony.online) ctx.hurtPlayer(colony.online.id, npc, RAIDER_BITE);
        else hurtIdle(goal, RAIDER_BITE, owner);
      }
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
        if (wasAway.delete(owner) || state.away[owner]) welcomeBack(owner);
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
    for (const [owner, { cells }] of colonies) {
      for (let i = 0; i < seconds; i++) workAway(owner, cells);
      for (let hour = 3600; hour <= seconds; hour += 3600) {
        if (cells.filter(c => c.job && c.health > 0).length >= RAID_MIN_JOBS) resolveRaid(owner, cells.filter(c => c.health > 0));
      }
    }
    if (seconds > 60) console.log(`Colonies caught up on ${Math.round(seconds / 60)} minutes`);
    convertOldBases();
    save();
  }

  // ---------- Old bases become cells ----------
  // Once: the tank becomes a storage cell, settled creatures come back with the matching job,
  // and what was built from food alone goes back as food into the store
  function convertOldBases() {
    if (!ctx.basesFile || !fs.existsSync(ctx.basesFile)) return;
    let bases = {};
    try { bases = JSON.parse(fs.readFileSync(ctx.basesFile, 'utf8')); } catch (error) { console.error('Could not read old bases:', error.message); return; }
    const JOB_FOR = { mito: 'power', ribo: 'ribo', gland: 'gland' };
    const REFUND = { wall: 2, gate: 4, spikes: 4, algae: 5, tube: 1 };
    for (const base of Object.values(bases)) {
      if (!base.owner || base.owner.startsWith('guest:')) continue;
      const tank = base.parts?.['0,0'] || { inv: {} };
      const items = Object.fromEntries(Object.entries(tank.inv || {}).filter(([k, n]) => k !== 'food' && k !== 'atp' && n > 0));
      let food = tank.inv?.food || 0;
      const grants = [];
      for (const part of Object.values(base.parts || {})) {
        if (part.kind === 'tank') continue;
        if (REFUND[part.kind]) { food += REFUND[part.kind]; continue; }
        if (!part.creature) continue;
        const c = { ...part.creature, body: null, items: { ...(part.creature.items || {}), ...(part.kind === 'ribo' ? part.inv : {}) } };
        delete c.items.atp; delete c.items.food;
        if (JOB_FOR[part.kind]) Object.assign(c, { job: JOB_FOR[part.kind], atp: part.inv?.atp || 0 });
        if (part.kind === 'farm') c.isFarming = true;
        grants.push(c);
      }
      grants.unshift({ type: 'cell', job: 'storage', food: Math.min(Structures.STORAGE.plankton, food), atp: Math.min(Structures.STORAGE.atp, tank.inv?.atp || 0), items });
      state.grants[base.owner] = (state.grants[base.owner] || []).concat(grants);
    }
    fs.renameSync(ctx.basesFile, ctx.basesFile + '.converted');
    console.log(`Turned ${Object.keys(bases).length} old bases into cells`);
  }

  // ---------- What players do ----------
  function register(socket) {
    // A toxin gland in the browser fired: check it could, then hurt
    socket.on('glandShoot', (data) => {
      const p = ctx.playerOf(socket.id), foe = data && ctx.npcs()[data.npcId];
      if (!p || !foe || !isFoeOrWild(foe) || typeof data.gland !== 'string') return;
      const gland = creaturesOf(p).find(c => c.id === data.gland && c.job === 'gland');
      if (!gland || !(Math.hypot(gland.x - data.x, gland.y - data.y) < 300)) return;
      if (!(Math.hypot(foe.x - data.x, foe.y - data.y) < Structures.GLAND_RANGE + 80) || !Terrain.sees(gland, foe)) return;
      if (Date.now() - (shotAt.get(gland.id) || 0) < Structures.GLAND_COOLDOWN * 0.8) return;
      shoot({ id: gland.id, x: data.x, y: data.y }, foe, p.id);
    });
    // Cells owed from an old base
    socket.on('colonyHello', () => {
      const owner = ctx.usernameOf(socket.id), list = owner && state.grants[owner];
      if (!list?.length) return;
      delete state.grants[owner];
      save();
      socket.emit('colonyGrant', list);
      say(owner, 'Your base is made of cells now', 'level');
    });
    // Cheats, like /event: a raid right now
    socket.on('raidMe', () => {
      const owner = ctx.usernameOf(socket.id) || ctx.players()[socket.id]?.name, colony = owner && owners().get(owner);
      if (colony?.cells.length) startRaid(owner, colony.cells);
    });
  }
  const isFoeOrWild = (n) => !n.isIdlePlayer && n.variant !== 'golden' && n.health > 0;

  return { register, stepRaider, block, catchUp, save, owners, resolveRaid, workAway }; // The last three for tests
};

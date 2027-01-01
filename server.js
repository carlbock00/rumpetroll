const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const socketIO = require('socket.io');
const config = require('./config');
const { db, backUp } = require('./db');
const gate = require('./gate');
const createSessions = require('./sessions');
const createDoor = require('./door');
const createPulse = require('./pulse');
const createPeople = require('./people');
const createSight = require('./sight');
const createFights = require('./fights');
const createCombat = require('./combat');
const createChat = require('./chat');
const createRanks = require('./ranks');
const createVents = require('./vents');
const createWild = require('./wild');
const createBadges = require('./badges');
const createExpansion = require('./expansion');
const createWorld = require('./world');
const createItems = require('./items');
const createGuards = require('./guards');
const createColonies = require('./colonies');
const createWildlife = require('./wildlife');
const Biomes = require('./public/biomes');
const Landmarks = require('./public/landmarks');
const Terrain = require('./public/terrain');
const Structures = require('./public/structures');
const Motion = require('./public/motion');
const Base = require('./public/base');

const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
  allowRequest: (request, answer) => answer(null, gate.isFromHere(request)),
  maxHttpBufferSize: 5e5,
  pingInterval: 15000,
  pingTimeout: 12000
});

if (config.online && !config.keepsData) console.warn('WARNING: no disk (DATA_DIR or /data). Accounts and colonies are lost with every restart.');
console.log(`Data in ${config.dataDir}`);
require('./oldsaves')(); // Before anything asks for what is saved

const sessions = createSessions(), door = createDoor({ secret: createSessions.SECRET });
app.set('trust proxy', config.online ? 1 : false); // The host's proxy ends the encryption
app.disable('x-powered-by');
app.use(gate.headers);
// busy: percent of a core, held: the longest hold-up in ms. trips: how long the lines of those who play are, there and back
const pulse = createPulse();
app.get('/healthz', (req, res) => res.json({
  ok: true, version, players: Object.keys(players).length, asleep: people.coloniesAsleep(), keepsData: config.keepsData, ...pulse(),
  trips: Object.values(players).map(p => Math.round(p.trip || 0)).sort((a, b) => a - b)
}));

// ---------- The world ----------
const players = {}; // socket id → who plays, see people.js
const nameOf = (socketId) => io.sockets.sockets.get(socketId)?.data.me?.name;
const npcs = {};    // Wild creatures, and those of players who are away
const food = {};
let foodIdCounter = 0;
let npcIdCounter = 0;

// Everything that happens in the world is announced through this, as if it were io. What
// happens somewhere is only told to those who are near (see sight.js)
const NEAR_EVENTS = { npcDied: 1, npcDamaged: 1, idlePlayerDied: 1, glandShot: 1, telegraph: 1, slam: 1, areaEffect: 1 };
const crowd = {
  to: (id) => io.to(id),
  sockets: io.sockets,
  emit(event, data, except) {
    if (event === 'foodSpawned') sight.foodCame(data);
    else if (event === 'foodEaten') sight.foodWent(data);
    else if (event === 'foodDrift') sight.foodDrifted(data);
    else if (event === 'itemDrift') sight.itemsDrifted(data);
    else if (event === 'objectState' && !data.broken && data.hp !== null) sight.near(data.x, data.y, event, data); // Only chipped
    else if (NEAR_EVENTS[event]) sight.near(data.x, data.y, event, data, except);
    else io.emit(event, data);
  }
};

// NPC Constants (must match client)
const NPC_MOVE_SPEED = 0.034; // 20% slower top speed
const FRICTION = 0.988;
const ARRIVAL_THRESHOLD = 30;
const NPC_TADPOLE_RADIUS = 11.2;
const NPC_CELL_RADIUS = 40;
const NPC_TADPOLE_HEALTH = 100; // Too much for a new tadpole: it wins one fight in six. With Health 1 and Damage 1 it is nine in ten
const NPC_CELL_HEALTH = 130; // A fair fight for a new cell, or a tadpole with a few levels
const NPC_MAX_HEALTH = 100;
const NPC_HEALTH_REGEN_RATE = 0.015;
const ATTACK_DAMAGE = 14; // Player base damage (weak at start)
const NPC_TADPOLE_DAMAGE = 20; // How often they strike, and how surely: public/strikes.js
const NPC_CELL_DAMAGE = 28;
const ATTACK_RANGE = 80;
const CELL_DAMAGE_RESISTANCE = 0.6;

// Get spawn center based on active players
function getSpawnCenter() {
  const activePlayers = Object.values(players).filter(p => !p.isInactive && !p.isIdle);
  if (activePlayers.length === 0) {
    return { x: 0, y: 0 };
  }
  // Return center of all active players
  const sumX = activePlayers.reduce((sum, p) => sum + p.x, 0);
  const sumY = activePlayers.reduce((sum, p) => sum + p.y, 0);
  return { x: sumX / activePlayers.length, y: sumY / activePlayers.length };
}

// Spawn radius for NPCs and food around players
const SPAWN_RADIUS = 1500;
const OUT_OF_VIEW = 950; // Further from a player than this, creatures may come and go unseen
const DESPAWN_RADIUS = 1800;
const CELL_MIN_DIST_FROM_PLAYERS = 600;

// World events, special creatures, venom, colony levels (see expansion.js)
const expansion = createExpansion({
  leavesAlone: (...who) => leavesAlone(...who),
  erupt: (at) => world.erupt(at), // world is made further down
  drift: (thing) => world.drift(thing),
  paceAt: (x, y) => Biomes.valueAt('speed', x, y),
  isClear: (x, y) => world.isClear(x, y),
  guards: () => guards,
  colonies: () => colonies,
  wildlife: () => wildlife,
  io: crowd,
  players: () => players,
  npcs: () => npcs,
  food: () => food,
  nextFoodId: () => `food_${foodIdCounter++}`,
  usernameOf: nameOf,
  mayCheat: (socket) => people.mayCheat(socket.data.me),
  killed: (socketId, npc) => {
    people.tally(socketId, 'kills');
    if (npc.variant === 'boss') people.tally(socketId, 'leviathans');
    if (npc.variant === 'golden') people.tally(socketId, 'golden');
    if (npc.variant === 'behemoth') people.tally(socketId, 'behemoths');
  },
  handleNPCDeath: (npc) => handleNPCDeath(npc),
  softnessOf: (npc) => colonies.night.softness(npc),
  moveSpeed: NPC_MOVE_SPEED,
  attackRange: ATTACK_RANGE
});

// Landmarks: vents, reefs, soup pools, currents (see world.js)
const items = createItems({ io: crowd, blow: (...blow) => fights.blow(...blow), players: () => players, isCleared: (poolId) => guards.isCleared(poolId), reviveGuards: (poolId) => guards.revive(poolId) });
Terrain.setBroken(items.isBroken); // Broken boulders are no longer in the way
// Strikes and dodges of wild creatures (see combat.js)
const combat = createCombat({
  npcs: () => npcs,
  players: () => players,
  tellNear: (x, y, event, data) => sight.near(x, y, event, data), // sight is made further down
  hurtWild(npc, damage, by, crit) {
    if (npc.isIdlePlayer) return colonies.hurtIdle(npc, damage, npc.ownerName, by);
    npc.health = Math.max(0, npc.health - damage);
    npc.lastHit = Date.now();
    sight.near(npc.x, npc.y, 'npcDamaged', { npcId: npc.id, health: npc.health, damage, crit, angle: Math.atan2(npc.y - by.y, npc.x - by.x), x: npc.x, y: npc.y });
    if (npc.health <= 0) handleNPCDeath(npc);
  }
});
const guards = createGuards({
  players: () => players,
  npcs: () => npcs,
  spawnVariant: expansion.spawnVariant,
  damageOf: (npc) => expansion.npcDamage(npc),
  isSheltered: (x, y, npc) => world.isSheltered(x, y, npc), leavesAlone: (...who) => leavesAlone(...who),
  strike: combat.strike,
  paceAt: (x, y) => Biomes.valueAt('speed', x, y),
  moveSpeed: NPC_MOVE_SPEED,
  friction: FRICTION,
  cellResistance: CELL_DAMAGE_RESISTANCE
});
const world = createWorld({
  guards, places: () => livePlaces(MOST_LIVELY),
  items,
  reefStands: items.reefStands,
  io: crowd,
  players: () => players,
  food: () => food,
  nextFoodId: () => `food_${foodIdCounter++}`
});

// Cells with jobs, raids, and what colonies do while their owners are away (see colonies.js)
// Someone other than a player's own creature takes in a plankton. Returns false if it is gone already
function eatUp(id) {
  if (!Object.hasOwn(food, id)) return false;
  delete food[id];
  crowd.emit('foodEaten', { foodId: id });
  return true;
}

const colonies = createColonies({
  io: crowd,
  holdsVent: (name) => !!vents.holds(name), ventOf: (name, protector) => vents.heldBy(name, protector),
  handleNPCDeath: (npc) => handleNPCDeath(npc),
  players: () => players,
  npcs: () => npcs,
  tell: (name, event, data) => people.tell(name, event, data),
  playerOf: (socketId) => players[socketId],
  food: () => food,
  eat: eatUp,
  activePlayers: expansion.activePlayers,
  closestCreature(npc, range) {
    let best = null;
    for (const p of expansion.activePlayers()) {
      if (p.testMode) continue;
      for (const c of p.creatures?.length ? p.creatures : [p]) {
        const dist = Math.hypot(c.x - npc.x, c.y - npc.y);
        if (dist < (best ? best.dist : range)) best = { c, dist, playerId: p.id };
      }
    }
    return best;
  },
  strike: combat.strike,
  spawnVariant: expansion.spawnVariant,
  damageNPC: expansion.damageNPC,
  dropFood: expansion.dropFood,
  dropItems: items.dropAll,
  beginnerTime: config.beginnerTime,
  counted: (name, what) => badges.count(name, what),
  sleepersOf: (name) => people.sleepersOf(name),
  tellNear: (x, y, event, data) => sight.near(x, y, event, data),
  farmRate: (x, y) => Biomes.valueAt('farm', x, y) * Landmarks.ventFeeding(x, y),
  filterRate: (x, y) => Landmarks.ventFiltering(x, y),
  moveSpeed: NPC_MOVE_SPEED,
  friction: FRICTION
});

// Animals with ways of their own (see wildlife.js)
const wildlife = createWildlife({
  combat, withCell, around, pushApart,
  players: () => players,
  npcs: () => npcs,
  food: () => food,
  eat: (item) => eatUp(item.id),
  spawnVariant: expansion.spawnVariant,
  damageNPC: expansion.damageNPC,
  damageOf: (npc) => expansion.npcDamage(npc),
  radiusOf: (kind) => expansion.VARIANTS[kind].radius,
  levelOf: expansion.levelOf,
  isClear: (x, y) => world.isClear(x, y), bubbles: () => bubbles,
  isSheltered: (x, y, npc) => world.isSheltered(x, y, npc), leavesAlone: (...who) => leavesAlone(...who),
  sightOf, drift: (npc) => world.drift(npc),
  tellNear: (x, y, event, data) => sight.near(x, y, event, data),
  cellResistance: CELL_DAMAGE_RESISTANCE
});

// Initialize NPCs around spawn center
function initializeNPCs() {
  for (const id in npcs) if (!npcs[id].isIdlePlayer) delete npcs[id];
  const totalNPCs = 9; // 3 cells + 6 tadpoles
  const npcCellCount = 3;
  const center = getSpawnCenter();
  const activePlayers = Object.values(players).filter(p => !p.isInactive && !p.isIdle);

  for (let i = 0; i < totalNPCs; i++) {
    const isCell = i < npcCellCount;
    const id = `npc_${npcIdCounter++}`;

    let spawnX, spawnY;
    let attempts = 0;
    const maxAttempts = 50;

    do {
      // Spawn at random position within spawn radius of center
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.random() * 1200;
      spawnX = center.x + Math.cos(angle) * dist;
      spawnY = center.y + Math.sin(angle) * dist;
      attempts++;

      // For cells, ensure minimum distance from all players
      if (isCell && activePlayers.length > 0) {
        let tooClose = false;
        for (let player of activePlayers) {
          const dx = spawnX - player.x;
          const dy = spawnY - player.y;
          if (Math.sqrt(dx * dx + dy * dy) < CELL_MIN_DIST_FROM_PLAYERS) {
            tooClose = true;
            break;
          }
        }
        if (tooClose && attempts < maxAttempts) continue;
      }
      break;
    } while (attempts < maxAttempts);
    ({ x: spawnX, y: spawnY } = Terrain.clearSpot(spawnX, spawnY, NPC_CELL_RADIUS));

    npcs[id] = {
      id,
      x: spawnX,
      y: spawnY,
      vx: 0,
      vy: 0,
      color: '#505050',
      ...wildBody(isCell, spawnX, spawnY),
      lastHit: 0,
      lastAttack: 0,
      type: isCell ? 'cell' : 'tadpole',
      moveTarget: null,
      targetChangeTime: 0,
      provoked: false,
      provokedBy: null,
      attackTarget: null,
      // Cell fatigue
      chaseEnergy: 100,
      maxChaseEnergy: 100,
      isTired: false,
      tiredStartTime: 0
    };
  }
  console.log(`Initialized ${totalNPCs} NPCs (${npcCellCount} cells, ${totalNPCs - npcCellCount} tadpoles)`);
}

// Wild creatures are bigger and tougher in the more dangerous biomes
function wildBody(isCell, x, y) {
  const danger = Biomes.valueAt('danger', x, y);
  const health = Math.round((isCell ? NPC_CELL_HEALTH : NPC_TADPOLE_HEALTH) * danger);
  return { radius: (isCell ? NPC_CELL_RADIUS : NPC_TADPOLE_RADIUS) * (0.8 + 0.2 * danger), health, maxHealth: health };
}

// Creatures that go with a cell: joined to it or in its group, also through others. Wild cells treat all of them like a cell. Returns their ids
const cellFamilies = new WeakMap(); // creatures list (replaced on every sync) → ids
function withCell(creatures) {
  if (cellFamilies.has(creatures)) return cellFamilies.get(creatures);
  const linked = (a, b) => (!!a.group && a.group === b.group) || (!!a.body && a.body.id === b.body?.id);
  const reached = creatures.filter(c => c.type === 'cell');
  const ids = new Set(reached.map(c => c.id));
  while (reached.length) {
    const from = reached.pop();
    for (const c of creatures) {
      if (ids.has(c.id) || !linked(from, c)) continue;
      ids.add(c.id);
      reached.push(c);
    }
  }
  cellFamilies.set(creatures, ids);
  return ids;
}

// Rock hides creatures. A hunter follows what slipped out of its sight for a moment, then gives up
const TRAIL = 2500;
const lastSaw = new WeakMap(); // npc → when it last saw what it hunts
const eyes = new WeakMap();    // Whoever it is → how clear the water around them is, looked up once a second
function sightOf(who, now) {
  let e = eyes.get(who);
  if (!e || now > e.until) eyes.set(who, e = { clear: Biomes.valueAt('sight', who.x, who.y), until: now + 1000 });
  return e.clear;
}

// All creatures by squares of the sea, sorted anew before every step: nobody has to be compared with everybody
const SQUARE = 300;
const squares = new Map();
let biggest = 0; // Radius
const squareNumber = (column, row) => column * 1e6 + row;
function sortIntoSquares() {
  squares.clear();
  biggest = 0;
  for (const id in npcs) {
    const npc = npcs[id], key = squareNumber(Math.floor(npc.x / SQUARE), Math.floor(npc.y / SQUARE)), there = squares.get(key);
    if (there) there.push(npc);
    else squares.set(key, [npc]);
    if (npc.radius > biggest) biggest = npc.radius;
  }
}
// Creatures a circle might touch
function around(x, y, radius) {
  const reach = radius + biggest + 20, found = []; // They may have moved a little since they were sorted
  const lastColumn = Math.floor((x + reach) / SQUARE), lastRow = Math.floor((y + reach) / SQUARE), firstRow = Math.floor((y - reach) / SQUARE);
  for (let column = Math.floor((x - reach) / SQUARE); column <= lastColumn; column++) {
    for (let row = firstRow; row <= lastRow; row++) {
      for (const npc of squares.get(squareNumber(column, row)) || []) if (npcs[npc.id] === npc) found.push(npc);
    }
  }
  return found;
}
const isTaken = (x, y, radius) => around(x, y, radius).some(n => Math.hypot(n.x - x, n.y - y) < n.radius + radius);
function pushApart(npc) {
  if (npc.home && !npc.home.room) return; // What stands still asleep, like a wall, isn't shoved about: the others give way
  for (const other of around(npc.x, npc.y, npc.radius)) {
    if (other === npc || (npc.body && npc.body.id === other.body?.id)) continue; // Joined cells sit closer than others can
    if ((npc.isCovered || npc.circle) && (!other.isIdlePlayer || (Base.isOnDuty(other) && !Base.isOnDuty(npc)))) continue; // Nobody shoves those in a Protector's circle, their own guards neither
    const dx = npc.x - other.x, dy = npc.y - other.y;
    const distance = Math.sqrt(dx * dx + dy * dy), overlap = npc.radius + other.radius - distance;
    if (overlap <= 0 || distance === 0) continue;
    const isMate = npc.isIdlePlayer && npc.ownerName === other.ownerName, share = isMate ? 0.12 : 0.5; // Of one colony: softly past each other
    npc.x += dx / distance * overlap * share;
    npc.y += dy / distance * overlap * share;
    if (isMate) continue;
    npc.vx += dx / distance * 0.3;
    npc.vy += dy / distance * 0.3;
  }
}

// Joined cells are one body in their sleep, too: whatever moves one of them moves them all,
// and the more there are, the less. With a Protector among them they stay where they are
function bodiesAsleep() {
  const bodies = new Map();
  for (const id in npcs) {
    const npc = npcs[id];
    if (!npc.isIdlePlayer || !npc.body) continue;
    const key = `${npc.body.id}:${npc.ownerName}`, cell = { npc, x: npc.x, y: npc.y };
    bodies.has(key) ? bodies.get(key).push(cell) : bodies.set(key, [cell]);
  }
  return [...bodies.values()].filter(cells => cells.length > 1);
}
function holdTogether(cells) {
  const mean = (of) => cells.reduce((sum, c) => sum + of(c), 0) / cells.length;
  if (cells.some(c => c.npc.hasProtector)) return cells.forEach(({ npc, x, y }) => Object.assign(npc, { x, y, vx: 0, vy: 0 }));
  const dx = mean(c => c.npc.x - c.x), dy = mean(c => c.npc.y - c.y), vx = mean(c => c.npc.vx), vy = mean(c => c.npc.vy);
  for (const { npc, x, y } of cells) Object.assign(npc, { x: x + dx, y: y + dy, vx, vy });
}

// Creatures of a colony nobody is near rest: as long as nothing moves or hurts them, a look a second is enough
const restsUntil = new WeakMap();
let present = []; // The players, as of this step
const isInRealm = ({ x, y }, { realm }, more = 0) => x >= realm.left - more && x <= realm.right + more && y >= realm.top - more && y <= realm.bottom + more;
const isOnAScreen = (npc) => present.some(p => isInRealm(npc, p, ON_SCREEN - NOTICE));
const isResting = (npc, now) => npc.isIdlePlayer && now < (restsUntil.get(npc) || 0) && now - npc.lastHit > 8000 && !present.some(p => isInRealm(npc, p));
function letRest(npc, now, x, y) {
  if (npc.isIdlePlayer && !npc.provoked && npc.x === x && npc.y === y && npc.health >= npc.maxHealth) restsUntil.set(npc, now + 700 + Math.random() * 600);
}

// The plankton a wild cell is after. It looks around for some three times a second
const PLANKTON_RANGE = 250;
const meals = new WeakMap(); // npc → { item, until }
function planktonFor(npc, now) {
  const meal = meals.get(npc);
  if (meal && now < meal.until && (!meal.item || food[meal.item.id])) return meal.item;
  let item = null, nearest = PLANKTON_RANGE;
  for (const id in food) {
    const f = food[id], dx = f.x - npc.x, dy = f.y - npc.y;
    if (Math.abs(dx) >= nearest || Math.abs(dy) >= nearest) continue;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < nearest) { nearest = dist; item = f; }
  }
  meals.set(npc, { item, until: now + 250 + Math.random() * 100 });
  return item;
}

// Update single NPC behavior
function updateNPC(npc) {
  const now = Date.now();

  // They calm down after 8 seconds. Swarms and raiders are made angry again right after
  if (npc.provoked && now - npc.lastHit > 8000 && now - npc.lastAttack > 8000) {
    npc.provoked = false;
    npc.provokedBy = null;
  }
  if (expansion.updateVariant(npc, now)) return;
  const attackRange = expansion.reach(npc);
  // Wild creatures leave cells alone until one attacks them. Swarms always are angry, and the boss hunts cells too
  const huntsCells = npc.variant === 'boss' || npc.provoked;

  // Idle players: they stay around their spot, but chase and fight back when provoked (attacked)
  const isIdlePlayer = npc.isIdlePlayer;
  const idlePlayerProvoked = isIdlePlayer && npc.provoked;
  if (isIdlePlayer) colonies.night.stir(npc, now, isOnAScreen(npc));

  // Random wandering movement (skip for idle players)
  if (!isIdlePlayer && (!npc.moveTarget || now - npc.targetChangeTime > 3000)) {
    for (let i = 0; i < 6; i++) {
      npc.moveTarget = {
        x: npc.x + (Math.random() - 0.5) * 400,
        y: npc.y + (Math.random() - 0.5) * 400
      };
      if (Terrain.freeLine(npc.x, npc.y, npc.moveTarget.x, npc.moveTarget.y, npc.radius)) break;
    }
    npc.targetChangeTime = now;
  }

  // Move towards target (when not chasing a player)
  let isChasing = false;

  // Cell fatigue system
  if (npc.type === 'cell') {
    if (npc.isTired) {
      const restTime = now - npc.tiredStartTime;
      const restDuration = 4000;
      npc.chaseEnergy = Math.min(npc.maxChaseEnergy, (restTime / restDuration) * npc.maxChaseEnergy);
      if (npc.chaseEnergy >= npc.maxChaseEnergy) {
        npc.isTired = false;
        npc.chaseEnergy = npc.maxChaseEnergy;
      }
    }
  }

  // Check for nearby players to chase/attack
  for (const player of present) {
    if (player.isInactive || player.testMode || !isInRealm(npc, player)) continue;
    if (isIdlePlayer && !(npc.provoked && npc.provokedBy === player.id)) continue; // Sleepers only rise against whoever attacked them

    // Find the closest vulnerable creature (tadpole/bacteria) to this NPC
    let closestVulnerableDist = Infinity;
    let closestVulnerableCreature = null;
    let hasVulnerableCreature = false;

    // The player's own position is the freshest, but says nothing about which creature it is
    const family = player.creatures?.length > 1 ? player.creatures : [{ ...player.creatures?.[0], x: player.x, y: player.y, type: player.type || 'tadpole' }];
    const spared = npc.type === 'cell' && npc.variant !== 'boss' && !isIdlePlayer ? withCell(family) : null;
    let isSpared = false;
    for (const creature of family) {
      if (creature.x === undefined || creature.y === undefined) continue;
      if ((!isIdlePlayer || npc.isWild) && leavesAlone(npc, player, creature.id, now)) { isSpared = true; continue; }
      // Even an angry cell goes for the cells, not for those who came with them
      if (creature.type === 'cell' ? !huntsCells : spared?.has(creature.id)) continue;
      const creatureDist = Math.hypot(npc.x - creature.x, npc.y - creature.y);
      if (creatureDist < closestVulnerableDist) {
        closestVulnerableDist = creatureDist;
        closestVulnerableCreature = creature;
      }
      hasVulnerableCreature = true;
    }

    if (isSpared && !closestVulnerableCreature) continue; // All of them are in the circle of their Protector

    // Use the closest vulnerable creature for distance checks
    const dist = closestVulnerableCreature ? closestVulnerableDist : Math.sqrt((npc.x - player.x) ** 2 + (npc.y - player.y) ** 2);
    const dx = closestVulnerableCreature ? npc.x - closestVulnerableCreature.x : npc.x - player.x;
    const dy = closestVulnerableCreature ? npc.y - closestVulnerableCreature.y : npc.y - player.y;

    const targetX = closestVulnerableCreature ? closestVulnerableCreature.x : player.x;
    const targetY = closestVulnerableCreature ? closestVulnerableCreature.y : player.y;
    // Creatures sheltering in a stromatolite reef are left alone
    if (world.isSheltered(targetX, targetY, npc)) continue;

    const cellCanChase = npc.type === 'cell' && !npc.isTired && hasVulnerableCreature;
    const cellCanAttack = npc.type === 'cell' && hasVulnerableCreature; // Cells can attack even when tired
    const isAggressive = npc.provoked || cellCanChase;
    const canAttackWhileTired = npc.provoked || cellCanAttack; // Allow attacking even when tired
    const spotRange = npc.isWild ? 850 : (npc.type === 'cell' ? 400 : 300) * Math.min(sightOf(npc, now), sightOf(player, now)); // Dive into a thicket, and those outside lose you too. In a wild colony one tells the others
    const target = { x: targetX, y: targetY };
    const inSight = dist < spotRange && Terrain.sees(npc, target);
    if (inSight && isAggressive) lastSaw.set(npc, now);

    if (isAggressive && dist < spotRange && (inSight || now - (lastSaw.get(npc) || 0) < TRAIL)) {
      isChasing = true;

      // Chase the player (idle players only chase when provoked)
      const isRunning = combat.isRunning(npc, target);
      if (inSight && dist <= attackRange * 0.8 && !isRunning && !isIdlePlayer && npc.variant !== 'boss' && !combat.isBusy(npc)) {
        const touching = npc.radius + (closestVulnerableCreature?.radius || 9);
        combat.circle(npc, target, Math.max(touching + 12, attackRange * 0.7), NPC_MOVE_SPEED * (npc.type === 'cell' ? 1.2 : 1.8 * expansion.speedOf(npc)));
      } else if ((!isIdlePlayer || idlePlayerProvoked) && (dist > attackRange * (isRunning ? 0.6 : 0.8) || !inSight) && !combat.isBusy(npc) && (!isIdlePlayer || colonies.night.mayFollow(npc))) {
        const via = Terrain.headFor(npc, target, npc.radius, 500, now);
        const chaseAngle = Math.atan2(via.y - npc.y, via.x - npc.x);

        let chaseSpeed;
        if (npc.type === 'cell') {
          // Cells burst out faster than a tadpole swims, but only for four or five seconds
          const isSprinting = npc.chaseEnergy > 0;
          chaseSpeed = NPC_MOVE_SPEED * (isSprinting ? 3.0 : 0.5); // Sprint or exhausted crawl
          npc.isSprinting = isSprinting;

          // Deplete energy faster while sprinting
          npc.chaseEnergy -= 0.75;
          if (npc.chaseEnergy <= 0) {
            npc.isTired = true;
            npc.tiredStartTime = now;
            npc.chaseEnergy = 0;
          }
        } else {
          // NPC tadpoles move at same speed as player tadpoles (swarmers a bit slower)
          chaseSpeed = NPC_MOVE_SPEED * expansion.speedOf(npc);
        }

        if (isIdlePlayer) chaseSpeed *= Structures.speedOf(npc);
        npc.vx += Math.cos(chaseAngle) * chaseSpeed;
        npc.vy += Math.sin(chaseAngle) * chaseSpeed;
      }
    }

    // Attack when in range - cells can attack even while tired if target walks into range
    // Idle players CAN still attack when provoked and player is in range
    // NPC cells NEVER attack player cells - only tadpoles (but will attack if player has any tadpoles)
    const canAttackTarget = !(npc.type === 'cell' && !hasVulnerableCreature);

    if (canAttackWhileTired && canAttackTarget && inSight && dist < attackRange + combat.headStart(npc)) {
      const prey = closestVulnerableCreature || player.creatures?.[0] || player, usual = expansion.npcDamage(npc, npc.type === 'cell' ? NPC_CELL_DAMAGE : NPC_TADPOLE_DAMAGE);
      const damage = isIdlePlayer ? colonies.night.damageOf(npc, usual) : usual;
      combat.strike(npc, prey, { of: player.id, damage: damage * (prey.type === 'cell' ? CELL_DAMAGE_RESISTANCE : 1), reach: attackRange });
    }

    // Peaceful tadpoles avoid players (idle players don't move)
    if (!isIdlePlayer && !isAggressive && dist < 100 && npc.type === 'tadpole') {
      const avoidAngle = Math.atan2(dy, dx);
      npc.vx += Math.cos(avoidAngle) * 0.015;
      npc.vy += Math.sin(avoidAngle) * 0.015;
    }

  }

  // Reset sprinting when not chasing
  if (!isChasing && npc.type === 'cell') {
    npc.isSprinting = false;
  }

  // NPC cells seek and collect food when not chasing players (idle players don't seek food)
  let isSeekingFood = false;
  if (!isIdlePlayer && !isChasing && npc.type === 'cell') {
    const nearestFood = planktonFor(npc, now);
    const nearestFoodDist = nearestFood ? Math.hypot(nearestFood.x - npc.x, nearestFood.y - npc.y) : Infinity;

    if (nearestFood && Terrain.sees(npc, nearestFood)) {
      isSeekingFood = true;

      // Check if close enough to eat (with pickup buffer for easier collection)
      const FOOD_PICKUP_BUFFER = 15;
      const eatRange = npc.radius + nearestFood.radius + FOOD_PICKUP_BUFFER;
      if (nearestFoodDist < eatRange) {
        // Eat the food
        crowd.emit('foodEaten', { foodId: nearestFood.id });
        delete food[nearestFood.id];
        // Cells don't need the food value, they just collect it
      } else {
        // Move towards food
        const dx = nearestFood.x - npc.x;
        const dy = nearestFood.y - npc.y;
        const moveSpeed = NPC_MOVE_SPEED * 0.5; // Moderate speed when seeking food
        npc.vx += (dx / nearestFoodDist) * moveSpeed;
        npc.vy += (dy / nearestFoodDist) * moveSpeed;
      }
    }
  }

  // Wander if not chasing and not seeking food (idle players don't wander)
  if (!isIdlePlayer && !isChasing && !isSeekingFood && npc.moveTarget) {
    const goal = npc.variant ? Terrain.headFor(npc, npc.moveTarget, npc.radius, 500, now) : npc.moveTarget; // Swarms find their way
    const dx = goal.x - npc.x;
    const dy = goal.y - npc.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist < ARRIVAL_THRESHOLD) {
      npc.moveTarget = null;
      npc.vx *= 0.985;
      npc.vy *= 0.985;
    } else {
      // Cells wander slowly, bacteria moderate, tadpoles at normal speed
      let moveSpeed = npc.type === 'cell' ? NPC_MOVE_SPEED * 0.35 :
                      npc.type === 'bacteria' ? NPC_MOVE_SPEED * 0.5 : NPC_MOVE_SPEED;
      moveSpeed *= expansion.speedOf(npc);
      const decelerationZone = ARRIVAL_THRESHOLD * 2;
      if (dist < decelerationZone) {
        const speedMultiplier = 0.5 + 0.5 * (dist - ARRIVAL_THRESHOLD) / (decelerationZone - ARRIVAL_THRESHOLD);
        moveSpeed *= speedMultiplier;
      }
      npc.vx += (dx / dist) * moveSpeed;
      npc.vy += (dy / dist) * moveSpeed;
    }
  }

  // NPC vs NPC combat (rare) - idle players don't initiate NPC fights
  // Cells only attack tadpoles, not other cells
  // NPCs never attack idle player NPCs (they're protected until a real player attacks them)
  if (!isIdlePlayer && !npc.attackTarget && Math.random() < 0.001) {
    const nearbyNPCs = Object.values(npcs).filter(other => {
      if (other.id === npc.id) return false;
      // Cells only target tadpoles, not other cells
      if (npc.type === 'cell' && other.type === 'cell') return false;
      // NPCs never attack idle player NPCs (they're protected)
      if (other.isIdlePlayer || other.variant || npc.variant) return false;
      const dx = other.x - npc.x;
      const dy = other.y - npc.y;
      return Math.sqrt(dx * dx + dy * dy) < 200 && Terrain.sees(npc, other);
    });
    if (nearbyNPCs.length > 0) {
      npc.attackTarget = nearbyNPCs[Math.floor(Math.random() * nearbyNPCs.length)].id;
    }
  }

  // Attack another NPC (idle players don't chase NPCs)
  if (!isIdlePlayer && npc.attackTarget) {
    const target = npcs[npc.attackTarget];
    // NPCs don't attack idle player NPCs (they're protected)
    if (target && target.isIdlePlayer) {
      npc.attackTarget = null;
    } else if (target && target.health > 0) {
      const dx = target.x - npc.x;
      const dy = target.y - npc.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < ATTACK_RANGE * 0.8) {
        if (!combat.isBusy(npc)) combat.circle(npc, target, Math.max(npc.radius + target.radius + 12, ATTACK_RANGE * 0.7), NPC_MOVE_SPEED);
      } else {
        npc.vx += (dx / dist) * NPC_MOVE_SPEED * 0.5;
        npc.vy += (dy / dist) * NPC_MOVE_SPEED * 0.5;
      }

      if (dist < ATTACK_RANGE) {
        combat.strike(npc, target, { damage: ATTACK_DAMAGE * (npc.type === 'cell' ? 1.5 : 1) * (target.type === 'cell' ? CELL_DAMAGE_RESISTANCE : 1), reach: ATTACK_RANGE });
      }
    } else {
      npc.attackTarget = null;
    }
  }

  pushApart(npc);

  // Collision with players' creatures. Those in a bubble stand firm: there it is the wild one that gives way, all of it
  if (!npc.isCovered && !npc.circle) for (const player of present) {
    if (player.isInactive || player.isDead || !isInRealm(npc, player)) continue;
    for (const c of player.creatures) {
      const dx = npc.x - c.x, dy = npc.y - c.y, room = npc.radius + (c.radius || 8);
      if (Math.abs(dx) >= room || Math.abs(dy) >= room) continue;
      const distance = Math.hypot(dx, dy);
      if (distance >= room || !distance) continue;
      const share = player.safe?.has(c.id) ? 0.8 : 0.5;
      npc.x += dx / distance * (room - distance) * share;
      npc.y += dy / distance * (room - distance) * share;
      npc.vx += dx / distance * 0.3;
      npc.vy += dy / distance * 0.3;
    }
  }

  // Apply friction
  npc.vx *= FRICTION;
  npc.vy *= FRICTION;
  if (Math.abs(npc.vx) < 0.01) npc.vx = 0;
  if (Math.abs(npc.vy) < 0.01) npc.vy = 0;

  // Update position
  const pace = Biomes.valueAt('speed', npc.x, npc.y);
  npc.x += npc.vx * pace;
  npc.y += npc.vy * pace;
  world.drift(npc);

  // Health regeneration
  if (now - npc.lastHit > 1000) {
    npc.health = Math.min(npc.maxHealth, npc.health + NPC_HEALTH_REGEN_RATE);
  }
}

// Handle NPC death
function handleNPCDeath(npc) {
  const deathX = npc.x;
  const deathY = npc.y;
  const wasCell = npc.type === 'cell';
  const wasIdlePlayer = npc.isIdlePlayer;
  const idlePlayerName = npc.name;
  items.dropLoot(npc);
  if (npc.isWild) { // Of a wild colony
    crowd.emit('npcDied', { id: npc.id, x: deathX, y: deathY, radius: npc.radius });
    delete npcs[npc.id];
    return wild.died(npc);
  }

  // If this was an idle player, emit special event and remove (don't respawn)
  if (wasIdlePlayer) {
    crowd.emit('idlePlayerDied', { id: npc.id, name: idlePlayerName, x: deathX, y: deathY, radius: npc.radius });
    // Remove the idle player NPC permanently (no respawn)
    delete npcs[npc.id];
    colonies.sleeperLost(npc);
    people.sleeperDied(npc);
    return;
  }

  // Special creatures drop their own loot and don't respawn
  if (expansion.handleVariantDeath(npc)) return;

  // Cells drop 1-2 plankton (and items, above), Tadpoles drop random plankton (2-5)
  const planktonCount = wasCell ? 1 + Math.floor(Math.random() * 2) : 2 + Math.floor(Math.random() * 4);

  // Drop plankton (all creatures)
  for (let i = 0; i < planktonCount; i++) {
    const id = `food_${foodIdCounter++}`;
    const angle = Math.random() * Math.PI * 2;
    const dist = 15 + Math.random() * 15;

    food[id] = {
      id,
      ...Terrain.clearSpot(deathX + Math.cos(angle) * dist, deathY + Math.sin(angle) * dist, 8),
      radius: 4,
      type: 'plankton',
      spawnTime: Date.now(),
      ttl: 30000 + Math.random() * 60000 // 30-90 seconds
    };
    crowd.emit('foodSpawned', food[id]);
  }

  // Broadcast death effect
  crowd.emit('npcDied', { id: npc.id, x: deathX, y: deathY, radius: npc.radius });

  // It is gone, and its place stays empty for a while (see the neighbourhoods below)
  graves.push({ type: npc.type, x: deathX, y: deathY, until: Date.now() + (wasCell ? 40000 : 18000) + Math.random() * 15000 });
  delete npcs[npc.id];
}

// Nothing wild goes for a creature in the circle of a Protector, unless that player has just struck it
const HOLDS_GRUDGE = 6000; // ms
const leavesAlone = (npc, player, id, now = Date.now()) => !!player.safe?.has(id) && !(npc.provokedBy === player.id && now - (npc.lastHit || 0) < HOLDS_GRUDGE);

// The wall of a bubble holds back whoever has no business in there: all wild creatures but raiders, the Leviathan, and
// those that one from inside has just struck. Whoever is inside already may leave
// They bounce off it, slide on along it and go elsewhere: nobody is stuck there because what it wants lies behind
let bubbles = []; // As of this step: { shape, x, y, r: what it fits into, by, owner }
function bubblesOf(protectors, more) {
  return Base.partsOf(Base.shapeOf(protectors.filter(p => p.circle > 40))).map(shape => {
    const x = shape.discs.reduce((n, c) => n + c.x, 0) / shape.discs.length, y = shape.discs.reduce((n, c) => n + c.y, 0) / shape.discs.length;
    return { shape, x, y, r: Math.max(...shape.discs.map(c => Math.hypot(c.x - x, c.y - y) + c.r)), ...more };
  });
}
function keepOut(npc, now) {
  if (npc.isIdlePlayer || npc.variant === 'raider' || npc.variant === 'boss') return;
  const isGiant = npc.variant === 'behemoth', rim = isGiant ? npc.radius * 1.2 : Math.min(npc.radius, 40) * 0.8;
  for (const { shape, x, y, r, by, owner } of bubbles) {
    if (Math.abs(npc.x - x) > r + rim || Math.abs(npc.y - y) > r + rim) continue;
    const gap = Base.gapIn(shape, npc.x, npc.y);
    if (gap >= rim || gap < -40) continue;
    if (!isGiant && now - (npc.lastHit || 0) < HOLDS_GRUDGE && (npc.provokedBy === by || owner)) continue; // That one never fits in
    const { x: nx, y: ny } = Base.outOf(shape, npc.x, npc.y), v = npc.vx * nx + npc.vy * ny, back = Math.min(2.2, (rim - gap) * 0.3);
    npc.x += nx * back;
    npc.y += ny * back;
    if (v >= 0) continue;
    const along = npc.vy * nx - npc.vx * ny, side = Math.sign(along) || (npc.id.charCodeAt(npc.id.length - 1) % 2 ? 1 : -1), push = Math.min(0.5, -v * 0.6);
    npc.vx += -nx * v * 1.75 - ny * side * push;
    npc.vy += -ny * v * 1.75 + nx * side * push;
    npc.moveTarget = null;
    wildlife.turnAway(npc, { x: npc.x + (nx * 0.6 - ny * side) * 260, y: npc.y + (ny * 0.6 + nx * side) * 260 }, now);
  }
}

// The water in which wild creatures may notice a player's creatures
const NOTICE = 700;
const ON_SCREEN = 1300; // What the widest screens show around them
function realmOf(player) {
  const realm = { left: player.x, right: player.x, top: player.y, bottom: player.y };
  for (const c of player.creatures) {
    realm.left = Math.min(realm.left, c.x); realm.right = Math.max(realm.right, c.x);
    realm.top = Math.min(realm.top, c.y); realm.bottom = Math.max(realm.bottom, c.y);
  }
  return { left: realm.left - NOTICE, right: realm.right + NOTICE, top: realm.top - NOTICE, bottom: realm.bottom + NOTICE };
}

// One step of the sea. time: when it is due, by performance.now(). Browsers go by that clock too (public/motion.js)
function stepSea(time) {
  const now = Date.now();
  present = Object.values(players);
  for (const player of present) {
    people.moveOn(player, time);
    player.realm = realmOf(player);
    player.safe = Base.leftAlone(player.creatures);
  }
  bubbles = present.filter(p => !p.isInactive && !p.isDead).flatMap(p => (p.creatures.some(c => c.circle > 40) ? bubblesOf(p.creatures, { by: p.id }) : []));
  const asleep = new Map();
  for (const id in npcs) if (npcs[id].circle > 40) asleep.set(npcs[id].ownerName, [...(asleep.get(npcs[id].ownerName) || []), npcs[id]]);
  for (const [owner, protectors] of asleep) bubbles.push(...bubblesOf(protectors, { owner }));
  sortIntoSquares();
  const bodies = bodiesAsleep();

  for (let npcId in npcs) {
    const npc = npcs[npcId];
    if (isResting(npc, now)) continue;

    // Validate NPC position - remove NPCs with invalid positions
    const hasValidX = typeof npc.x === 'number' && isFinite(npc.x);
    const hasValidY = typeof npc.y === 'number' && isFinite(npc.y);
    if (!hasValidX || !hasValidY) {
      console.log(`Removing NPC ${npcId} with invalid position: x=${npc.x}, y=${npc.y}`);
      delete npcs[npcId];
      continue;
    }

    // Remove NPCs with negative or zero health (should be dead)
    if (typeof npc.health === 'number' && npc.health <= 0) {
      crowd.emit('npcDied', { id: npcId, x: npc.x, y: npc.y, radius: npc.radius });
      delete npcs[npcId];
      continue;
    }

    // Fix NaN velocities
    if (typeof npc.vx !== 'number' || !isFinite(npc.vx)) npc.vx = 0;
    if (typeof npc.vy !== 'number' || !isFinite(npc.vy)) npc.vy = 0;

    const { x, y } = npc;
    updateNPC(npc);
    if (npcs[npcId] !== npc) continue;
    combat.step(npc);
    letRest(npc, now, x, y);
    if (npc.variant !== 'raider') colonies.block(npc);
    if (bubbles.length) keepOut(npc, now);
    // Rock stops everyone. Whoever was just strolling picks another way
    if (Terrain.collide(npc, Math.min(npc.radius, 70), wildlife.isOfHerd(npc)) && !npc.isIdlePlayer) npc.moveTarget = null;
  }
  bodies.forEach(holdTogether);
}

// Steps come when they are due, on average to the millisecond: what browsers make of a
// creature's speed depends on it. After a hold-up the sea makes up for what it has missed
const MOST_AT_ONCE = 6;
let due = performance.now() + Motion.STEP;
function keepTime() {
  const now = performance.now();
  let steps = 0;
  for (; due <= now && steps < MOST_AT_ONCE; steps++, due += Motion.STEP) stepSea(due);
  if (steps) sight.look(due - Motion.STEP);
  if (due <= now) due = now + Motion.STEP; // Too long a hold-up: meanwhile the sea stood still
  setTimeout(keepTime, Math.max(0, due - performance.now()));
}

// Where the sea is kept alive: wherever a player's creatures are. Somebody may have a base here and a
// scout far over there, and each of these places counts by itself. The one the player looks at comes first.
// There is plankton around all of them, but wild creatures of their own only around the first ones
const APART = 1200, MOST_PLACES = 12, MOST_LIVELY = 3;
function placesOf({ x, y, name, creatures }) {
  const places = [{ x, y, name, creatures: [] }];
  for (const c of creatures) {
    const home = places.find(p => Math.hypot(p.x - c.x, p.y - c.y) < APART);
    if (home) home.creatures.push(c);
    else if (places.length < MOST_PLACES) places.push({ x: c.x, y: c.y, name, creatures: [c] });
  }
  return places;
}
const livePlaces = (most = MOST_PLACES) => Object.values(players).filter(p => !p.isInactive && !p.isIdle && Number.isFinite(p.x) && Number.isFinite(p.y)).flatMap(p => placesOf(p).slice(0, most));
const nearestOf = (list, x, y) => list.reduce((best, p) => Math.min(best, Math.hypot(p.x - x, p.y - y)), Infinity);

// Where wild creatures died lately. Nobody takes their place until the time is up, so an
// emptied stretch of water stays empty and it pays to swim on
const graves = []; // { type, x, y, until }

// Spawn a single NPC around one of the live places: out of view, unless they have only just got here
function spawnNPCNear(center, isCell, arriving, places) {
  const id = `npc_${npcIdCounter++}`;
  const nearest = arriving ? (isCell ? CELL_MIN_DIST_FROM_PLAYERS : 320) : OUT_OF_VIEW;

  let spawnX, spawnY;
  let attempts = 0;
  const maxAttempts = 50, room = isCell ? 60 : 20;

  do {
    const angle = Math.random() * Math.PI * 2;
    const dist = nearest + Math.random() * (SPAWN_RADIUS - nearest);
    ({ x: spawnX, y: spawnY } = Terrain.clearSpot(center.x + Math.cos(angle) * dist, center.y + Math.sin(angle) * dist, room));
    attempts++;
  } while (attempts < maxAttempts && (isTaken(spawnX, spawnY, room) || nearestOf(places.filter(p => p !== center), spawnX, spawnY) < (arriving && !isCell ? 320 : Math.min(nearest, OUT_OF_VIEW))));

  const npc = {
    id,
    x: spawnX,
    y: spawnY,
    vx: 0,
    vy: 0,
    color: '#505050',
    ...wildBody(isCell, spawnX, spawnY),
    lastHit: 0,
    lastAttack: 0,
    type: isCell ? 'cell' : 'tadpole',
    moveTarget: null,
    targetChangeTime: 0,
    provoked: false,
    provokedBy: null,
    attackTarget: null,
    chaseEnergy: 100,
    maxChaseEnergy: 100,
    isTired: false,
    tiredStartTime: 0
  };

  npcs[id] = npc;
  return npc;
}

let lived = []; // The places of the last time
// Maintain NPC density around players - despawn far NPCs, spawn new ones nearby
function tendNeighbourhoods() {
  const everywhere = livePlaces(), places = livePlaces(MOST_LIVELY);
  if (places.length === 0) return;

  const wild = [];
  // Remove NPCs too far from all players
  for (let npcId in npcs) {
    const npc = npcs[npcId];

    // Never despawn idle player NPCs - they persist until killed
    if (npc.isIdlePlayer) {
      // Don't count idle players toward NPC limits
      continue;
    }

    // Raiders go for colonies, with or without anyone there
    if (npc.variant === 'raider') continue;

    // If too far from everybody, remove this NPC
    if (nearestOf(everywhere, npc.x, npc.y) > (wildlife.isOfHerd(npc) ? 3200 : DESPAWN_RADIUS)) {
      delete npcs[npcId];
      continue;
    }

    // Event creatures are extra, they don't fill normal slots
    if (!npc.variant) wild.push(npc);
  }
  // Every place gets a living neighbourhood of its own; those close together share one
  const now = Date.now();
  for (let i = graves.length - 1; i >= 0; i--) if (graves[i].until < now) graves.splice(i, 1);
  const arriving = new Set(places.filter(p => nearestOf(lived, p.x, p.y) > 1500));
  for (const type of ['tadpole', 'cell']) {
    const near = (p) => wild.filter(n => n.type === type && Math.hypot(n.x - p.x, n.y - p.y) <= DESPAWN_RADIUS);
    const target = (p) => Math.round(Biomes.valueAt(type === 'cell' ? 'cells' : 'tadpoles', p.x, p.y));
    for (const p of places) {
      const resting = graves.filter(g => g.type === type && Math.hypot(g.x - p.x, g.y - p.y) <= DESPAWN_RADIUS).length;
      for (let missing = target(p) - near(p).length - resting; missing > 0; missing--) wild.push(spawnNPCNear(p, type === 'cell', arriving.has(p), places));
    }
    // Where a biome holds fewer, some leave while nobody sees them
    for (const n of wild.filter(n => n.type === type && nearestOf(places, n.x, n.y) > 1100)) {
      const around = places.filter(p => Math.hypot(n.x - p.x, n.y - p.y) <= DESPAWN_RADIUS);
      if (!around.every(p => near(p).length > target(p))) continue;
      wild.splice(wild.indexOf(n), 1);
      delete npcs[n.id];
    }
  }
  wildlife.tend(places, arriving);
  lived = places;
}
setInterval(tendNeighbourhoods, 5000);

// ---------- Plankton ----------
// Plankton belongs to the water, not to players. The sea is a grid of patches that
// each hold so much and no more. What is eaten grows back slowly, never in front of
// anyone, unless they stay: then it sprouts beside them, so slowly that one hardly notices.
// Patches far from everybody sleep: they keep their plankton and catch up later.
const PATCH = 600;
const PATCH_PLANKTON = 1.25;    // Average a patch holds, times how fertile its biome is
const PATCH_REGROW = 120000;    // One comes back in a patch per this long
const PATCH_WAKE = 1900, PATCH_SLEEP = 2400; // Distance to the nearest player
const GROW_CLEARANCE = 600;     // Nothing grows closer to a player than this,
const PATCH_PATIENCE = 45000;   // or it has waited for so long that they leave
const PLANKTON_ADRIFT = 500;    // Carried this far by a current, it no longer belongs to its patch
const patches = new Map();      // "column,row" → { x, y, full, items, awake, growAt }

function planktonIn(patch) {
  const any = () => ({ x: patch.x + (Math.random() - 0.5) * PATCH, y: patch.y + (Math.random() - 0.5) * PATCH });
  let at = any();
  for (let i = 0; i < 12 && Terrain.distanceAt(at.x, at.y) < 16; i++) at = any(); // Not inside rock
  return {
    id: `food_${foodIdCounter++}`,
    ...Terrain.clearSpot(at.x, at.y, 10),
    radius: 4 * (0.75 + Math.random() * 0.5),
    type: 'plankton',
    rooted: true, // Stays until eaten
    spawnTime: Date.now()
  };
}

// Something to eat within reach for a colony that begins, so that the first steps have something to
// point at (public/tips.js). Beside and below it, where even a small phone shows it. It fades if nobody wants it
function firstMeal({ x, y }) {
  for (const angle of [0.35, 1.6, 2.8]) {
    const a = angle + (Math.random() - 0.5) * 0.3, far = 98 + Math.random() * 16, id = `food_${foodIdCounter++}`;
    food[id] = { id, ...Terrain.clearSpot(x + Math.cos(a) * far, y + Math.sin(a) * far, 10), radius: 4, type: 'plankton', spawnTime: Date.now(), ttl: 180000 };
    crowd.emit('foodSpawned', food[id]);
  }
}

function newPatch(x, y) {
  // Uneven on purpose: some patches are rich, some nearly empty
  const wanted = PATCH_PLANKTON * Biomes.valueAt('food', x, y) * (0.4 + Math.random() * 1.2);
  const patch = { x, y, full: Math.floor(wanted + Math.random()), items: [], awake: false, growAt: 0 };
  while (patch.items.length < patch.full) patch.items.push(planktonIn(patch));
  return patch;
}

function tendPatches() {
  const now = Date.now();
  const near = livePlaces();
  for (const p of near) {
    const reach = Math.ceil(PATCH_WAKE / PATCH), col = Math.round(p.x / PATCH), row = Math.round(p.y / PATCH);
    if (!Number.isFinite(col) || !Number.isFinite(row)) continue;
    for (let c = col - reach; c <= col + reach; c++) {
      for (let r = row - reach; r <= row + reach; r++) {
        const key = `${c},${r}`;
        if (Math.hypot(c * PATCH - p.x, r * PATCH - p.y) > PATCH_WAKE) continue;
        if (!patches.has(key)) patches.set(key, newPatch(c * PATCH, r * PATCH));
        const patch = patches.get(key);
        if (patch.awake) continue;
        patch.awake = true;
        for (const item of patch.items) {
          food[item.id] = item;
          crowd.emit('foodSpawned', item);
        }
      }
    }
  }

  for (const [key, patch] of patches) {
    if (patch.awake) {
      patch.items = patch.items.filter(item => {
        if (food[item.id] !== item) return false; // Eaten
        if (Math.hypot(item.x - patch.x, item.y - patch.y) < PATCH / 2 + PLANKTON_ADRIFT) return true;
        item.rooted = false;
        item.spawnTime = now; // Swept away by a current: it fades in a while
        item.ttl = 60000;
        return false;
      });
    }
    if (patch.items.length >= patch.full) patch.growAt = 0;
    else if (!patch.growAt) patch.growAt = now + PATCH_REGROW;
    while (patch.growAt && now >= patch.growAt) {
      const item = planktonIn(patch);
      if (nearestOf(near, item.x, item.y) < GROW_CLEARANCE) {
        if (now < patch.growAt + PATCH_PATIENCE) break; // Waits until nobody is around
        item.sprouts = true;
        patch.growAt = now;
      }
      patch.items.push(item);
      patch.growAt = patch.items.length < patch.full ? patch.growAt + PATCH_REGROW : 0;
      if (patch.awake) {
        food[item.id] = item;
        crowd.emit('foodSpawned', item);
      }
    }
    if (nearestOf(near, patch.x, patch.y) <= PATCH_SLEEP) continue;
    if (patch.awake) {
      patch.awake = false;
      for (const item of patch.items) {
        delete food[item.id];
        crowd.emit('foodEaten', { foodId: item.id });
      }
    }
    if (!patch.growAt) patches.delete(key); // Full again and nobody there: nothing to remember
  }
}
setInterval(tendPatches, 1000);

// Other food (dropped by the dead, vented, adrift) is gone after a while, or when everyone has left it behind
const FOOD_LEFT_BEHIND = 2400;
setInterval(() => {
  const now = Date.now();
  const near = livePlaces();
  for (const [id, item] of Object.entries(food)) {
    if (item.rooted) continue; // Its patch looks after it
    const expired = item.ttl && now - item.spawnTime > item.ttl;
    const leftBehind = near.length && nearestOf(near, item.x, item.y) > FOOD_LEFT_BEHIND;
    if (!expired && !leftBehind) continue;
    delete food[id];
    crowd.emit('foodEaten', { foodId: id });
  }
}, 10000);

// Initialize NPCs on startup
initializeNPCs();


// Fresh starts (new players and respawns) happen in open water: the emptiest of
// many random spots, away from creatures, other players, landmarks and objects.
function findSafeSpawnPosition() {
  const crowds = Object.values(npcs).map(n => ({ x: n.x, y: n.y, range: 1000, weight: n.type === 'cell' ? 4 : 1 }));
  for (const p of Object.values(players)) {
    if (p.isDead) continue;
    for (const c of p.creatures?.length ? p.creatures : [p]) crowds.push({ x: c.x, y: c.y, range: 1200, weight: 4 });
  }

  let best = null;
  for (let i = 0; i < 80; i++) {
    const x = (Math.random() - 0.5) * 4000, y = (Math.random() - 0.5) * 4000;
    const near = (dist, range) => Math.max(0, 1 - dist / range);
    let crowding = Biomes.idAt(x, y) === 'open' ? 0 : 8; // Start in the gentlest biome
    if (Terrain.distanceAt(x, y) < Terrain.FAR) crowding += 12;
    for (const c of crowds) crowding += c.weight * near(Math.hypot(c.x - x, c.y - y), c.range);
    for (const l of Landmarks.landmarksNear(x, y, 1000)) {
      if (l.kind === 'soup') crowding += 6 * near(Math.hypot(l.x - x, l.y - y), 1000); // Guards hunt far
      crowding += l.kind === 'current' ? (Landmarks.currentPull(l, x, y) > 0 ? 3 : 0)
        : 3 * near(Math.hypot(l.x - x, l.y - y) - (l.radius || 150), 600);
    }
    for (const o of Landmarks.objectsNear(x, y, 450)) crowding += 0.5 * near(Math.hypot(o.x - x, o.y - y), 450);
    if (!best || crowding < best.crowding) best = { x, y, crowding };
  }
  return { x: best.x, y: best.y };
}

// ---------- Players ----------
const publicDir = path.join(__dirname, 'public');
// Changes with every version of the game: open pages then load the new one
const version = crypto.createHash('sha1').update(fs.readdirSync(publicDir).sort().map(f => (/\.(js|css|html)$/.test(f) ? fs.readFileSync(path.join(publicDir, f)) : '')).join('')).digest('hex').slice(0, 10);

const people = createPeople({
  io, players, npcs, version,
  openWater: findSafeSpawnPosition,
  arrived: () => setTimeout(tendNeighbourhoods, 300), // Not an empty sea for the first few seconds
  levelOf: (player) => expansion.levelOf(player.name),
  xpOf: (name) => { const c = expansion.colonyOf(name); return c ? c.xp + c.level - 1 : 0; },
  renamed(from, to) { expansion.rename(from, to); colonies.rename(from, to); badges.rename(from, to); vents.rename(from, to); wild.rename(from, to); },
  colonyLost(name) {
    const had = { level: expansion.levelOf(name), tech: expansion.colonyOf(name)?.tech.length || 0 };
    expansion.forget(name);
    return colonies.colonyLost(name, had);
  },
  colonyBegan: colonies.night.colonyBegan,
  firstMeal,
  safeFor: colonies.night.safeFor, foesOf: colonies.night.foesOf, // Its research, level and discoveries die with it
  forgotten(name) { expansion.forget(name); colonies.forget(name); badges.forget(name); vents.forget(name); },
  badgesOf: (name) => badges.recordOf(name),
  counted: (name, what, n) => badges.count(name, what, n),
  get sight() { return sight; }
});
const sight = createSight({ io, players, npcs, food, playerOf: people.playerOf });
setTimeout(keepTime, Motion.STEP);
const fights = createFights({ players, npcs, food, people, sight, expansion, combat, wildlife, colonies, attackRange: ATTACK_RANGE });
const chat = createChat({ io, people });
const badges = createBadges({ players, colonyOf: expansion.colonyOf, tell: people.tell, isEndless: colonies.isEndless });
const vents = createVents({
  io, owners: colonies.owners, isSafe: (name) => colonies.night.safeFor(name) > 0, place: items.place, tell: people.tell,
  count: badges.count, gave: colonies.gave
});
// Colonies without a player, on the ore fields (see wild.js)
const wild = createWild({
  io, npcs: () => npcs, players: () => players, places: () => livePlaces(MOST_LIVELY),
  putInSea: people.putInSea, atHome: people.atHome, sleepersOf: people.sleepersOf,
  shiftOf: colonies.shiftOf, work: colonies.workWild, rise: colonies.night.rise,
  tell: people.tell, credit: expansion.credit, count: badges.count
});
setInterval(wild.step, 500);
setInterval(wild.work, 1000);
setInterval(() => wild.survey(colonies.owners()), 3000);
setInterval(wild.save, 15000);
const ranks = createRanks({ people, levelOf: expansion.levelOf, badgesOf: badges.listOf });

io.engine.use(sessions);
io.use(gate.letIn);
io.on('connection', (socket) => {
  if (!door.isOpenTo(socket.request)) { // Pages from before there was a password load again when they hear this
    socket.emit('goodbye', { why: 'password' });
    return socket.disconnect(true);
  }
  for (const part of [people, fights, chat, ranks, expansion, items, colonies, vents, wild]) part.register(socket);

  // Cheats, for trying things out
  const cheat = (event, run) => socket.on(event, (data) => { if (people.mayCheat(socket.data.me)) run(data); });
  cheat('testMode', (data) => { if (players[socket.id]) players[socket.id].testMode = !!data?.enabled; });
  cheat('resetWorld', () => {
    for (const id in food) delete food[id];
    patches.clear();
    tendPatches();
    initializeNPCs();
  });
  cheat('spawnEvent', (kind) => expansion.spawnEvent(socket.id, kind));
  cheat('raidMe', () => colonies.raid(socket.data.me.name));

  people.arrive(socket);
});

// ---------- Pages ----------
app.use('/api', express.json({ limit: '20kb' }), sessions, require('./auth')({ people, levelOf: expansion.levelOf }));
app.use(door.router);
app.use(require('./pages')({ ranks, sessions, version }));
app.use((req, res, next) => { // Asked for by version, a file never changes
  if (config.online && req.query.v === version) res.set('Cache-Control', 'public, max-age=31536000, immutable');
  next();
});
app.use(express.static(publicDir, { index: false }));
app.use((req, res) => (req.path.startsWith('/api/') ? res.status(404).json({ success: false, error: 'Not found' }) : res.status(404).sendPage('notFound')));
app.use((error, req, res, next) => {
  const status = error.status >= 400 && error.status < 500 ? error.status : 500; // The browser's mistake, or ours
  if (status === 500) gate.complain(`${req.method} ${req.path}`, error);
  if (res.headersSent) return next(error);
  res.status(status).json({ success: false, error: status === 500 ? 'Something went wrong on our side' : 'The request could not be read' });
});

// ---------- Start and stop ----------
people.restore();
colonies.catchUp();
const keepCopies = () => backUp().catch(error => gate.complain('the backup', error));
setTimeout(keepCopies, 60000);
setInterval(keepCopies, 3600000);
server.listen(config.port, () => {
  const { port } = server.address();
  console.log(`${config.siteName} runs on ${config.online ? `${config.siteUrl} (port ${port})` : `http://localhost:${port}`}`);
});

let isStopping = false;
function stop(code) {
  if (isStopping) return;
  isStopping = true;
  try { people.close(); expansion.save(); colonies.save(); badges.save(); vents.save(); wild.save(); } catch (error) { console.error('Could not save everything:', error); }
  const leave = () => { db.close(); process.exit(code); };
  io.close();
  server.close(leave);
  setTimeout(leave, 3000).unref();
}
process.on('SIGTERM', () => stop(0));
process.on('SIGINT', () => stop(0));
// Better to start afresh from what is saved than to go on half broken
process.on('uncaughtException', (error) => { console.error('Stopping because of an error:', error); stop(1); });
process.on('unhandledRejection', (error) => gate.complain('a promise', error));

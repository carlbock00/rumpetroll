// Items on the server: breakable objects (rocks, crystals, reef domes...), the
// loose items they and dead creatures leave behind, and who picks them up.
// What exists and where comes from public/landmarks.js, shared with the browser.
const Landmarks = require('./public/landmarks');
const Biomes = require('./public/biomes');
const Terrain = require('./public/terrain');
const { bucket } = require('./gate');

const LOOSE_TTL = 60000;       // Loose items dissolve after this long
const PILE_TTL = 15 * 60000;   // A pile of plankton lasts longer the bigger it is, up to this long. One small tadpole has to
const EACH_LASTS = 10000;      // come many times for what a Vacuole spills
const COVERED_FOR = 3600000, COVERED_LOOT = 0.1; // Who slept in a Protector's circle within the last hour spills only so much
const MAX_LOOSE = 1500;        // Oldest go first beyond this
const MAX_DROP = 30;           // Most items one creature can spill, or throw at once
const MAX_STACK = 330;         // Plankton spills as one stack, at most what a vacuole holds
const DROPS = [5, 200];        // Items a player can put into the sea: a second for long, and at once
const HIT_RANGE = 220;         // Furthest a creature can hit from (reach plus lag)
const HAND_RANGE = 420;        // Furthest from its creatures a player can take or drop things
const HEAL_AFTER = 45000;      // A damaged object left alone is whole again
const WILD_LOOT = {            // On average. Of an amoeba only the last pieces leave something
  hunter: { barb: 1, enzyme: 0.3, lipid: 0.15 }, harpooner: { barb: 1, silica: 0.3, enzyme: 0.15 }, snare: { tendril: 1, enzyme: 0.3 }, burster: { capsid: 1, sulfur: 0.25 }, // Only if it dies before it bursts
 
  amoeba: {}, amoebaHalf: {}, amoebaQuarter: { lipid: 0.12, enzyme: 0.06 },
  grazer: { lime: 0.35, lipid: 0.2 }, bell: { lipid: 0.4 }, glimmer: {}, cleaner: {}, outrider: { enzyme: 0.1 }
};

module.exports = function createItems(ctx) {
  const { io } = ctx;
  const loose = {};             // id → { id, kind, n, x, y, expires, owner }
  const objects = new Map();    // object id → { hp, hitAt, regrowAt } (only damaged or broken ones)
  let nextId = 1;

  const lasts = (kind, n) => (Landmarks.ITEMS[kind].stacks ? Math.min(PILE_TTL, LOOSE_TTL + (n - 1) * EACH_LASTS) : LOOSE_TTL);

  function drop(kind, x, y, owner = null, n = 1) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 8 + Math.random() * 38;
    const id = `item_${nextId++}`;
    loose[id] = { id, kind, n, ...Terrain.clearSpot(x + Math.cos(angle) * dist, y + Math.sin(angle) * dist, 11), owner, expires: Date.now() + lasts(kind, n) };
    const ids = Object.keys(loose);
    if (ids.length > MAX_LOOSE) remove(ids[0]);
    io.emit('itemSpawned', forBrowser(loose[id]));
  }

  // An item that forms at an exact spot
  function place(kind, x, y, ttl, sealed) { // Sealed: no one can take it yet
    const id = `item_${nextId++}`;
    loose[id] = { id, kind, n: 1, x, y, sealed, owner: null, expires: Date.now() + ttl };
    io.emit('itemSpawned', forBrowser(loose[id]));
    return id;
  }

  function unseal(id) {
    if (!loose[id]?.sealed) return;
    loose[id].sealed = false;
    io.emit('itemUnsealed', id);
  }

  // Clocks differ between computers, so send the time left
  const forBrowser = ({ expires, ...item }) => ({ ...item, left: expires - Date.now() });

  // Objects that come and go
  const objectForBrowser = ({ closesAt, ...o }) => ({ ...o, left: closesAt - Date.now() });
  function addObject(o) {
    Landmarks.addObject(o);
    io.emit('objectAdded', objectForBrowser(o));
  }
  function removeObject(id) {
    Landmarks.removeObject(id);
    objects.delete(id);
    io.emit('objectRemoved', id);
  }

  function remove(id) {
    delete loose[id];
    io.emit('itemGone', id);
  }

  // Drops { kind: count }, ignoring anything that isn't a real item. isThrown: by hand. Then those of a
  // kind stay together. What a creature spills lies all around
  function dropAll(items, x, y, owner, may = () => true, isThrown = false) {
    let left = MAX_DROP;
    for (const [kind, { stacks }] of Object.entries(Landmarks.ITEMS)) {
      const count = Math.min(stacks ? MAX_STACK : left, Math.max(0, Math.floor(Number(items?.[kind]) || 0)));
      if (!stacks) left -= count;
      if (stacks || isThrown) {
        if (count && may()) drop(kind, x, y, owner, count);
      } else for (let i = 0; i < count && may(); i++) drop(kind, x, y, owner);
    }
  }

  // Loot tables hold averages: 0.4 is one item 40% of the time
  const roll = (table) => Object.fromEntries(Object.entries(table)
    .map(([kind, average]) => [kind, Math.floor(average + Math.random())]));

  // Richer where life is harder. Nucleotides stay as they are, and so do the Leviathan and the Behemoth
  function lootOf(npc) {
    const richer = (table) => {
      const factor = Biomes.valueAt('loot', npc.x, npc.y);
      return Object.fromEntries(Object.entries(table).map(([kind, average]) => [kind, kind === 'nucleotide' ? average : average * factor]));
    };
    // A sleeping player's creature spills what it carried. Of one that a Protector has looked after lately
    // hardly anything is left: that makes it a poor prize
    if (npc.isIdlePlayer) {
      const spills = { ...npc.items, plankton: npc.food };
      return Date.now() - (npc.coveredAt || 0) < COVERED_FOR ? roll(Object.fromEntries(Object.entries(spills).map(([kind, n]) => [kind, n * COVERED_LOOT]))) : spills;
    }
    if (npc.variant === 'boss') return roll({ nucleotide: 2, enzyme: 2, sulfur: 1, pyrite: 1, silica: 1, lipid: 1 });
    if (npc.variant === 'behemoth') return roll({ nucleotide: 2, enzyme: 3, lipid: 2, ribozyme: 1, flavin: 1, mitochondrion: 1 });
    if (npc.variant === 'golden') return roll({ flavin: 1, enzyme: 1 });
    if (npc.variant === 'sentinel') return roll(richer({ enzyme: 0.5, lipid: 0.5 }));
    if (npc.variant === 'dickinsonia') return roll(richer({ lipid: 1, enzyme: 0.7, silica: 0.4 }));
    if (npc.variant) return roll(richer(WILD_LOOT[npc.variant] || { lipid: 0.05 }));
    if (npc.type === 'cell') return roll(richer({ nucleotide: 1, enzyme: 0.35, lipid: 0.25 }));
    return roll(richer({ enzyme: 0.06 }));
  }

  const objectState = (id) => {
    const s = objects.get(id);
    const { x, y } = Landmarks.objectById(id) || {};
    return { id, x, y, hp: s ? s.hp : null, broken: !!s?.regrowAt }; // hp null = whole
  };
  const isBroken = (id) => !!objects.get(id)?.regrowAt;

  // Whether one of a player's creatures is about there
  function isWithin(player, x, y, range) {
    return Number.isFinite(x) && Number.isFinite(y) && !!player && [player, ...player.creatures].some(c => Math.hypot(c.x - x, c.y - y) < range);
  }

  function register(socket) {
    socket.on('getItems', (reply) => {
      if (typeof reply === 'function') reply({ loose: Object.values(loose).map(forBrowser), objects: [...objects.keys()].map(objectState), temporary: [...Landmarks.temporary.values()].map(objectForBrowser) });
    });

    socket.on('hitObject', (data) => {
      const player = ctx.players()[socket.id];
      if (!player || typeof data?.id !== 'string') return;
      const object = Landmarks.objectById(data.id);
      if (!object || isBroken(object.id)) return;
      if (object.kind === 'spawner' && !ctx.isCleared(object.id.split(':')[0])) return;
      const damage = ctx.blow(player, data, object, HIT_RANGE);
      if (!damage) return;
      const info = Landmarks.OBJECTS[object.kind];
      const state = objects.get(object.id) || { hp: object.hp };
      state.hp = Math.max(0, state.hp - damage);
      state.hitAt = Date.now();
      if (state.hp === 0) state.regrowAt = Date.now() + info.regrow;
      objects.set(object.id, state);
      io.emit('objectState', objectState(object.id));
      if (state.regrowAt) dropAll(roll(object.drops), object.x, object.y);
    });

    // First to ask gets it, or as much of a stack as there is room for (one, if it doesn't
    // say). The reply says what it got, and how many
    socket.on('takeItem', (id, room, reply) => {
      if (typeof room === 'function') [room, reply] = [1, room];
      const item = Object.hasOwn(loose, id) ? loose[id] : null;
      const n = item && !item.sealed && isWithin(ctx.players()[socket.id], item.x, item.y, HAND_RANGE) ? Math.min(item.n, Math.max(0, Math.floor(Number(room) || 0))) : 0;
      if (n && n < item.n) {
        item.n -= n;
        item.expires = Math.max(item.expires, Date.now() + lasts(item.kind, item.n)); // There is time to come back for the rest
        io.emit('itemLeft', { id, n: item.n, left: item.expires - Date.now() });
      } else if (n) remove(id);
      if (typeof reply === 'function') reply(n ? item.kind : null, n);
    });

    const mayDrop = bucket(...DROPS);
    socket.on('dropItems', (data) => {
      if (!isWithin(ctx.players()[socket.id], data?.x, data?.y, HAND_RANGE * 2)) return;
      dropAll(data.items, data.x, data.y, data.thrown ? socket.id : null, mayDrop, !!data.thrown);
    });
  }

  setInterval(() => {
    const now = Date.now();
    for (const item of Object.values(loose)) if (now > item.expires) remove(item.id);
    for (const [id, s] of objects) {
      if (s.regrowAt ? now < s.regrowAt : now < s.hitAt + HEAL_AFTER) continue;
      if (s.regrowAt && Landmarks.temporary.has(id)) {
        removeObject(id);
        continue;
      }
      objects.delete(id);
      if (Landmarks.objectById(id)?.kind === 'spawner') ctx.reviveGuards?.(id.split(':')[0]);
      io.emit('objectState', objectState(id));
    }
  }, 1000);

  // Currents carry loose items, as they do plankton. Browsers do the same by themselves;
  // once a second they are told where things really are
  let ticks = 0;
  setInterval(() => {
    const moved = [], isTold = ++ticks % 10 === 0;
    for (const item of Object.values(loose)) {
      const flow = Landmarks.currentAt(item.x, item.y);
      if (!flow.x && !flow.y) continue;
      item.x += flow.x * 6; // 6 frames of drift per tenth of a second
      item.y += flow.y * 6;
      if (isTold) moved.push([item.id, Math.round(item.x * 10) / 10, Math.round(item.y * 10) / 10]);
    }
    if (moved.length) io.emit('itemDrift', moved);
  }, 100);

  return {
    register,
    addObject,
    removeObject,
    isBroken,
    place,
    unseal,
    isLoose: (id) => Object.hasOwn(loose, id),
    dropAll,
    dropLoot: (npc) => dropAll(lootOf(npc), npc.x, npc.y),
    // A reef shelters creatures while any of its domes still stands
    reefStands: (reef) => reef.domes.some((_, i) => !isBroken(`${reef.id}:d${i}`))
  };
};

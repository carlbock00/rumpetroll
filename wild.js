// Wild colonies. They have settled on the ore fields long before any player (public/ores.js says where, and how strong
// they are), and they live by the same rules as colonies whose player is away (night.js, colonies.js): bubbles, guards,
// glands, walls, and all rise when one is struck. But nobody ever comes back to them, their Protectors never run out of ATP,
// and they go for every player's creature that comes too close. While no player is anywhere near they aren't in the sea.
// Once the last Protector of one is broken its workers follow whoever broke it, and its fighters go wild. Then the field is
// free for whoever settles there with a Protector. If nobody does, or they leave again, another brood comes after a while.
const Ores = require('./public/ores');
const Base = require('./public/base');
const Structures = require('./public/structures');
const Creature = require('./creature');
const Terrain = require('./public/terrain');
const { saves } = require('./db');

const COMES = 2300, GOES = 3300;         // A player's creature this close: it is there. All of them further away than that: it is gone
const LINGERS = 20000;                   // But not for so long after the last one left, in ms
const HEALS = 10 * 60000;                // Whoever comes back within this time finds it as they left it
const WATCHES = 230;                     // So far from its skin it goes for whoever comes
const RETURNS = 60 * 60000;              // After this long without anybody there, another brood settles
const HOLDS = 620;                       // A Protector with an open bubble this close to the middle holds the field
const ON_TOP = 380;                      // Whoever had a base so close to it before anybody has seen a wild colony there keeps their place
const COLOR = '#b4573a';
const WORKERS = new Set(['drill', 'smelter', 'press', 'forge', 'storage', 'power', 'collector', 'wall', 'spikes']); // They go with the winner

// ---------- What one looks like ----------
const at = (table, level) => table[Math.min(table.length, level) - 1];
const PLAN = { // By level, from 1 to 9
  protectors: [1, 1, 1, 2, 2, 2, 3, 3, 3], bubble: [0, 1, 1, 1, 2, 2, 2, 3, 3], walls: [0, 2, 3, 3, 4, 4, 6, 7, 8], glands: [0, 0, 0, 1, 2, 2, 3, 3, 4],
  packs: [0, 0, 1, 1, 2, 2, 2, 3, 3], singles: [1, 2, 1, 2, 1, 2, 3, 2, 3], bite: [0, 0, 1, 1, 2, 2, 3, 3, 4], guards: [1, 2, 2, 3, 3, 4, 5, 6, 8], grown: [0, 1, 2, 2, 3, 3, 4, 4, 5],
  drills: [1, 1, 2, 2, 2, 3, 3, 4, 4], smelters: [0, 1, 1, 1, 1, 2, 2, 2, 2], presses: [0, 0, 0, 1, 1, 1, 1, 1, 2], store: [0, 0, 1, 1, 1, 2, 2, 3, 3]
};
// Always the same for the same field: the creatures, as a player's would be saved
function layoutOf(field) {
  const L = Math.max(1, Math.min(9, field.level)), n = Object.fromEntries(Object.entries(PLAN).map(([what, table]) => [what, at(table, L)])), turn = field.seed * Math.PI * 2, all = [], S = Structures.SLOT;
  const add = (type, x, y, more = {}) => { const c = { id: `${field.id}:${all.length}`, type, x, y, angle: turn, food: 0, items: {}, perks: [], lines: [], outs: [], ...more }; all.push(c); return c; };
  const isFree = (x, y, room) => Terrain.distanceAt(x, y) > 34 && !all.some(o => Math.hypot(o.x - x, o.y - y) < room + (o.type === 'tadpole' ? 12 : 34));
  const reach = Structures.PROTECTOR.radius[n.bubble];
  // A free place around a point: on rings, from one distance to another
  function place(from, to, { x, y } = field, room = 34, test = () => true, first = turn) {
    for (let far = from; far <= to; far += 16) for (let i = 0; i < 18; i++) {
      const a = first + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.35, p = { x: x + Math.cos(a) * far, y: y + Math.sin(a) * far };
      if (isFree(p.x, p.y, room) && test(p.x, p.y)) return p;
    }
    return null;
  }
  // The Protectors: one in the middle, the others where their bubbles grow into one. Walls lean on them from all sides
  const homes = [add('cell', field.x, field.y, { hasProtector: true, cellHealthLevel: n.bubble, atp: Structures.PROTECTOR.holds[n.bubble], ebb: 0 })];
  for (let i = 1; i < n.protectors; i++) {
    const p = place(reach * 1.5, reach * 1.9, field, 60, () => true, turn + (i === 1 ? 1.1 : -2.0));
    if (p) homes.push(add('cell', p.x, p.y, { hasProtector: true, cellHealthLevel: n.bubble, atp: Structures.PROTECTOR.holds[n.bubble], ebb: 0 }));
  }
  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]], turned = ([col, row]) => ({ x: (col * Math.cos(turn) - row * Math.sin(turn)) * S, y: (col * Math.sin(turn) + row * Math.cos(turn)) * S });
  homes.forEach((p, h) => {
    const walls = h ? Math.ceil(n.walls / 2) : n.walls;
    if (!walls) return;
    p.body = { id: `${field.id}:b${h}`, col: 0, row: 0, turn: 0 };
    SIDES.slice(0, walls).forEach(([col, row], i) => { const q = turned([col, row]); add('cell', p.x + q.x, p.y + q.y, { job: L >= 5 && i % 2 ? 'spikes' : 'wall', jobLevel: Math.floor(L / 4), body: { ...p.body, col, row } }); });
  });
  const inside = (x, y) => homes.some(p => Math.hypot(p.x - x, p.y - y) < reach - 34);
  // Those who work. Tubes lead from the drills to the smelter and on to the store
  let tubes = 0;
  const link = (a, b) => { if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) > 420) return; const id = `${field.id}:t${tubes++}`; a.lines.push(id); a.outs.push(id); b.lines.push(id); };
  const spots = [...field.spots].sort((a, b) => b.r - a.r), drills = [];
  for (let i = 0; i < n.drills; i++) {
    const p = spots.map(s => ({ x: s.x, y: s.y })).find(s => inside(s.x, s.y) && isFree(s.x, s.y, 34)) || place(70, reach - 40, field, 34, (x, y) => inside(x, y) && (Ores.spotAt(x, y)?.good || 0) > 0.45, turn + i * 2.1);
    if (p) drills.push(add('cell', p.x, p.y, { job: 'drill', jobLevel: Math.floor(L / 4) }));
  }
  const worker = (job, first, more) => { const p = place(74, reach - 30, field, 32, inside, first) || place(60, reach - 30, homes.at(-1), 32, inside, first); return p && add('cell', p.x, p.y, { job, jobLevel: Math.min(3, Math.floor(L / 4)), ...more }); };
  const loot = { ore: 24 + 12 * L, iron: 8 + 7 * L, silica: 1 + Math.floor(L / 3), pyrite: 1 + Math.floor(L / 3), lime: 1 + Math.floor(L / 4), ...(L >= 4 && { lipid: 2 * L, enzyme: L }), ...(L >= 7 && { scale: 6 * (L - 6), ribozyme: 1, flavin: 1 }) };
  const store = worker('storage', turn + 2.6, { jobLevel: n.store, items: loot, food: 20 + 8 * L, atp: 0 }), smelters = Array.from({ length: n.smelters }, (_, i) => worker('smelter', turn + 1.6 + i * 1.9)).filter(Boolean);
  for (const [i, d] of drills.entries()) link(d, smelters[i % (smelters.length || 1)] || store);
  for (const s of smelters) link(s, store);
  for (let i = 0; i < n.presses; i++) link(worker('press', turn - 1.3 - i), store);
  if (L >= 3) worker('power', turn - 0.6, { jobLevel: 0 });
  for (let i = 0; i < n.glands; i++) { const home = homes[i % homes.length], p = place(reach * 0.55, reach - 30, home, 34, inside, turn + i * 2.3); if (p) add('cell', p.x, p.y, { job: 'gland', jobLevel: Math.min(3, Math.floor(L / 3)) }); }
  // Those who fight rest just inside of the skin. mail: scales of iron
  const fighter = { cellStrengthLevel: n.bite, hasSword: true, perks: L >= 6 ? ['mail'] : [] };
  for (let i = 0; i < n.packs; i++) { // A sting in front and a tail behind, later two of each
    const home = homes[i % homes.length], p = place(reach * 0.5, reach + 60, home, 62, () => true, turn + 0.9 + i * 2.2), id = `${field.id}:p${i}`, rows = L >= 6 ? 2 : 1;
    if (p) for (let row = 0; row < rows; row++) for (const col of [0, -1]) { const q = turned([col, row]); add('cell', p.x + q.x, p.y + q.y, { ...(col ? { hasCellTail: true, cellSpeedLevel: Math.min(3, Math.floor(L / 3)), perks: fighter.perks } : fighter), body: { id, col, row, turn: 0 } }); }
  }
  for (let i = 0; i < n.singles; i++) { const p = place(reach * 0.5, reach + 50, homes[i % homes.length], 36, () => true, turn - 0.4 + i * 1.7); if (p) add('cell', p.x, p.y, fighter); }
  for (let i = 0; i < n.guards; i++) { const home = homes[i % homes.length], p = place(reach * 0.6, reach + 60, home, 16, () => true, turn + i * 1.3); if (p) add('tadpole', p.x, p.y, { guards: home.id, perks: ['guard'], healthLevel: n.grown, strengthLevel: n.grown }); }
  return all;
}

// ---------- In the sea ----------
function createWild(ctx) {
  // id → { fell: when it was last beaten, by, held: when a player was last there }. Fields where nothing ever happened are not in it
  const state = { ...saves.get('wild', '*') };
  const save = () => saves.put('wild', '*', state);
  const awake = new Map();               // field id → { field, name, seenAt, count, shift }
  const hurt = new Map();                // field id → { at, cells }: those who were left when the last player went away
  const holders = new Map();             // field id → the player who holds it
  const met = new Set();                 // Ids of fields where somebody has seen a wild colony
  let isSurveyed = false;                // Nobody settles before it is known who has a base where
  const cellsOf = (w) => ctx.sleepersOf(w.name);
  const isBack = (id, now) => now - Math.max(state[id]?.fell || 0, state[id]?.held || 0) > RETURNS;
  const lives = (field, now = Date.now()) => !holders.has(field.id) && isBack(field.id, now);

  function settle(field, now) {
    const was = hurt.get(field.id), creatures = was && now - was.at < HEALS ? was.cells : Creature.cleanAll(layoutOf(field));
    hurt.delete(field.id);
    met.add(field.id);
    const name = [...awake.values()].some(w => w.name === field.name) ? `${field.name} II` : field.name; // Of the same name, far away
    ctx.putInSea(name, creatures, now);
    for (const c of ctx.sleepersOf(name)) Object.assign(c, { isWild: true, wildOf: field.id, level: field.level, color: COLOR, asleepSince: Infinity });
    awake.set(field.id, { field, name, seenAt: now, count: 0, shift: null });
  }
  function leave(w, now) {
    const cells = cellsOf(w), isWhole = cells.length >= layoutOf(w.field).length && cells.every(c => c.health >= c.maxHealth);
    if (!isWhole && cells.length) hurt.set(w.field.id, { at: now, cells: ctx.atHome(cells) });
    for (const c of cells) delete ctx.npcs()[c.id];
    awake.delete(w.field.id);
  }

  // ---------- Every half second ----------
  function step(now = Date.now()) {
    if (!isSurveyed) return;
    const places = ctx.places(), near = new Map();
    for (const p of places) for (const f of Ores.near(p.x, p.y, GOES)) near.set(f.id, Math.min(near.get(f.id) ?? Infinity, Math.hypot(f.x - p.x, f.y - p.y)));
    for (const [id, far] of near) {
      const w = awake.get(id);
      if (w) w.seenAt = now;
      else if (far < COMES && lives(Ores.byId(id), now)) settle(Ores.byId(id), now);
    }
    for (const w of [...awake.values()]) {
      if (now - w.seenAt > LINGERS) { leave(w, now); continue; }
      const cells = cellsOf(w);
      if (!cells.length) { awake.delete(w.field.id); continue; }
      for (const p of cells) if (p.hasProtector) Object.assign(p, { atp: Structures.PROTECTOR.holds[p.cellHealthLevel || 0], ebb: 0 });
      if (cells.length !== w.count) Object.assign(w, { count: cells.length, shift: ctx.shiftOf(cells) });
      watchOut(w, cells);
    }
  }
  // It goes for whoever comes close, but for those in a bubble of their own. Somebody who has nothing but tadpoles yet it
  // doesn't mind, unless they strike
  function watchOut(w, cells) {
    const homes = cells.filter(c => c.hasProtector && c.circle > 0);
    if (!homes.length) return;
    const shape = Base.shapeOf(homes), { x, y } = w.field;
    let closest = null, best = WATCHES;
    for (const player of Object.values(ctx.players())) {
      if (player.isDead || player.isInactive || !player.creatures?.some(c => c.type === 'cell')) continue;
      for (const c of player.creatures) {
        if (Math.abs(c.x - x) > 1400 || Math.abs(c.y - y) > 1400 || player.safe?.has(c.id)) continue;
        const gap = Base.gapIn(shape, c.x, c.y);
        if (gap < best) { best = gap; closest = { player, c }; }
      }
    }
    if (!closest) return;
    const nearest = cells.reduce((a, b) => (Math.hypot(b.x - closest.c.x, b.y - closest.c.y) < Math.hypot(a.x - closest.c.x, a.y - closest.c.y) ? b : a));
    ctx.rise(w.name, nearest, closest.player.id);
  }
  // Once a second they live on and work, as those of players do in the night
  function work(now = Date.now()) { for (const w of awake.values()) if (w.shift) ctx.work(w.name, cellsOf(w), now, w.shift); }

  // ---------- When one of them dies ----------
  const xpFor = (level) => 30 + 30 * level;
  function died(npc) {
    const w = awake.get(npc.wildOf);
    if (!w) return;
    const left = cellsOf(w);
    if (npc.hasProtector && !left.some(c => c.hasProtector && c.health > 0)) fall(w, left, npc.struckBy);
    else if (!left.length) fall(w, [], npc.struckBy);
  }
  // Its last Protector is broken. by: the socket id of whoever did it, if anybody did
  function fall(w, left, by) {
    const winner = by && ctx.players()[by], given = [], { field } = w;
    awake.delete(field.id);
    for (const c of left) {
      if (winner && c.type === 'cell' && WORKERS.has(c.job)) {
        given.push({ ...Creature.forSaving(c), id: `won_${Date.now().toString(36)}_${given.length}`, body: null, group: null });
        delete ctx.npcs()[c.id];
      } else Object.assign(c, { isIdlePlayer: false, isWild: false, wildOf: null, ownerName: null, name: null, home: null, guards: null, job: null, body: null, lines: [], outs: [], cargo: [], provoked: false, provokedBy: null, circle: 0, isCovered: false, hasProtector: false, moveTarget: null }); // Its fighters go wild
    }
    state[field.id] = { fell: Date.now(), by: winner?.name || null };
    save();
    ctx.io.emit('wildNews', { id: field.id, by: winner?.name || null });
    tell(field.id);
    if (!winner) return;
    ctx.credit(winner.name, xpFor(field.level) * 2);
    ctx.tell(winner.name, 'wildFell', { id: field.id, level: field.level, xp: xpFor(field.level), creatures: given });
    ctx.count(winner.name, 'fields');
  }

  // ---------- Who holds what ----------
  // To be told: only fields where no wild colony lives. { by: who holds it, or null, left: until another brood comes, in ms }
  const forBrowser = (id, now = Date.now()) => (holders.has(id) ? { by: holders.get(id) } : lives(Ores.byId(id), now) ? null : { by: null, left: RETURNS - (now - Math.max(state[id]?.fell || 0, state[id]?.held || 0)) });
  const told = new Map();
  function tell(id) {
    const news = forBrowser(id), key = news ? `${news.by}` : '';
    if ((told.get(id) ?? '') === key) return;
    told.set(id, key);
    ctx.io.emit('oreFields', { [id]: news });
  }
  // Every few seconds
  function survey(owners, now = Date.now()) {
    isSurveyed = true;
    const there = new Map();             // field id → whoever could have it
    for (const [name, { cells }] of owners) for (const p of cells) if (p.hasProtector) for (const f of Ores.near(p.x, p.y, HOLDS)) {
      if (awake.has(f.id)) continue;
      const isHolder = holders.get(f.id) === name, wasFirst = !met.has(f.id) && Math.hypot(p.x - f.x, p.y - f.y) < ON_TOP;
      if (!isHolder && !wasFirst && (lives(f, now) || !(p.circle > 40))) continue; // Nobody gets it by just lying down beside a wild colony
      there.set(f.id, [...(there.get(f.id) || []), name]);
    }
    for (const id of new Set([...holders.keys(), ...there.keys()])) {
      const names = there.get(id);
      if (names) holders.set(id, names.includes(holders.get(id)) ? holders.get(id) : names[0]);
      else holders.delete(id);
      state[id] = { ...state[id], held: now };
      tell(id);
    }
    for (const id of Object.keys(state)) { // Another brood
      if (!lives(Ores.byId(id) || { id }, now)) continue;
      delete state[id];
      tell(id);
    }
  }
  const all = () => Object.fromEntries([...new Set([...Object.keys(state), ...holders.keys()])].filter(id => Ores.byId(id)).map(id => [id, forBrowser(id)]).filter(([, news]) => news));
  function rename(from, to) { for (const [id, name] of holders) if (name === from) holders.set(id, to); for (const s of Object.values(state)) if (s.by === from) s.by = to; told.clear(); }
  const register = (socket) => socket.emit('oreFields', all());

  return { step, work, survey, died, settle, lives, all, rename, register, save, state, awake, holders, cellsOf };
}
module.exports = createWild;
module.exports.layoutOf = layoutOf;
module.exports.PLAN = PLAN;

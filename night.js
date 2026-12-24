// What protects a colony. New ones can't be attacked for a while. Later, Protectors put a shield
// around the whole colony a minute after its owner has left. It takes the hits until it breaks,
// and lives on the plankton stored when the owner left: once that is gone, it fades.
// Without a shield, all sleepers rise against whoever hurts one of them.
const Shield = require('./public/shield');
const Creature = require('./creature');
const Structures = require('./public/structures');
const Terrain = require('./public/terrain');

const HOUR = 3600;             // Seconds
const FADES_IN = HOUR / 2;
const MENDS_IN = HOUR / 6;     // From nothing to full
const MENDS_AFTER = 10000;     // Not while somebody is still at it
const COMES_BACK_WITH = 0.25;  // A broken shield, once it has been quiet

const RISE_RANGE = 700;        // Sleepers this close to one that was hurt come to its help
const LEASH = 450;             // They don't follow anyone further than this from where they slept
const REACH = 80;

// ---------- The shield ----------
// s: { since, hp, left, fade, isUp, hitAt }. left: plankton it may still eat. Times in ms, `seconds` since the last step
function newShield(cells, since) {
  return { since, hp: null, left: Shield.holds(cells), fade: 1, isUp: false, hitAt: 0 };
}
const strengthOf = (cells) => Shield.STRENGTH * cells.reduce((sum, c) => sum + (c.hasProtector && c.health > 0 ? Creature.maxHealth(c) : 0), 0);

function stepShield(s, cells, now, seconds, delay) {
  const full = strengthOf(cells);
  if (!full) {
    s.isUp = false;
    return;
  }
  const quietSince = Math.max(s.since, s.hitAt, ...cells.map(c => c.lastHit || 0));
  if (!s.isUp && now - quietSince < delay) return;

  // Whoever holds most feeds it
  let hunger = Math.min(s.left, Shield.EATS_AN_HOUR / HOUR * seconds);
  const eaten = hunger;
  while (hunger > 1e-9) {
    const from = cells.reduce((best, c) => ((c.food || 0) > (best.food || 0) ? c : best), cells[0]);
    const bite = Math.min(hunger, from.food || 0);
    if (!bite) break;
    from.food -= bite;
    hunger -= bite;
  }
  s.left -= eaten;
  if (hunger > 1e-9) s.left = 0; // Somebody else has used it up
  if (s.left <= 1e-9) s.fade = Math.max(0, s.fade - seconds / FADES_IN);

  const most = full * s.fade;
  if (!s.isUp && most > 0) {
    s.isUp = true;
    s.hp = s.hp === null ? most : most * COMES_BACK_WITH;
  }
  if (now - s.hitAt > MENDS_AFTER) s.hp += full / MENDS_IN * seconds;
  s.hp = Math.min(s.hp, most);
  if (s.hp <= 0) s.isUp = false;
}

// Returns how much of a blow gets through. What breaks the shield is used up by that
function hitShield(s, damage, now) {
  if (!s?.isUp) return damage;
  s.hitAt = now;
  s.hp -= damage;
  if (s.hp > 0) return 0;
  s.hp = 0;
  s.isUp = false;
  return 0;
}

module.exports = function createNight(ctx) {
  const { state, beginnerTime, delay } = ctx;
  state.born ||= {};
  state.shields ||= {};
  const parts = [state.born, state.shields];

  // ---------- Beginners ----------
  const colonyBegan = (owner) => { state.born[owner] = Date.now(); };
  // How much longer it can't be attacked, in ms. Colonies from before this rule have no birthday
  const safeFor = (owner, now = Date.now()) => (Object.hasOwn(state.born, owner) ? Math.max(0, state.born[owner] + beginnerTime - now) : 0);

  // ---------- Shields ----------
  const shieldOf = (owner) => (Object.hasOwn(state.shields, owner) ? state.shields[owner] : null);
  function step(owner, cells, now, seconds) {
    if (!cells.length) return;
    const since = cells[0].asleepSince || now;
    let s = shieldOf(owner);
    if (!s || s.since !== since) s = state.shields[owner] = newShield(cells, since);
    stepShield(s, cells, now, seconds, delay);
    show(s, cells);
  }
  // Everybody near sees how strong it is
  function show(s, cells) {
    const share = s.isUp ? Math.max(0.1, Math.round(s.hp / strengthOf(cells) * 10) / 10) : undefined;
    for (const c of cells) c.shield = share;
  }
  // A blow at a sleeper. Returns true if the shield took it
  function takes(cell, damage, now) {
    const owner = cell.ownerName, s = shieldOf(owner);
    if (!s?.isUp) return false;
    hitShield(s, damage, now);
    show(s, ctx.sleepersOf(owner));
    ctx.tellNear(cell.x, cell.y, 'shieldHit', { id: cell.id, isBroken: !s.isUp });
    return true;
  }
  const wake = (owner) => { delete state.shields[owner]; };

  // ---------- Fighting back ----------
  const roused = new WeakMap(); // sleeper → { home, foe }: where it slept, and the wild creature it is after
  // by: the wild creature that did it, or the socket id of a player
  function rise(owner, cell, by) {
    const now = Date.now(), isWild = typeof by === 'object';
    for (const c of ctx.sleepersOf(owner)) {
      if (Math.hypot(c.x - cell.x, c.y - cell.y) > RISE_RANGE) continue;
      const was = roused.get(c);
      roused.set(c, { home: was?.home || { x: c.x, y: c.y }, foe: isWild ? by : was?.foe });
      c.provoked = true;
      c.lastAttack = now; // Keeps it awake
      if (!isWild) c.provokedBy = by;
    }
  }
  const homeGap = (c) => { const r = roused.get(c); return r ? Math.hypot(c.x - r.home.x, c.y - r.home.y) : 0; };
  const mayFollow = (c) => homeGap(c) < LEASH;
  const damageOf = (c, usual) => Math.max(usual, Creature.damage(c));
  function swim(c, to, now) {
    const via = Terrain.headFor(c, to, c.radius, 500, now), course = Math.atan2(via.y - c.y, via.x - c.x);
    const speed = ctx.moveSpeed * (c.type === 'tadpole' ? 1 : 0.6) * Structures.speedOf(c);
    c.vx += Math.cos(course) * speed;
    c.vy += Math.sin(course) * speed;
  }
  // One step of a sleeper that was roused: after a wild foe, or back to where it slept
  function stir(c, now) {
    const r = roused.get(c);
    if (!r) return;
    if (!c.provoked) {
      if (homeGap(c) < 15 || now > (r.giveUp ||= now + 120000)) roused.delete(c);
      else swim(c, r.home, now);
      return;
    }
    r.giveUp = 0;
    if (r.foe && (ctx.npcs()[r.foe.id] !== r.foe || r.foe.health <= 0)) r.foe = ctx.nextRaider(c);
    if (!r.foe) return;
    const reach = REACH + Math.max(0, r.foe.radius - 40), dist = Math.hypot(r.foe.x - c.x, r.foe.y - c.y);
    if (dist > reach * 0.8 && mayFollow(c)) swim(c, r.foe, now);
    if (dist < reach && Terrain.sees(c, r.foe)) ctx.strike(c, r.foe, { damage: Creature.damage(c), reach });
  }

  // ---------- Names ----------
  function forget(owner) { for (const part of parts) delete part[owner]; }
  function rename(from, to) { for (const part of parts) if (Object.hasOwn(part, from)) { part[to] = part[from]; delete part[from]; } }

  return { colonyBegan, safeFor, step, takes, shieldOf, wake, rise, stir, mayFollow, damageOf, forget, rename };
};
Object.assign(module.exports, { newShield, stepShield, hitShield, strengthOf });

// What protects a colony. New ones can't be attacked for a while, unless they attack another player
// themselves. Later, Protectors put a shield
// around the whole colony a minute after its owner has left. It takes the hits until it breaks,
// and lives on the plankton stored when the owner left: once that is gone, it fades.
// All sleepers rise against another player who strikes at one of them, and against a wild creature
// that gets through to one.
const Shield = require('./public/shield');
const Creature = require('./creature');
const Structures = require('./public/structures');
const Terrain = require('./public/terrain');
const Idling = require('./public/idling');

const HOUR = 3600;             // Seconds
const FADES_IN = HOUR / 2;
const MENDS_IN = HOUR / 6;     // From nothing to full
const MENDS_AFTER = 10000;     // Not while somebody is still at it
const COMES_BACK_WITH = 0.25;  // A broken shield, once it has been quiet

const RISE_RANGE = 700;        // Sleepers this close to one that was hurt come to its help
const LEASH = 450;             // They don't follow anyone further than this from where they slept
const REACH = 80;
const IDLE_SPEED = 2;            // Pixels per step at most, while they swim about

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
  state.fair ||= {}; // Who has attacked another player
  const parts = [state.born, state.shields, state.fair];

  // ---------- Beginners ----------
  const colonyBegan = (owner) => { state.born[owner] = Date.now(); delete state.fair[owner]; };
  // How much longer it can't be attacked, in ms. Colonies from before this rule have no birthday
  const safeFor = (owner, now = Date.now()) => (Object.hasOwn(state.born, owner) && !state.fair[owner] ? Math.max(0, state.born[owner] + beginnerTime - now) : 0);
  // Whoever attacks another player can be attacked back from then on. Returns true if that changes anything
  function forfeit(owner) {
    if (!safeFor(owner)) return false;
    return state.fair[owner] = true;
  }

  // ---------- Shields ----------
  const shieldOf = (owner) => (Object.hasOwn(state.shields, owner) ? state.shields[owner] : null);
  // Returns true if the shield is gone now because it had eaten everything
  function step(owner, cells, now, seconds) {
    if (!cells.length) return false;
    const since = cells[0].asleepSince || now;
    let s = shieldOf(owner);
    if (!s || s.since !== since) s = state.shields[owner] = newShield(cells, since);
    const wasFed = s.fade > 0;
    stepShield(s, cells, now, seconds, delay);
    show(s, cells);
    return wasFed && s.fade <= 0;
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
    ctx.tellNear(cell.x, cell.y, 'shieldHit', { id: cell.id, isBroken: !s.isUp, left: Math.floor(s.hp / strengthOf(ctx.sleepersOf(owner)) * 100) }); // left: in percent
    return true;
  }
  const wake = (owner) => { delete state.shields[owner]; };

  // ---------- Fighting back ----------
  const roused = new WeakMap(); // sleeper → { home, foe }: where it belongs, and the wild creature it is after
  // by: the wild creature that did it, or the socket id of a player
  function rise(owner, cell, by) {
    const now = Date.now(), isWild = typeof by === 'object';
    for (const c of ctx.sleepersOf(owner)) {
      if (Math.hypot(c.x - cell.x, c.y - cell.y) > RISE_RANGE) continue;
      const was = roused.get(c);
      roused.set(c, { home: c.home || was?.home || { x: c.x, y: c.y }, foe: isWild ? by : was?.foe });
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
  // It is back, or has found no way there: then it lives here from now on
  function stayHere(c, r) {
    roused.delete(c);
    if (c.home && homeGap(c) > c.home.room && Idling.isFar(c, c.home)) Object.assign(c.home, { x: c.x, y: c.y });
  }
  function idle(c, now) {
    if (!c.home) return;
    const goal = Idling.goalOf(c.home, now);
    if (!c.home.room) return;
    const to = Idling.isFar(c, c.home) ? Terrain.headFor(c, goal, c.radius, 500, now) : goal; // Round any rock in the way
    Object.assign(c, Idling.drift(c, to, IDLE_SPEED));
  }
  // One step of a sleeper: if it was roused, after a wild foe, or back home. isSeen: somebody is
  // near. Then those left in peace swim about a little; nobody else would notice
  function stir(c, now, isSeen) {
    const r = roused.get(c);
    if (!r) return isSeen && !c.provoked && idle(c, now);
    if (!c.provoked) {
      if (homeGap(c) < Math.max(15, r.home.room || 0) || now > (r.giveUp ||= now + 120000)) stayHere(c, r);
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

  return { colonyBegan, safeFor, forfeit, step, takes, shieldOf, wake, rise, stir, mayFollow, damageOf, forget, rename };
};
Object.assign(module.exports, { newShield, stepShield, hitShield, strengthOf });

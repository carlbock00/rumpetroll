// What protects a colony. New ones can't be attacked for a while, but by those they have attacked
// themselves. Later, whoever sleeps in the circle of a Protector gets only a tenth of every blow,
// as long as that has ATP (public/base.js). Its guards swim round it, and go for what comes too close,
// and its gatherers go on swimming out and coming home.
// All sleepers rise against another player who strikes at one of them, and against a wild creature
// that hurts one.
const Base = require('./public/base');
const Creature = require('./creature');
const Structures = require('./public/structures');
const Terrain = require('./public/terrain');
const Idling = require('./public/idling');

const RISE_RANGE = 700;        // Sleepers this close to one that was hurt come to its help
const LEASH = 450;             // They don't follow anyone further than this from where they slept
const REACH = 80;
const IDLE_SPEED = 2;          // Pixels per step at most, while they swim about
const GUARD_SPEED = 3;         // And of guards on their round
const GATHER_SPEED = 5, FLIGHT = 8; // And of those who gather, on their way and when they flee into the bubble
const LOAD = 6;                // Plankton one takes in before it comes home. That is for others to see: what it brings is worked out in colonies.js

module.exports = function createNight(ctx) {
  const { state, beginnerTime } = ctx;
  state.born ||= {};
  state.foes ||= {}; // Whom a new one has attacked: owner → their names
  delete state.fair; // Once that was the end of its safety, for everybody
  delete state.shields; // There used to be one around each colony
  const parts = [state.born, state.foes];

  // ---------- Beginners ----------
  const colonyBegan = (owner) => { state.born[owner] = Date.now(); delete state.foes[owner]; };
  // How much longer it can't be attacked, in ms. Colonies from before this rule have no birthday
  const safeFor = (owner, now = Date.now()) => (Object.hasOwn(state.born, owner) ? Math.max(0, state.born[owner] + beginnerTime - now) : 0);
  // Whoever attacks another player can be attacked back, by that one and nobody else
  const foesOf = (owner) => (Object.hasOwn(state.foes, owner) && safeFor(owner) ? state.foes[owner] : []);
  const safeFrom = (owner, by) => (foesOf(owner).includes(by) ? 0 : safeFor(owner)); // How much longer from this player
  function provoke(owner, whom) {
    if (!safeFor(owner) || foesOf(owner).includes(whom)) return;
    state.foes[owner] = [...foesOf(owner), whom];
    ctx.tell(owner, 'foes', { foes: state.foes[owner], whom });
  }
  for (const owner of Object.keys(state.foes)) if (!safeFor(owner)) delete state.foes[owner]; // That is over

  // ---------- The circle ----------
  // Its Protectors live on for so many seconds. Returns true if the last circle was gone by that
  function step(owner, cells, now, seconds) {
    const protectors = cells.filter(c => c.hasProtector);
    if (!protectors.length) return false;
    let isOver = false;
    for (const p of protectors) {
      const guards = Base.guardsOf(p, cells);
      isOver = Base.live(p, guards.length, seconds) || isOver;
      Structures.setCircle(p, Base.reachOf(p));
      p.span = Base.spanFor(p, ctx.ventOf?.(owner, p));
    }
    if (Date.now() - now < 5000 && cells.some(Base.isOnDuty)) watch(cells, now); // Not while the past is caught up on
    for (const c of cells) {
      if (c.bare && now >= c.bareUntil) c.bare = false; // It had attacked somebody just before its owner left
      c.isCovered = !c.bare && !!Base.coverOf(c, protectors);
      if (c.isCovered || c.circle) c.coveredAt = now;
    }
    return isOver && !protectors.some(p => p.circle);
  }
  // How much of a blow gets through to a sleeper
  const softness = (cell) => Structures.mailOf(cell) * (cell.hasProtector && !Structures.isFrail(cell) ? Structures.ARMOUR : cell.isCovered ? Base.SOFTENS : 1);

  // ---------- Guards ----------
  // What they go for: whatever is angry, and wild cells, which hunt tadpoles
  const isMenace = (n) => !n.isIdlePlayer && !n.calm && !['golden', 'behemoth', 'outrider'].includes(n.variant) && n.health > 0 && (n.provoked || !!n.variant || n.type === 'cell'); // A Behemoth never goes for sleepers
  const posts = new WeakMap(); // guard or gatherer → { homes, to, ... }: the Protectors of its base, and where it swims to
  const isFree = ({ x, y }) => Terrain.distanceAt(x, y) > 14;
  const othersNear = (c, cells) => cells.filter(o => o !== c && !Base.isOnDuty(o) && Math.hypot(o.x - c.x, o.y - c.y) < 260);
  // All guards of a base share the work (planGuards() in base.js). Once a second
  function watch(cells, now) {
    const near = Object.values(ctx.npcs()).filter(n => isMenace(n) && cells.some(p => p.hasProtector && Math.abs(n.x - p.x) < 800 && Math.abs(n.y - p.y) < 800));
    for (const pool of Base.poolsOf(cells)) {
      const homes = pool.filter(c => c.hasProtector), guards = homes.flatMap(p => Base.guardsOf(p, cells)), gatherers = homes.flatMap(p => Base.gatherersOf(p, cells));
      if (gatherers.length) sendOut(homes, pool, gatherers, cells);
      if (!guards.length) continue;
      const plan = Base.planGuards(homes, guards, near, now, {
        others: cells.filter(c => !Base.isOnDuty(c)), isFree,
        isFit: (c) => c.health > c.maxHealth * (posts.get(c)?.isHurt ? 0.7 : 0.3), onto: (c) => roused.get(c)?.foe
      });
      for (const [c, { foe, to }] of plan) {
        const isHurt = c.health <= c.maxHealth * (posts.get(c)?.isHurt ? 0.7 : 0.3), others = othersNear(c, cells);
        posts.set(c, { homes, to: to || posts.get(c)?.to || c.home, others, isHurt });
        if (foe && roused.get(c)?.foe !== foe) rouse(c, foe, now);
      }
    }
  }
  function patrol(c, { to, others }, now, speed = GUARD_SPEED) {
    const past = Base.pastOthers(c, to, others), way = Terrain.headFor(c, past, c.radius, 500, now);
    Object.assign(c, Idling.drift(c, way, speed));
  }

  // ---------- Gatherers ----------
  const loads = new WeakMap(); // gatherer → how much it has taken in since it was home
  const roomIn = (c) => (c.job === 'storage' ? Structures.storageRoom(c, 'plankton') : Creature.roomForFood(c) - (c.food || 0));
  // Once a second. Any other player who comes close sends them home, too
  function sendOut(homes, pool, gatherers, cells) {
    const isNear = (o) => homes.some(p => Math.abs(o.x - p.x) < 1300 && Math.abs(o.y - p.y) < 1300);
    const foes = Object.values(ctx.npcs()).filter(n => !n.isIdlePlayer && isNear(n)).map(n => ({ x: n.x, y: n.y, scare: Base.scareOf(n) })).filter(f => f.scare);
    for (const p of Object.values(ctx.players())) if (!p.isDead) for (const c of p.creatures || []) if (isNear(c)) foes.push({ x: c.x, y: c.y, scare: 330 });
    const plan = Base.planGatherers(homes, gatherers, {
      meals: Object.values(ctx.food()).filter(isNear).map(({ id, x, y }) => ({ id, x, y, n: 1 })), foes, pool, isFree, roomIn, now: Date.now(),
      held: (c) => loads.get(c) || 0, room: (c) => LOAD - (loads.get(c) || 0), was: (c) => posts.get(c), isFit: (c) => c.health > c.maxHealth * (posts.get(c)?.why === 'hide' ? 0.8 : 0.4),
      sees: (c, meal) => Terrain.freeLine(c.x, c.y, meal.x, meal.y, 7)
    });
    gatherers.forEach((c, i) => {
      const task = plan.get(c);
      posts.set(c, { homes, home: Base.shelterFor(homes, c, i, isFree), others: othersNear(c, cells).filter(o => o !== task.taker), ...task, to: task.meal || task.taker || task.to });
    });
  }
  // One step. Where nobody sees it, it is simply at home
  function gather(c, post, now, isSeen) {
    if (!isSeen) {
      if (!Base.coverOf(c, post.homes)) Object.assign(c, { x: post.home.x, y: post.home.y, vx: 0, vy: 0 });
      return;
    }
    const far = Math.hypot(post.to.x - c.x, post.to.y - c.y);
    if (post.meal && far < 26) {
      if (ctx.eat(post.meal.id)) loads.set(c, (loads.get(c) || 0) + 1);
      post.meal = null;
    } else if (post.taker && far < post.taker.radius + 34) loads.delete(c);
    else if (far > 10) patrol(c, post, now, post.why === 'hide' ? FLIGHT : post.why === 'look' ? 2 : GATHER_SPEED);
  }

  // ---------- Fighting back ----------
  const roused = new WeakMap(); // sleeper → { home, foe }: where it belongs, and the wild creature it is after
  // by: the wild creature that did it, or the socket id of a player
  function rise(owner, cell, by) {
    const now = Date.now(), isWild = typeof by === 'object';
    for (const c of ctx.sleepersOf(owner)) {
      if (Math.hypot(c.x - cell.x, c.y - cell.y) > RISE_RANGE || (c.isWild && !Base.canFight(c))) continue; // Of a wild colony only those made for it
      rouse(c, isWild ? by : roused.get(c)?.foe, now);
      if (!isWild) c.provokedBy = by;
    }
  }
  function rouse(c, foe, now) {
    roused.set(c, { home: c.home || roused.get(c)?.home || { x: c.x, y: c.y }, foe });
    c.provoked = true;
    c.lastAttack = now; // Keeps it awake
  }
  const homeGap = (c) => { const r = roused.get(c); return r ? Math.hypot(c.x - r.home.x, c.y - r.home.y) : 0; };
  const mayFollow = (c) => !c.hasProtector && homeGap(c) < LEASH; // A Protector stays, or one could lure its circle away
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
    const r = roused.get(c), post = posts.get(c), isOnPost = !!post?.homes.some(p => p.circle > 0 && p.health > 0) && Base.isOnGuard(c);
    if (Base.isGatherer(c) && post?.homes.some(p => p.health > 0) && !r?.foe && !c.provokedBy) { roused.delete(c); c.provoked = false; return gather(c, post, now, isSeen); }
    if (isOnPost && r?.foe && !Base.isTooClose(post.homes, r.foe, 60)) r.foe = null; // It has got away: back on the round
    if (isOnPost && !r?.foe && !c.provokedBy) { roused.delete(c); c.provoked = false; return isSeen && patrol(c, post, now); }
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
  function rename(from, to) {
    for (const part of parts) if (Object.hasOwn(part, from)) { part[to] = part[from]; delete part[from]; }
    for (const [owner, foes] of Object.entries(state.foes)) state.foes[owner] = foes.map(name => (name === from ? to : name));
  }

  return { colonyBegan, safeFor, safeFrom, foesOf, provoke, step, softness, rise, stir, mayFollow, damageOf, forget, rename };
};

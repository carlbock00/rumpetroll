// The base: what a Protector does for those around it, what it lives on, who guards it, and who gathers for it.
// Where it stands still a circle opens around it. Whoever is inside gets only a tenth of every
// blow, for as long as it has ATP. It can't protect itself like that, nor another one of its kind.
// The rules and numbers, known to the browser (home.js) and to the server (night.js).
(function (root) {
  const isServer = typeof module !== 'undefined' && module.exports;
  const Structures = isServer ? require('./structures') : root.Structures;
  const { hypot, max, min, round, abs, cos, sin, PI } = Math;
  const HOUR = 3600;             // Seconds
  const FADES_IN = HOUR / 2;     // Without ATP the circle shrinks: gone after this long
  const GROWS_IN = 5;            // And whole again, once there is some
  const SOFTENS = 0.1;           // Share of a blow that gets through to those inside
  const OUTLAW = 20000;          // Whoever strikes at another player isn't protected for so long, in ms

  const BY_HAND = 10;            // Plankton for one ATP. A Powerhouse needs 2
  const HAND_RANGE = 320;        // Whoever is this close gives theirs for it
  const NIGHT = 10;              // ATP to have before one leaves: the smallest circle lives on that for as many hours
  const DEFENDERS = 3;           // Creatures that can fight, for a good night
  const BEGINNER_HOURS = 1;      // No player can attack a new colony for so long, whether its owner is there or not

  const GUARDS = 4;              // So many a Protector can have at most
  const GUARD_BURNS = 2;         // ATP each of them takes, an hour
  const GUARD_RANGE = 130;       // They come this far out of the circle

  const sum = (list, of) => list.reduce((n, c) => n + of(c), 0);
  const idOf = (c) => c.originalCreatureId || c.id; // Sleepers have got new ones
  const isBacterium = (c) => c.type === 'bacteria';
  const canFight = (c) => !isBacterium(c) && (!c.job || c.job === 'gland' || c.job === 'spikes');

  // ---------- The circle ----------
  // How far it reaches now. ebb: how much of it is gone for want of ATP, from 0 to 1. open: how far it has opened
  // since the Protector stands still. That of a sleeper always is
  function reachOf(p) {
    if (!p.hasProtector || p.health <= 0) return 0;
    const reach = round(Structures.protects(p, 'radius') * (1 - (p.ebb || 0)) * (p.open ?? 1));
    return reach < 25 ? 0 : reach;
  }
  // p.circle: as reachOf() says, kept up to date by whoever looks after it
  const covers = (p, c) => p.circle > 0 && c !== p && !c.hasProtector && hypot(c.x - p.x, c.y - p.y) <= p.circle;
  const coverOf = (c, creatures) => creatures.find(p => covers(p, c)) || null;
  // Which bubble it is in, also right after its owner has left: { x, y, r }, or null
  function bubbleOf(c, creatures) {
    const p = creatures.find(o => o !== c && !c.hasProtector && o.hasProtector && hypot(c.x - o.x, c.y - o.y) <= reachOf(o));
    return p ? { x: p.x, y: p.y, r: reachOf(p) } : null;
  }
  // How much of a blow gets through to one of them
  const softness = (c, creatures) => (c.hasProtector ? Structures.ARMOUR : coverOf(c, creatures) ? SOFTENS : 1);

  // Those of a player's creatures that wild ones leave alone: whoever is in a circle, and the Protector it is of.
  // Their ids, or null if there is no circle. Whoever has just attacked another player isn't among them
  function leftAlone(creatures) {
    const open = creatures.filter(p => p.circle > 0 && p.hasProtector);
    return open.length ? new Set(creatures.filter(c => open.includes(c) || (!c.bare && open.some(p => covers(p, c)))).map(c => c.id)) : null;
  }

  // ---------- What it lives on ----------
  const isOnGuard = (c) => c.type === 'tadpole' && !!c.guards, isGatherer = (c) => c.type === 'tadpole' && !!c.gathers;
  const isOnDuty = (c) => isOnGuard(c) || isGatherer(c); // These know themselves what to do
  const isAtWork = (c, creatures) => isOnDuty(c) && creatures.some(p => p.hasProtector && [c.guards, c.gathers].includes(idOf(p))); // They come home when there is danger
  const gatherersOf = (p, creatures) => creatures.filter(c => isGatherer(c) && c.gathers === idOf(p));
  const guardsOf = (p, creatures) => creatures.filter(c => isOnGuard(c) && c.guards === idOf(p));
  const burnsOf = (p, guards) => Structures.protects(p, 'burns') + guards * GUARD_BURNS; // ATP an hour
  // It lives on for so many seconds. Returns true if that was the end of its circle
  function live(p, guards, seconds) {
    const ebb = p.ebb || 0;
    p.atp = max(0, (p.atp || 0) - burnsOf(p, guards) / HOUR * seconds);
    p.ebb = p.atp > 0 ? max(0, ebb - seconds / GROWS_IN) : min(1, ebb + seconds / FADES_IN);
    return ebb < 1 && p.ebb >= 1;
  }

  // ---------- One base ----------
  // All in reach of a Protector that has settled somewhere belong to its base, whether it has ATP just now or not. Where
  // the bubbles of several overlap, they are one base. Its ATP is there for everybody in it
  const isSettled = (p) => !!p.hasProtector && !(p.health <= 0) && (p.open ?? 1) > 0;
  const reaches = (p) => Structures.protects(p, 'radius');
  // Every creature is in exactly one pool. Out of all bubbles only nanotubes connect it to others
  function poolsOf(creatures) {
    const homes = creatures.filter(isSettled), names = new Map(homes.map((p, i) => [p, i]));
    for (const p of homes) for (const q of homes) {
      if (names.get(p) === names.get(q) || hypot(p.x - q.x, p.y - q.y) >= reaches(p) + reaches(q)) continue;
      const old = names.get(q);
      for (const [o, name] of names) if (name === old) names.set(o, names.get(p));
    }
    return Structures.groupsBy(creatures, (c) => {
      const p = names.has(c) ? c : homes.find(o => hypot(c.x - o.x, c.y - o.y) <= reaches(o));
      return [...(p ? [`base ${names.get(p)}`] : []), ...(c.lines || [])];
    });
  }
  const poolOf = (c, creatures) => poolsOf(creatures).find(pool => pool.includes(c)) || [c];
  const isBase = (pool) => pool.some(isSettled);
  // How many hours a base goes on with the ATP it has, and with what is made meanwhile. farms: a bacterium's plankton an
  // hour, pace: how fast a Powerhouse works where it is, rich: how much plankton there is in that water
  function hoursOf(p, creatures, farms = () => 0, pace = () => 1, rich = () => 1) {
    const pool = poolOf(p, creatures), has = Structures.atpOf(pool), burns = sum(pool, c => (c.hasProtector ? burnsOf(c, guardsOf(c, creatures).length) : 0));
    let works = 0, makes = 0, stored = 0;
    for (const net of Structures.networks(creatures)) { // Each Powerhouse lives on what comes through its tubes
      const can = sum(net.filter(c => c.job === 'power' && pool.includes(c)), c => HOUR * 1000 / Structures.grown(c, 'time') * pace(c));
      if (!can) continue;
      works += can;
      makes += min(can, sum(net, c => (isBacterium(c) && c.isFarming ? farms(c) : 0)) / 2);
      stored += sum(net, c => (c.job === 'storage' ? c.food || 0 : 0)) / 2;
    }
    makes = min(works, makes + broughtTo(pool.filter(isSettled), creatures, rich(p)) / 2);
    if (makes >= burns) return Infinity;
    const long = (has + stored) / (burns - makes);
    return works < burns ? min(long, has / (burns - works)) : long;
  }
  // The Protector a colony is at home with: the one that has most of them around it, then the one with more ATP
  function homeOf(creatures) {
    const around = (p) => creatures.filter(c => c !== p && hypot(c.x - p.x, c.y - p.y) <= Structures.protects(p, 'radius')).length;
    return creatures.filter(c => c.hasProtector && !(c.health <= 0)).map(p => ({ p, n: around(p) })).sort((a, b) => b.n - a.n || (b.p.atp || 0) - (a.p.atp || 0))[0]?.p || null;
  }

  // ---------- Guards ----------
  // All guards of a base look after it together. They keep just inside of its wall, where a blow does little, and
  // are spread along all of its edge, but closer together on the side that danger comes from. So they swim round
  // and round, and linger where they may be needed
  const EDGE = 26;               // So far inside of the wall, in pixels
  const WATCHED = 480;           // Danger further away than this from the wall doesn't trouble them
  const ROUND = 30;              // Pixels a second, on average
  const isThreat = (foe) => (foe.variant === 'boss' ? 4 : foe.variant === 'raider' || foe.variant === 'hunter' || !foe.type ? 2.4 : foe.type === 'cell' ? 1.8 : 1);
  const gapTo = (homes, foe) => min(...homes.map(p => hypot(foe.x - p.x, foe.y - p.y) - max(p.circle || 0, 90)));
  const isTooClose = (homes, foe, more = 0) => gapTo(homes, foe) < GUARD_RANGE + more;
  // Points all along the wall of a base, in order: { x, y, nx, ny: outwards, long }
  function edgeOf(homes) {
    const points = [];
    for (const p of homes) for (let i = 0; i < 40; i++) {
      const a = i / 20 * PI, r = max(p.circle || 0, 90), nx = cos(a), ny = sin(a), x = p.x + nx * r, y = p.y + ny * r;
      if (!homes.some(q => q !== p && hypot(x - q.x, y - q.y) < max(q.circle || 0, 90) - 1)) points.push({ x, y, nx, ny, long: r * PI / 20 });
    }
    const cx = sum(points, p => p.x) / points.length, cy = sum(points, p => p.y) / points.length;
    return points.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  }
  // What each of them does now: guard → { foe } or { to }. foes: whoever is dangerous, near or far. others: ours that rest there.
  // isFree: no rock at this place. isFit: well enough to fight. onto: guard → whom it is after already
  function planGuards(homes, guards, foes, now, { others = [], isFree = () => true, isFit = () => true, onto = () => null } = {}) {
    const plan = new Map(), hasAtp = homes.some(p => p.atp > 0), close = foes.map(c => ({ c, gap: gapTo(homes, c), danger: isThreat(c) })).filter(f => f.gap < WATCHED);
    // Whoever is badly hurt keeps to the middle until it has recovered
    const ready = guards.filter(c => {
      if (isFit(c)) return true;
      const a = guards.indexOf(c) * 2.4, heart = homes.reduce((p, q) => (hypot(c.x - q.x, c.y - q.y) < hypot(c.x - p.x, c.y - p.y) ? q : p));
      plan.set(c, { to: { x: heart.x + cos(a) * 58, y: heart.y + sin(a) * 58 } });
      return false;
    });
    // The worst first. Two go for a strong one, but one always stays back if there are enough of them. Without ATP they only look after themselves
    const free = new Set(ready), spare = ready.length > 2 ? 1 : 0;
    if (hasAtp) for (const { c: foe } of close.filter(f => f.gap < GUARD_RANGE + (ready.some(g => onto(g) === f.c) ? 60 : 0)).sort((a, b) => b.danger - a.danger || a.gap - b.gap)) {
      const cost = (g) => hypot(g.x - foe.x, g.y - foe.y) - (onto(g) === foe ? 120 : 0);
      for (let left = foe.variant === 'boss' ? 9 : foe.health > 90 ? 2 : 1; left > 0 && free.size > spare; left--) {
        const g = [...free].reduce((a, b) => (cost(b) < cost(a) ? b : a));
        free.delete(g);
        plan.set(g, { foe });
      }
    }
    if (!free.size) return plan;
    // The others share the edge out among themselves
    const edge = edgeOf(homes), weights = edge.map(p => p.long * (1 + sum(close, f => 7 * f.danger * Math.exp(-(((hypot(p.x - f.c.x, p.y - f.c.y) - max(0, f.gap)) / 130) ** 2)) * (1 - max(0, f.gap) / WATCHED))));
    const all = weights.reduce((a, b) => a + b, 0), n = free.size, turn = now / 1000 * ROUND / sum(edge, p => p.long), spots = [];
    let at = 0, k = 0;
    for (const share of Array.from({ length: n }, (_, i) => ((i / n + turn) % 1) * all).sort((a, b) => a - b)) {
      while (k < edge.length - 1 && at + weights[k] < share) at += weights[k++];
      spots.push(placeBy(edge, k, others, isFree));
    }
    // Nobody crosses another one's way: they keep the order they have along the edge
    const cx = sum(edge, p => p.x) / edge.length, cy = sum(edge, p => p.y) / edge.length, turned = [...free].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    let best = Infinity, shift = 0;
    for (let s = 0; s < n; s++) { const way = turned.reduce((d, g, i) => d + hypot(g.x - spots[(i + s) % n].x, g.y - spots[(i + s) % n].y) ** 2, 0); if (way < best) { best = way; shift = s; } }
    turned.forEach((g, i) => plan.set(g, { to: spots[(i + shift) % n] }));
    return plan;
  }
  // The free place next to this point of the edge: where one of ours rests, or a rock is, it swims round outside
  function placeBy(edge, k, others, isFree) {
    for (const step of [0, 1, -1, 2, -2, 3, -3]) {
      const p = edge[(k + step + edge.length) % edge.length];
      for (const out of [-EDGE, 24, -EDGE * 2.4]) {
        const at = { x: p.x + p.nx * out, y: p.y + p.ny * out };
        if (isFree(at) && !others.some(o => hypot(o.x - at.x, o.y - at.y) < (o.radius || 30) + 20)) return at;
      }
    }
    return { x: edge[k].x - edge[k].nx * EDGE, y: edge[k].y - edge[k].ny * EDGE };
  }
  // A point beside whoever of ours lies in the way from one place to another, or that other place itself
  function pastOthers(from, to, others, room = 16) {
    const dx = to.x - from.x, dy = to.y - from.y, long = hypot(dx, dy) || 1, ux = dx / long, uy = dy / long;
    let best = null, first = min(long, 130);
    for (const o of others) {
      const ahead = (o.x - from.x) * ux + (o.y - from.y) * uy, aside = (o.y - from.y) * ux - (o.x - from.x) * uy, wide = (o.radius || 30) + room;
      if (ahead < 0 || ahead - wide * 0.6 > first || abs(aside) >= wide) continue;
      first = ahead;
      const side = aside > 0 ? -1 : 1;
      best = { x: o.x - uy * side * (wide + 5), y: o.y + ux * side * (wide + 5) };
    }
    return best || to;
  }

  // ---------- Gatherers ----------
  // They swim out from a base, take in the plankton around it and bring it home: to a Powerhouse that has run out, into
  // a Vacuole, or to any other cell with room. When something dangerous comes close they slip back into the bubble
  const GATHERERS = 4;           // So many a Protector can have at most
  const GATHER_RANGE = 700;      // They go so far out of the wall
  const WORTH = 4;               // Plankton that is worth the way home
  const BRINGS = 45, MOST_BROUGHT = 120; // Plankton an hour that each of them finds while its owner is away, and all of a base: the sea holds no more
  // What a base gets from them an hour, without its owner. rich: how much there is in that water
  const broughtTo = (homes, creatures, rich = 1) => min(MOST_BROUGHT, sum(homes, p => gatherersOf(p, creatures).length) * BRINGS) * rich;
  // How close this one may come before they are off home. 0: it is harmless
  function scareOf(n) {
    if (n.calm || n.variant === 'golden' || !(n.health > 0)) return 0;
    if (n.variant === 'boss') return 650;
    if (['snare', 'burster', 'amoeba', 'amoebaHalf', 'amoebaQuarter'].includes(n.variant)) return n.provoked ? 300 : 170; // These don't come after everybody
    return n.variant || n.provoked ? 330 : n.type === 'cell' ? 190 : 0; // Wild cells hunt tadpoles that come too near
  }
  // Whom one brings its plankton to. pool: those of its base. roomIn: how much somebody can still take
  function takerFor(at, pool, roomIn) {
    const rank = (c) => (c.job === 'power' ? ((c.food || 0) < 4 ? 0 : 2) : c.job === 'storage' ? 1 : 3);
    let best = null, least = Infinity;
    for (const c of pool) {
      if (c.type !== 'cell' || roomIn(c) < 1) continue;
      const cost = rank(c) * 1e5 + hypot(c.x - at.x, c.y - at.y);
      if (cost < least) { least = cost; best = c; }
    }
    return best;
  }
  const gap = (a, b) => hypot(a.x - b.x, a.y - b.y);
  // Inside of the bubble next to it. i: which one of them it is, as each needs a place of its own
  function shelterFor(homes, g, i, isFree = () => true) {
    const p = homes.reduce((a, b) => (gap(g, b) < gap(g, a) ? b : a)), r = max(58, (p.circle || 0) * 0.6), from = Math.atan2(g.y - p.y, g.x - p.x) + i * 0.45;
    const spots = Array.from({ length: 9 }, (_, n) => { const a = from + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 0.6; return { x: p.x + cos(a) * r, y: p.y + sin(a) * r }; });
    return spots.find(isFree) || spots[0];
  }
  // Where one keeps a lookout while there is nothing to fetch: each in its own part of the water around, on a slow round
  function lookoutFor(homes, i, n, now, isFree) {
    const p = homes[i % homes.length], t = now / 1000, a = (i / n + t / 150) * 2 * PI;
    for (const more of [0, -90, 90]) {
      const r = max(p.circle || 0, 90) + 210 + more + 70 * sin(t / 19 + i * 2), at = { x: p.x + cos(a) * r, y: p.y + sin(a) * r };
      if (isFree(at)) return at;
    }
    return null;
  }
  // What each of them does now: gatherer → { why: 'fetch', meal }, { why: 'bring', taker }, or { why, to } with 'hide', 'full' or 'look'.
  // meals: the plankton around, { id, x, y, n }. foes: { x, y, scare }. held, room: how much one carries, and could still take.
  // was: what it did up to now. sees: nothing between it and that place
  function planGatherers(homes, gatherers, { meals, foes, pool, held, room, roomIn, now = 0, isFit = () => true, was = () => null, sees = () => true, isSafe = () => true, isFree = () => true }) {
    const plan = new Map(), hungry = [], shelter = (g) => {
      const old = was(g)?.to, i = gatherers.indexOf(g);
      return old && homes.some(p => gap(p, old) < max(60, (p.circle || 0) * 0.65)) ? old : shelterFor(homes, g, i, isFree);
    };
    for (const g of gatherers) {
      const before = was(g), more = before?.why === 'hide' ? 90 : 0; // It waits until the danger is really gone
      if (!isFit(g) || foes.some(f => gap(f, g) < f.scare + more)) { plan.set(g, { why: 'hide', to: shelter(g) }); continue; }
      const has = held(g), taker = has >= 1 ? takerFor(g, pool, roomIn) : null;
      if (room(g) < 1 || (before?.why === 'bring' && taker)) plan.set(g, taker ? { why: 'bring', taker } : { why: 'full', to: shelter(g) });
      else hungry.push({ g, has, taker });
    }
    if (!hungry.length) return plan;
    // Everything within reach goes to whoever is there first
    const open = meals.filter(m => gapTo(homes, m) < GATHER_RANGE && !foes.some(f => gap(f, m) < f.scare + 30) && isSafe(m)), pairs = [], taken = new Set(), found = new Map();
    for (const { g } of hungry) for (const meal of open) pairs.push({ g, meal, cost: gap(g, meal) + 0.3 * max(0, gapTo(homes, meal)) - (was(g)?.meal?.id === meal.id ? 60 : 0) - min(80, ((meal.n || 1) - 1) * 10) });
    let looks = 60; // It takes time to find out whether there is rock in between
    for (const { g, meal } of pairs.sort((a, b) => a.cost - b.cost)) {
      if (found.has(g) || taken.has(meal.id)) continue;
      if (!looks--) break;
      if (!sees(g, meal)) continue;
      found.set(g, meal);
      taken.add(meal.id);
    }
    for (const { g, has, taker } of hungry) {
      const meal = found.get(g), isLaden = has > 0.6 * (has + room(g));
      if (meal && !(isLaden && taker && gap(g, taker) < gap(g, meal))) plan.set(g, { why: 'fetch', meal });
      else {
        // For one or two it isn't worth the way, unless somebody at home is waiting for it, or nothing more turns up
        const before = was(g), since = before?.why === 'look' ? before.since : now, isWorthIt = has >= WORTH || now - since > 20000 || (taker?.job === 'power' && (taker.food || 0) < 2);
        const at = taker && isWorthIt ? null : lookoutFor(homes, gatherers.indexOf(g), gatherers.length, now, isFree);
        if (taker && isWorthIt) plan.set(g, { why: 'bring', taker });
        else plan.set(g, at && !foes.some(f => gap(f, at) < f.scare + 60) ? { why: 'look', to: at, since } : { why: 'hide', to: shelter(g) });
      }
    }
    return plan;
  }

  const api = {
    SOFTENS, OUTLAW, BY_HAND, HAND_RANGE, NIGHT, DEFENDERS, BEGINNER_HOURS, GUARDS, GATHERERS, GUARD_BURNS, GUARD_RANGE,
    idOf, canFight, reachOf, covers, coverOf, bubbleOf, softness, leftAlone, isOnGuard, isGatherer, isOnDuty, isAtWork, guardsOf, gatherersOf, burnsOf, live, isSettled, poolsOf, poolOf, isBase, hoursOf, homeOf, planGuards, pastOthers, isTooClose,
    broughtTo, scareOf, takerFor, shelterFor, planGatherers
  };
  if (isServer) module.exports = api;
  else root.Base = api;
})(typeof window !== 'undefined' ? window : globalThis);

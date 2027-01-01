// The base: what a Protector does for those around it, what it lives on, who guards it, and who gathers for it.
// Where it stands still a circle opens around it. Whoever is inside gets only a tenth of every
// blow, for as long as it has ATP. It can't protect itself like that, nor another one of its kind.
// The rules and numbers, known to the browser (home.js) and to the server (night.js).
(function (root) {
  const isServer = typeof module !== 'undefined' && module.exports;
  const Structures = isServer ? require('./structures') : root.Structures, GreatVents = isServer ? require('./greatvents') : root.GreatVents;
  const { hypot, max, min, round, abs, cos, sin, PI } = Math;
  const HOUR = 3600;             // Seconds
  const FADES_IN = HOUR / 2;     // Without ATP the circle shrinks: gone after this long
  const GROWS_IN = 5;            // And whole again, once there is some
  const SOFTENS = 0.1;           // Share of a blow that gets through to those inside
  const OUTLAW = 20000;          // Whoever strikes at another player isn't protected for so long, in ms

  const BY_HAND = 10;            // Plankton for one ATP. A Powerhouse needs 2
  // What else burns, and how much ATP one of each gives
  const FUEL = { lime: 1, silica: 1, nucleotide: 1, enzyme: 2, sulfur: 2, pyrite: 2, tendril: 2, barb: 3, lipid: 3, capsid: 4, pearl: 5, ribozyme: 6, flavin: 6, mitochondrion: 20 };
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

  // Whoever holds a great vent has all of its ring under the bubble. p.span: how wide that part is right now
  function spanOf(p) {
    const l = p.span > 0 && GreatVents.near(p.x, p.y, GreatVents.REACH + 60)[0];
    return l ? { x: l.x, y: l.y, r: p.span } : null;
  }
  const spanFor = (p, l) => (l && p.circle > 40 ? round(GreatVents.REACH * min(1, p.circle / Structures.protects(p, 'radius'))) : 0); // l: the vent it holds

  // ---------- Bubbles that grow together ----------
  // Two of one colony that come close reach out for each other. The skin pulls tight between them, as that of soap
  // does: what lies in between is inside as well, and both swell a little. So together they cover more than apart
  const LINKS = 0.6;             // They still reach each other this far apart. Of the smaller one's radius
  const SWELLS = 1.1;            // So much wider they are together
  const NECK = 1.1;              // How round the skin bends in between: the radius of that curve, of the smaller one's
  const areLinked = (a, b) => hypot(a.x - b.x, a.y - b.y) < a.own + b.own + LINKS * min(a.own, b.own); // Two discs. own: how wide each is by itself
  // The skin between two discs is part of a circle that rolls along both: where that lies. bend: its radius
  function neckOf(a, b, bend) {
    const d = hypot(b.x - a.x, b.y - a.y);
    if (d < abs(a.r - b.r) + 1) return null; // One is inside of the other
    const u = (d * d + (a.r + bend) ** 2 - (b.r + bend) ** 2) / (2 * d), h2 = (a.r + bend) ** 2 - u * u;
    return h2 > bend * bend ? { x: a.x, y: a.y, ux: (b.x - a.x) / d, uy: (b.y - a.y) / d, d, u, h: Math.sqrt(h2), bend, a, b } : null;
  }
  // The shape of all bubbles of one colony: { discs: [{ x, y, r, own, p: whose }], necks }. of: how wide one is.
  // tie(p, q): how far two have grown together, from 0 to 1 (home.js lets them do so slowly)
  function shapeOf(protectors, of = (p) => p.circle || 0, tie = () => 1) {
    const open = protectors.filter(p => p.hasProtector && of(p) > 0), discs = open.map(p => ({ x: p.x, y: p.y, r: of(p), own: of(p), p })), necks = [];
    for (const p of open) { const s = spanOf(p); if (s) discs.push({ ...s, own: s.r, p }); }
    if (discs.length < 2) return { discs, necks };
    const ties = discs.map(() => 0);
    discs.forEach((a, i) => discs.forEach((b, k) => { if (a.p !== b.p && areLinked(a, b)) ties[i] = max(ties[i], tie(a.p, b.p)); }));
    discs.forEach((c, i) => { c.r *= 1 + (SWELLS - 1) * ties[i]; });
    discs.forEach((a, i) => discs.slice(i + 1).forEach(b => {
      if (!areLinked(a, b)) return;
      // The sharper it bends, the thinner is what holds them together. Below that there is nothing between them
      const least = min(a.r, b.r), full = NECK * least, d = hypot(b.x - a.x, b.y - a.y), bare = max(1, (d * d / 4 - least * least) / (2 * least)), t = a.p === b.p ? 1 : tie(a.p, b.p);
      const neck = neckOf(a, b, d > a.r + b.r ? bare + (full - bare) * t : full * max(0.02, t));
      if (neck) necks.push(neck);
    }));
    return { discs, necks };
  }
  // How far a place is from the skin: below 0 it is inside
  function gapIn({ discs, necks }, x, y) {
    let best = Infinity;
    for (const c of discs) best = min(best, hypot(x - c.x, y - c.y) - c.r);
    for (const n of necks) {
      const dx = x - n.x, dy = y - n.y, u = dx * n.ux + dy * n.uy - n.u, v = n.h - abs(dy * n.ux - dx * n.uy); // From the middle of the circle that rolls along
      if (v <= 0 || u < -n.u / n.h * v || u > (n.d - n.u) / n.h * v) continue;
      best = min(best, n.bend - hypot(u, v));
    }
    return best;
  }
  // The way out there
  function outOf(shape, x, y) {
    const h = 1.5, nx = gapIn(shape, x + h, y) - gapIn(shape, x - h, y), ny = gapIn(shape, x, y + h) - gapIn(shape, x, y - h), long = hypot(nx, ny);
    return long > 1e-6 ? { x: nx / long, y: ny / long } : { x: 1, y: 0 };
  }
  // The shape falls into bubbles that have nothing to do with each other
  function partsOf(shape) {
    const left = new Set(shape.discs), parts = [];
    while (left.size) {
      const [first] = left, discs = [first];
      left.delete(first);
      for (const a of discs) for (const b of left) if (shape.necks.some(n => (n.a === a && n.b === b) || (n.a === b && n.b === a)) || hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 1) { discs.push(b); left.delete(b); }
      parts.push({ discs, necks: shape.necks.filter(n => discs.includes(n.a)) });
    }
    return parts;
  }
  // Points all along the skin of one of those parts, in order: { x, y, nx, ny: the way out }
  function skinOf(part, step = 9) {
    const top = part.discs.reduce((a, b) => (b.y - b.r < a.y - a.r ? b : a)), points = [];
    let x = top.x, y = top.y - top.r;
    for (let i = 0; i < 1200; i++) {
      const n = outOf(part, x, y);
      points.push({ x, y, nx: n.x, ny: n.y });
      x -= n.y * step;
      y += n.x * step;
      for (let k = 0; k < 2; k++) { const out = outOf(part, x, y), gap = gapIn(part, x, y); x -= out.x * gap; y -= out.y * gap; }
      if (i > 6 && hypot(x - points[0].x, y - points[0].y) < step * 0.8) break;
    }
    return points;
  }

  // Whose bubble it is in, if any: the closest Protector of those. A Protector with a bubble of its own is in no other
  function coverOf(c, creatures) {
    if (c.hasProtector && !Structures.isFrail(c)) return null;
    const open = creatures.filter(p => p.hasProtector && p.circle > 0);
    if (!open.length) return null;
    if (open.length === 1 && !open[0].span) return hypot(c.x - open[0].x, c.y - open[0].y) <= open[0].circle ? open[0] : null;
    const shape = shapeOf(open);
    return gapIn(shape, c.x, c.y) <= 0 ? shape.discs.reduce((a, b) => (hypot(c.x - b.x, c.y - b.y) - b.r < hypot(c.x - a.x, c.y - a.y) - a.r ? b : a)).p : null;
  }
  // Which bubble it is in, also right after its owner has left: { x, y, r }, or null
  function bubbleOf(c, creatures) {
    if (c.hasProtector) return null;
    const all = creatures.filter(o => o !== c && o.hasProtector), { x, y, r } = [...all.map(p => ({ x: p.x, y: p.y, r: reachOf(p) })), ...all.map(spanOf)].find(b => b && hypot(c.x - b.x, c.y - b.y) <= b.r) || {};
    return r ? { x, y, r } : null;
  }
  // How much of a blow gets through to one of them
  const softness = (c, creatures) => Structures.mailOf(c) * (c.hasProtector && !Structures.isFrail(c) ? Structures.ARMOUR : coverOf(c, creatures) ? SOFTENS : 1);

  // Those of a player's creatures that wild ones leave alone: whoever is in a circle, and the Protector it is of.
  // Their ids, or null if there is no circle. Whoever has just attacked another player isn't among them
  function leftAlone(creatures) {
    const open = creatures.filter(p => p.circle > 0 && p.hasProtector), carriers = creatures.filter(isCarrier); // Nor do they go for a convoy
    return open.length || carriers.length ? new Set(creatures.filter(c => open.includes(c) || carriers.includes(c) || (!c.bare && coverOf(c, open))).map(c => c.id)) : null;
  }

  // ---------- What it lives on ----------
  const isOnGuard = (c) => c.type === 'tadpole' && !!c.guards, isGatherer = (c) => c.type === 'tadpole' && !!c.gathers;
  const isCarrier = (c) => c.type === 'tadpole' && !!c.route; // Between two bases: route holds the ids of who stands for them
  const isOnDuty = (c) => isOnGuard(c) || isGatherer(c) || isCarrier(c); // These know themselves what to do
  const isAtWork = (c, creatures) => isCarrier(c) || isOnDuty(c) && creatures.some(p => p.hasProtector && [c.guards, c.gathers].includes(idOf(p))); // They come home when there is danger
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
  // All in reach of a Protector that has settled somewhere belong to its base, whether it has ATP just now or not. Several
  // whose bubbles grow together are one base. Its ATP is there for everybody in it, without any tube
  const isSettled = (p) => !!p.hasProtector && !(p.health <= 0) && (p.open ?? 1) > 0;
  const reaches = (p) => Structures.protects(p, 'radius');
  // Every creature is in exactly one pool. Out of all bubbles only nanotubes connect it to others
  function poolsOf(creatures) {
    const homes = creatures.filter(isSettled), names = new Map(homes.map((p, i) => [p, i])), shape = shapeOf(homes, reaches);
    for (const a of shape.discs) for (const b of shape.discs) {
      if (names.get(a.p) === names.get(b.p) || !areLinked(a, b)) continue;
      const old = names.get(b.p);
      for (const [o, name] of names) if (name === old) names.set(o, names.get(a.p));
    }
    return Structures.groupsBy(creatures, (c) => {
      const p = names.has(c) ? c : homes.length && gapIn(shape, c.x, c.y) <= 0 ? shape.discs.reduce((a, b) => (hypot(c.x - b.x, c.y - b.y) - b.r < hypot(c.x - a.x, c.y - a.y) - a.r ? b : a)).p : null;
      return [...(p ? [`base ${names.get(p)}`] : []), ...(c.lines || [])];
    });
  }
  const poolOf = (c, creatures) => poolsOf(creatures).find(pool => pool.includes(c)) || [c];
  const isBase = (pool) => pool.some(isSettled);
  // How many hours a base goes on with the ATP it has, and with what is made meanwhile. farms: what somebody who brings in
  // plankton makes of it an hour, pace: how fast a Powerhouse works where it is, rich: how much plankton there is in that water
  const isStore = (c) => c.job === 'storage' && c.food >= 1;
  const hoursOf = (...all) => accountOf(...all).hours;
  function accountOf(p, creatures, farms = () => 0, pace = () => 1, rich = () => 1) { // makes, burns: ATP an hour
    const pool = poolOf(p, creatures), has = Structures.atpOf(pool), burns = sum(pool, c => (c.hasProtector ? burnsOf(c, guardsOf(c, creatures).length) : c.jobBusy && Structures.isWorkshop(c) ? Structures.anHour(c, 'atp') : 0));
    const powers = pool.filter(c => c.job === 'power'), can = (c) => HOUR * 1000 / Structures.grown(c, 'time') * pace(c); // ATP an hour
    const tubes = Structures.tubesOf(creatures), flow = Structures.currentsOf(tubes, c => (Structures.isFarmer(c) ? farms(c) : 0), c => Structures.anHour(c, 'plankton', c.job === 'power' ? pace(c) : 1));
    let works = 0, makes = 0, stored = 0;
    const stores = new Set();
    for (const c of powers) { // Each lives on what comes through its tubes
      works += can(c);
      makes += min(can(c), sum(tubes.filter(t => t.to === c), t => flow.get(t)) / 2);
      const upstream = new Set([c]);
      for (const at of upstream) for (const t of tubes) if (t.to === at) upstream.add(t.from);
      for (const at of upstream) if (isStore(at)) stores.add(at);
    }
    for (const c of stores) stored += c.food / 2;
    makes = min(works, makes + broughtTo(pool.filter(isSettled), creatures, rich(p)) / 2);
    const long = makes >= burns ? Infinity : (has + stored) / (burns - makes);
    return { has, makes, burns, hours: works < burns ? min(long, has / (burns - works)) : long };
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
  const isHuge = ({ variant }) => variant === 'boss' || variant === 'behemoth';
  const isThreat = (foe) => (isHuge(foe) ? 4 : foe.variant === 'raider' || foe.variant === 'hunter' || !foe.type ? 2.4 : foe.type === 'cell' ? 1.8 : 1);
  const wideOf = (p) => max(p.circle || 0, 90);
  const gapTo = (homes, foe) => gapIn(shapeOf(homes, wideOf), foe.x, foe.y);
  const isTooClose = (homes, foe, more = 0) => gapTo(homes, foe) < GUARD_RANGE + more;
  // Points all along the wall of a base, in order: { x, y, nx, ny: outwards, long }
  const edgeOf = (homes) => partsOf(shapeOf(homes, wideOf)).flatMap(part => skinOf(part, 24)).map(p => ({ ...p, long: 24 }));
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
      for (let left = isHuge(foe) ? 9 : foe.health > 90 ? 2 : 1; left > 0 && free.size > spare; left--) {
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
    if (isHuge(n)) return 650;
    if (['snare', 'burster', 'amoeba', 'amoebaHalf', 'amoebaQuarter'].includes(n.variant)) return n.provoked ? 300 : 170; // These don't come after everybody
    return n.variant || n.provoked ? 330 : n.type === 'cell' ? 190 : 0; // Wild cells hunt tadpoles that come too near
  }
  // Is it all but certain that it wins against them? mine: { health, damage }. Each strikes a little more than once a second
  const BITES = { swarm: 2.3, raider: 10, phage: 7, hunter: 13, amoeba: 29, amoebaHalf: 26, amoebaQuarter: 18, harpooner: 14, outrider: 12 };
  function isSureOf(mine, foes) {
    let taken = 0, time = 0;
    for (const n of foes) {
      if (n.variant && !BITES[n.variant]) return false; // Grabbers, bursters, the Leviathan...
      time += Math.ceil(n.health / (mine.damage * 0.75)) * 0.95;
      taken += time * (BITES[n.variant] || (n.type === 'cell' ? 22 : 8));
    }
    return taken < mine.health * 0.4;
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
  function planGatherers(homes, gatherers, { meals, foes, pool, held, room, roomIn, now = 0, isFit = () => true, was = () => null, sees = () => true, isSafe = () => true, isFree = () => true, might = null }) {
    const plan = new Map(), hungry = [], shelter = (g) => {
      const old = was(g)?.to, i = gatherers.indexOf(g);
      return old && homes.some(p => gap(p, old) < max(60, (p.circle || 0) * 0.65)) ? old : shelterFor(homes, g, i, isFree);
    };
    for (const g of gatherers) {
      const before = was(g), more = before?.why === 'hide' ? 90 : 0; // It waits until the danger is really gone
      const close = foes.filter(f => gap(f, g) < f.scare + more);
      if (might && isFit(g) && close.length && close.every(f => f.npc) && isSureOf(might(g), close.map(f => f.npc))) { // Why run from that?
        plan.set(g, { why: 'fight', foe: close.reduce((a, b) => (gap(b, g) < gap(a, g) ? b : a)).npc });
        continue;
      }
      if (!isFit(g) || close.length) { plan.set(g, { why: 'hide', to: shelter(g) }); continue; }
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
    SOFTENS, OUTLAW, BY_HAND, FUEL, HAND_RANGE, NIGHT, DEFENDERS, BEGINNER_HOURS, GUARDS, GATHERERS, GUARD_BURNS, GUARD_RANGE,
    idOf, canFight, reachOf, spanOf, spanFor, shapeOf, gapIn, outOf, partsOf, skinOf, coverOf, bubbleOf, softness, leftAlone, isOnGuard, isGatherer, isCarrier, isOnDuty, isAtWork, guardsOf, gatherersOf, burnsOf, live, isSettled, poolsOf, poolOf, isBase, hoursOf, accountOf, homeOf, planGuards, pastOthers, isTooClose,
    broughtTo, scareOf, isSureOf, takerFor, shelterFor, planGatherers
  };
  if (isServer) module.exports = api;
  else root.Base = api;
})(typeof window !== 'undefined' ? window : globalThis);

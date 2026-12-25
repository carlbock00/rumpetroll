// The base: what a Protector does for those around it, what it lives on, and who guards it.
// Where it stands still a circle opens around it. Whoever is inside gets only a tenth of every
// blow, for as long as it has ATP. It can't protect itself like that, nor another one of its kind.
// The rules and numbers, known to the browser (home.js) and to the server (night.js).
(function (root) {
  const isServer = typeof module !== 'undefined' && module.exports;
  const Structures = isServer ? require('./structures') : root.Structures;
  const { hypot, max, min, round, cos, sin, PI } = Math;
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
  const isOnGuard = (c) => c.type === 'tadpole' && !!c.guards;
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
  // hour, pace: how fast a Powerhouse works where it is
  function hoursOf(p, creatures, farms = () => 0, pace = () => 1) {
    const pool = poolOf(p, creatures), has = Structures.atpOf(pool), burns = sum(pool, c => (c.hasProtector ? burnsOf(c, guardsOf(c, creatures).length) : 0));
    let works = 0, makes = 0, stored = 0;
    for (const net of Structures.networks(creatures)) { // Each Powerhouse lives on what comes through its tubes
      const can = sum(net.filter(c => c.job === 'power' && pool.includes(c)), c => HOUR * 1000 / Structures.grown(c, 'time') * pace(c));
      if (!can) continue;
      works += can;
      makes += min(can, sum(net, c => (isBacterium(c) && c.isFarming ? farms(c) : 0)) / 2);
      stored += sum(net, c => (c.job === 'storage' ? c.food || 0 : 0)) / 2;
    }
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
  // They swim round it, evenly spread. i: which of the n. Where that is in a rock, further in
  function patrolAt(p, i, n, now, isFree = () => true) {
    const far = max(90, (p.circle || 0) * 0.72), a = 2 * PI * i / n + now / 1000 * 26 / far;
    for (const k of [1, 0.75, 0.5]) {
      const at = { x: p.x + cos(a) * far * k, y: p.y + sin(a) * far * k };
      if (k === 0.5 || isFree(at)) return at;
    }
  }
  const isTooClose = (p, foe) => hypot(foe.x - p.x, foe.y - p.y) < (p.circle || 0) + GUARD_RANGE;

  const api = {
    SOFTENS, OUTLAW, BY_HAND, HAND_RANGE, NIGHT, DEFENDERS, BEGINNER_HOURS, GUARDS, GUARD_BURNS, GUARD_RANGE,
    idOf, canFight, reachOf, covers, coverOf, bubbleOf, softness, leftAlone, isOnGuard, guardsOf, burnsOf, live, isSettled, poolsOf, poolOf, isBase, hoursOf, homeOf, patrolAt, isTooClose
  };
  if (isServer) module.exports = api;
  else root.Base = api;
})(typeof window !== 'undefined' ? window : globalThis);

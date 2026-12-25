// Creatures whose player is away don't lie there like stones: each swims about a little, close
// to where it was left. Where it is drawn to follows from the time alone, so joined cells agree
// about it without a word, and nothing has to be remembered or saved.
// The server does this with sleepers somebody is near, the browser with our own once nobody has
// touched anything for a while.
(function (root) {
  const { sin, cos, min, max, sqrt, hypot } = Math;
  const ROOM = { tadpole: 44, bacteria: 26, cell: 30 }; // How far it gets from its spot, in pixels
  const PACE = { tadpole: 0.5, bacteria: 0.36, cell: 0.3 }; // How fast it goes round there
  const AT_WORK = 6;            // Room for a bacterium that farms
  const FAR = 90;               // Whoever was shoved further away than this has to find the way back

  // A number that belongs to an id. Two that are nearly the same get quite different ones, or they would swim alike
  function seedOf(id) {
    let n = 2166136261;
    for (const c of String(id)) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
    n = Math.imul(n ^ (n >>> 15), 2246822507);
    return ((n ^ (n >>> 13)) >>> 0) / 2 ** 32 * 1000;
  }

  // Where it stays: { x, y, room, pace, seed }. mates: all it is joined to, itself among them; they
  // move as one, the more the less. speedOf: the share of a plain one's speed its job leaves it.
  // bubble: { x, y, r } if it is in one: it doesn't swim out of there
  function settle(c, mates, speedOf, isStill = () => false, bubble = null) {
    const left = bubble ? max(0, bubble.r - max(...mates.map(o => hypot(o.x - bubble.x, o.y - bubble.y) + min(o.radius || 9, 30)))) : Infinity;
    const roomOf = (o) => (isStill(o) || speedOf(o) < 0.2 ? 0 : o.isFarming ? AT_WORK : ROOM[o.type] * sqrt(speedOf(o)));
    return {
      x: c.x, y: c.y, room: min(left, min(...mates.map(roomOf)) / sqrt(sqrt(mates.length))), pace: min(...mates.map(o => PACE[o.type])),
      seed: seedOf(mates.length > 1 ? c.body.id : c.id)
    };
  }

  // Where it is drawn to by now: round and about in loops that never repeat. It swims in strokes
  // and rests in between, because time goes by in waves for it. now: in ms
  function goalOf({ x, y, room, pace, seed }, now) {
    if (!room) return { x, y };
    const t = now / 1000 * pace + seed, a = t + 0.55 * sin(t * 1.7 + seed) + 0.2 * sin(t * 1.03 + 2 * seed);
    return {
      x: x + room * (0.62 * sin(a) + 0.38 * sin(a * 1.618 + seed)),
      y: y + room * (0.62 * cos(a * 0.87 + 3 * seed) + 0.38 * sin(a * 2.13 + 5 * seed))
    };
  }

  // One step after it: the speed it has then. Soft, so that it swings round instead of turning on
  // the spot. most: the fastest it may get. step: how long it takes, 1 being the server's
  function drift(c, goal, most, step = 1) {
    let vx = (goal.x - c.x) * 0.05 * step, vy = (goal.y - c.y) * 0.05 * step;
    const over = hypot(vx, vy) / most;
    if (over > 1) { vx /= over; vy /= over; }
    return { vx: c.vx + (vx - c.vx) * 0.09 * step, vy: c.vy + (vy - c.vy) * 0.09 * step };
  }
  const isFar = (c, home) => hypot(c.x - home.x, c.y - home.y) > max(FAR, home.room * 2);

  const api = { ROOM, settle, goalOf, drift, isFar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Idling = api;
})(typeof window !== 'undefined' ? window : globalThis);

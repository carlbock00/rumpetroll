// Where others are at this very moment. News of them is always a little old, and now and then
// a lot. But whoever tells it says when it was so, how fast the creature swam and how its way
// bent. Creatures glide, so it can be told almost to the pixel where one is by now, however
// long the line is.
// Whoever tells works out the same, and speaks up as soon as the others would be wrong.
// The browser does this for all it sees, the server for what players tell it.
(function (root) {
  const { hypot, exp, abs, min, max } = Math;
  const STEP = 1000 / 30;          // The sea on the server moves on this often, in ms
  const PICTURE = 1000 / 60;       // And one step in a browser
  const BEND = 400;                // So long a way is taken to bend on as it did, in ms
  const SURE = 1000, FADE = 500;   // So long it goes on as it did without news. Then it comes to rest
  const REFRESH = 450;             // Even if all is as expected, what moves is told again after so long
  const FAR = 260;                 // This far off is no surprise but another place: no sliding there
  const SLIDE = 0.75;              // What is left of a surprise after every step in the browser,
  const GENTLY = 0.92;             // and with animals that harm nobody. Nobody has to know so exactly where those are

  // ---------- Lines ----------
  // Where it was at a time, how fast it swam, in pixels a ms, and how much faster every ms.
  // step: all that is told per step of so many ms
  const lineOf = (x, y, vx, vy, ax, ay, at, step) => ({ x, y, vx: vx / step, vy: vy / step, ax: ax / step / step, ay: ay / step / step, at });
  function onLine(line, now) {
    const past = now - line.at, ms = past < SURE ? max(-200, past) : SURE + FADE * (1 - exp((SURE - past) / FADE));
    const bent = min(ms, BEND), far = bent * (ms - bent / 2);
    return { x: line.x + line.vx * ms + line.ax * far, y: line.y + line.vy * ms + line.ay * far };
  }
  // The speed it has by then, per step
  function speedOn(line, now, step) {
    if (now - line.at > SURE) return { vx: 0, vy: 0 };
    const bent = max(0, min(now - line.at, BEND));
    return { vx: (line.vx + line.ax * bent) * step, vy: (line.vy + line.ay * bent) * step };
  }
  // No creature gains speed faster than that by swimming, per step. The rest are pushes, which are over at once
  const swims = (ax, ay, most) => { const k = most / max(most, hypot(ax, ay)); return [ax * k, ay * k]; };
  // Would those who go by this line be wrong by more than `most` pixels, or soon be left alone with it?
  function isOff(line, x, y, now, most) {
    const p = onLine(line, now);
    return hypot(p.x - x, p.y - y) > most || (now - line.at > REFRESH && (line.vx !== 0 || line.vy !== 0 || line.ax !== 0 || line.ay !== 0));
  }

  // ---------- What we see of others ----------
  // News of one. It doesn't leap to where that puts it, but slides over. x and y are where it
  // is, easedX and easedY where it is drawn
  function tell(c, line, now) {
    const is = onLine(line, now);
    const slideX = c.easedX === undefined ? 0 : c.easedX - is.x, slideY = c.easedY === undefined ? 0 : c.easedY - is.y;
    const isFar = hypot(slideX, slideY) > FAR;
    Object.assign(c, { line, x: is.x, y: is.y, slideX: isFar ? 0 : slideX, slideY: isFar ? 0 : slideY });
    c.easedX = c.x + c.slideX;
    c.easedY = c.y + c.slideY;
  }
  // Every step. step: what its speed is given per
  function follow(c, now, step) {
    if (!c.line) return;
    const { x, y } = onLine(c.line, now), { vx, vy } = speedOn(c.line, now, step);
    c.x = x;
    c.y = y;
    c.vx = vx;
    c.vy = vy;
    const left = c.calm ? GENTLY : SLIDE;
    c.slideX = abs(c.slideX) < 0.05 ? 0 : c.slideX * left;
    c.slideY = abs(c.slideY) < 0.05 ? 0 : c.slideY * left;
    c.easedX = x + c.slideX;
    c.easedY = y + c.slideY;
  }

  // ---------- What time it is on the server ----------
  // We ask it now and then. The quickest answer of late is the best one: half of its way was
  // there, half was back
  const KEPT = 12;
  function createClock(here = () => performance.now()) {
    let answers = [], best = null, ahead = null, newest = -Infinity, lookedAt = 0;
    return {
      // The answer to a question asked at `asked`, by our time
      answer(asked, there) {
        const got = here(), trip = got - asked, one = { trip, ahead: there + trip / 2 - got };
        // Two answers can't differ by more than their ways took, unless one of the clocks stood still (a laptop shut)
        answers = [...answers.filter(o => abs(o.ahead - one.ahead) <= (o.trip + trip) / 2 + 25), one].slice(-KEPT);
        best = answers.reduce((a, b) => (b.trip <= a.trip ? b : a));
        if (answers.length === 1) newest = -Infinity;
        if (ahead === null || abs(best.ahead - ahead) > 400 || answers.length === 1) ahead = best.ahead;
        return trip;
      },
      // Something came that was true at `there`. It can't be from the future
      heard(there) {
        newest = max(newest, there);
        if (!best) ahead = max(ahead ?? -Infinity, there - here());
      },
      now() {
        const at = here();
        if (best) ahead += (best.ahead - ahead) * (1 - exp((lookedAt - at) / 400)); // Never with a jerk
        lookedAt = at;
        return max(at + (ahead ?? 0), newest);
      },
      forget() { answers = []; best = null; ahead = null; newest = -Infinity; },
      get trip() { return best ? best.trip : null; },       // There and back, in ms
      get trips() { return answers.map(a => a.trip); }
    };
  }

  const api = { STEP, PICTURE, SURE, BEND, lineOf, onLine, speedOn, swims, isOff, tell, follow, createClock };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Motion = api;
})(typeof window !== 'undefined' ? window : globalThis);

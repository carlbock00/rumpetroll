// Whoever a Protector looks after has nothing on itself: the film of the large bubble lies over all that is
// inside, and they look a little faded behind it (home.js). Here is what one sees of them coming and going:
// the film quivers where somebody passes through, and shimmers where a blow is softened. When one of
// them attacks another player, the film bursts open around it, and it stands out in front, in full
// colours, until the protection is back. Who is protected is decided in home.js, and for sleepers on
// the server (night.js). Loaded before game.js, sharing its scope.
const Bubbles = (() => {
  const { hypot, atan2, sin, cos, min, max, exp, abs, sqrt, PI, random } = Math, TAU = 2 * PI;
  const SURE = 110;              // It has to be in the bubble, or out of it, for so long. In ms
  const SHIMMERS = 640, FLASH = 230;
  const DROPS = ['#7ff5e4', '#ffffff', '#b9c8ff', '#f3a8ff', '#fff0a8'];
  const known = new Map();       // creature's id → whether it is in a bubble, protected, and how it is shaped, see look()
  let torn = new Map();          // Where the film bursts open in this very frame, body by body: [{ cut, isMine }]
  let flashes = [];              // And where it just did: { list: [cuts], at }
  let shimmers = [];             // Where a blow has struck it: { x, y, R, at }
  let bits = [];                 // Drops and shreds of it: { x, y, vx, vy, at, life, size, color, turn, bow, R }
  const clamp = (v, lo = 0, hi = 1) => max(lo, min(hi, v));

  // ---------- How somebody is shaped ----------
  // Whoever paints a creature says how it is shaped in this picture, in the coordinates it is painted in.
  // points: x, y, x, y, … around it. seams, knots: of a joined cell, which sides and corners are closed
  function fit(c, points, R, { grow = 1.06, seams = null, knots = null, turn = 0 } = {}) {
    const s = known.get(c.id);
    if (!s || s.is === 'out' || c.isPicture) return;
    const m = ctx.getTransform();
    s.fit = { ...(seams ? joinedCut(R, turn, seams, knots) : looseCut(points, grow)), R, m, isFresh: true };
  }
  // The same for whoever isn't a cell itself, but part of a joined creature
  function fitJoined(c, x, y) {
    const { sway, swell } = breathOf(c);
    ctx.save();
    ctx.translate(x, y);
    fit(c, [], BODY_CELL * swell, { seams: c.seams, knots: c.knots, turn: (c.angle || 0) + sway });
    ctx.restore();
  }
  const closed = (points) => { // Soft corners
    const path = new Path2D(), n = points.length, half = (i) => { const p = points[i % n], q = points[(i + 1) % n]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; };
    path.moveTo(...half(n - 1));
    points.forEach((p, i) => path.quadraticCurveTo(...p, ...half(i)));
    path.closePath();
    return path;
  };
  function looseCut(flat, grow) {
    const points = [];
    for (let i = 0; i < flat.length; i += 2) points.push([flat[i] * grow, flat[i + 1] * grow]);
    const path = closed(points);
    return { points, path, edge: path };
  }
  // A joined cell: up to its neighbours, and where it faces the water as far as the skin they share
  const BEYOND = 0.24;
  function joinedCut(R, turn, seams, knots) {
    const far = (s) => (seams[s] ? FLAT : FLAT + BEYOND) * R, slant = (CORNER + BEYOND) * Math.SQRT2 * R;
    const at = (s, along, out) => { const a = turn + s * PI / 2; return [cos(a) * out - sin(a) * along, sin(a) * out + cos(a) * along]; };
    const path = new Path2D(), edge = new Path2D(), points = [];
    let isFirst = true;
    const go = (p) => { path[isFirst ? 'moveTo' : 'lineTo'](...p); isFirst = false; };
    const seen = (p, q) => { edge.moveTo(...p); edge.lineTo(...q); for (const u of [0, 0.34, 0.67]) points.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]); };
    for (let s = 0; s < 4; s++) {
      const next = (s + 1) % 4, from = at(s, -(slant - far(s)), far(s)), to = at(s, slant - far(s), far(s)), corner = at(next, -(slant - far(next)), far(next));
      go(from); go(to);
      if (!seams[s]) seen(from, to);
      if (knots?.[s]) go(at(s, FLAT * R, FLAT * R)); // Four cells meet here: no hole is left between them
      else seen(to, corner);
    }
    path.closePath();
    return { points, path, edge };
  }

  // ---------- Who is in one ----------
  const isInView = ({ x, y, R }) => abs(x - camera.x) < view.width / 2 + R + 40 && abs(y - camera.y) < view.height / 2 + R + 40;
  // Once a frame for each. p: the Protector whose bubble it is in, isBare: it isn't protected all the same
  function look(c, isMine, p, isBare, now) {
    const wants = !p ? 'out' : isBare ? 'bare' : 'in';
    let s = known.get(c.id);
    if (!s) {
      if (wants === 'out') return;
      known.set(c.id, s = { is: 'out', at: -1e9, wants, since: now, isNew: true });
    }
    Object.assign(s, { c, isMine, seen: now, x: c.easedX ?? c.renderX ?? c.x, y: c.easedY ?? c.renderY ?? c.y, R: (c.radius || 30) * cellSizeOf(c) + 6 });
    if (s.wants !== wants) Object.assign(s, { wants, since: now });
    if (s.is !== wants && (wants === 'bare' || s.isNew || now - s.since > SURE)) change(s, wants, p || s.p, now);
    s.isNew = false;
    s.p = p || s.p;
    if (s.is === 'out' && now - s.at > 2000) known.delete(c.id);
  }
  function change(s, to, p, now) {
    const was = s.is;
    Object.assign(s, { is: to, at: now });
    if (s.isNew || !isInView(s)) return;
    if (to === 'bare') {
      const key = s.c.body?.id || s.c.id; // Joined cells come through it together, as one
      if (was === 'in' && s.cut) torn.set(key, [...(torn.get(key) || []), s]);
      return;
    }
    if (!(myTadpoles.includes(p) || npcs[p.id] || strangers[p.id])) return; // Its bubble is gone, see pop()
    Home.wave(p, s.c, 0.7);
    Sound.play(to === 'in' ? 'bubble' : 'slip', { x: s.x, power: s.isMine ? 1 : 0.4 });
  }
  // Where the edge of a film is in the sea
  const outlineOf = ({ points, l }) => points.map(([x, y]) => [l.a * x + l.c * y + l.e, l.b * x + l.d * y + l.f]);
  function burst(edge, x, y, now, { more = 1, fast = 1, large = 1 } = {}) {
    const n = Math.ceil(edge.length * 0.42 * more);
    for (let i = 0; i < n; i++) { // Drops
      const [px, py] = edge[Math.floor(i / n * edge.length)], a = atan2(py - y, px - x) + (random() - 0.5) * 0.9, v = (55 + random() * 130) * fast;
      bits.push({ x: px, y: py, vx: cos(a) * v, vy: sin(a) * v, at: now, life: 380 + random() * 420, size: (1.1 + random() * 1.9) * large, color: DROPS[i % DROPS.length] });
    }
    for (let i = 0; i < edge.length; i += Math.ceil(7 / more)) { // And shreds of the film
      const [px, py] = edge[i], a = atan2(py - y, px - x), R = hypot(px - x, py - y), v = (45 + random() * 60) * fast;
      bits.push({ x, y, vx: cos(a) * v, vy: sin(a) * v, at: now, life: 300 + random() * 190, R, turn: a, spin: (random() - 0.5) * 2.2, bow: (0.14 + random() * 0.16) * min(1, 44 / R), color: DROPS[(i >> 1) % DROPS.length] });
    }
    if (bits.length > 500) bits = bits.slice(-500);
  }
  // A large one: the Protector it hung on is gone
  function pop({ x, y, r }, now) {
    const edge = Array.from({ length: 120 }, (_, i) => [x + cos(i / 120 * TAU) * r, y + sin(i / 120 * TAU) * r]);
    burst(edge, x, y, now, { more: 1.7, fast: 1.5, large: 1.5 });
    Sound.play('pop', { x, power: 1.4 });
  }
  // A blow has landed on somebody inside
  function hit(c) {
    const s = known.get(c.id);
    if (s?.is === 'in') shimmers = [...shimmers.slice(-11), { x: s.x, y: s.y, R: s.R, at: performance.now() }];
  }

  // ---------- What it looks like ----------
  // Once a frame, over the creatures
  function draw() {
    const now = performance.now(), clockNow = Date.now(), homes = new Map(), keyOf = (c) => (npcs[c.id] ? `s ${c.ownerName}` : `p ${c.playerId}`);
    for (const tad of myTadpoles) look(tad, true, Base.coverOf(tad, myTadpoles), clockNow < (tad.outlawUntil || 0), now);
    const others = [...Object.values(npcs).filter(n => n.isIdlePlayer), ...Object.values(strangers)];
    for (const p of others) if (p.circle > 0) homes.set(keyOf(p), [...(homes.get(keyOf(p)) || []), p]);
    for (const c of others) if (homes.size || known.has(c.id)) look(c, false, homes.has(keyOf(c)) ? Base.coverOf(c, homes.get(keyOf(c))) : null, !!c.bare, now);

    // From the screen back into the sea: where each was painted
    const w = ctx.getTransform(), k = w.a;
    for (const [id, s] of known) {
      if (s.seen !== now) { known.delete(id); continue; }
      if (!s.fit?.isFresh) { s.cut = null; continue; }
      const { m, ...rest } = s.fit;
      s.fit.isFresh = false;
      s.cut = { ...rest, l: { a: m.a / k, b: m.b / k, c: m.c / k, d: m.d / k, e: (m.e - w.e) / k, f: (m.f - w.f) / k } };
    }
    for (const list of torn.values()) {
      const cuts = list.map(s => s.cut).filter(Boolean);
      if (!cuts.length) continue;
      flashes.push({ list: cuts, at: now });
      for (const cut of cuts) burst(outlineOf(cut), cut.l.e, cut.l.f, now);
      Sound.play('pop', { x: cuts[0].l.e, power: list[0].isMine ? 1 : 0.5 });
    }
    torn = new Map();
    Home.drawFront([...known.values()].filter(s => s.is === 'bare' && s.cut).map(s => s.cut));
    drawShimmers(now);
    flashes = flashes.filter(f => now - f.at < FLASH);
    for (const { list, at } of flashes) for (const { edge, l } of list) {
      const u = (now - at) / FLASH, grown = 1 + 0.2 * u;
      ctx.save();
      ctx.transform(l.a * grown, l.b * grown, l.c * grown, l.d * grown, l.e, l.f);
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.globalAlpha = 0.95 * (1 - u) ** 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5.5 * (1 - u) + 0.8;
      ctx.stroke(edge);
      ctx.restore();
    }
    drawBits(now);
  }
  // Rings that run over the film from where somebody behind it was struck
  function drawShimmers(now) {
    shimmers = shimmers.filter(s => now - s.at < SHIMMERS);
    if (!shimmers.length) return;
    ctx.save();
    for (const { x, y, R, at } of shimmers) for (const lag of [0, 0.16]) {
      const u = (now - at) / SHIMMERS - lag;
      if (u <= 0) continue;
      ctx.globalAlpha = (lag ? 0.5 : 0.95) * (1 - u / (1 - lag)) ** 1.3;
      ctx.strokeStyle = lag ? '#ffffff' : Soap.around(x, y, at + u * 2, Soap.ROUND, R * 2);
      ctx.lineWidth = (lag ? 1.2 : 3.2) * (1 - u) + 0.6;
      ctx.beginPath(); ctx.arc(x, y, R * 0.7 + (R + 34) * sqrt(u), 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }
  function drawBits(now) {
    bits = bits.filter(b => now - b.at < b.life);
    if (!bits.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (const { x, y, vx, vy, at, life, size, color, R, turn, spin, bow } of bits) {
      const u = (now - at) / life, far = (1 - exp(-3 * (now - at) / 1000)) / 3, px = x + vx * far, py = y + vy * far; // Water slows them down
      ctx.globalAlpha = (1 - u) ** 1.2 * 0.95;
      if (R) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8 * (1 - u) + 0.4;
        ctx.beginPath(); ctx.arc(px, py, R, turn + spin * u - bow, turn + spin * u + bow); ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(px, py, size * (1 - 0.5 * u), 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }

  return { draw, fit, fitJoined, hit, pop };
})();

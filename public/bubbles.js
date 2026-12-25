// Whoever a Protector looks after wears a film of soap: it fits the creature like a second skin, and one
// goes around all the cells of a joined creature. It spreads over whoever comes into the large
// bubble (home.js), slips off on the way out, and shivers under a blow. When its creature attacks
// another player it bursts, and then gathers again drop by drop until the protection is back. Who is
// protected is decided in home.js, and for sleepers on the server (night.js). Loaded before game.js,
// sharing its scope.
const Bubbles = (() => {
  const { hypot, atan2, sin, cos, min, max, exp, abs, sqrt, PI, random } = Math, TAU = 2 * PI;
  const SURE = 110;              // It has to be in the circle, or out of it, for so long. In ms
  const SPREADS = 620, SLIPS = 560, SHIVERS = 760, FLASH = 230;
  const OURS = '122, 240, 222', THEIRS = '190, 176, 255';
  const DROPS = ['#7ff5e4', '#ffffff', '#b9c8ff', '#f3a8ff', '#fff0a8'];
  const skins = new Map();       // creature's id → what its film is like, see look()
  let going = new Map();         // Those that go in this very frame, body by body: { list, isBroken, isMine, p }
  let ghosts = [];               // Films that are no longer on anybody: { list, tone, at, to, isFlash }
  let bits = [];                 // Drops and shreds of those that burst: { x, y, vx, vy, at, life, size, color, turn, bow, R }
  const clamp = (v, lo = 0, hi = 1) => max(lo, min(hi, v));

  // ---------- Its cut ----------
  // Whoever paints a creature says how it is shaped in this picture, in the coordinates it is painted in.
  // points: x, y, x, y, … around it. seams, knots: of a joined cell, which sides and corners are closed
  function fit(c, points, R, { grow = 1.06, seams = null, knots = null, turn = 0 } = {}) {
    const s = skins.get(c.id);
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

  // ---------- Who wears one ----------
  const isInView = ({ x, y, R }) => abs(x - camera.x) < view.width / 2 + R + 40 && abs(y - camera.y) < view.height / 2 + R + 40;
  // Once a frame for each. p: the Protector whose circle it is in, left: for how long it isn't protected all the same, in ms
  function look(c, isMine, p, left, now) {
    const wants = !p ? 'out' : left > 0 ? 'bare' : 'in';
    let s = skins.get(c.id);
    if (!s) {
      if (wants === 'out') return;
      skins.set(c.id, s = { is: 'out', at: -1e9, wants, since: now, hits: [], seed: random() * 9, isNew: true });
    }
    Object.assign(s, { c, isMine, left, seen: now, x: c.easedX ?? c.renderX ?? c.x, y: c.easedY ?? c.renderY ?? c.y, R: (c.radius || 30) * cellSizeOf(c) + 6 });
    if (s.wants !== wants) Object.assign(s, { wants, since: now });
    if (s.is !== wants && (wants === 'bare' || s.isNew || now - s.since > SURE)) change(s, wants, p, now);
    s.isNew = false;
    s.p = p || s.p;
    if (s.is === 'out' && now - s.at > 2000) skins.delete(c.id);
  }
  function change(s, to, p, now) {
    const was = s.is, isSeen = isInView(s);
    Object.assign(s, { is: to, at: s.isNew ? now - SPREADS : now });
    if (to === 'in' && !s.isNew) {
      s.way = atan2(p.y - s.y, p.x - s.x); // It comes over it from the front, as it goes through the wall
      if (was !== 'bare') Home.wave(p, s.c, 0.7);
      if (isSeen) Sound.play('bubble', { x: s.x, power: s.isMine ? 1 : 0.4 });
    }
    if (was !== 'in' || !isSeen) return;
    const isBroken = to === 'bare' || !(myTadpoles.includes(s.p) || npcs[s.p.id] || strangers[s.p.id]); // Or its Protector is dead
    if (!isBroken) Home.wave(s.p, s.c, 0.7);
    const key = `${isBroken} ${s.c.body?.id || s.c.id}`;
    if (!going.has(key)) going.set(key, { list: [], isBroken, isMine: s.isMine, p: s.p });
    if (s.cut) going.get(key).list.push(s.cut);
  }
  // Joined cells lose theirs together, as one
  function letGo(now) {
    for (const { list, isBroken, isMine, p } of going.values()) {
      if (!list.length) continue;
      const way = atan2(p.y - list[0].l.f, p.x - list[0].l.e);
      ghosts.push({ list, tone: isMine ? OURS : THEIRS, at: now, isFlash: isBroken, to: { x: cos(way) * 18, y: sin(way) * 18 } });
      if (isBroken) for (const cut of list) burst(outlineOf(cut), cut.l.e, cut.l.f, now);
      Sound.play(isBroken ? 'pop' : 'slip', { x: list[0].l.e, power: isMine ? 1 : 0.5 });
    }
    going = new Map();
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
  // A blow has landed on it. angle: which way that went
  function hit(c, angle) {
    const s = skins.get(c.id);
    if (s?.is === 'in') s.hits = [...s.hits.slice(-3), { at: performance.now(), a: angle + PI }];
  }

  // ---------- What it looks like ----------
  // From here on in the coordinates of the sea
  function enter({ l }) { ctx.transform(l.a, l.b, l.c, l.d, l.e, l.f); }
  // The film on one creature, or on one cell of a joined one. middle: of all of them. spread: how far it has come, from
  // the side `way`. hits: blows it still shivers from
  function film(cut, middle, { alpha = 1, tone, now, seed = 0, spread = 1, way = 0, hits = [] }) {
    const { path, edge, R, l } = cut, t = now / 1000, turned = atan2(l.b, l.a), isSmall = R < 16;
    if (alpha < 0.01) return;
    const px = middle.x - l.e, py = middle.y - l.f, cx = cos(-turned) * px - sin(-turned) * py, cy = sin(-turned) * px + cos(-turned) * py;
    const colors = Soap.around(cx, cy, t * 0.5 + seed - turned, Soap.ROUND, middle.R), shiver = hits.reduce((sum, h) => sum + exp(-(now - h.at) / 210), 0);
    ctx.save();
    enter(cut);
    if (spread < 1) {
      const a = way - turned, d = R * 1.3;
      ctx.beginPath(); ctx.arc(cos(a) * d, sin(a) * d, R * 2.75 * spread, 0, TAU); ctx.clip();
    }
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.save();
    ctx.clip(path);
    ctx.globalAlpha = alpha * min(0.6, (isSmall ? 0.3 : 0.17) + 0.3 * shiver);
    Soap.wash(cx, cy, middle.R * 1.45, seed - turned + 0.1 * sin(t * 0.4 + seed));
    ctx.strokeStyle = colors;
    for (const [wide, much] of [[0.95, 0.17], [0.52, 0.22], [0.24, 0.32]]) { ctx.lineWidth = R * wide; ctx.globalAlpha = alpha * min(1, much * (1 + shiver)); ctx.stroke(edge); }
    for (const h of hits) { // It runs over the film in rings from where the blow came in
      const u = (now - h.at) / SHIVERS, a = h.a - turned, x = cos(a) * R, y = sin(a) * R;
      for (const lag of [0, 0.17]) {
        const v = u - lag;
        if (v <= 0 || v >= 1) continue;
        ctx.globalAlpha = alpha * 0.85 * (1 - v) ** 1.5;
        ctx.strokeStyle = lag ? colors : '#ffffff';
        ctx.lineWidth = R * 0.16 * (1 - v) + 1;
        ctx.beginPath(); ctx.arc(x, y, R * 2.3 * sqrt(v), 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
    ctx.globalAlpha = alpha * 0.55;
    ctx.strokeStyle = `rgba(${tone}, 0.6)`;
    ctx.lineWidth = isSmall ? 2.2 : 3.4;
    ctx.stroke(edge);
    ctx.globalAlpha = alpha * 0.98;
    ctx.strokeStyle = colors;
    ctx.lineWidth = isSmall ? 1.1 : 1.6;
    ctx.stroke(edge);
    ctx.restore();
    if (spread < 1) { // Its front still shines
      ctx.save();
      enter(cut);
      ctx.clip(path);
      const a = way - turned, d = R * 1.3;
      ctx.globalAlpha = alpha * 0.9 * (1 - spread);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = R * 0.14;
      ctx.beginPath(); ctx.arc(cos(a) * d, sin(a) * d, R * 2.75 * spread, 0, TAU); ctx.stroke();
      ctx.restore();
    }
  }
  // The light it mirrors, at the upper left of its edge
  function glint(cut, alpha) {
    const all = outlineOf(cut), { e: x, f: y } = cut.l, part = [];
    for (const [px, py] of all) { const a = atan2(py - y, px - x); if (a > -2.72 && a < -1.86) part.push([a, x + (px - x) * 0.86, y + (py - y) * 0.86]); }
    if (part.length < 3) return;
    part.sort((p, q) => p[0] - q[0]);
    const cutAt = Math.max(2, Math.round(part.length * 0.68)), line = (points) => { ctx.beginPath(); points.forEach(([, px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](px, py)); ctx.stroke(); };
    ctx.save();
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = alpha * 0.8;
    ctx.lineWidth = max(1.1, cut.R * 0.085);
    line(part.slice(0, cutAt));
    if (part.length > cutAt + 1) line(part.slice(cutAt + 1));
    ctx.restore();
  }
  // Drop by drop it comes back: as much of it as of the time is over
  function gathering(list, now) {
    const share = min(...list.map(s => 1 - s.left / Base.OUTLAW)), drops = [];
    for (const s of list) if (s.cut) outlineOf(s.cut).forEach((p, i) => { if (!(i % (s.cut.points.length > 30 ? 2 : 1))) drops.push(p); });
    ctx.save();
    drops.forEach(([x, y], i) => {
      const at = ((i * 0.618) % 1), has = clamp((share - at * 0.92) / 0.08), size = (0.8 + 1.7 * has) * (1 + 0.12 * sin(now / 260 + i));
      ctx.globalAlpha = 0.3 + 0.6 * has;
      ctx.fillStyle = has ? DROPS[i % DROPS.length] : 'rgb(255, 184, 130)';
      ctx.beginPath(); ctx.arc(x, y, size, 0, TAU); ctx.fill();
    });
    ctx.restore();
  }

  // Once a frame, over the creatures
  function draw() {
    const now = performance.now(), clockNow = Date.now(), homes = new Map(), keyOf = (c) => (npcs[c.id] ? `s ${c.ownerName}` : `p ${c.playerId}`);
    for (const tad of myTadpoles) look(tad, true, Base.coverOf(tad, myTadpoles), max(0, (tad.outlawUntil || 0) - clockNow), now);
    const others = [...Object.values(npcs).filter(n => n.isIdlePlayer), ...Object.values(strangers)];
    for (const p of others) if (p.circle > 0) homes.set(keyOf(p), [...(homes.get(keyOf(p)) || []), p]);
    for (const c of others) if (homes.size || skins.has(c.id)) look(c, false, homes.get(keyOf(c))?.find(p => Base.covers(p, c)) || null, c.bare ? Base.OUTLAW / 2 : 0, now);

    // From the screen back into the sea: where each was painted
    const w = ctx.getTransform(), k = w.a;
    for (const s of skins.values()) {
      if (!s.fit?.isFresh) { s.cut = null; continue; }
      const { m, ...rest } = s.fit;
      s.fit.isFresh = false;
      s.cut = { ...rest, l: { a: m.a / k, b: m.b / k, c: m.c / k, d: m.d / k, e: (m.e - w.e) / k, f: (m.f - w.f) / k } };
    }
    letGo(now);
    const groups = new Map();
    for (const [id, s] of skins) {
      if (s.seen !== now) { skins.delete(id); continue; }
      if (s.is === 'out' || !s.cut) continue;
      const key = `${s.is} ${s.c.body?.id || id}`;
      groups.set(key, [...(groups.get(key) || []), s]);
    }
    if (groups.size || ghosts.length) Soap.flow(now);
    for (const list of groups.values()) {
      if (list[0].is === 'bare') { if (list[0].isMine) gathering(list, now); continue; }
      const middle = middleOfAll(list.map(s => s.cut)), tone = list[0].isMine ? OURS : THEIRS, seed = list[0].seed;
      for (const s of list) {
        s.hits = s.hits.filter(h => now - h.at < SHIVERS);
        const q = clamp((now - s.at) / SPREADS);
        film(s.cut, middle, { tone, now, seed, spread: q < 1 ? 1 - (1 - q) ** 2 : 1, way: s.way || 0, hits: s.hits });
        if (q > 0.55) glint(s.cut, clamp((q - 0.55) / 0.4));
      }
    }
    ghosts = ghosts.filter(g => now - g.at < (g.isFlash ? FLASH : SLIPS));
    for (const { list, tone, at, to, isFlash } of ghosts) {
      const u = (now - at) / (isFlash ? FLASH : SLIPS), middle = middleOfAll(list);
      for (const cut of list) {
        const { l } = cut, grown = 1 + (isFlash ? 0.2 : 0.14) * u, moved = { ...cut, l: { ...l, a: l.a * grown, b: l.b * grown, c: l.c * grown, d: l.d * grown, e: middle.x + (l.e - middle.x) * grown + (isFlash ? 0 : to.x * u), f: middle.y + (l.f - middle.y) * grown + (isFlash ? 0 : to.y * u) } };
        if (!isFlash) { film(moved, { ...middle, x: middle.x + to.x * u, y: middle.y + to.y * u }, { tone, now, alpha: (1 - u) ** 1.5 }); continue; }
        ctx.save();
        enter(moved);
        ctx.lineJoin = ctx.lineCap = 'round';
        ctx.globalAlpha = 0.95 * (1 - u) ** 1.5;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5.5 * (1 - u) + 0.8;
        ctx.stroke(cut.edge);
        ctx.restore();
      }
    }
    Home.drawFront();
    drawBits(now);
  }
  function middleOfAll(cuts) {
    const x = cuts.reduce((sum, c) => sum + c.l.e, 0) / cuts.length, y = cuts.reduce((sum, c) => sum + c.l.f, 0) / cuts.length;
    return { x, y, R: max(...cuts.map(c => hypot(c.l.e - x, c.l.f - y) + c.R * 1.3)) };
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

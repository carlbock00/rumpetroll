// Jellyfish ("bells"). Their body draws together in strokes that run from its top down to its edge, in
// time with what drives them through the water (wildlife.js on the server). Arms and threads are chains
// that hang on to it and trail behind: every link slowly turns after the one before it, so they can't
// swing or whip, and a small slow wave runs down along them. They never fight back, but a blow goes
// through all of them: a dent that travels round, a cramp, arms that shrink back, and light that races
// along the edge and down the threads. The worse it gets, the more threads are torn off.
// Loaded before wildlife.js, sharing the scope of game.js.
const Jellyfish = (() => {
  const { PI, sin, cos, min, max, abs, exp, hypot, atan2, random, floor } = Math, TAU = PI * 2;
  const { clamp, lerp, rgba, loop, jelly, rim, stamp, sheen, shine } = Cells.tools;
  const TINT = { deep: [30, 32, 88], body: [122, 136, 228], light: [204, 212, 255], skin: [234, 238, 255], core: [250, 150, 218] };
  const HURT = { deep: [92, 20, 76], body: [216, 104, 190], light: [255, 204, 238], skin: [255, 236, 250], core: [255, 222, 168] };
  const STEP = 1 / 60, THREADS = 16, ARMS = 4;
  const EDGE = 1.72;                     // The bell goes a little further round than a half
  const FADES = 3;                       // Seconds that what has been torn off is still to be seen
  const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  const mixed = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const between = (from, to) => from + random() * (to - from);

  const bodies = new WeakMap();          // npc → what it remembers from picture to picture
  let remains = [];                      // Threads and lights of those who have died: { b, R, at }

  // p: where its points are drawn, q: where they would be without the wave, a: which way each link points
  const chain = (n, long, more) => ({ n, seg: long / n, p: new Float64Array(2 * n + 2), q: new Float64Array(2 * n + 2), a: new Float64Array(n + 1), root: null, ...more });
  function bodyOf(npc) {
    if (bodies.has(npc)) return bodies.get(npc);
    const R = npc.radius, b = {
      at: 0, left: 0, run: random() * TAU, seed: random() * 100, alarm: 0, blow: null, motes: [], torn: [],
      threads: Array.from({ length: THREADS }, (_, i) => chain(9, R * between(1.5, 2.6), { round: (i + 0.5) / THREADS * TAU, pace: between(0.5, 0.8), phase: random() * TAU, sway: 0.15 })),
      arms: Array.from({ length: ARMS }, (_, i) => chain(8, R * between(1.35, 1.75), { place: i - (ARMS - 1) / 2, pace: between(0.42, 0.62), phase: random() * TAU, sway: 0.1 }))
    };
    bodies.set(npc, b);
    return b;
  }

  // ---------- Its strokes ----------
  // How far it is drawn together, so many seconds after a stroke has begun: quick to close, slow to open, and
  // before the next one a little wider than at rest
  function drawnIn(q, every) {
    const close = min(0.44, every * 0.24), open = min(1.55, every * 0.52);
    q = ((q % every) + every) % every;
    if (q < close) return smooth(q / close);
    if (q < close + open) return 1 - 1.12 * smooth((q - close) / open);
    return -0.12 * (1 - smooth((q - close - open) / (every - close - open)));
  }
  function strokeOf(npc) {
    const [from, every] = npc.pulse || [0, 2900];
    return { q: (clock.now() - from) / 1000, every: every / 1000 };
  }

  // ---------- Arms and threads ----------
  // One step of a chain. back: which way is behind, as an angle. A chain without a root only drifts off
  const TURNS = 0.055, BENDS = 0.42;     // How much of the way each link turns in a step, and the most it bends against the one before
  function swim(c, x, y, back, t, shrink) {
    const { p, q, a, n } = c, seg = c.seg * shrink;
    if (!c.root) { for (let i = 0; i <= n; i++) { p[2 * i] += 0.05 * sin(c.phase + i * 0.4); p[2 * i + 1] += 0.16 + 0.02 * i; } return; }
    q[0] = p[0] = x; q[1] = p[1] = y;
    const jolt = c.jolt && t - c.jolt.at < 2.2 ? c.jolt : null;
    for (let i = 1, k = 2; i <= n; i++, k += 2) {
      // It is drawn along by the link before it, and would rather hang straight behind
      const dragged = atan2(q[k + 1] - q[k - 1], q[k] - q[k - 2]), want = dragged + wrapAngle(back - dragged) * 0.35, before = i > 1 ? a[i - 1] : back;
      a[i] += wrapAngle(want - a[i]) * TURNS;
      const bend = wrapAngle(a[i] - before), most = i > 1 ? BENDS : 0.9;
      if (abs(bend) > most) a[i] = before + most * Math.sign(bend);
      q[k] = q[k - 2] + cos(a[i]) * seg;
      q[k + 1] = q[k - 1] + sin(a[i]) * seg;
      const u = i / n, late = jolt ? t - jolt.at - 0.22 * u : -1;
      const way = a[i] + c.sway * (0.25 + 0.75 * u) * sin(t * c.pace * TAU * 0.5 - i * 0.62 + c.phase) + (late > 0 ? jolt.much * u * sin(6.5 * late) * exp(-2.4 * late) : 0);
      p[k] = p[k - 2] + cos(way) * seg;
      p[k + 1] = p[k - 1] + sin(way) * seg;
    }
  }
  function lay(c, x, y, back) { // Straight behind it, where it has only just come into sight
    c.a.fill(back);
    for (let i = 0; i <= c.n; i++) { c.p[2 * i] = c.q[2 * i] = x + cos(back) * c.seg * i; c.p[2 * i + 1] = c.q[2 * i + 1] = y + sin(back) * c.seg * i; }
  }

  // From its root on it fades
  function fade(c, tone, alpha, shrink = 1) {
    const g = ctx.createRadialGradient(c.p[0], c.p[1], 0, c.p[0], c.p[1], c.seg * c.n * shrink);
    g.addColorStop(0, rgba(tone, alpha));
    g.addColorStop(0.5, rgba(tone, alpha * 0.6));
    g.addColorStop(1, rgba(tone, 0));
    return g;
  }
  function thread(c, wide, style) {
    const { p, n } = c;
    ctx.lineWidth = wide;
    ctx.strokeStyle = style;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    for (let k = 2; k < 2 * n; k += 2) ctx.quadraticCurveTo(p[k], p[k + 1], (p[k] + p[k + 2]) / 2, (p[k + 1] + p[k + 3]) / 2);
    ctx.lineTo(p[2 * n], p[2 * n + 1]);
    ctx.stroke();
  }
  // The curve that thread() draws: where it is at u (0 to 1), and which way it goes there
  function along({ p, n }, u) {
    const f = u * n, j = clamp(Math.round(f), 1, n - 1), isFirst = j === 1, isLast = j === n - 1, from = isFirst ? 0 : j - 0.5, s = (f - from) / ((isLast ? n : j + 0.5) - from), k = 2 * j;
    const [ax, ay] = isFirst ? [p[0], p[1]] : [(p[k - 2] + p[k]) / 2, (p[k - 1] + p[k + 1]) / 2], [bx, by] = isLast ? [p[2 * n], p[2 * n + 1]] : [(p[k] + p[k + 2]) / 2, (p[k + 1] + p[k + 3]) / 2], r = 1 - s;
    const dx = r * (p[k] - ax) + s * (bx - p[k]), dy = r * (p[k + 1] - ay) + s * (by - p[k + 1]), d = hypot(dx, dy) || 1;
    return [r * r * ax + 2 * r * s * p[k] + s * s * bx, r * r * ay + 2 * r * s * p[k + 1] + s * s * by, dx / d, dy / d];
  }
  // A frilled band
  function arm(c, R, t, tint, alpha, shrink) {
    const left = new Path2D(), right = [], whole = new Path2D(), N = 64;
    for (let i = 0; i <= N; i++) {
      const u = i / N, [x, y, dx, dy] = along(c, u), wide = R * 0.17 * (1 - u) ** 0.7 * min(1, 0.4 + u * 6);
      const a = wide * (0.62 + 0.5 * sin(u * 34 - t * 2.1 + c.phase)), b = wide * (0.62 + 0.5 * sin(u * 29 + t * 1.8 + c.phase * 2));
      for (const path of [left, whole]) path[i ? 'lineTo' : 'moveTo'](x - dy * a, y + dx * a);
      right.push([x + dy * b, y - dx * b]);
    }
    const other = new Path2D();
    right.reverse().forEach(([x, y], i) => { whole.lineTo(x, y); other[i ? 'lineTo' : 'moveTo'](x, y); });
    ctx.fillStyle = fade(c, mixed(tint.core, tint.body, 0.25), 0.5 * alpha, shrink);
    ctx.fill(whole);
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = fade(c, mixed(tint.core, tint.skin, 0.62), 0.85 * alpha, shrink);
    ctx.stroke(left);
    ctx.stroke(other);
  }

  // ---------- A blow ----------
  const since = (at, now) => (at ? (now - at) / 1000 : 99);
  function takeBlow(npc, b, x, y, now) {
    const blow = Combat.blowOn(npc);
    if (!blow || blow.at === b.blow?.at || since(blow.at, now) > 1) return;
    b.blow = { ...blow };
    const R = npc.radius, side = Math.sign(sin(blow.angle - (npc.angle || 0))) || 1;
    for (const c of [...b.threads, ...b.arms]) c.jolt = { at: performance.now() / 1000, much: side * between(0.5, 0.75) * blow.k }; // They bend away from it, once, and settle
    for (let i = 0; i < 5 + 5 * blow.k; i++) { // Sparks it sheds, to make others look for whoever did it
      const a = blow.angle + PI + between(-1.3, 1.3), fast = between(26, 105);
      b.motes.push({ x: x - cos(blow.angle) * R * 0.8 + between(-6, 6), y: y - sin(blow.angle) * R * 0.8 + between(-6, 6), vx: cos(a) * fast, vy: sin(a) * fast, at: now, last: between(1.1, 2.4), size: between(4, 9) });
    }
  }
  // The more it is hurt, the fewer threads it has. They grow again as it recovers
  function tear(npc, b, t) {
    const lost = Math.round((1 - clamp(npc.health / (npc.maxHealth || 1))) * THREADS * 0.72), whole = b.threads.filter(c => c.root);
    if (THREADS - whole.length < lost && whole.length) {
      const c = whole[floor(random() * whole.length)], old = { ...c, p: c.p.slice(), q: c.q.slice(), a: c.a.slice(), root: null, at: t };
      b.torn.push(old);
      Object.assign(c, { root: null, gone: true });
    } else if (THREADS - whole.length > lost) Object.assign(b.threads.find(c => c.gone), { gone: false, grown: 0 });
    b.torn = b.torn.filter(c => t - c.at < FADES);
  }
  function drawMotes(b, now) {
    b.motes = b.motes.filter(m => since(m.at, now) < m.last);
    shine(() => {
      for (const m of b.motes) {
        const q = since(m.at, now), way = (1 - exp(-2.2 * q)) / 2.2;
        drawGlow(m.x + m.vx * way, m.y + m.vy * way + q * q * 3, m.size * (1 - 0.5 * q / m.last), '150, 226, 255', 0.95 * (1 - q / m.last) * (0.75 + 0.25 * sin(q * 21 + m.size)));
      }
    });
  }
  function drawTorn(list, t, R) {
    for (const c of list) thread(c, 1.4, fade(c, TINT.light, 0.6 * (1 - (t - c.at) / FADES)));
  }

  // ---------- The whole animal ----------
  const flareOf = (npc) => { const blow = bodies.get(npc)?.blow; return blow ? blow.k * exp(-since(blow.at, Date.now()) / 0.8) : 0; };

  function draw(npc, x, y) {
    const now = Date.now(), t = performance.now() / 1000, R = npc.radius, b = bodyOf(npc), angle = npc.angle || 0, ca = cos(angle), sa = sin(angle), back = angle + PI;
    takeBlow(npc, b, x, y, now);
    const { q: beat, every } = strokeOf(npc), blow = b.blow, q = blow ? since(blow.at, now) : 99, k = q < 5 ? blow.k : 0;
    const cramp = k * (q < 0.1 ? q / 0.1 : exp((0.1 - q) / 0.42)), flare = k * min(1, q / 0.05) * exp(-q / 0.8), shrink = 1 - 0.52 * k * (q < 0.16 ? q / 0.16 : exp((0.16 - q) / 1.1));
    const dt = min(0.1, max(0, t - b.at)), isNew = !b.at || t - b.at > 0.7 || hypot(x - b.x, y - b.y) > 170;
    b.alarm += ((every < 2 ? 1 : 0) - b.alarm) * (1 - exp(-dt * 2.5));
    b.run += dt * (2.6 + 8.5 * b.alarm + 9 * flare);
    const tint = Object.fromEntries(Object.keys(TINT).map(key => [key, mixed(TINT[key], HURT[key], clamp(0.9 * flare + 0.22 * b.alarm))])), life = 0.5 + 0.5 * clamp(npc.health / (npc.maxHealth || 1));

    // Its outline, from the top (s = 0) to the edge (1) on either side. A dent runs round it from where it was struck
    const struck = blow ? wrapAngle(blow.angle + PI - angle) : 0, top = drawnIn(beat, every);
    const bent = (px, py) => {
      if (!k || q > 2.2) return [px, py];
      const far = abs(wrapAngle(atan2(py, px) - struck)) - 3.3 * q, m = 1 + k * exp(-1.9 * q) * (0.11 * exp(-(((far + 0.95) / 0.6) ** 2)) - 0.3 * exp(-((far / 0.55) ** 2)));
      return [px * m, py * m];
    };
    const half = (s) => { // How far ahead, and how wide
      const c = drawnIn(beat - 0.2 * s, every) + 0.85 * cramp, a = s * EDGE;
      return [R * (cos(a) * (0.8 + 0.16 * top) - 0.17 * c * s * s), R * sin(a) * max(0.3, 1.05 - 0.37 * c * s ** 1.3 + 0.05 * top * (1 - s))];
    };
    const [edgeX, edgeY] = half(1), deep = R * (0.16 + 0.03 * sin(t * 0.6 + b.seed)); // The opening is seen a little from behind
    const onEdge = (a, more = 0) => bent(edgeX - sin(a) * (sin(a) > 0 ? deep : deep * 0.8) - more, cos(a) * edgeY * 0.98);

    // ---------- What trails behind it, in the water rather than on it
    const place = ([px, py]) => [x + ca * px - sa * py, y + sa * px + ca * py];
    const chains = [...b.threads.map(c => [c, place(onEdge(c.round))]), ...b.arms.map(c => [c, place([R * 0.12, c.place * R * 0.17 * (1 - 0.3 * top)])])];
    if (isNew) for (const [c, [cx, cy]] of chains) { c.root = [cx, cy]; c.gone = false; lay(c, cx, cy, back); }
    b.left = isNew ? 0 : b.left + dt;
    const steps = floor(b.left / STEP);
    for (let i = 1; i <= steps; i++) {
      for (const [c, [cx, cy]] of chains) if (!c.gone) {
        if (!c.root) { c.root = [cx, cy]; lay(c, cx, cy, back); }
        if (c.grown !== undefined && (c.grown += STEP / 5) >= 1) delete c.grown;
        const fan = c.round ? 0.3 * cos(c.round) : 0.18 * c.place, behind = back - fan; // They don't all hang the same way
        swim(c, lerp(c.root[0], cx, i / steps), lerp(c.root[1], cy, i / steps), behind, t, shrink * (c.grown === undefined ? 1 : 0.15 + 0.85 * smooth(c.grown)));
      }
      for (const c of b.torn) swim(c, 0, 0, back, t, 1);
    }
    if (steps) for (const [c, at] of chains) if (!c.gone) c.root = at;
    Object.assign(b, { at: t, x, y, left: b.left - steps * STEP });
    if (!isNew) tear(npc, b, t);

    ctx.lineCap = ctx.lineJoin = 'round';
    drawGlow(x, y, R * 2.1, tint.light.map(Math.round).join(', '), (0.2 + 0.06 * sin(t * 0.9 + b.seed)) * life + 0.55 * flare);
    drawTorn(b.torn, t, R);
    for (const [c] of chains) if (c.round && !c.gone && c.root) thread(c, sin(c.round) > 0 ? 1.5 : 1.1, fade(c, tint.light, (sin(c.round) > 0 ? 0.72 : 0.42) * life, shrink));
    for (const c of b.arms) arm(c, R, t, tint, life, shrink);
    if (k && q < 1.1) shine(() => { // The light runs down the threads, too
      const w = q * 1.5 - 0.1;
      for (const c of b.threads) if (!c.gone && c.root) for (const [behind, share] of [[0, 1], [0.12, 0.45]]) {
        const u = w - behind;
        if (u <= 0 || u >= 1) continue;
        const [lx, ly] = along(c, u);
        drawGlow(lx, ly, 8, '176, 236, 255', share * k * (1 - 0.6 * u));
      }
    });

    // ---------- The bell
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const N = 13, M = 16, outline = [];
    for (let i = 0; i <= N; i++) { const [px, py] = half(i / N); outline.push(...bent(px, py)); }
    const missing = (1 - life) * 2; // Lappets that are gone: 0 to 1
    for (let i = 1; i < M; i++) outline.push(...onEdge(i / M * PI, i % 2 && (i * 5 % 8) / 8 >= missing * 0.8 ? R * (0.085 + 0.035 * sin(t * 2.3 + i) - 0.05 * top) : -R * 0.02));
    for (let i = N; i > 0; i--) { const [px, py] = half(i / N); outline.push(...bent(px, -py)); }
    const path = loop(outline), across = (a, n = 12) => Array.from({ length: n + 1 }, (_, i) => a(i / n));
    const line = (points, wide, color) => { ctx.beginPath(); points.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](px, py)); ctx.lineWidth = wide; ctx.strokeStyle = color; ctx.stroke(); };
    ctx.fillStyle = rgba(tint.deep, 0.5); // The hollow under it
    ctx.beginPath();
    for (const [px, py] of across(u => onEdge(u * TAU), 24)) ctx.lineTo(px, py);
    ctx.fill();
    jelly(path, R, tint, { cx: R * 0.25, clear: 0.32 });
    // Canals from the top to the edge, and folds around it: they make it round
    for (let i = -4; i <= 4; i++) {
      const f = sin(i * 0.34), near = flare * exp(-((abs(wrapAngle(atan2(f, 0.2) - struck)) - 2.6 * q) ** 2) / 0.5);
      line(across(u => { const [px, py] = half(0.14 + 0.86 * u); return bent(px, py * f); }), 1.1, rgba(tint.light, 0.26 + 0.6 * near));
    }
    for (const s of [0.5, 0.72, 0.9]) line(across(u => { const [px, py] = half(s); return bent(px - sin(u * PI) * deep * s, cos(u * PI) * py); }, 14), 1, rgba(tint.light, 0.1 + 0.14 * max(0, top)));
    const glow = (0.75 + 0.25 * sin(t * 1.3 + b.seed)) * life + 0.8 * flare, tight = 1 - 0.2 * top - 0.15 * cramp;
    for (let i = 0; i < 4; i++) { // Four horseshoes of light
      const a = i / 4 * TAU + PI / 4, [px, py] = bent(R * (0.27 + 0.05 * top) + cos(a) * R * 0.21, sin(a) * R * 0.25 * tight);
      drawGlow(px, py, R * 0.3, tint.core.map(Math.round).join(', '), min(1, 0.5 * glow));
      ctx.beginPath(); ctx.arc(px, py, R * 0.13, a - 2.1, a + 2.1);
      ctx.lineWidth = R * 0.055; ctx.strokeStyle = rgba(mixed(tint.core, tint.skin, 0.5), min(1, 0.9 * glow)); ctx.stroke();
    }
    stamp(sheen(), R * 0.2, 0, R * 1.6, -angle, 0.7, R * 1.75 * (1 - 0.2 * top));
    ctx.restore();
    rim(path, R, tint, { alpha: 0.9 });
    line(across(u => onEdge(PI + u * PI), 16), 1.1, rgba(tint.light, 0.34)); // The far side of its edge
    shine(() => { // Lights that run along the edge
      for (let i = 0; i < 9; i++) {
        const a = (i + 0.5) / 9 * PI, on = 0.5 + 0.5 * sin(b.run - i * 0.8), [px, py] = onEdge(a);
        drawGlow(px, py, R * (0.11 + 0.08 * flare + 0.03 * b.alarm), '186, 216, 255', min(1, (0.14 + 0.7 * on ** 3) * life + 0.8 * flare * on));
      }
      if (flare > 0.03) { const [px, py] = [cos(struck) * R * 0.75, sin(struck) * R * 0.85]; drawGlow(px, py, R * (0.5 + 0.9 * q), '255, 210, 250', 0.75 * k * exp(-q / 0.22)); } // Where it was struck
    });
    ctx.restore();
    drawMotes(b, now);
  }

  // It has died: what trailed behind it drifts away and goes out
  function release(npc) {
    const b = bodies.get(npc);
    if (!b?.at || performance.now() / 1000 - b.at > 1) return;
    for (const c of [...b.threads, ...b.arms]) if (!c.gone && c.root) b.torn.push({ ...c, root: null, at: performance.now() / 1000 });
    remains.push({ b, at: performance.now() / 1000 });
  }
  function drawRemains() {
    if (!remains.length) return;
    const t = performance.now() / 1000;
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const { b } of remains) {
      b.left += min(0.1, t - b.at);
      for (; b.left >= STEP; b.left -= STEP) for (const c of b.torn) swim(c, 0, 0, PI / 2, t, 1);
      b.at = t;
      drawTorn(b.torn = b.torn.filter(c => t - c.at < FADES), t);
      drawMotes(b, Date.now());
    }
    remains = remains.filter(r => t - r.at < FADES);
  }

  return { TINT, draw, release, drawRemains, flareOf };
})();

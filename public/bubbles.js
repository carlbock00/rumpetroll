// Whoever a Protector looks after is seen in a bubble: a thin film around it, and one around all the
// cells of a joined creature. It forms on the way into the circle, slips off on the way out, and gives
// way under a blow. When its creature attacks another player it bursts, and then gathers again drop by
// drop until the protection is back. Who is protected is decided in home.js, and for sleepers on the
// server (night.js). Loaded before game.js, sharing its scope.
const Bubbles = (() => {
  const { hypot, atan2, acos, sin, cos, min, max, exp, abs, PI, random } = Math, TAU = 2 * PI;
  const SURE = 110;              // It has to be in the circle, or out of it, for so long. In ms
  const FORMS = 560, SLIPS = 520, DENTS = 480, FLASH = 230;
  const MINE = ['#6ff0dc', '#d8fff6', '#8fc0ff', '#f0a6ff', '#8dfcd2'], THEIRS = ['#b4c4ff', '#ffffff', '#dcb6ff', '#a8d4ff', '#c8b8ff'];
  const skins = new Map();       // creature's id → what its bubble is like, see look()
  let going = new Map();         // Those that go in this very frame, body by body: { list, isBroken, isMine, p }
  let ghosts = [];               // Films that are no longer around anybody: { circles, colors, at, to }
  let bits = [];                 // Drops and shreds of those that burst: { x, y, vx, vy, at, life, size, color, turn, bow }
  const clamp = (v, lo = 0, hi = 1) => max(lo, min(hi, v)), mod = (a) => ((a % TAU) + TAU) % TAU;

  // ---------- Who is in one ----------
  // Where its film would be. A tadpole's holds the front of its tail as well
  function shapeOf(c) {
    const x = c.easedX ?? c.renderX ?? c.x, y = c.easedY ?? c.renderY ?? c.y, a = c.angle || 0;
    if (c.type === 'tadpole') return { x: x - cos(a) * 7, y: y - sin(a) * 7, R: (c.radius || 9) * cellSizeOf(c) + 13 };
    return { x, y, R: (c.radius || 30) * cellSizeOf(c) + (c.type === 'bacteria' ? 12 : 11) };
  }
  const isInView = ({ x, y, R }) => abs(x - camera.x) < view.width / 2 + R + 30 && abs(y - camera.y) < view.height / 2 + R + 30;

  // Once a frame for each. p: the Protector whose circle it is in, left: for how long it isn't protected all the same, in ms
  function look(c, isMine, p, left, now) {
    const wants = !p ? 'out' : left > 0 ? 'bare' : 'in';
    let s = skins.get(c.id);
    if (!s) {
      if (wants === 'out') return;
      skins.set(c.id, s = { is: 'out', at: -1e9, wants, since: now, hits: [], seed: random() * 9, isNew: true });
    }
    Object.assign(s, { c, isMine, left, seen: now, ...shapeOf(c) });
    if (s.wants !== wants) Object.assign(s, { wants, since: now });
    if (s.is !== wants && (wants === 'bare' || s.isNew || now - s.since > SURE)) change(s, wants, p, now);
    s.isNew = false;
    s.p = p || s.p;
    if (s.is === 'out' && now - s.at > 2000) skins.delete(c.id);
  }
  function change(s, to, p, now) {
    const was = s.is, isSeen = isInView(s);
    Object.assign(s, { is: to, at: now });
    if (to === 'in' && !s.isNew) {
      Home.wave(p, s.c); // It has come through the skin of the circle
      if (isSeen) Sound.play('bubble', { x: s.x, power: s.isMine ? 1 : 0.4 });
    }
    if (was !== 'in' || !isSeen) return;
    const isBroken = to === 'bare' || !(myTadpoles.includes(s.p) || npcs[s.p.id] || strangers[s.p.id]); // Or its Protector is dead
    if (!isBroken) Home.wave(s.p, s.c);
    const key = `${isBroken} ${s.c.body?.id || s.c.id}`;
    if (!going.has(key)) going.set(key, { list: [], isBroken, isMine: s.isMine, p: s.p });
    going.get(key).list.push({ x: s.x, y: s.y, R: s.R });
  }
  // Joined cells lose theirs together, as one
  function letGo(now) {
    for (const { list, isBroken, isMine, p } of going.values()) {
      const colors = isMine ? MINE : THEIRS, way = atan2(p.y - list[0].y, p.x - list[0].x);
      ghosts.push({ circles: list, colors, at: now, isFlash: isBroken, to: { x: cos(way) * 16, y: sin(way) * 16 } });
      if (isBroken) burst(edgesOf(list), colors, now);
      Sound.play(isBroken ? 'pop' : 'slip', { x: list[0].x, power: isMine ? 1 : 0.5 });
    }
    going = new Map();
  }
  function burst(edges, colors, now) {
    for (const { x, y, R, from, to } of edges) {
      const share = (to - from) / TAU, n = Math.ceil((9 + R / 4) * share);
      for (let i = 0; i < n; i++) { // Drops
        const a = from + (i + random()) / n * (to - from), v = 60 + random() * 130;
        bits.push({ x: x + cos(a) * R, y: y + sin(a) * R, vx: cos(a) * v, vy: sin(a) * v, at: now, life: 380 + random() * 380, size: 1.2 + random() * 1.9, color: colors[i % colors.length] });
      }
      const shreds = Math.ceil(7 * share);
      for (let i = 0; i < shreds; i++) { // And shreds of the film
        const a = from + (i + 0.2 + random() * 0.6) / shreds * (to - from), v = 45 + random() * 60;
        bits.push({ x, y, vx: cos(a) * v, vy: sin(a) * v, at: now, life: 300 + random() * 160, R, turn: a, spin: (random() - 0.5) * 2.4, bow: 0.16 + random() * 0.16, color: colors[i % colors.length] });
      }
    }
    if (bits.length > 400) bits = bits.slice(-400);
  }
  // A blow has landed on it. angle: which way that went
  function hit(c, angle) {
    const s = skins.get(c.id);
    if (s?.is === 'in') s.hits = [...s.hits.slice(-3), { at: performance.now(), a: angle + PI }];
  }

  // ---------- What it looks like ----------
  // How large and how clear it is just now
  function stateOf(s, now) {
    const t = now - s.at, q = clamp(t / FORMS), back = 1 + 2.4 * (q - 1) ** 3 + 1.4 * (q - 1) ** 2; // A little too large at first
    const dent = s.hits.reduce((sum, h) => { const u = (now - h.at) / DENTS; return sum + (u < 1 ? 0.13 * exp(-3.6 * u) * cos(u * 15) : 0); }, 0);
    const calm = clamp((t - 2500) / 2500) * (now - (s.hits.at(-1)?.at ?? -1e9) < 1500 ? 0 : 1);
    return { R: s.R * (q < 1 ? 0.3 + 0.7 * back : 1) * (1 - dent + 0.012 * sin(now / 620 + s.seed)), alpha: min(1, q * 2.2) * (1 - 0.25 * calm), q };
  }
  // What is to be seen of their edges where they overlap: { x, y, R, from, to } for every piece
  function edgesOf(circles) {
    const edges = [];
    circles.forEach((a, i) => {
      const hidden = [];
      for (const [j, b] of circles.entries()) {
        if (i === j) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = hypot(dx, dy);
        if (d >= a.R + b.R || d <= a.R - b.R - 0.01) continue;
        if (d <= b.R - a.R && (d > 0.01 || j < i)) return; // All of it lies in the other one
        const half = acos(clamp((d * d + a.R * a.R - b.R * b.R) / (2 * (d || 1) * a.R), -1, 1)), from = mod(atan2(dy, dx) - half), to = from + 2 * half;
        hidden.push([from, min(to, TAU)]);
        if (to > TAU) hidden.push([0, to - TAU]);
      }
      let at = 0;
      for (const [from, to] of hidden.sort((p, q) => p[0] - q[0])) {
        if (from > at + 0.01) edges.push({ ...a, from: at, to: from });
        at = max(at, to);
      }
      if (at < TAU - 0.01) edges.push({ ...a, from: at, to: TAU });
    });
    return edges;
  }
  function shine(circles, colors, t) { // The colours of soap run over it
    const left = min(...circles.map(c => c.x - c.R)), right = max(...circles.map(c => c.x + c.R)), top = min(...circles.map(c => c.y - c.R)), low = max(...circles.map(c => c.y + c.R));
    const mx = (left + right) / 2, my = (top + low) / 2, r = hypot(right - left, low - top) / 2, a = 0.8 + 0.5 * sin(t * 0.31), g = ctx.createLinearGradient(mx - cos(a) * r, my - sin(a) * r, mx + cos(a) * r, my + sin(a) * r);
    colors.forEach((color, i) => g.addColorStop(clamp((i + 0.5 * sin(t * 0.7 + i * 2)) / (colors.length - 1)), color));
    return g;
  }
  const trace = (edges) => { ctx.beginPath(); for (const { x, y, R, from, to } of edges) { ctx.moveTo(x + cos(from) * R, y + sin(from) * R); ctx.arc(x, y, R, from, to); } };
  function film(circles, colors, alpha, now) {
    if (alpha < 0.01) return;
    const t = now / 1000, edges = edgesOf(circles), rim = shine(circles, colors, t);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = alpha * 0.085;
    ctx.fillStyle = colors[0];
    ctx.beginPath();
    for (const { x, y, R } of circles) { ctx.moveTo(x + R, y); ctx.arc(x, y, R, 0, TAU); }
    ctx.fill();
    trace(edges.map(e => ({ ...e, R: e.R - 3.2 })));
    ctx.strokeStyle = rim;
    ctx.globalAlpha = alpha * 0.27;
    ctx.lineWidth = 6.5;
    ctx.stroke();
    trace(edges);
    ctx.globalAlpha = alpha * 0.95;
    ctx.lineWidth = 1.9;
    ctx.stroke();
    ctx.strokeStyle = ctx.fillStyle = '#ffffff'; // Light from the upper left, and a little of it from below
    for (const { x, y, R } of circles) {
      const isFree = (a) => edges.some(e => e.x === x && e.y === y && mod(a) >= e.from && mod(a) <= e.to);
      if (isFree(-2.3)) {
        ctx.globalAlpha = alpha * 0.6;
        ctx.lineWidth = max(1.4, R * 0.075);
        ctx.beginPath(); ctx.arc(x, y, R * 0.85, -2.62, -2.02); ctx.stroke();
        ctx.beginPath(); ctx.arc(x + cos(-1.76) * R * 0.85, y + sin(-1.76) * R * 0.85, max(0.8, R * 0.04), 0, TAU); ctx.fill();
      }
      if (isFree(0.75)) {
        ctx.globalAlpha = alpha * 0.26;
        ctx.lineWidth = max(1, R * 0.05);
        ctx.beginPath(); ctx.arc(x, y, R * 0.87, 0.5, 1.05); ctx.stroke();
      }
    }
    ctx.restore();
  }
  // Drop by drop it comes back: as much of it as of the time is over
  function gathering(list) {
    const share = min(...list.map(s => 1 - s.left / Base.OUTLAW)), edges = edgesOf(list.map(({ x, y, R }) => ({ x, y, R }))).sort((a, b) => atan2(a.y - list[0].y, a.x - list[0].x) - atan2(b.y - list[0].y, b.x - list[0].x));
    let left = edges.reduce((sum, e) => sum + (e.to - e.from) * e.R, 0) * share;
    const shown = [];
    for (const e of edges) {
      const long = (e.to - e.from) * e.R;
      if (left <= 0) break;
      shown.push(left >= long ? e : { ...e, to: e.from + left / e.R });
      left -= long;
    }
    ctx.save();
    ctx.lineCap = 'round';
    ctx.setLineDash([0.01, 7]);
    trace(edges);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 176, 120, 0.22)';
    ctx.stroke();
    trace(shown);
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = `rgba(${Math.round(255 - 112 * share)}, ${Math.round(176 + 66 * share)}, ${Math.round(120 + 108 * share)}, 0.85)`;
    ctx.stroke();
    ctx.restore();
  }

  // Once a frame, over the creatures
  function draw() {
    const now = performance.now(), clockNow = Date.now(), homes = new Map(), keyOf = (c) => (npcs[c.id] ? `s ${c.ownerName}` : `p ${c.playerId}`);
    for (const tad of myTadpoles) look(tad, true, Base.coverOf(tad, myTadpoles), max(0, (tad.outlawUntil || 0) - clockNow), now);
    const others = [...Object.values(npcs).filter(n => n.isIdlePlayer), ...Object.values(strangers)];
    for (const p of others) if (p.circle > 0) homes.set(keyOf(p), [...(homes.get(keyOf(p)) || []), p]);
    for (const c of others) if (homes.size || skins.has(c.id)) look(c, false, homes.get(keyOf(c))?.find(p => Base.covers(p, c)) || null, c.bare ? Base.OUTLAW / 2 : 0, now);

    letGo(now);
    const groups = new Map();
    for (const [id, s] of skins) {
      if (s.seen !== now) { skins.delete(id); continue; }
      if (s.is === 'out' || !isInView(s)) continue;
      const key = `${s.is} ${s.isMine} ${s.c.body?.id || id}`;
      groups.set(key, [...(groups.get(key) || []), s]);
    }
    for (const list of groups.values()) {
      if (list[0].is === 'bare') { if (list[0].isMine) gathering(list); continue; }
      const states = list.map(s => stateOf(s, now)), circles = list.map(({ x, y }, i) => ({ x, y, R: states[i].R }));
      film(circles, list[0].isMine ? MINE : THEIRS, max(...states.map(s => s.alpha)), now);
      list.forEach((s, i) => {
        const { q, R } = states[i];
        if (q < 1 && list.length < 2) arcOf(s, R, -PI / 2 + q * TAU, 0.9, 0.8 * (1 - q), 2.6); // A gleam runs round it as it closes
        s.hits = s.hits.filter(h => now - h.at < DENTS);
        for (const h of s.hits) { const u = (now - h.at) / DENTS; arcOf(s, R, h.a, 0.25 + 0.8 * u, 0.95 * (1 - u) ** 2, 4.5 * (1 - u) + 1); }
      });
    }
    ghosts = ghosts.filter(g => now - g.at < (g.isFlash ? FLASH : SLIPS));
    for (const { circles, colors, at, to, isFlash } of ghosts) {
      const u = (now - at) / (isFlash ? FLASH : SLIPS);
      if (isFlash) {
        ctx.save();
        ctx.globalAlpha = 0.9 * (1 - u) ** 1.5;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5 * (1 - u) + 0.8;
        trace(edgesOf(circles.map(c => ({ ...c, R: c.R * (1 + 0.24 * u) }))));
        ctx.stroke();
        ctx.restore();
      }
      else film(circles.map(({ x, y, R }) => ({ x: x + to.x * u, y: y + to.y * u, R: R * (1 + 0.16 * u) })), colors, (1 - u) ** 1.4, now);
    }
    drawBits(now);
  }
  function arcOf({ x, y }, R, a, wide, alpha, line) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha);
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineWidth = line;
    ctx.beginPath(); ctx.arc(x, y, max(0.5, R), a - wide, a + wide); ctx.stroke();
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

  return { draw, hit };
})();

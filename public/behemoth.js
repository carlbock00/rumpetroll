// The Behemoth and its outriders, seen from above: a shield with eyes at its sides, a ribbed body with rows
// of flaps that beat in a wave from head to tail, combs in front that strain plankton out of the water, and
// a string of lanterns along its back. At peace it glides along. When somebody has struck it, it reddens;
// the outriders at its side are tied to it by threads of light, and as long as they last hardly a blow gets
// through. Before a wave its lanterns go on one after the other, from the tail up to the head: by the last
// one everybody should be out of the ring. How they behave is up to the server (behemoth.js there).
// Loaded before wildlife.js, sharing the scope of game.js.
const Behemoth = (() => {
  const { PI, sin, cos, min, max, abs, exp, hypot, atan2, floor, random } = Math, TAU = PI * 2;
  const { SUN, clamp, lerp, rise, rgba, dice, loop, stamp, sheen, shine } = Cells.tools;
  const TINT = { deep: [14, 38, 66], body: [66, 122, 152], light: [164, 214, 228], skin: [232, 248, 250], core: [255, 206, 104] };
  const FURY = { deep: [66, 10, 26], body: [190, 62, 60], light: [255, 172, 138], skin: [255, 230, 214], core: [255, 104, 62] };
  const RIDER = { deep: [58, 40, 20], body: [206, 158, 84], light: [255, 222, 150], skin: [255, 246, 220], core: [255, 214, 120] };
  const mixed = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  const SNAPS = 420;                     // How long the ring of a wave takes to run out, in ms
  const LINKS = 14;
  const TEARS = [13, 4, 17, 8, 1, 10, 15, 6, 19, 3, 12]; // Which of its flaps are torn off, one after the other, the weaker it gets

  // Its measures, in radii. x: ahead, y: to its left
  const FLAPS = Array.from({ length: 10 }, (_, i) => ({ at: 0.46 - i * 0.158, long: [0.7, 0.88, 0.99, 1.04, 1.03, 0.96, 0.84, 0.7, 0.54, 0.38][i], back: 0.1 + i * 0.036, wide: 0.15 - i * 0.004 }));
  const halfAt = (x) => (x > 0.5 ? 0.34 : 0.055 + 0.32 * Math.sqrt(max(0, 1 - ((x - 0.28) / 1.6) ** 2)) * rise(-1.34, -0.45, x)); // Half as wide as its body is there
  const SHIELD = [1.2, 0, 1.165, 0.24, 1.03, 0.47, 0.8, 0.63, 0.55, 0.66, 0.33, 0.56, 0.3, 0.4, 0.42, 0.2, 0.46, 0, 0.42, -0.2, 0.3, -0.4, 0.33, -0.56, 0.55, -0.66, 0.8, -0.63, 1.03, -0.47, 1.165, -0.24];
  const SPOTS = (() => { // Pale spots, like those of a whale shark: { x, y, r }
    const roll = dice(7), list = [];
    for (let i = 0; i < 400 && list.length < 74; i++) {
      const x = lerp(-1.1, 1.1, roll()), y = lerp(-0.6, 0.6, roll()), inShield = x > 0.42 && hypot((x - 0.62) / 0.52, y / 0.6) < 0.9, inBody = x <= 0.36 && abs(y) < halfAt(x) * 0.86 && abs(y) > 0.075;
      if ((inShield || inBody) && list.every(s => hypot(s.x - x, s.y - y) > 0.075)) list.push({ x, y, r: lerp(0.011, 0.024, roll()) });
    }
    return list;
  })();

  const bodies = new WeakMap();          // npc → what it remembers from picture to picture
  function bodyOf(npc) {
    let b = bodies.get(npc);
    if (!b) bodies.set(npc, b = { seed: random() * 100, beat: random() * TAU, at: 0, fury: npc.provoked ? 1 : 0, bend: 0, tails: null, flash: 0, torn: new Float32Array(20) });
    return b;
  }

  // ---------- Its wave ----------
  // { id, radius, delay, damage, at }. It lands when the ring is full on this screen, wherever the news came from
  let waves = [], rings = [];
  const waveOf = (npc) => waves.find(w => w.id === npc.id);
  function step() {
    const now = Date.now();
    waves = waves.filter(w => {
      const npc = npcs[w.id];
      if (!npc || npc.health <= 0) return false;
      if (now - w.at < w.delay) return true;
      land(npc, w, now);
      return false;
    });
    rings = rings.filter(r => now - r.at < SNAPS + 500);
  }
  function land(npc, w, now) {
    const x = npc.renderX ?? npc.x, y = npc.renderY ?? npc.y;
    rings.push({ x, y, from: npc.radius * 0.8, radius: w.radius, at: now });
    Sound.play('wave', { x });
    Combat.shake(5, 0);
    for (let a = 0; a < TAU; a += TAU / 14) Dust.splash(x + cos(a) * npc.radius, y + sin(a) * npc.radius, a, 0.7, { light: TINT.light, body: TINT.body });
    if (isSecondaryWindow || testMode || (w.foes && !w.foes.includes(myId))) return;
    for (const tad of [...myTadpoles]) {
      const dist = hypot(tad.x - x, tad.y - y), angle = atan2(tad.y - y, tad.x - x);
      if (tad.health <= 0 || dist > w.radius + tad.radius * 0.5) continue;
      takeHit(tad, npc, w.damage * (tad.type === 'cell' ? CELL_DAMAGE_RESISTANCE : 1), { angle });
      if (Home.isKept(tad)) continue;
      const lead = anchorOf(tad), push = 5.5 / matesOf(tad).length; // It carries them off
      lead.vx += cos(angle) * push;
      lead.vy += sin(angle) * push;
    }
  }

  // Which way it faces. It comes round slowly, in a fight a little faster
  function face(npc) {
    const speed = hypot(npc.vx || 0, npc.vy || 0), aims = Combat.aimOf(npc), isRider = npc.variant === 'outrider', b = bodyOf(npc);
    let want = aims ?? (speed > 0.12 ? atan2(npc.vy, npc.vx) : null);
    if (!isRider && npc.provoked && aims === null) { // It never takes its eyes off them
      const foe = nearestOfOurs(npc, 700);
      if (foe) want = atan2(foe.y - npc.y, foe.x - npc.x);
    }
    const most = isRider ? 0.2 : npc.provoked ? 0.05 : 0.012, turn = want === null ? 0 : wrapAngle(want - (npc.angle ?? want));
    npc.angle = wrapAngle((npc.angle ?? want ?? 0) + clamp(turn * 0.12, -most, most));
    b.bend += (clamp(turn, -0.8, 0.8) - b.bend) * 0.03;
  }
  function nearestOfOurs(npc, far) {
    let best = null;
    for (const c of [...myTadpoles, ...Object.values(strangers)]) { const d = distanceBetween(c, npc); if (d < far) { far = d; best = c; } }
    return best;
  }

  // ---------- The Behemoth ----------
  const line = (points, wide, color) => { ctx.beginPath(); points.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y)); ctx.lineWidth = wide; ctx.strokeStyle = color; ctx.stroke(); };
  // One flap, side: 1 or -1. lift: how far it is up, -1 to 1. sway: how far ahead its tip has swung
  function flap(f, side, R, lift, sway, tuck, y0, tint, light, torn) {
    const long = f.long * (1 - 0.07 * lift * lift) * tuck * (1 - 0.5 * torn), tx = (f.at - f.back + sway) * R, ty = side * long * R, ry = side * halfAt(f.at) * 0.72 * R + y0, w = f.wide * R;
    const path = new Path2D();
    path.moveTo(f.at * R + w, ry);
    path.bezierCurveTo((f.at + 0.13) * R + sway * R * 0.3, ry + (ty - ry) * 0.42, tx + w * 1.35, ry + (ty - ry) * 0.86, tx + w * 0.32, ty);
    if (torn > 0.1) for (const [u, far] of [[0.12, 0.86], [-0.08, 1.07], [-0.3, 0.82], [-0.5, 1.02]]) path.lineTo(tx + w * u * 1.4, ry + (ty - ry) * lerp(1, far, torn));
    path.quadraticCurveTo(tx - w * 0.35, ty + side * R * 0.022 * (1 - torn), tx - w * 0.78, ry + (ty - ry) * 0.9);
    path.bezierCurveTo(tx - w * 1.15, ry + (ty - ry) * 0.58, f.at * R - w * 1.25, ry + (ty - ry) * 0.3, f.at * R - w, ry);
    path.closePath();
    // The shade it throws on the next one
    ctx.translate(-R * 0.035, side * R * 0.012);
    ctx.fillStyle = 'rgba(3, 12, 28, 0.32)';
    ctx.fill(path);
    ctx.translate(R * 0.035, -side * R * 0.012);
    const up = 0.5 + 0.5 * lift, bright = clamp(0.35 + 0.4 * up + 0.3 * light * side);
    const fill = ctx.createLinearGradient(f.at * R, ry, tx, ty);
    fill.addColorStop(0, rgba(mixed(tint.deep, tint.body, 0.35 + 0.25 * bright), 0.96));
    fill.addColorStop(0.55, rgba(mixed(tint.deep, tint.body, 0.7 + 0.5 * bright), 0.92));
    fill.addColorStop(1, rgba(mixed(tint.body, tint.light, 0.3 + 0.65 * bright), 0.86));
    ctx.fillStyle = fill;
    ctx.fill(path);
    ctx.save();
    ctx.clip(path);
    for (let k = 1; k < 6; k++) { // Rays that hold it open
      const u = k / 6, sx = lerp(f.at * R + w * 0.9, f.at * R - w * 0.9, u), ex = lerp(tx + w * 0.9, tx - w * 1.1, u);
      ctx.beginPath(); ctx.moveTo(sx, ry); ctx.quadraticCurveTo(lerp(sx, ex, 0.45) + w * 0.35, lerp(ry, ty, 0.6), ex, ty + side * R * 0.02);
      ctx.lineWidth = R * 0.011; ctx.strokeStyle = rgba(tint.light, 0.16 + 0.2 * bright); ctx.stroke();
    }
    ctx.lineWidth = R * 0.05; ctx.strokeStyle = rgba(tint.skin, 0.12 + 0.2 * bright); ctx.stroke(path);
    ctx.restore();
    ctx.lineWidth = max(1, R * 0.014); ctx.strokeStyle = rgba(tint.skin, 0.34 + 0.4 * bright); ctx.stroke(path);
    return [tx, ty];
  }

  // Its body, ring by ring
  function trunk(R, tint, light, bentAt) {
    const outline = [], N = 16;
    for (let i = 0; i <= N; i++) { const u = lerp(0.52, -1.26, i / N); outline.push(u * R, halfAt(u) * R + bentAt(u)); }
    for (let i = N; i >= 0; i--) { const u = lerp(0.52, -1.26, i / N); outline.push(u * R, -halfAt(u) * R + bentAt(u)); }
    const body = loop(outline), round_ = ctx.createLinearGradient(0, -0.38 * R, 0, 0.38 * R), lit = clamp(0.5 + 0.34 * light, 0.12, 0.88);
    round_.addColorStop(0, rgba(mixed(tint.deep, tint.body, light < 0 ? 0.75 : 0.18), 1));
    round_.addColorStop(lit, rgba(mixed(tint.body, tint.light, 0.4), 1));
    round_.addColorStop(1, rgba(mixed(tint.deep, tint.body, light > 0 ? 0.75 : 0.18), 1));
    for (const [wide, alpha] of [[0.2, 0.12], [0.12, 0.16], [0.05, 0.24]]) { ctx.lineWidth = wide * R; ctx.strokeStyle = `rgba(2, 8, 22, ${alpha})`; ctx.stroke(body); } // It stands above its flaps
    ctx.fillStyle = round_; ctx.fill(body);
    ctx.save();
    ctx.clip(body);
    for (let i = 0; i < 13; i++) {
      const u = 0.38 - i * 0.132, h = halfAt(u) * R * 1.1, y0 = bentAt(u);
      for (const [off, wide, color] of [[0, 0.03, rgba(tint.deep, 0.55)], [0.024, 0.014, rgba(tint.skin, 0.32)]]) {
        ctx.beginPath(); ctx.moveTo((u + off) * R - h * 0.34, y0 - h); ctx.quadraticCurveTo((u + off) * R + h * 0.3, y0, (u + off) * R - h * 0.34, y0 + h);
        ctx.lineWidth = wide * R; ctx.strokeStyle = color; ctx.stroke();
      }
    }
    ctx.restore();
    ctx.lineWidth = max(1.2, R * 0.018); ctx.strokeStyle = rgba(tint.skin, 0.5); ctx.stroke(body);
  }
  // Its shield, with a ridge along the edge, and the pale spots of shield and body
  function head(R, tint, light, ahead, bentAt) {
    const shield = loop(SHIELD.map(v => v * R));
    for (const [wide, alpha] of [[0.22, 0.12], [0.13, 0.17], [0.06, 0.26]]) { ctx.lineWidth = wide * R; ctx.strokeStyle = `rgba(2, 8, 22, ${alpha})`; ctx.stroke(shield); }
    const dome = ctx.createRadialGradient((0.74 + ahead * 0.24) * R, light * 0.3 * R, 0, 0.72 * R, 0, R * 0.72);
    dome.addColorStop(0, rgba(mixed(tint.body, tint.light, 0.62), 1)); dome.addColorStop(0.45, rgba(mixed(tint.body, tint.light, 0.16), 1)); dome.addColorStop(1, rgba(mixed(tint.deep, tint.body, 0.42), 1));
    ctx.fillStyle = dome; ctx.fill(shield);
    ctx.save();
    ctx.clip(shield);
    for (const k of [0.84, 0.66]) { // A ridge that runs along its edge
      ctx.save(); ctx.translate(0.7 * R * (1 - k), 0); ctx.scale(k, k);
      ctx.lineWidth = R * 0.03; ctx.strokeStyle = rgba(tint.deep, 0.35); ctx.stroke(shield);
      ctx.translate(R * 0.012, 0); ctx.lineWidth = R * 0.012; ctx.strokeStyle = rgba(tint.skin, 0.32); ctx.stroke(shield);
      ctx.restore();
    }
    ctx.restore();
    ctx.lineWidth = max(1.4, R * 0.024); ctx.strokeStyle = rgba(tint.skin, 0.78); ctx.stroke(shield);
    ctx.fillStyle = rgba(tint.skin, 0.62);
    ctx.beginPath(); for (const s of SPOTS) { ctx.moveTo(s.x * R + s.r * R, s.y * R + bentAt(s.x)); ctx.arc(s.x * R, s.y * R + bentAt(s.x), s.r * R, 0, TAU); } ctx.fill();
  }

  // One of the two arms in front: a chain of links with a comb of bristles along its inner side
  function arm(side, R, open, thrust, tint, t) {
    const n = 13, long = (1.16 + 0.24 * thrust) * R, points = [];
    let x = 1.02 * R, y = side * 0.24 * R, a = side * open;
    for (let i = 0; i <= n; i++) {
      points.push([x, y, a]);
      a -= side * (0.02 + 0.2 * (i / n) ** 1.5) * (1.25 - 0.6 * thrust);
      x += cos(a) * long / n; y += sin(a) * long / n;
    }
    for (let i = 1; i < n; i++) for (const more of [0, 0.5]) { // The comb
      const [px, py, pa] = points[i], [qx, qy] = points[i + 1], bx = lerp(px, qx, more), by = lerp(py, qy, more), w = pa - side * (1.25 + 0.12 * sin(t * 2.1 + i)), l = R * 0.3 * sin((i + 1.2) / (n + 1) * PI) ** 0.6;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + cos(w) * l * 0.6, by + sin(w) * l * 0.6, bx + cos(w - side * 0.4) * l, by + sin(w - side * 0.4) * l);
      ctx.lineWidth = R * 0.013; ctx.strokeStyle = rgba(tint.light, 0.62); ctx.stroke();
    }
    for (let i = 0; i < n; i++) { // Its links, thinner and thinner
      const [ax, ay] = points[i], [bx, by] = points[i + 1], w = R * lerp(0.15, 0.035, i / n);
      line([[ax, ay], [bx, by]], w, rgba(tint.deep, 0.95));
      line([[ax, ay], [bx, by]], w * 0.72, rgba(mixed(tint.body, tint.light, 0.25 + 0.4 * (i % 2)), 1));
    }
    const [tx, ty] = points[n];
    drawGlow(tx, ty, R * 0.07, tint.core.map(Math.round).join(', '), 0.55);
  }

  // Three long threads at its tail, drawn along through the water: chains of points of the sea
  function drag(b, x, y, back, R, t) {
    const roots = [-0.055, 0, 0.055].map(k => [x + cos(back) * R * 1.3 - sin(back) * R * k, y + sin(back) * R * 1.3 + cos(back) * R * k]), seg = R * 0.15;
    if (!b.tails || hypot(b.tails[1][0][0] - roots[1][0], b.tails[1][0][1] - roots[1][1]) > 200) b.tails = roots.map(([rx, ry]) => Array.from({ length: LINKS }, (_, i) => [rx + cos(back) * seg * i, ry + sin(back) * seg * i]));
    b.tails.forEach((chain, k) => {
      chain[0] = roots[k];
      for (let i = 1; i < LINKS; i++) {
        const [px, py] = chain[i - 1], [cx, cy] = chain[i], fan = (k - 1) * 0.42 * (1 - i / LINKS), a = atan2(cy - py, cx - px), w = a + clamp(wrapAngle(back + fan + 0.42 * sin(t * 0.7 - i * 0.55 + k * 1.9) - a), -0.6, 0.6) * 0.09;
        chain[i] = [px + cos(w) * seg * (k === 1 ? 1.15 : 0.85), py + sin(w) * seg * (k === 1 ? 1.15 : 0.85)];
      }
    });
  }

  function draw(npc, x, y) {
    if (npc.variant === 'outrider') return drawRider(npc, x, y);
    const now = Date.now(), t = performance.now() / 1000, R = npc.radius, b = bodyOf(npc), dt = clamp(t - (b.at || t), 0, 0.1), pose = npc.pose || Combat.CALM, angle = npc.angle || 0, wave = waveOf(npc);
    b.at = t;
    b.fury += ((npc.provoked ? 1 : 0) - b.fury) * (1 - exp(-dt * (npc.provoked ? 5 : 0.9)));
    const speed = hypot(npc.vx || 0, npc.vy || 0) * 30, loading = wave ? clamp((now - wave.at) / wave.delay) : 0, burst = rings.find(r => now - r.at < 500 && hypot(r.x - x, r.y - y) < 120), snap = burst ? 1 - (now - burst.at) / 500 : 0;
    b.beat += dt * (1.25 + speed * 0.018 + 3.2 * b.fury) * (1 - 0.85 * rise(0, 0.2, loading));
    const lost = (1 - clamp(npc.health / (npc.maxHealth || 1))) * (TEARS.length + 1);
    TEARS.forEach((at, i) => { b.torn[at] += clamp((lost > i + 1 ? 1 : 0) - b.torn[at], -0.25 * dt, 7 * dt); });
    const tint = Object.fromEntries(Object.keys(TINT).map(key => [key, mixed(TINT[key], FURY[key], b.fury * 0.78)])), core = tint.core.map(Math.round).join(', ');
    const light = SUN.y * cos(angle) - SUN.x * sin(angle), ahead = SUN.x * cos(angle) + SUN.y * sin(angle); // Where the sun is, as it sees it: to its side, and ahead
    const tuck = 1 - 0.3 * smooth(loading * 1.6) + 0.13 * snap, gulp = 1 + 0.045 * smooth(loading) - 0.05 * snap;
    drag(b, x, y, angle + PI, R, t);

    ctx.lineCap = ctx.lineJoin = 'round';
    b.tails.forEach((chain, k) => { // Threads, with a light at their ends
      for (const [wide, alpha] of [[R * 0.055, 0.14], [R * 0.02, 0.62]]) { ctx.beginPath(); ctx.moveTo(...chain[0]); for (let i = 1; i < LINKS - 1; i++) ctx.quadraticCurveTo(...chain[i], (chain[i][0] + chain[i + 1][0]) / 2, (chain[i][1] + chain[i + 1][1]) / 2); ctx.lineTo(...chain[LINKS - 1]); ctx.lineWidth = wide; ctx.strokeStyle = rgba(tint.light, alpha); ctx.stroke(); }
      drawGlow(...chain[LINKS - 1], R * 0.09, core, 0.7);
    });
    ctx.save();
    ctx.translate(x, y);
    drawGlow(0, 0, R * 2, tint.light.map(Math.round).join(', '), 0.13);
    if (pose.heat > 0.02) drawGlow(cos(angle) * R * 0.9, sin(angle) * R * 0.9, R * 1.3, '255, 60, 50', 0.5 * pose.heat);
    ctx.rotate(pose.axis); ctx.scale(lerp(1, pose.long, 0.4) * gulp, lerp(1, pose.wide, 0.4) * gulp); ctx.rotate(angle + pose.turn * 0.25 - pose.axis);

    // Its tail: blades that open like a fan
    const swing = b.bend * 0.5 + 0.07 * sin(b.beat * 0.5);
    for (const [a, long] of [[0.95, 0.4], [-0.95, 0.4], [0.6, 0.52], [-0.6, 0.52], [0.24, 0.58], [-0.24, 0.58]]) {
      ctx.save();
      ctx.translate(-1.08 * R, swing * R * 0.3); ctx.rotate(PI + a * (0.8 + 0.12 * sin(b.beat * 0.5) - 0.35 * loading) - swing * 0.7);
      const blade = new Path2D(); blade.moveTo(0, -R * 0.05); blade.quadraticCurveTo(long * R * 0.55, -R * 0.13, long * R, 0); blade.quadraticCurveTo(long * R * 0.55, R * 0.13, 0, R * 0.05); blade.closePath();
      const fill = ctx.createLinearGradient(0, 0, long * R, 0); fill.addColorStop(0, rgba(mixed(tint.deep, tint.body, 0.5), 0.96)); fill.addColorStop(1, rgba(mixed(tint.body, tint.light, 0.6), 0.85));
      ctx.fillStyle = fill; ctx.fill(blade); ctx.lineWidth = R * 0.013; ctx.strokeStyle = rgba(tint.skin, 0.55); ctx.stroke(blade);
      line([[R * 0.05, 0], [long * R * 0.86, 0]], R * 0.012, rgba(tint.light, 0.45));
      ctx.restore();
    }

    // Flaps, from the last to the first: each lies on the one behind it. The body bends where it turns
    const bentAt = (u) => swing * R * 0.3 * max(0, (0.2 - u) / 1.3) ** 1.5 + b.bend * R * 0.1 * max(0, u);
    for (let i = FLAPS.length - 1; i >= 0; i--) for (const side of [1, -1]) {
      const f = FLAPS[i], phase = b.beat - i * 0.62 + (side < 0 ? 0.35 : 0), lift = sin(phase) * (1 - 0.8 * loading) + 0.9 * snap;
      const [tx, ty] = flap(f, side, R, lift, 0.085 * cos(phase) * (1 - loading) + 0.05 * snap, tuck, bentAt(f.at), tint, light, b.torn[i * 2 + (side > 0 ? 0 : 1)]);
      if (i % 2 === 0 && i < 8 && !(b.torn[i * 2 + (side > 0 ? 0 : 1)] > 0.3)) drawGlow(tx - R * 0.03, ty * 0.93, R * 0.055, core, 0.4 + 0.3 * lift);
    }

    trunk(R, tint, light, bentAt);

    // Eyes on short stalks, under the edge of its shield
    const foe = npc.provoked && nearestOfOurs(npc, 800), gaze = foe ? wrapAngle(atan2(foe.y - y, foe.x - x) - angle) : 0.25 * sin(t * 0.4 + b.seed);
    for (const side of [1, -1]) {
      const ex = 0.66 * R, ey = side * 0.725 * R;
      line([[0.62 * R, side * 0.5 * R], [ex, ey]], R * 0.17, rgba(tint.deep, 1));
      line([[0.62 * R, side * 0.5 * R], [ex, ey]], R * 0.12, rgba(mixed(tint.body, tint.light, 0.2), 1));
      ctx.fillStyle = rgba(tint.deep, 1); ctx.beginPath(); ctx.arc(ex, ey, R * 0.118, 0, TAU); ctx.fill();
      const iris = ctx.createRadialGradient(ex + cos(gaze) * R * 0.03, ey + sin(gaze) * R * 0.03, R * 0.012, ex, ey, R * 0.1);
      iris.addColorStop(0, 'rgba(6, 10, 18, 1)'); iris.addColorStop(0.36, 'rgba(10, 14, 24, 1)'); iris.addColorStop(0.46, rgba(tint.core, 1)); iris.addColorStop(1, rgba(mixed(tint.core, tint.deep, 0.62), 1));
      ctx.fillStyle = iris; ctx.beginPath(); ctx.arc(ex, ey, R * 0.095, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'; ctx.beginPath(); ctx.arc(ex + ahead * R * 0.045, ey + light * R * 0.045, R * 0.02, 0, TAU); ctx.fill();
      if (b.fury > 0.1) drawGlow(ex, ey, R * 0.22, core, 0.7 * b.fury);
    }

    // Arms, and over them the shield
    const thrust = max(0, pose.thrust), open = 0.62 + 0.15 * sin(t * 0.9 + b.seed) * (1 - b.fury) + 0.22 * b.fury + 0.45 * max(0, -pose.thrust) - 0.3 * thrust - 0.25 * loading;
    for (const side of [1, -1]) arm(side, R, open, thrust, tint, t);
    head(R, tint, light, ahead, bentAt);

    // Lanterns, from the tail to the head. At peace a light runs along them now and then
    const last = 9;
    for (let i = 0; i <= last; i++) {
      const u = lerp(-1.02, 0.88, i / last), y0 = bentAt(u), run = exp(-(((t * 0.42 + b.seed) % 1.7 * last - i) ** 2) / 1.6), on = loading ? clamp(loading * (last + 1) - i) : 0.34 + 0.5 * run + 0.3 * b.fury * (0.5 + 0.5 * sin(t * 7 - i * 0.8)), r = R * (0.034 + 0.02 * sin((i + 1) / (last + 2) * PI));
      ctx.fillStyle = rgba(tint.deep, 0.9); ctx.beginPath(); ctx.arc(u * R, y0, r * 1.45, 0, TAU); ctx.fill();
      ctx.fillStyle = rgba(mixed(mixed(tint.deep, tint.core, 0.45), [255, 246, 214], on), 1); ctx.beginPath(); ctx.arc(u * R, y0, r, 0, TAU); ctx.fill();
      shine(() => drawGlow(u * R, y0, r * (3.4 + 2.4 * loading), core, min(1, on * (0.75 + 0.25 * loading))));
    }
    ctx.restore();
    if (!npc.provoked) strain(npc, b, x, y, angle, R, t);
  }
  // Specks of plankton on their way into its combs
  function strain(npc, b, x, y, angle, R, t) {
    shine(() => {
      for (let i = 0; i < 9; i++) {
        const u = (t * 0.16 + i * 0.618 + b.seed) % 1, off = ((i * 0.377 + b.seed) % 1 - 0.5) * 1.5 * (1 - 0.8 * u * u), ahead = lerp(2.9, 1.35, u), px = ahead * R, py = off * R;
        drawGlow(x + cos(angle) * px - sin(angle) * py, y + sin(angle) * px + cos(angle) * py, R * 0.034, '190, 255, 210', 0.75 * rise(0, 0.25, u) * rise(1, 0.8, u));
      }
    });
  }

  // It has died: its flaps come loose and drift off, its shield sinks into the dark, and the lanterns rise one by one and go out
  const FALLS = 7000;
  let fallen = [];                       // { x, y, R, angle, vx, vy, torn, seed, at }
  function release(npc) {
    const { torn, seed } = bodyOf(npc), x = npc.renderX ?? npc.x, y = npc.renderY ?? npc.y;
    fallen.push({ x, y, R: npc.radius, angle: npc.angle || 0, vx: (npc.vx || 0) * 30, vy: (npc.vy || 0) * 30, torn, seed, at: Date.now() });
    rings.push({ x, y, from: npc.radius * 0.5, radius: npc.radius * 3, at: Date.now(), isLast: true });
    for (let a = 0; a < TAU; a += TAU / 18) Dust.splash(x + cos(a) * npc.radius * 0.8, y + sin(a) * npc.radius * 0.8, a, 0.9, { light: TINT.light, body: TINT.body });
    Sound.play('fall', { x });
  }
  function drawFallen(now) {
    fallen = fallen.filter(f => now - f.at < FALLS);
    for (const { x, y, R, angle, vx, vy, torn, seed, at } of fallen) {
      const p = (now - at) / FALLS, t = p * FALLS / 1000, out = 1 - (1 - min(1, p * 1.25)) ** 2.4, left = rise(1, 0.35, p), gloom = rise(0, 0.45, p), light = SUN.y * cos(angle) - SUN.x * sin(angle), ahead = SUN.x * cos(angle) + SUN.y * sin(angle);
      const tint = Object.fromEntries(Object.keys(TINT).map(key => [key, mixed(mixed(FURY[key], TINT[key], 0.55 + 0.45 * gloom), [26, 52, 74], 0.45 * gloom)])), cx = x + vx * min(1.4, t) * 0.5, cy = y + vy * min(1.4, t) * 0.5;
      ctx.save();
      ctx.translate(cx, cy); ctx.rotate(angle + 0.12 * out); ctx.lineCap = ctx.lineJoin = 'round';
      for (let i = FLAPS.length - 1; i >= 0; i--) for (const side of [1, -1]) {
        const f = FLAPS[i], k = i * 2 + (side > 0 ? 0 : 1), roll = ((k * 0.618 + seed) % 1), far = R * (0.35 + 0.8 * roll) * out;
        ctx.save();
        ctx.globalAlpha = left * (0.55 + 0.45 * roll);
        ctx.translate(-far * (0.25 + 0.5 * (i / 9 - 0.3)), side * far); // Each goes its own way, tumbling
        ctx.translate(f.at * R, side * R * 0.5); ctx.rotate(side * (0.5 + 1.5 * roll) * out * (k % 3 ? 1 : -1)); ctx.scale(1, 1 - 0.55 * out * (0.5 + 0.5 * sin(t * 1.3 + k))); ctx.translate(-f.at * R, -side * R * 0.5);
        flap(f, side, R, sin(k + t * 1.4), 0, 1, 0, tint, light, torn[k]);
        ctx.restore();
      }
      ctx.globalAlpha = rise(0.8, 0.15, p);
      ctx.scale(1 - 0.12 * out, 1 - 0.12 * out);
      trunk(R, tint, light, () => 0);
      ctx.translate(R * 0.22 * out, -R * 0.1 * out); ctx.rotate(-0.3 * out);
      head(R, tint, light, ahead, () => 0);
      ctx.restore();
      shine(() => {
        for (let i = 0; i <= 9; i++) {
          const u = lerp(-1.02, 0.88, i / 9) * R, late = clamp((t - 0.25 * (9 - i)) / 4.4), up = late * late * (3 - 2 * late), on = rise(0, 0.05, p) * rise(1, 0.72, late) * (0.75 + 0.25 * sin(t * 9 + i * 2));
          if (on <= 0.01) continue;
          const lx = cx + cos(angle) * u + sin(t * 1.1 + i * 1.7) * 16 * up, ly = cy + sin(angle) * u - up * R * (1.5 + 0.7 * ((i * 0.618) % 1));
          drawGlow(lx, ly, R * 0.24, '255, 206, 104', 0.85 * on); drawGlow(lx, ly, R * 0.08, '255, 250, 226', on);
        }
      });
    }
  }

  // ---------- The outriders ----------
  function drawRider(npc, x, y) {
    const t = performance.now() / 1000, R = npc.radius, b = bodyOf(npc), pose = npc.pose || Combat.CALM, angle = npc.angle || 0, speed = hypot(npc.vx || 0, npc.vy || 0) * 30, dt = clamp(t - (b.at || t), 0, 0.1);
    b.at = t;
    b.beat += dt * (4 + speed * 0.07);
    b.fury += ((npc.provoked ? 1 : 0) - b.fury) * (1 - exp(-dt * 4));
    const tint = Object.fromEntries(Object.keys(RIDER).map(key => [key, mixed(RIDER[key], FURY[key], b.fury * 0.45)])), core = tint.core.map(Math.round).join(', ');
    ctx.save();
    ctx.translate(x, y);
    ctx.lineCap = ctx.lineJoin = 'round';
    drawGlow(0, 0, R * 2.6, core, 0.2);
    if (pose.heat > 0.02) drawGlow(0, 0, R * 2.2, '255, 58, 58', 0.6 * pose.heat);
    ctx.rotate(pose.axis); ctx.scale(pose.long, pose.wide); ctx.rotate(angle + pose.turn - pose.axis);
    const bent = (u) => 0.16 * R * sin(b.beat - u * 1.5) * max(0, 0.5 - u) - b.bend * R * 0.4 * min(0, u); // It wriggles, the tail most of all
    for (const side of [1, -1]) line([[-1.5 * R, bent(-1.5)], [-2.1 * R, bent(-2.1) + side * R * 0.3], [-2.8 * R, bent(-2.8) + side * R * (0.42 + 0.1 * sin(b.beat - 3))]], R * 0.12, rgba(tint.light, 0.75));
    for (let i = 3; i >= 0; i--) for (const side of [1, -1]) { // Four pairs of fins
      const u = 0.35 - i * 0.5, lift = sin(b.beat - i * 0.9 + side * 0.3), long = [1, 1.12, 0.95, 0.66][i] * R, y0 = bent(u), fin = new Path2D();
      fin.moveTo((u + 0.2) * R, y0 + side * R * 0.25); fin.quadraticCurveTo((u + 0.12 + 0.12 * lift) * R, y0 + side * long, (u - 0.36 + 0.16 * lift) * R, y0 + side * long * 1.02); fin.quadraticCurveTo((u - 0.3) * R, y0 + side * long * 0.5, (u - 0.2) * R, y0 + side * R * 0.25); fin.closePath();
      ctx.fillStyle = rgba(mixed(tint.body, tint.light, 0.3 + 0.3 * lift), 0.86); ctx.fill(fin); ctx.lineWidth = R * 0.07; ctx.strokeStyle = rgba(tint.skin, 0.55); ctx.stroke(fin);
    }
    const outline = [];
    const SIDE = [[1.35, 0], [1.2, 0.3], [0.8, 0.52], [0.3, 0.5], [-0.4, 0.42], [-1.1, 0.26], [-1.6, 0.1]];
    for (const [u, h] of SIDE) outline.push(u * R, h * R + bent(u));
    for (const [u, h] of [...SIDE].reverse()) if (h) outline.push(u * R, -h * R + bent(u));
    const body = loop(outline), fill = ctx.createLinearGradient(0, -R * 0.5, 0, R * 0.5);
    fill.addColorStop(0, rgba(mixed(tint.deep, tint.body, 0.5), 1)); fill.addColorStop(0.5, rgba(mixed(tint.body, tint.light, 0.45), 1)); fill.addColorStop(1, rgba(mixed(tint.deep, tint.body, 0.5), 1));
    ctx.fillStyle = fill; ctx.fill(body);
    ctx.lineWidth = R * 0.09; ctx.strokeStyle = rgba(tint.skin, 0.8); ctx.stroke(body);
    for (let i = 0; i < 4; i++) { const u = 0.35 - i * 0.44; line([[u * R - R * 0.08, bent(u) - R * 0.36], [u * R + R * 0.06, bent(u)], [u * R - R * 0.08, bent(u) + R * 0.36]], R * 0.06, rgba(tint.deep, 0.45)); }
    for (const side of [1, -1]) { ctx.fillStyle = 'rgba(12, 14, 26, 0.95)'; ctx.beginPath(); ctx.arc(0.82 * R, bent(0.8) + side * R * 0.42, R * 0.15, 0, TAU); ctx.fill(); }
    shine(() => { for (let i = 0; i < 3; i++) { const u = 0.55 - i * 0.7; drawGlow(u * R, bent(u), R * 0.42, core, 0.65 + 0.35 * sin(t * 3 - i)); } });
    ctx.restore();
  }

  // ---------- Over all creatures ----------
  // The threads that tie the outriders to it, the ring of its wave, and how it is doing
  function drawOver() {
    const now = Date.now(), t = performance.now() / 1000;
    drawFallen(now);
    for (const npc of Object.values(npcs)) {
      if (npc.variant !== 'behemoth' || npc.health <= 0) continue;
      const x = npc.renderX ?? npc.x, y = npc.renderY ?? npc.y, R = npc.radius, b = bodyOf(npc), riders = Object.values(npcs).filter(n => n.variant === 'outrider' && n.mends && distanceBetween(n, npc) < 440), flash = exp(-(now - b.flash) / 220);
      for (const o of riders) tie(o, npc, x, y, R, t, flash);
      if (flash > 0.03) { // A film of light where a blow has been stopped
        ctx.save(); ctx.translate(x, y); ctx.rotate(b.struck);
        const film = ctx.createRadialGradient(0, 0, R * 0.86, 0, 0, R * 1.3); film.addColorStop(0, 'rgba(255, 214, 120, 0)'); film.addColorStop(0.7, `rgba(255, 220, 140, ${0.5 * flash})`); film.addColorStop(1, 'rgba(255, 244, 214, 0)');
        ctx.beginPath(); ctx.arc(0, 0, R * 1.08, -0.85, 0.85); ctx.lineWidth = R * 0.42; ctx.strokeStyle = film; ctx.stroke();
        ctx.restore();
      }
      const wave = waveOf(npc);
      if (wave) ring(x, y, R, wave, now, t);
      label(npc, x, y, R);
    }
    for (const r of rings) run(r, now);
  }
  function tie(o, npc, x, y, R, t, flash) {
    const ox = o.renderX ?? o.x, oy = o.renderY ?? o.y, a = atan2(oy - y, ox - x), ex = x + cos(a) * R * 0.42, ey = y + sin(a) * R * 0.42, mx = (ox + ex) / 2 - sin(a) * 14 * sin(t * 2 + ox * 0.01), my = (oy + ey) / 2 + cos(a) * 14 * sin(t * 2 + ox * 0.01);
    const at = (u) => [(1 - u) ** 2 * ox + 2 * u * (1 - u) * mx + u * u * ex, (1 - u) ** 2 * oy + 2 * u * (1 - u) * my + u * u * ey];
    shine(() => {
      for (const [wide, alpha] of [[7, 0.12 + 0.3 * flash], [2, 0.6 + 0.4 * flash]]) { ctx.beginPath(); ctx.moveTo(ox, oy); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.lineWidth = wide; ctx.strokeStyle = `rgba(255, 210, 116, ${alpha})`; ctx.stroke(); }
      for (let i = 0; i < 3; i++) { const [px, py] = at((t * 0.9 + i / 3) % 1); drawGlow(px, py, 6, '255, 232, 170', 0.9); }
      drawGlow(ex, ey, 15, '255, 210, 116', 0.55 + 0.45 * flash);
    });
  }
  function ring(x, y, R, w, now, t) {
    const k = clamp((now - w.at) / w.delay), danger = '255, 112, 84';
    ctx.save();
    const fill = ctx.createRadialGradient(x, y, R, x, y, w.radius); fill.addColorStop(0, `rgba(${danger}, 0)`); fill.addColorStop(1, `rgba(${danger}, ${0.05 + 0.2 * k * k})`);
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, w.radius, 0, TAU); ctx.fill();
    ctx.setLineDash([12, 10]); ctx.lineDashOffset = -t * 26; ctx.lineWidth = 2; ctx.strokeStyle = `rgba(${danger}, ${0.45 + 0.4 * k})`; ctx.stroke(); ctx.setLineDash([]);
    ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(x, y, w.radius, -PI / 2, -PI / 2 + TAU * k); ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(255, 214, 170, 0.95)'; ctx.stroke(); // Full: now
    for (let i = 0; i < 3; i++) { // It draws the water in
      const u = (k * 2.2 + i / 3) % 1, r = lerp(w.radius, R * 0.9, u);
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.lineWidth = 1.5 + 2 * u; ctx.strokeStyle = `rgba(255, 190, 150, ${0.3 * sin(u * PI)})`; ctx.stroke();
    }
    ctx.restore();
  }
  function run({ x, y, from, radius, at }, now) {
    const p = (now - at) / SNAPS, q = 1 - (1 - clamp(p)) ** 3, left = clamp(1 - (now - at) / (SNAPS + 500)), r = lerp(from, radius, q) + 26 * max(0, p - 1);
    shine(() => {
      for (const [off, wide, alpha] of [[0, 9, 0.85], [-16, 5, 0.4], [-34, 3, 0.22]]) if (r + off > 0) { ctx.beginPath(); ctx.arc(x, y, r + off, 0, TAU); ctx.lineWidth = wide * left + 0.5; ctx.strokeStyle = `rgba(255, 206, 160, ${alpha * left * left})`; ctx.stroke(); }
      drawGlow(x, y, r * 1.05, '255, 170, 120', 0.35 * left ** 3);
    });
  }
  // Its name, its health, and one light for each outrider at its side
  function label(npc, x, y, R) {
    const isFighting = npc.provoked || npc.health < npc.maxHealth, top = y - R * 1.42 - 16;
    drawNameTag({ name: 'Behemoth' }, x, top - (isFighting ? 13 : 0));
    if (!isFighting) return;
    const { share, before } = Combat.healthShown(npc), wide = R * 1.9, left = x - wide / 2, n = npc.guards || 0;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(left - 2, top - 5, wide + 4, 10, 5); ctx.fillStyle = 'rgba(4, 14, 28, 0.82)'; ctx.fill();
    for (const [part, color] of [[before, 'rgba(255, 240, 220, 0.75)'], [share, n ? '#e9b45c' : '#ff6d57']]) if (part > 0.004) { ctx.beginPath(); ctx.roundRect(left, top - 3, max(6, wide * part), 6, 3); ctx.fillStyle = color; ctx.fill(); }
    for (let i = 0; i < n; i++) { const px = x + (i - (n - 1) / 2) * 13; ctx.beginPath(); ctx.arc(px, top + 14, 3.6, 0, TAU); ctx.fillStyle = '#ffdc8c'; ctx.fill(); drawGlow(px, top + 14, 9, '255, 210, 116', 0.7); }
    ctx.restore();
  }

  // A blow that its outriders have stopped, for the most part
  let isTold = false, foughtAt = 0;
  // Is it angry at us, and not at somebody else? Then ours defend themselves, or else they keep out of it
  const isAfterUs = () => Date.now() - foughtAt < 15000;
  const fought = () => { foughtAt = Date.now(); };
  function hit(npc, { angle, by }) {
    if (by === myId) fought();
    if (!npc.guards) return;
    Object.assign(bodyOf(npc), { flash: Date.now(), struck: (angle ?? 0) + PI });
    if (isTold || by !== myId) return;
    isTold = true; // Once is enough
    announce('Its outriders protect it', 'guarded');
  }
  // Nobody knows its name before they have seen it
  const nameNow = (article = '') => (hasFound('creature:behemoth') ? `${article}Behemoth` : 'Something huge');
  function lights() {
    const all = [];
    for (const npc of Object.values(npcs)) {
      if (npc.variant === 'behemoth') all.push({ thing: npc, reach: 210, strength: 0.75, floor: npc.provoked ? [1, 0.45, 0.25] : [1, 0.82, 0.5] });
      else if (npc.variant === 'outrider') all.push({ thing: npc, reach: 44, strength: 0.7 });
    }
    return all;
  }
  function listen() {
    socket.on('wave', (w) => {
      if (!npcs[w.id]) return;
      waves = [...waves.filter(o => o.id !== w.id), { ...w, at: Date.now() }];
      Sound.play('charge', { x: npcs[w.id].x });
    });
  }

  return { TINT, RIDER, step, face, draw, drawOver, hit, fought, isAfterUs, release, lights, listen, waveOf, nameNow };
})();

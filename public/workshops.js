// What goes on inside of a drill or a workshop: a bit that turns and throws up crumbs of ore, a pool of iron over
// its own glow, two cushions that squeeze fat out of plankton, a hammer that beats scales into shape. Each moves as
// far as its work has come. What they make of what is in structures.js. Loaded after cells.js, sharing its scope.
const Workshops = (() => {
  const { PI, sin, cos, min, max, abs, floor, hypot } = Math, TAU = PI * 2;
  const { SUN, clamp, lerp, rise, stamp, bubble, shine, dice } = Cells.tools;
  const seen = new WeakMap();              // cell → how lively it is by now, from 0 (at rest) to 1, and its own clock

  // How far the round is, smoothly: what one hears of it comes once a second
  function stateOf(c) {
    const now = performance.now() / 1000, job = Structures.jobOf(c), long = Structures.grown(c, 'time') / 1000;
    let s = seen.get(c);
    if (!s) seen.set(c, s = { at: now, on: 0, turn: now % 7, p: 0 });
    const dt = clamp(now - s.at, 0, 0.1), isBusy = !!c.jobBusy, told = isBusy ? clamp((c.jobWork || 0) / 1000 / long) : 0;
    s.at = now;
    s.on += ((isBusy ? 1 : 0) - s.on) * (1 - Math.exp(-dt * 3));
    s.turn += dt * s.on;
    s.p = told < s.p - 0.5 ? told : max(told, min(1, s.p + (isBusy ? dt / long : 0)));
    if (!isBusy) s.p = 0;
    s.takes = job.takes;
    return s;
  }
  const disc = (x, y, r, light, dark, off = 0.35) => {
    const g = ctx.createRadialGradient(x + SUN.x * r * off, y + SUN.y * r * off, 0, x, y, r);
    g.addColorStop(0, light); g.addColorStop(1, dark);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  };
  // A hollow with something in it
  function basin(R, r, rim = 'rgba(190, 214, 232, 0.55)') {
    ctx.fillStyle = 'rgba(6, 14, 26, 0.72)';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    ctx.lineWidth = R * 0.05; ctx.strokeStyle = rim; ctx.stroke();
  }

  // ---------- The drill: three blades around a shaft, seen from above ----------
  function drill(c, R, turn, t) {
    const s = stateOf(c), a0 = s.turn * 2.6 + turn, shake = s.on * R * 0.012, hasOre = s.on > 0.05;
    basin(R, R * 0.66, 'rgba(206, 158, 126, 0.6)');
    drawGlow(0, 0, R * 0.7, '214, 104, 62', 0.2 + 0.35 * s.on);
    ctx.save();
    ctx.translate(sin(t * 41) * shake, cos(t * 37) * shake);
    if (hasOre) for (let i = 0; i < 9; i++) { // Crumbs it throws up
      const q = (s.turn * 0.9 + i / 9) % 1, a = i * 2.4 + floor(s.turn * 0.9 + i / 9) * 1.7, d = R * lerp(0.2, 0.64, q);
      ctx.globalAlpha = s.on * sin(q * PI);
      ctx.fillStyle = i % 3 ? '#b4552f' : '#3a2c30';
      ctx.beginPath(); ctx.arc(cos(a) * d, sin(a) * d, R * (0.05 - 0.02 * q), 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 3; i++) { // Blades that wind inwards
      const a = a0 + i / 3 * TAU, blade = new Path2D();
      for (let k = 0; k <= 12; k++) { const u = k / 12, w = a + u * 1.7, d = R * lerp(0.61, 0.1, u); blade[k ? 'lineTo' : 'moveTo'](cos(w) * d, sin(w) * d); }
      for (let k = 12; k >= 0; k--) { const u = k / 12, w = a + u * 1.7 + lerp(0.5, 1, u), d = R * lerp(0.56, 0.08, u); blade.lineTo(cos(w) * d, sin(w) * d); }
      blade.closePath();
      const lit = 0.5 + 0.5 * cos(a + 0.9 - Math.atan2(SUN.y, SUN.x)), steel = ctx.createRadialGradient(0, 0, R * 0.08, 0, 0, R * 0.62);
      steel.addColorStop(0, '#6f7c90'); steel.addColorStop(1, `rgb(${lerp(138, 236, lit)}, ${lerp(150, 242, lit)}, ${lerp(170, 252, lit)})`);
      ctx.fillStyle = steel; ctx.fill(blade);
      ctx.lineWidth = R * 0.022; ctx.strokeStyle = 'rgba(18, 26, 40, 0.8)'; ctx.stroke(blade);
    }
    disc(0, 0, R * 0.17, '#eef4fb', '#5a6a80');
    ctx.rotate(a0);
    ctx.fillStyle = '#26324a';
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; ctx[i ? 'lineTo' : 'beginPath'](...(i ? [cos(a) * R * 0.08, sin(a) * R * 0.08] : [])); if (!i) ctx.moveTo(R * 0.08, 0); }
    ctx.fill();
    ctx.restore();
  }

  // ---------- The smelter: a pool of iron, and crusts that drift on it ----------
  function smelter(c, R, turn, t) {
    const s = stateOf(c), r = R * 0.6, heat = lerp(0.34, 1, s.on), beat = 0.5 + 0.5 * sin(t * 2.3);
    drawGlow(0, 0, R * (0.95 + 0.08 * beat), '255, 118, 40', 0.5 * heat);
    for (let i = 0; i < 12; i++) { // Bricks of its hearth
      const a = turn + i / 12 * TAU;
      ctx.save(); ctx.rotate(a);
      ctx.fillStyle = i % 2 ? '#6a4a46' : '#7c5850';
      ctx.beginPath(); ctx.roundRect(r * 0.98, -R * 0.145, R * 0.17, R * 0.29, R * 0.04); ctx.fill();
      ctx.restore();
    }
    const pool = ctx.createRadialGradient(-r * 0.1, -r * 0.12, 0, 0, 0, r);
    pool.addColorStop(0, `rgba(255, ${lerp(150, 246, heat)}, ${lerp(70, 190, heat)}, 1)`);
    pool.addColorStop(0.45, `rgba(255, ${lerp(92, 176, heat)}, 44, 1)`);
    pool.addColorStop(1, `rgba(${lerp(120, 206, heat)}, 46, 18, 1)`);
    ctx.fillStyle = pool;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    ctx.save();
    ctx.clip();
    for (let i = 0; i < 7; i++) { // The crust melts away while the round goes on
      const a = turn + i * 0.9 + s.turn * (0.24 + 0.05 * (i % 3)), d = r * (0.3 + 0.5 * ((i * 0.618) % 1)), size = r * (0.34 - 0.03 * (i % 3)) * (1 - 0.62 * s.p * s.on);
      ctx.save();
      ctx.translate(cos(a) * d, sin(a) * d); ctx.rotate(a * 2.2);
      ctx.fillStyle = 'rgba(66, 26, 24, 0.9)';
      ctx.beginPath();
      for (let k = 0; k < 7; k++) { const w = k / 7 * TAU, q = size * (0.72 + 0.34 * ((i * 3 + k * 5) % 4) / 3); ctx[k ? 'lineTo' : 'moveTo'](cos(w) * q, sin(w) * q * 0.8); }
      ctx.closePath(); ctx.fill();
      ctx.lineWidth = R * 0.03; ctx.strokeStyle = `rgba(255, 166, 70, ${0.35 + 0.5 * heat})`; ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    ctx.lineWidth = R * 0.045; ctx.strokeStyle = 'rgba(255, 206, 150, 0.5)';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
    if (s.on > 0.05) shine(() => {
      for (let i = 0; i < 6; i++) { const q = (s.turn * 0.6 + i / 6) % 1, a = i * 2.4 + floor(s.turn * 0.6 + i / 6) * 1.3, d = r * (0.3 + 0.6 * q); drawGlow(cos(a) * d, sin(a) * d - R * 0.2 * q, R * 0.1, '255, 226, 140', s.on * sin(q * PI)); }
    });
  }

  // ---------- The press: two cushions, and a drop of fat between them ----------
  function press(c, R, turn, t) {
    const s = stateOf(c), close = s.on * (0.5 - 0.5 * cos(s.p * TAU * 2)), gap = R * lerp(0.34, 0.1, close);
    basin(R, R * 0.66, 'rgba(226, 206, 140, 0.55)');
    ctx.save();
    ctx.rotate(turn);
    const green = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.5);
    green.addColorStop(0, `rgba(${lerp(150, 255, s.p)}, ${lerp(255, 214, s.p)}, ${lerp(190, 110, s.p)}, 0.95)`); green.addColorStop(1, 'rgba(70, 150, 90, 0.2)');
    ctx.fillStyle = green;
    ctx.beginPath(); ctx.ellipse(0, 0, gap * 0.95, R * lerp(0.34, 0.56, close), 0, 0, TAU); ctx.fill();
    for (const side of [-1, 1]) {
      const x = side * (gap + R * 0.2), pad = ctx.createLinearGradient(x - R * 0.2, 0, x + R * 0.2, 0);
      pad.addColorStop(side < 0 ? 0 : 1, '#8a6a2c'); pad.addColorStop(0.5, '#e6c878'); pad.addColorStop(side < 0 ? 1 : 0, '#fff0b8');
      ctx.fillStyle = pad;
      ctx.beginPath(); ctx.roundRect(x - R * 0.17, -R * 0.44, R * 0.34, R * 0.88, R * 0.15); ctx.fill();
      ctx.lineWidth = R * 0.03; ctx.strokeStyle = 'rgba(70, 48, 14, 0.7)'; ctx.stroke();
      ctx.strokeStyle = 'rgba(90, 64, 20, 0.4)';
      for (const y of [-0.22, 0, 0.22]) { ctx.beginPath(); ctx.moveTo(x - R * 0.1, y * R); ctx.lineTo(x + R * 0.1, y * R); ctx.stroke(); }
    }
    for (const [i, side] of [-1, 1].entries()) { // Golden drops run off at both ends
      const q = (s.turn * 0.55 + i * 0.5) % 1, y = side * R * lerp(0.4, 0.66, q), r = R * 0.11 * sin(min(1, q * 1.6) * PI / 2) * s.on;
      if (r > 0.5) { disc(0, y, r, '#fff6cc', '#d8982c'); stamp(bubble(), 0, y, r * 2.2, 0, 0.8); }
    }
    ctx.restore();
  }

  // ---------- The forge: a rosette of scales, and a hammer that adds to it ----------
  function forge(c, R, turn, t) {
    const s = stateOf(c), strikes = 4, q = (s.p * strikes) % 1, hit = s.on * Math.exp(-q * 9), up = s.on * Math.sin(clamp(q * 1.1) * PI);
    basin(R, R * 0.68, 'rgba(150, 178, 230, 0.55)');
    drawGlow(0, 0, R * 0.62, '255, 150, 70', s.on * (0.25 + 0.55 * hit));
    const count = 8, done = s.on > 0.05 ? s.p * count : 0;
    for (const ring of [1, 0]) for (let i = 0; i < count; i++) {
      const a = turn + (i + ring * 0.5) / count * TAU, d = R * (ring ? 0.47 : 0.3), isHot = !ring && i >= done - 1.2 && i < done, isThere = ring || i < done || s.on < 0.3;
      if (!isThere) continue;
      ctx.save();
      ctx.rotate(a); ctx.translate(d, 0);
      const plate = ctx.createLinearGradient(-R * 0.12, 0, R * 0.17, 0), lit = 0.5 + 0.5 * cos(a - Math.atan2(SUN.y, SUN.x));
      plate.addColorStop(0, isHot ? '#ff9a4a' : '#3d4d72'); plate.addColorStop(0.55, isHot ? '#ffd08a' : `rgb(${lerp(96, 168, lit)}, ${lerp(118, 196, lit)}, ${lerp(168, 246, lit)})`); plate.addColorStop(1, isHot ? '#fff0c8' : `rgb(${lerp(140, 226, lit)}, ${lerp(162, 238, lit)}, 255)`);
      ctx.fillStyle = plate;
      ctx.beginPath(); ctx.moveTo(-R * 0.12, -R * 0.15); ctx.quadraticCurveTo(R * 0.1, -R * 0.16, R * 0.18, 0); ctx.quadraticCurveTo(R * 0.1, R * 0.16, -R * 0.12, R * 0.15); ctx.closePath(); ctx.fill();
      ctx.lineWidth = R * 0.022; ctx.strokeStyle = 'rgba(16, 26, 52, 0.75)'; ctx.stroke();
      ctx.restore();
    }
    const size = R * (0.19 + 0.05 * up); // Seen from above it only grows as it is raised
    ctx.fillStyle = `rgba(4, 10, 20, ${0.34 * up})`;
    ctx.beginPath(); ctx.arc(R * 0.06 * up, R * 0.1 * up, size * 1.05, 0, TAU); ctx.fill();
    disc(0, 0, size, '#f2f7ff', '#4a5a7c');
    ctx.lineWidth = R * 0.03; ctx.strokeStyle = 'rgba(20, 30, 54, 0.8)'; ctx.stroke();
    if (hit > 0.05) shine(() => {
      drawGlow(0, 0, R * 0.5, '255, 196, 110', hit);
      for (let i = 0; i < 9; i++) { const a = i * 2.4 + floor(s.p * strikes) * 1.1, d = R * (0.18 + 0.5 * min(1, q * 3.2)); drawGlow(cos(a) * d, sin(a) * d, R * 0.07, '255, 236, 170', hit); }
    });
  }

  const LOOKS = { drill, smelter, press, forge };
  return { draw: (c, R, turn, t) => LOOKS[c.job](c, R, turn, t) };
})();

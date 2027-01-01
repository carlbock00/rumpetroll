// Soap: the colours that light makes in a film thinner than its own waves. They flow over the large
// bubble a Protector blows. Worked out point by point, a few times a second, into a small picture
// that all bubbles share. Who is in one is up to home.js and bubbles.js. Loaded before those,
// sharing the scope of game.js.
const Soap = (() => {
  const { PI, sin, cos, min, max, floor, round, sqrt, hypot, atan2, asin, exp, abs } = Math, TAU = 2 * PI;
  const BALL = 256, MAP = 256; // Sizes of the pictures, and of the maps that say how thick the film is. In pixels
  const EVERY = 45;              // The colours move on this often, in ms
  const SHADES = 1024, ROUNDS = 3; // From the thinnest to the thickest it goes through all its colours so often
  const POINTS = 96;             // Of the outline of a bubble
  const clamp = (v, lo = 0, hi = 1) => max(lo, min(hi, v)), lerp = (a, b, t) => a + (b - a) * t;
  const rise = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

  // ---------- The colours ----------
  // Light is thrown back by both sides of the film. Where the way in between fits its wave they cancel out
  const colors = (() => {
    const list = new Uint8Array(SHADES * 3), waves = [640, 535, 455];
    for (let i = 0; i < SHADES; i++) {
      // Blue, mint, gold, pink, violet, and on to blue again. Thicker films are mostly a harsh green
      const part = i / SHADES * ROUNDS % 1, back = rise(0.8, 1, part), of = (thick) => waves.map(wave => sin(TAU * 1.33 * thick / wave) ** 2), first = of(200), rgb = of(lerp(200, 432, part)).map((v, k) => lerp(v, first[k], back));
      const grey = (rgb[0] + rgb[1] + rgb[2]) / 3;
      rgb.forEach((v, k) => { list[i * 3 + k] = 255 * clamp(lerp(grey, v, 0.86) * 0.66 + 0.36); });
    }
    return list;
  })();

  // ---------- How thick it is ----------
  // Clouds that have been stirred, without a seam. From 0 to 1
  function stirred(seed) {
    const roll = (x, y, n) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(n + seed * 97, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32; };
    const cloud = (n) => { // n: patches from edge to edge
      const map = new Float32Array(MAP * MAP), spots = Float32Array.from({ length: n * n }, (_, i) => roll(i % n, floor(i / n), n));
      for (let y = 0, i = 0; y < MAP; y++) {
        const v = y / MAP * n, y0 = floor(v), fy = v - y0, sy = fy * fy * (3 - 2 * fy), row = y0 * n, next = (y0 + 1) % n * n;
        for (let x = 0; x < MAP; x++, i++) {
          const u = x / MAP * n, x0 = floor(u), fx = u - x0, sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % n;
          map[i] = lerp(lerp(spots[row + x0], spots[row + x1], sx), lerp(spots[next + x0], spots[next + x1], sx), sy);
        }
      }
      return map;
    };
    const sizes = [[3, 1], [6, 0.55], [13, 0.28], [27, 0.13]], layers = sizes.map(([n]) => cloud(n)), a = cloud(4), b = cloud(5), map = new Float32Array(MAP * MAP);
    for (let y = 0, i = 0; y < MAP; y++) for (let x = 0; x < MAP; x++, i++) { // Every point looks somewhere else, and so it swirls
      const at = ((y + round((b[i] - 0.5) * 150)) & 255) << 8 | ((x + round((a[i] - 0.5) * 150)) & 255);
      let sum = 0;
      sizes.forEach(([, much], k) => { sum += layers[k][at] * much; });
      map[i] = clamp((sum / 1.96 - 0.5) * 1.7 + 0.5);
    }
    return map;
  }

  let maps = null, ball = null, paintedAt = -1e9;
  function prepare() {
    if (maps) return;
    maps = [stirred(1), stirred(2)];
    const picture = (size) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), g = canvas.getContext('2d'), image = g.createImageData(size, size);
      return { canvas, g, image, dots: new Uint32Array(image.data.buffer) };
    };
    // On a ball: for every point where the maps are to be looked up, how long the way through the film is, and how clear it is
    ball = Object.assign(picture(BALL), { at: [], u: [], v: [], way: [], low: [], clear: [], glow: [] });
    for (let j = 0, i = 0; j < BALL; j++) for (let k = 0; k < BALL; k++, i++) {
      const x = (k + 0.5) / BALL * 2 - 1, y = (j + 0.5) / BALL * 2 - 1, r = hypot(x, y);
      if (r >= 1) continue;
      const z = sqrt(1 - r * r), edge = 1 - rise(0.985, 1, r);
      ball.at.push(i);
      ball.u.push(atan2(x, z + 0.18) / PI * MAP * 0.8 + MAP);
      ball.v.push(round(asin(y) / PI * MAP * 0.9 + MAP));
      ball.way.push(sqrt(1 - r * r / 1.77));
      ball.low.push((y * 0.5 + 0.5) * 150); // Its water runs down, so it is thicker there
      ball.clear.push((0.018 + 0.06 * r ** 4 + 0.56 * rise(0.76, 1, r) ** 2.6) * edge);
      ball.glow.push((0.05 + 0.3 * rise(0.4, 1, r) ** 1.4) * edge);
    }
    for (const key of ['at', 'v']) ball[key] = Int32Array.from(ball[key]);
    for (const key of ['u', 'way', 'low', 'clear', 'glow']) ball[key] = Float32Array.from(ball[key]);
  }

  // Both maps drift, each its own way
  function flow(now) {
    prepare();
    if (now - paintedAt < EVERY) return;
    paintedAt = now;
    const t = now / 1000, [one, other] = maps, shade = (k) => { const c = min(SHADES - 1, max(0, k | 0)) * 3; return colors[c] | colors[c + 1] << 8 | colors[c + 2] << 16; };
    const u1 = t * 5.2 % MAP, u2 = MAP - t * 3.4 % MAP, v1 = round(t * 1.3) & 255, v2 = round(MAP * 8 - t * 1.9) & 255;
    const { at, u, v, way, low, clear, glow, dots } = ball;
    for (let i = 0; i < at.length; i++) {
      const p = u[i] + u1, x = p | 0, f = p - x, row = ((v[i] + v1) & 255) << 8, a = one[row | (x & 255)] * (1 - f) + one[row | ((x + 1) & 255)] * f;
      const q = u[i] + u2, y = q | 0, h = q - y, line = ((v[i] + v2) & 255) << 8, b = other[line | (y & 255)] * (1 - h) + other[line | ((y + 1) & 255)] * h;
      const thick = (a + b) * 0.5, haze = max(0, a * 1.3 - b * 0.75 - 0.12);
      dots[at[i]] = shade((90 + thick * 800 + low[i]) * way[i]) | min(255, (clear[i] + glow[i] * haze) * 255) << 24;
    }
    ball.g.putImageData(ball.image, 0, 0);
  }

  // Once round in the colours of soap, starting somewhere else as time goes by
  const ROUND = ['#7ff5e4', '#b9c8ff', '#f3a8ff', '#ffc4d6', '#fff0a8', '#a4ffcf', '#8fd2ff', '#e2b4ff', '#7ff5e4'];
  function round_(x, y, turn, tones = ROUND, width = 60) {
    const g = ctx.createConicGradient ? ctx.createConicGradient(turn, x, y) : ctx.createLinearGradient(x - cos(turn) * width, y - sin(turn) * width, x + cos(turn) * width, y + sin(turn) * width);
    tones.forEach((tone, i) => g.addColorStop(i / (tones.length - 1), tone));
    return g;
  }

  // ---------- A large bubble ----------
  // Its outline: never quite round, and it trembles wherever something has gone through it or struck it.
  // points: all along its skin, { x, y, nx, ny: the way out }. r: about how wide it is.
  // waves: { x, y: where on the skin, at, power }. presses: whoever leans against it, { x, y, shown: how far, wide }, in pixels
  function outline(points, r, waves, now, seed, presses = []) {
    const t = now / 1000, n = points.length, moved = points.map(({ x, y, nx, ny }, i) => {
      const a = i / n * TAU;
      let out = r * (0.0075 * sin(2 * a + 0.8 * t + seed) + 0.0055 * sin(3 * a - 0.63 * t + 2 * seed) + 0.003 * sin(5 * a + 1.1 * t));
      for (const w of waves) {
        const u = (now - w.at) / 1000, off = hypot(x - w.x, y - w.y) / r;
        out -= 0.05 * r * (w.power || 1) * exp(-3.4 * u) * cos(15 * u - 5.5 * off) * exp(-((off / (0.3 + 1.7 * u)) ** 2));
      }
      for (const p of presses) out += p.shown * exp(-((hypot(x - p.x, y - p.y) / p.wide) ** 2));
      return [x + nx * out, y + ny * out];
    });
    const path = new Path2D(), half = (i) => { const p = moved[i % n], q = moved[(i + 1) % n]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; };
    path.moveTo(...half(n - 1));
    moved.forEach((p, i) => path.quadraticCurveTo(...p, ...half(i)));
    path.closePath();
    return path;
  }
  const ring = (x, y, r) => Array.from({ length: POINTS }, (_, i) => { const a = i / POINTS * TAU, nx = cos(a), ny = sin(a); return { x: x + nx * r, y: y + ny * r, nx, ny }; });
  // What of a window it shows: a bright one at the upper left, and the same upside down at the far side
  const gloss = () => lookSprite('soap gloss', 384, (g, c) => {
    const image = g.createImageData(c * 2, c * 2);
    const pane = (a, r, from, to, near, far, soft) => rise(from - soft, from + soft, a) * (1 - rise(to - soft, to + soft, a)) * rise(near - 0.016, near + 0.016, r) * (1 - rise(far - 0.016, far + 0.016, r));
    for (let j = 0, i = 0; j < c * 2; j++) for (let k = 0; k < c * 2; k++, i += 4) {
      const x = (k + 0.5) / c - 1, y = (j + 0.5) / c - 1, r = hypot(x, y), a = atan2(y, x);
      if (r >= 1) continue;
      const window = 0.44 * pane(a, r, -2.66, -2.36, 0.85, 0.902, 0.1) + 0.46 * pane(a, r, -2.27, -2.15, 0.85, 0.902, 0.045); // With a bar in it
      const below = 0.17 * pane(a, r, 0.52, 0.98, 0.87, 0.915, 0.12), spot = 0.7 * exp(-(((x + 0.33) / 0.026) ** 2) - (((y + 0.79) / 0.017) ** 2));
      const veil = 0.09 * exp(-(((x + 0.44) / 0.34) ** 2) - (((y + 0.5) / 0.27) ** 2)) * (1 - rise(0.9, 1, r)); // Light spreads around it
      image.data.set([255, 255, 255, 255 * clamp(window + below + spot + veil)], i);
    }
    g.putImageData(image, 0, 0);
  });

  // What it fits into, as a circle that is drawn out one way: { x, y, turn, long, wide }. discs: { x, y, r }
  function formOf(discs) {
    const x = discs.reduce((n, c) => n + c.x, 0) / discs.length, y = discs.reduce((n, c) => n + c.y, 0) / discs.length;
    let turn = 0, far = 0;
    for (const a of discs) for (const b of discs) { const d = hypot(b.x - a.x, b.y - a.y); if (d > far + 0.01) { far = d; turn = atan2(b.y - a.y, b.x - a.x); } }
    const c = cos(turn), s = sin(turn), along = (p) => (p.x - x) * c + (p.y - y) * s, aside = (p) => (p.y - y) * c - (p.x - x) * s;
    const [a0, a1, b0, b1] = [min(...discs.map(p => along(p) - p.r)), max(...discs.map(p => along(p) + p.r)), min(...discs.map(p => aside(p) - p.r)), max(...discs.map(p => aside(p) + p.r))], mx = (a0 + a1) / 2, my = (b0 + b1) / 2;
    return { x: x + mx * c - my * s, y: y + mx * s + my * c, turn, long: (a1 - a0) / 2, wide: (b1 - b0) / 2 };
  }
  // From here on in the coordinates of such a circle, 1 wide
  function enter({ x, y, turn, long, wide }) { ctx.translate(x, y); ctx.rotate(turn); ctx.scale(long, wide); }

  // The far side of a bubble, under everybody in it: a breath of light, and a little shade that lifts it off the ground
  function drawBack(path, form, tone, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.save();
    enter(form);
    const shade = ctx.createRadialGradient(0.05, 0.08, 0.86, 0.05, 0.08, 1.16);
    shade.addColorStop(0, 'rgba(2, 10, 24, 0)');
    shade.addColorStop(0.45, 'rgba(2, 10, 24, 0.3)');
    shade.addColorStop(1, 'rgba(2, 10, 24, 0)');
    ctx.fillStyle = shade;
    ctx.beginPath(); ctx.arc(0, 0, 1.22, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.clip(path);
    enter(form);
    const light = ctx.createRadialGradient(0, 0, 0.3, 0, 0, 1); // More light towards the edge, where one looks through more of it
    light.addColorStop(0, `rgba(${tone}, 0.02)`);
    light.addColorStop(0.72, `rgba(${tone}, 0.055)`);
    light.addColorStop(1, `rgba(${tone}, 0.17)`);
    ctx.fillStyle = light;
    ctx.fillRect(-1.1, -1.1, 2.2, 2.2);
    const spill = ctx.createRadialGradient(0.5, 0.62, 0, 0.5, 0.62, 0.55); // It gathers the light like a lens
    spill.addColorStop(0, 'rgba(236, 255, 250, 0.12)');
    spill.addColorStop(1, 'rgba(236, 255, 250, 0)');
    ctx.fillStyle = spill;
    ctx.fillRect(-1, -1, 2.1, 2.1);
    ctx.restore();
  }
  // panes: where a window is mirrored in it, { x, y, r }
  function drawFront(path, form, { tone, alpha = 1, glow = 0, now, seed = 0, panes = [], wash = 0 }) {
    if (wash) { ctx.fillStyle = `rgba(${tone}, ${wash * alpha})`; ctx.fill(path); } // All of it in that colour
    flow(now);
    const t = now / 1000, turn = seed + 0.11 * sin(t * 0.23 + seed), isLong = form.long > form.wide * 1.02, wide = isLong ? 1.17 : 1.012; // Drawn out it has to reach into all of its corners
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.save();
    ctx.clip(path);
    enter(form);
    ctx.rotate(turn - form.turn);
    ctx.globalAlpha = alpha * (0.92 + 0.08 * glow);
    ctx.drawImage(ball.canvas, -wide, -wide, wide * 2, wide * 2);
    if (glow > 0.02) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha * 0.34 * glow; ctx.drawImage(ball.canvas, -wide, -wide, wide * 2, wide * 2); }
    ctx.restore();
    const rim = round_(form.x, form.y, t * 0.16 + seed, ROUND, form.long);
    ctx.save();
    ctx.clip(path);
    ctx.strokeStyle = rim;
    for (const [line, much] of [...(isLong ? Array.from({ length: 13 }, (_, i) => [92 - i * 6.6, 0.028]) : []), [11, 0.1], [5.5, 0.24]]) { ctx.lineWidth = line; ctx.globalAlpha = alpha * much * (1 + 0.6 * glow); ctx.stroke(path); }
    ctx.globalAlpha = alpha * 0.92;
    for (const { x, y, r } of panes) ctx.drawImage(gloss(), x - r, y - r, r * 2, r * 2);
    ctx.restore();
    ctx.strokeStyle = `rgba(${tone}, 0.5)`;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3.4;
    ctx.stroke(path);
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.7;
    ctx.stroke(path);
    ctx.restore();
  }

  return { prepare, flow, outline, ring, formOf, drawBack, drawFront, around: round_, ROUND };
})();

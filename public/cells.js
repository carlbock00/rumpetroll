// How living cells look: their skin and what swims inside it, hairs, armour, stingers and
// jobs, bacteria, and the big moments: dividing, turning into a cell, hibernating and being
// born. Everything is drawn over the sea with see-through layers. Loaded before game.js.
const Cells = (() => {
  const { sin, cos, min, max, exp, hypot, atan2, sqrt, abs, floor, round, PI } = Math;
  const TAU = PI * 2;
  const SUN = { x: cos(-PI * 0.62), y: sin(-PI * 0.62) }; // Towards the light: up, a little to the left
  const BALL = 0.925;        // A cell pulled into a ball, in radii
  const SPLIT_TIME = 3200;   // How long dividing takes
  const SNAP = 0.8;          // ...when the two let go of each other
  const APART = 2 * Math.SQRT2 * BALL; // ...and how far apart they are then, in radii
  const HIDE = 0.19;         // How far the shared skin of a body reaches beyond its cells, in radii
  const BIRTH_TIME = 1500;   // The cocoon bursting open while the newborn squeezes out through the skin
  const GROWN_TIME = 1100;   // The flash when a tadpole has become a cell

  const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rise = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }; // 0 up to a, 1 from b on
  const rgba = (rgb, alpha) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
  const hashOf = (id) => [...String(id)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261 | 0) >>> 0;
  function dice(seed) {
    let s = seed | 0;
    return () => {
      s = s + 0x6D2B79F5 | 0;
      let t = Math.imul(s ^ s >>> 15, 1 | s);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // ---------- Colours ----------
  const OWN = { deep: [10, 42, 82], body: [48, 130, 182], light: [150, 224, 250], skin: [208, 244, 255], core: [156, 112, 240] };
  const WILD = { deep: [40, 28, 44], body: [124, 98, 118], light: [206, 184, 200], skin: [236, 218, 226], core: [222, 62, 82] };
  const tints = new Map();
  function tintOf(entity, isMe, isNPC) {
    const wild = isNPC && !entity.isIdlePlayer && !entity.variant;
    const key = `${isMe ? 'me' : wild ? 'wild' : entity.color}${entity.variant || ''}${entity.job || ''}`;
    let tint = tints.get(key);
    if (tint) return tint;
    if (isMe) tint = OWN;
    else if (wild) tint = WILD;
    else {
      const rgb = inWater(lookRgb(entity.color || '#4a5a6a'));
      tint = { deep: mixRgb(rgb, [8, 24, 50], 0.74), body: mixRgb(rgb, [60, 130, 175], 0.3), light: mixRgb(rgb, LIGHT, 0.6), skin: mixRgb(rgb, LIGHT, 0.75), core: entity.variant === 'boss' ? [255, 176, 70] : mixRgb(rgb, [60, 118, 208], 0.7) };
    }
    if (JOB_COLORS[entity.job]) {
      const rgb = JOB_COLORS[entity.job].split(',').map(Number);
      tint = { deep: mixRgb(tint.deep, mixRgb(rgb, [8, 20, 40], 0.72), 0.7), body: mixRgb(tint.body, rgb, 0.7), light: mixRgb(rgb, LIGHT, 0.6), skin: mixRgb(rgb, LIGHT, 0.75), core: tint.core };
    }
    tints.set(key, tint);
    return tint;
  }

  // ---------- Pictures made once ----------
  // Worked out point by point; x and y run from -1 to 1
  const pixels = (key, size, shade) => lookSprite(key, size, (g, c) => {
    const image = g.createImageData(size, size);
    for (let j = 0, i = 0; j < size; j++) for (let k = 0; k < size; k++, i += 4) {
      const [red, green, blue, alpha] = shade((k + 0.5) / c - 1, (j + 0.5) / c - 1);
      image.data.set([red, green, blue, alpha * 255], i);
    }
    g.putImageData(image, 0, 0);
  });
  // The light on a round, clear body: a broad sheen, a bright crescent, and light coming out again at the far side
  const sheen = () => pixels('sheen', 160, (x, y) => {
    const r = hypot(x, y), d = (x * SUN.x + y * SUN.y) / (r || 1), towards = x * SUN.x + y * SUN.y;
    const side = x * SUN.y - y * SUN.x;
    const broad = 0.3 * rise(-0.15, 0.95, towards) * rise(1.02, 0.7, r);
    const crescent = 0.95 * exp(-(((r - 0.755) / 0.062) ** 2)) * rise(0.62, 0.97, d);
    const glint = 0.9 * exp(-((towards - 0.56) ** 2 + (side - 0.42) ** 2) / 0.0042);
    const far = 0.42 * exp(-(((r - 0.8) / 0.12) ** 2)) * rise(0.45, 0.98, -d);
    const white = broad + crescent + glint, all = white + far;
    const cool = far / (all || 1);
    return [lerp(255, 150, cool), lerp(255, 236, cool), 255, min(1, all)];
  });
  // What fills a cell: threads that hold it up, and grains
  const plasma = (v) => lookSprite(`plasma${v}`, 160, (g, c) => {
    const roll = dice(v * 97 + 5);
    g.translate(c, c);
    g.lineCap = 'round';
    for (let i = 0; i < 34; i++) {
      const a = roll() * TAU, b = a + (roll() - 0.5) * 1.5, from = c * (0.28 + 0.2 * roll()), to = c * (0.62 + 0.34 * roll()), m = (a + b) / 2 + (roll() - 0.5) * 0.7;
      g.beginPath();
      g.moveTo(cos(a) * from, sin(a) * from);
      g.quadraticCurveTo(cos(m) * (from + to) / 2, sin(m) * (from + to) / 2, cos(b) * to, sin(b) * to);
      g.strokeStyle = `rgba(255, 255, 255, ${0.06 + 0.16 * roll()})`;
      g.lineWidth = 0.7 + roll() * 1.1;
      g.stroke();
    }
    for (let i = 0; i < 80; i++) {
      const a = roll() * TAU, d = c * 0.95 * sqrt(roll());
      g.beginPath();
      g.arc(cos(a) * d, sin(a) * d, 0.7 + 1.9 * roll() ** 3, 0, TAU);
      g.fillStyle = `rgba(255, 255, 255, ${0.14 + 0.5 * roll() ** 2})`;
      g.fill();
    }
    g.globalCompositeOperation = 'destination-in';
    const fade = g.createRadialGradient(0, 0, c * 0.7, 0, 0, c);
    fade.addColorStop(0, 'rgba(0, 0, 0, 1)');
    fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = fade;
    g.fillRect(-c, -c, c * 2, c * 2);
  });
  // A nucleus: a dark ball with a bright double skin full of pores
  const coreBall = (rgb) => pixels(`core${rgb}`, 128, (x, y) => {
    const r = hypot(x, y) / 0.8, a = atan2(y, x), towards = (x * SUN.x + y * SUN.y) / 0.8;
    if (r > 1.25) return [0, 0, 0, 0];
    const dark = mixRgb(rgb, [16, 10, 46], 0.72), bright = mixRgb(rgb, LIGHT, 0.55);
    if (r > 1.02) return [...dark, 0.42 * rise(1.25, 1.0, r)]; // Its shade on what lies below
    const wall = exp(-(((r - 0.93) / 0.055) ** 2)) * (0.72 + 0.28 * sin(a * 16)), inner = exp(-(((r - 0.8) / 0.04) ** 2)) * 0.4;
    const lit = clamp(0.36 + 0.55 * towards + 0.5 * r ** 5);
    let c = mixRgb(dark, rgb, lit);
    c = mixRgb(c, bright, min(1, wall + inner));
    const glint = exp(-((x - SUN.x * 0.42) ** 2 + (y - SUN.y * 0.42) ** 2) / 0.016);
    return [...mixRgb(c, LIGHT, glint * 0.75), (0.82 + 0.16 * r) * rise(1.04, 0.98, r)];
  });
  // Threads of DNA, loosely wound
  const threads = (v) => lookSprite(`threads${v}`, 128, (g, c) => {
    const roll = dice(v * 31 + 9);
    g.translate(c, c);
    g.lineWidth = 2.6;
    g.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const a = 2 + floor(roll() * 3), b = 3 + floor(roll() * 3), s = roll() * TAU, turn = roll() * TAU;
      g.beginPath();
      for (let i = 0; i <= 90; i++) {
        const u = i / 90 * TAU, x = sin(a * u + s) * c * 0.56, y = cos(b * u) * c * 0.34;
        g[i ? 'lineTo' : 'moveTo'](x * cos(turn) - y * sin(turn), x * sin(turn) + y * cos(turn));
      }
      g.strokeStyle = `rgba(255, 236, 255, ${0.34 + 0.16 * k})`;
      g.stroke();
    }
  });
  // A mitochondrion: a bean with a folded skin inside
  const mito = () => lookSprite('mito', 128, (g, c) => {
    g.translate(c, c);
    const bean = (k) => { g.beginPath(); g.ellipse(0, 0, c * 0.88 * k, c * 0.5 * k, 0, 0, TAU); };
    bean(1);
    const inside = g.createLinearGradient(0, -c * 0.5, 0, c * 0.5);
    inside.addColorStop(0, 'rgba(255, 190, 120, 0.95)');
    inside.addColorStop(0.45, 'rgba(226, 104, 74, 0.95)');
    inside.addColorStop(1, 'rgba(120, 34, 60, 0.95)');
    g.fillStyle = inside;
    g.fill();
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i <= 44; i++) {
      const u = i / 44 * 2 - 1, half = c * 0.36 * sqrt(max(0, 1 - (u / 1.02) ** 2));
      g[i ? 'lineTo' : 'moveTo'](u * c * 0.74, clamp(sin(u * 17) * 1.5, -1, 1) * half);
    }
    g.lineWidth = c * 0.13; g.strokeStyle = 'rgba(110, 24, 44, 0.5)'; g.stroke();
    g.lineWidth = c * 0.065; g.strokeStyle = 'rgba(255, 226, 170, 0.95)'; g.stroke();
    bean(0.96);
    g.lineWidth = c * 0.06; g.strokeStyle = 'rgba(255, 214, 170, 0.95)'; g.stroke();
    g.beginPath(); g.ellipse(0, -c * 0.27, c * 0.5, c * 0.08, 0, 0, TAU);
    g.fillStyle = 'rgba(255, 255, 255, 0.3)'; g.fill();
  });
  // A bubble of clear sap
  const bubble = () => pixels('bubble', 64, (x, y) => {
    const r = hypot(x, y) / 0.92;
    if (r > 1.05) return [0, 0, 0, 0];
    const edge = exp(-(((r - 0.92) / 0.09) ** 2)) * 0.85, d = (x * SUN.x + y * SUN.y);
    const glint = exp(-((x - SUN.x * 0.5) ** 2 + (y - SUN.y * 0.5) ** 2) / 0.03);
    return [215, 246, 255, min(1, (0.1 + edge * (0.6 + 0.4 * abs(d)) + glint) * rise(1.05, 0.96, r))];
  });
  // One plate of armour, like the ones some algae grow out of lime: ribs around a cross
  const plate = () => pixels('plate', 96, (x, y) => {
    const u = x / 0.97, v = y / 0.66, r = hypot(u, v), a = atan2(v, u);
    if (r > 1) return [0, 0, 0, 0];
    const rim = exp(-(((r - 0.82) / 0.1) ** 2)), ribs = r > 0.3 && r < 0.78 ? 0.5 + 0.5 * cos(a * 20) : 0;
    const cross = r < 0.34 ? max(exp(-((u / 0.07) ** 2)), exp(-((v / 0.09) ** 2))) : 0;
    const lit = clamp(0.5 + 0.4 * rim + 0.2 * ribs + 0.4 * cross - 0.18 * v - (r > 0.93 ? 0.4 : 0));
    const pearl = mixRgb([255, 226, 238], [206, 236, 255], 0.5 + 0.5 * sin(a * 2 + r * 3));
    return [...mixRgb([74, 92, 124], pearl, lit), rise(1, 0.95, r)];
  });
  const star = () => lookSprite('star', 64, (g, c) => {
    g.translate(c, c);
    for (const [turn, long] of [[0, 1], [PI / 2, 1], [PI / 4, 0.5], [-PI / 4, 0.5]]) {
      g.save();
      g.rotate(turn);
      const ray = g.createLinearGradient(-c * long, 0, c * long, 0);
      ray.addColorStop(0, 'rgba(255, 255, 255, 0)');
      ray.addColorStop(0.5, 'rgba(255, 255, 255, 1)');
      ray.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.fillStyle = ray;
      g.beginPath(); g.ellipse(0, 0, c * long, c * 0.055, 0, 0, TAU); g.fill();
      g.restore();
    }
  });
  function stamp(sprite, x, y, wide, turn = 0, alpha = 1, high = wide) {
    const before = ctx.globalAlpha;
    ctx.globalAlpha = before * clamp(alpha);
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.drawImage(sprite, -wide / 2, -high / 2, wide, high);
    ctx.rotate(-turn);
    ctx.translate(-x, -y);
    ctx.globalAlpha = before;
  }
  // Light added to what is there
  function shine(paint) {
    const before = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    paint();
    ctx.globalCompositeOperation = before;
  }

  // ---------- What each one remembers from picture to picture ----------
  // By id, because others' creatures are new objects every time they are drawn
  const lives = new Map();
  let swept = 0;
  function lifeOf(entity, x, y) {
    const now = performance.now(), key = entity.id ?? entity;
    let life = lives.get(key);
    if (!life) {
      const seed = hashOf(key);
      lives.set(key, life = { at: now, x, y, vx: 0, vy: 0, lagX: 0, lagY: 0, swingX: 0, swingY: 0, sleep: 0, rage: 0, fused: entity.seams ? 1 : 0, beat: seed % 100, seed, inside: insideOf(seed) });
    }
    if (now - swept > 5000) {
      swept = now;
      for (const [id, old] of lives) if (now - old.at > 5000) lives.delete(id);
    }
    const dt = min(0.05, (now - life.at) / 1000);
    if (dt <= 0) return life;
    const far = hypot(x - life.x, y - life.y) > 120; // Moved by hand, not swimming
    const wantX = far ? 0 : (x - life.x) / dt, wantY = far ? 0 : (y - life.y) / dt, ease = 1 - exp(-dt * 12);
    life.vx += (wantX - life.vx) * ease;
    life.vy += (wantY - life.vy) * ease;
    // Its inside is jelly: it lags behind, and swings past the middle when the cell stops
    const speed = hypot(life.vx, life.vy) || 1, lag = min(0.24 * entity.radius, speed * 0.045);
    for (let left = dt; left > 0; left -= 0.012) {
      const step = min(left, 0.012);
      life.swingX += ((-life.vx / speed * lag - life.lagX) * 95 - life.swingX * 6.5) * step;
      life.swingY += ((-life.vy / speed * lag - life.lagY) * 95 - life.swingY * 6.5) * step;
      life.lagX += life.swingX * step;
      life.lagY += life.swingY * step;
    }
    life.beat += dt * (3.6 + speed * 0.05);
    const toward = (from, to, rate) => from + (to - from) * (1 - exp(-dt * rate));
    life.sleep = toward(life.sleep, entity.isHibernating || (entity.act?.[0] === 'sleep' && !entity.isIdlePlayer) ? 1 : 0, 3);
    life.rage = toward(life.rage, entity.isSprinting ? 1 : 0, 7);
    life.fused = toward(life.fused, entity.seams ? 1 : 0, 6); // Its skin becoming part of the body's
    Object.assign(life, { at: now, x, y });
    return life;
  }
  const insideOf = (seed) => {
    const roll = dice(seed);
    return {
      plasma: floor(roll() * 3), way: roll() < 0.5 ? -1 : 1,
      core: { a: roll() * TAU, d: 0.05 + roll() * 0.11 },
      mitos: Array.from({ length: 3 }, (_, i) => ({ a: (i + roll() * 0.6) / 3 * TAU, d: 0.56 + roll() * 0.1, turn: roll() * TAU, size: 0.34 + roll() * 0.1 })),
      bubbles: Array.from({ length: 4 }, () => ({ a: roll() * TAU, d: 0.4 + roll() * 0.34, size: 0.12 + roll() * 0.14 }))
    };
  };

  // What a creature is in the middle of. Its owner knows when that began; for others'
  // creatures it is carried on from what was last heard about it
  function ownAct(entity) {
    if (entity.isHibernating) return ['sleep', entity.hibernationStartTime, hibernationDuration(entity), entity.offspring === 'bacteria' ? 1 : 0, hasTech('twins') ? 2 : 1];
    if (entity.isSplitting) return ['split', entity.splitStartTime, SPLIT_TIME, axisOf(entity), entity.splitChild, entity.splitStays ? 1 : 0];
    if (entity.isTransforming) return ['turn', entity.transformationStartTime, TRANSFORMATION_DURATION];
    const now = Date.now(), birth = entity.gaveBirth;
    if (birth && now - birth.at < BIRTH_TIME) return ['birth', birth.at, BIRTH_TIME, birth.angle, birth.count, birth.size];
    if (now - entity.grownAt < GROWN_TIME) return ['grown', entity.grownAt, GROWN_TIME];
    return null;
  }
  function actOf(entity, life) {
    const now = Date.now(), own = ownAct(entity);
    if (own) return { kind: own[0], p: clamp((now - own[1]) / own[2]), time: own[2], a: own[3], b: own[4], c: own[5] };
    if (!entity.act || entity.isIdlePlayer) { life.heard = null; return null; }
    const [kind, p, time, a, b, c] = entity.act;
    if (life.heard !== entity.act) { // News comes late, and more than once: the earliest start it allows is the right one
      const began = now - p * time;
      life.began = life.heard?.[0] === kind && began - life.began < 700 ? min(life.began, began) : began;
      life.heard = entity.act;
    }
    return { kind, p: clamp((now - life.began) / time), time, a, b, c };
  }
  // The same, as others are told about it
  function report(entity) {
    const own = ownAct(entity);
    return own && [own[0], round(clamp((Date.now() - own[1]) / own[2]) * 1000) / 1000, ...own.slice(2)];
  }

  // ---------- Skins ----------
  const RING = 48;
  // How far the skin is from the middle in each direction, in radii: eight sides, soft when alone,
  // straight when joined (square: 0 to 1). A long side points to the front. See FLAT in bodies.js
  const SOFT = Array.from({ length: RING }, (_, i) => {
    let sum = 0;
    for (let k = 0; k < 8; k++) sum += max(0, cos(i / RING * TAU - k * PI / 4) / (k % 2 ? 0.93 : 0.885)) ** 17;
    return 1 / sum ** (1 / 17);
  });
  const HARD = Array.from({ length: RING }, (_, i) => {
    const a = i / RING * TAU, off = (k) => cos(a - k * PI / 4);
    return min(...Array.from({ length: 8 }, (_, k) => (off(k) > 0.1 ? (k % 2 ? CORNER : FLAT) / off(k) : 9)));
  });
  // Does the skin of a joined cell face the water there? part: how far round from its front, 0 to 1.
  // A corner does if neither of the sides next to it is joined
  function isBare(seams, part) {
    if (!seams) return true;
    const u = part * 4, side = round(u), off = u - side;
    return !seams[side % 4] && (abs(off) < 0.3 || !seams[(side + (off > 0 ? 1 : 3)) % 4]);
  }

  // The points of a skin around (cx, cy). ball: 0 eight sides, 1 a ball; tips: { a, k, wide } drawn out that way
  function skinPoints(R, turn, { life = null, t = 0, ball = 0, calm = 0, square = 0, tips = [], cx = 0, cy = 0 } = {}) {
    const points = new Float32Array(RING * 2), s = life ? life.seed % 628 / 100 : 0, wild = (1 - calm) * (1 - square);
    for (let i = 0; i < RING; i++) {
      const a = i / RING * TAU, w = a + turn;
      let r = lerp(lerp(SOFT[i], BALL, ball), HARD[i], square);
      if (square < 1) {
        r *= 1 + wild * (0.013 * sin(3 * a + 1.3 * t + s) + 0.01 * sin(4 * a - 1.1 * t + 2 * s) + 0.006 * sin(7 * a + 2.3 * t + 3 * s));
        if (life) r += 0.4 * (1 - square) * (life.lagX * cos(w) + life.lagY * sin(w)) / R;
        for (const tip of tips) { const off = atan2(sin(w - tip.a), cos(w - tip.a)); r *= 1 + tip.k * exp(-((off / tip.wide) ** 2)); }
      }
      points[i * 2] = cx + cos(w) * r * R;
      points[i * 2 + 1] = cy + sin(w) * r * R;
    }
    return points;
  }
  // Two balls of radius r, each `half` from the middle, still in one skin: it narrows between them until it closes
  function pinchedPoints(r, half, axis, cx, cy) {
    const n = 64, points = new Float32Array(n * 2), k = half / (Math.SQRT2 * r), q = (r * lerp(Math.SQRT1_2, 1, k)) ** 2;
    let near = half, far = half + r * 2;
    for (let i = 0; i < 22; i++) { const u = (near + far) / 2; if (q / (u - half) ** 2 + q / (u + half) ** 2 > 1) near = u; else far = u; }
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU, u = cos(a) * near, A = (u - half) ** 2, B = (u + half) ** 2, b = A + B - 2 * q;
      const v = sqrt(max(0, (-b + sqrt(max(0, b * b - 4 * (A * B - q * (A + B))))) / 2)) * (sin(a) < 0 ? -1 : 1);
      points[i * 2] = cx + u * cos(axis) - v * sin(axis);
      points[i * 2 + 1] = cy + u * sin(axis) + v * cos(axis);
    }
    return points;
  }
  function loop(points) {
    const path = new Path2D(), n = points.length, half = (i) => [(points[i] + points[(i + 2) % n]) / 2, (points[i + 1] + points[(i + 3) % n]) / 2];
    path.moveTo(...half(n - 2));
    for (let i = 0; i < n; i += 2) path.quadraticCurveTo(points[i], points[i + 1], ...half(i));
    path.closePath();
    return path;
  }

  // Hairs that beat in waves running around the cell, and trail when it swims
  function cilia(points, R, tint, life, t, { count = 66, long = 0.17, seams = null, alpha = 1 } = {}) {
    if (long * R < 0.8 || alpha <= 0) return;
    const thick = new Path2D(), fine = new Path2D(), n = points.length / 2, speed = hypot(life.vx, life.vy), trail = min(1, speed / 110) * 0.5;
    const dx = life.vx / (speed || 1), dy = life.vy / (speed || 1);
    for (let i = 0; i < count; i++) {
      if (!isBare(seams, i / count)) continue; // None between joined cells
      const f = (i + 0.4 * sin(i * 7.3 + life.seed)) / count * n, k = ((floor(f) % n) + n) % n, part = f - floor(f), m = (k + 1) % n;
      const x = lerp(points[k * 2], points[m * 2], part), y = lerp(points[k * 2 + 1], points[m * 2 + 1], part);
      const tx = points[m * 2] - points[k * 2], ty = points[m * 2 + 1] - points[k * 2 + 1], size = hypot(tx, ty) || 1;
      const ax = tx / size, ay = ty / size, L = R * long * (0.75 + 0.35 * sin(i * 12.9 + life.seed));
      const wave = sin(life.beat * 1.7 - i * 0.62) * 0.42 + sin(t * 1.4 + i) * 0.08;
      const bx = x - ay * -1 * L * 0.55 + ax * wave * L * 0.12, by = y - ax * L * 0.55 + ay * wave * L * 0.12;
      const ex = x + ay * L + ax * wave * L - dx * trail * L, ey = y - ax * L + ay * wave * L - dy * trail * L;
      thick.moveTo(x, y); thick.lineTo(bx, by);
      fine.moveTo(x, y); fine.quadraticCurveTo(bx, by, ex, ey);
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = max(1.1, R * 0.045);
    ctx.strokeStyle = rgba(tint.light, 0.4 * alpha);
    ctx.stroke(thick);
    ctx.lineWidth = max(0.7, R * 0.024);
    ctx.strokeStyle = rgba(tint.skin, 0.75 * alpha);
    ctx.stroke(fine);
  }

  // Clear jelly inside a skin: darker in the middle, glowing towards the edge. Leaves the skin as clip
  function jelly(path, R, tint, { cx = 0, cy = 0, clear = 0.66 } = {}) {
    const fill = ctx.createRadialGradient(cx - SUN.x * R * 0.3, cy - SUN.y * R * 0.3, 0, cx, cy, R * 1.05);
    fill.addColorStop(0, rgba(mixRgb(tint.deep, tint.body, 0.35), clear));
    fill.addColorStop(0.6, rgba(mixRgb(tint.deep, tint.body, 0.62), clear + 0.08));
    fill.addColorStop(1, rgba(tint.body, 0.92));
    ctx.fillStyle = fill;
    ctx.fill(path);
    ctx.save();
    ctx.clip(path);
    for (const [wide, alpha] of [[0.62, 0.1], [0.36, 0.13], [0.17, 0.2]]) {
      ctx.lineWidth = R * wide;
      ctx.strokeStyle = rgba(tint.light, alpha);
      ctx.stroke(path);
    }
  }
  // The skin itself: a soft halo, a pale band, and a fine line with the colours of a soap bubble
  function rim(path, R, tint, { cx = 0, cy = 0, reach = R, alpha = 1 } = {}) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = R * 0.24;
    ctx.strokeStyle = rgba(tint.light, 0.1 * alpha);
    ctx.stroke(path);
    ctx.lineWidth = max(1.6, R * 0.085);
    ctx.strokeStyle = rgba(tint.light, 0.5 * alpha);
    ctx.stroke(path);
    const line = ctx.createLinearGradient(cx + SUN.x * reach, cy + SUN.y * reach, cx - SUN.x * reach, cy - SUN.y * reach);
    line.addColorStop(0, rgba(mixRgb(tint.skin, LIGHT, 0.8), 0.98 * alpha));
    line.addColorStop(0.4, rgba(mixRgb(tint.skin, [255, 190, 240], 0.3), 0.7 * alpha));
    line.addColorStop(0.7, rgba(mixRgb(tint.skin, [150, 160, 255], 0.5), 0.55 * alpha));
    line.addColorStop(1, rgba(mixRgb(tint.skin, [170, 255, 230], 0.6), 0.85 * alpha));
    ctx.lineWidth = max(0.9, R * 0.034);
    ctx.strokeStyle = line;
    ctx.stroke(path);
  }

  // ---------- Inside ----------
  function nucleus(x, y, size, tint, t, seed, alpha = 1) {
    if (alpha <= 0.01) return;
    drawGlow(x, y, size * 1.9, tint.core.join(', '), 0.42 * alpha);
    stamp(coreBall(tint.core), x, y, size * 2.5, 0, alpha);
    shine(() => {
      stamp(threads(seed % 3), x, y, size * 1.9, t * 0.12 + seed, 0.5 * alpha);
      stamp(threads((seed + 1) % 3), x, y, size * 1.7, -t * 0.09, 0.32 * alpha);
    });
    drawGlow(x + size * 0.22, y + size * 0.14, size * 0.42, '255, 214, 246', 0.85 * alpha);
  }

  // The living inside of a cell around (cx, cy)
  function contents(R, turn, life, tint, t, { cx = 0, cy = 0, alpha = 1, core = 1, job = null } = {}) {
    if (alpha <= 0.01) return;
    const { inside, seed } = life, ox = cx + life.lagX, oy = cy + life.lagY, flow = t * 0.055 * inside.way;
    stamp(plasma(inside.plasma), cx + life.lagX * 0.5, cy + life.lagY * 0.5, R * 1.72, turn + flow, 0.62 * alpha);
    stamp(plasma((inside.plasma + 1) % 3), cx + life.lagX * 0.8, cy + life.lagY * 0.8, R * 1.5, turn - flow * 0.7, 0.42 * alpha);
    for (const b of inside.bubbles) {
      const a = b.a + turn + flow * 1.3, d = b.d * R * (1 + 0.05 * sin(t * 0.8 + b.a * 5));
      stamp(bubble(), ox + cos(a) * d, oy + sin(a) * d, b.size * R * 2, 0, 0.72 * alpha);
    }
    for (const m of inside.mitos) {
      const a = m.a + turn + flow, d = m.d * R * (1 + 0.04 * sin(t * 0.6 + m.a * 3));
      stamp(mito(), ox + cos(a) * d, oy + sin(a) * d, m.size * R * (job ? 0.8 : 1), m.turn + turn + sin(t * 0.7 + m.a) * 0.25, (job ? 0.55 : 0.85) * alpha);
    }
    const a = (job ? 2.5 : inside.core.a) + turn, d = (job ? 0.6 : inside.core.d) * R;
    nucleus(ox + cos(a) * d, oy + sin(a) * d, R * (job ? 0.17 : 0.33), tint, t, seed, core * alpha);
  }

  // What it has eaten, each in its own little bubble
  function meals(entity, R, turn, life, t) {
    if (!(entity.food > 0) || entity.job === 'storage') return;
    const n = min(15, Math.ceil(entity.food / 3));
    for (let i = 0; i < n; i++) {
      const a = i * 2.4 + life.seed + turn + t * 0.07 * life.inside.way, d = R * (0.46 + 0.27 * ((i * 0.618) % 1));
      const x = life.lagX * 0.8 + cos(a) * d, y = life.lagY * 0.8 + sin(a) * d + sin(t * 1.6 + i * 2) * R * 0.012;
      drawGlow(x, y, R * 0.2, '170, 255, 205', 0.7);
      ctx.beginPath();
      ctx.arc(x, y, R * 0.055, 0, TAU);
      ctx.fillStyle = 'rgba(232, 255, 236, 0.95)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, R * 0.1, 0, TAU);
      ctx.strokeStyle = 'rgba(214, 255, 236, 0.35)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  }

  // ---------- Jobs: what fills a cell that has one ----------
  function organ(entity, R, turn, t, life) {
    const x = life.lagX * 0.6, y = life.lagY * 0.6;
    ctx.save();
    ctx.translate(x, y);
    ctx.lineCap = ctx.lineJoin = 'round';
    if (entity.job === 'storage') {
      // A great drop of sap, as full as it looks
      const share = clamp(((entity.food || 0) + Structures.itemsIn(entity)) / (Structures.grown(entity, 'room') || 150)), r = R * 0.62, top = lerp(r * 0.98, -r, share);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
      ctx.fillStyle = 'rgba(8, 40, 66, 0.55)'; ctx.fill();
      ctx.save();
      ctx.clip();
      const sap = ctx.createLinearGradient(0, top, 0, r);
      sap.addColorStop(0, 'rgba(186, 255, 222, 0.9)');
      sap.addColorStop(0.25, 'rgba(92, 224, 186, 0.8)');
      sap.addColorStop(1, 'rgba(22, 118, 128, 0.85)');
      ctx.fillStyle = sap;
      ctx.beginPath();
      ctx.moveTo(-r, r);
      for (let i = 0; i <= 12; i++) ctx.lineTo(-r + i / 6 * r, top + sin(i * 0.9 + t * 1.8) * r * 0.05 - life.lagX * (i / 6 - 1) * 0.6);
      ctx.lineTo(r, r);
      ctx.fill();
      for (let i = 0; i < share * 12; i++) {
        const px = sin(i * 2.4 + t * 0.21) * r * 0.72, py = lerp(r * 0.8, top + r * 0.14, (i * 0.618 + t * 0.03) % 1);
        drawGlow(px, py, R * 0.15, '226, 255, 214', 0.95);
      }
      ctx.restore();
      stamp(bubble(), 0, 0, r * 2.16, 0, 0.95);
    } else if (entity.job === 'power') {
      // One huge mitochondrion; sparks leave it while it works, or has some ATP
      const live = (entity.atp || 0) > 0 || !!entity.jobBusy, pulse = 0.5 + 0.5 * sin(t * 3.4);
      drawGlow(0, 0, R * (0.95 + 0.1 * pulse), '255, 150, 60', live ? 0.45 + 0.25 * pulse : 0.2);
      stamp(mito(), 0, 0, R * 1.3, turn - 0.4 + sin(t * 0.8) * 0.06, live ? 1 : 0.8);
      if (live) shine(() => {
        for (let i = 0; i < 6; i++) {
          const go = (t * 0.55 + i / 6) % 1, a = i * 2.4 + floor(t * 0.55 + i / 6) * 1.9;
          stamp(star(), cos(a) * R * (0.3 + 0.6 * go), sin(a) * R * (0.3 + 0.6 * go), R * 0.34 * sin(go * PI), t + i, sin(go * PI));
          drawGlow(cos(a) * R * (0.3 + 0.6 * go), sin(a) * R * (0.3 + 0.6 * go), R * 0.13, '255, 214, 120', sin(go * PI));
        }
      });
    } else if (entity.job === 'ribo') {
      // Ribosomes read their way along a thread, each spinning out a chain
      ctx.rotate(turn);
      const at = (u) => [u * R, sin(u * 5 + t * 0.9) * R * 0.12 + u * R * 0.1];
      ctx.beginPath();
      for (let i = 0; i <= 26; i++) ctx[i ? 'lineTo' : 'moveTo'](...at(-0.78 + i * 0.06));
      ctx.strokeStyle = 'rgba(255, 214, 120, 0.3)'; ctx.lineWidth = R * 0.12; ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 238, 190, 0.95)'; ctx.lineWidth = R * 0.036; ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const go = (t * 0.06 + i / 3) % 1, [px, py] = at(lerp(-0.7, 0.7, go)), seen = rise(0, 0.1, go) * rise(1, 0.9, go);
        ctx.globalAlpha = seen;
        for (let k = 1; k <= 3 + go * 7; k++) {
          ctx.beginPath(); ctx.arc(px + sin(k * 0.9 + t + i) * R * 0.07, py - R * (0.17 + k * 0.052), R * 0.038, 0, TAU);
          ctx.fillStyle = `hsl(${(k * 47 + i * 90) % 360}, 85%, 80%)`; ctx.fill();
        }
        for (const [oy, size, light, dark] of [[0.1, 0.15, '236, 214, 255', '112, 74, 190'], [-0.07, 0.21, '248, 236, 255', '138, 94, 214']]) {
          const ball = ctx.createRadialGradient(px - size * R * 0.3, py + oy * R - size * R * 0.4, 0, px, py + oy * R, size * R);
          ball.addColorStop(0, `rgba(${light}, 1)`);
          ball.addColorStop(1, `rgba(${dark}, 0.95)`);
          ctx.fillStyle = ball;
          ctx.beginPath(); ctx.ellipse(px, py + oy * R, size * R * 1.15, size * R * 0.8, 0, 0, TAU); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    } else if (Structures.isWorkshop(entity)) {
      Workshops.draw(entity, R, turn, t);
    } else if (entity.job === 'collector') {
      collar(R, turn, t, life);
    } else if (entity.job === 'gland') {
      // A sac of toxin fed by six smaller ones
      const loaded = (entity.atp || 0) >= 1, pulse = 0.5 + 0.5 * sin(t * 2.6);
      const ball = (px, py, r, full) => {
        const fill = ctx.createRadialGradient(px + SUN.x * r * 0.4, py + SUN.y * r * 0.4, 0, px, py, r);
        fill.addColorStop(0, full ? 'rgba(250, 255, 190, 1)' : 'rgba(150, 176, 110, 0.9)');
        fill.addColorStop(0.5, full ? 'rgba(190, 240, 70, 0.95)' : 'rgba(84, 112, 60, 0.9)');
        fill.addColorStop(1, full ? 'rgba(66, 130, 30, 0.95)' : 'rgba(34, 54, 36, 0.9)');
        ctx.fillStyle = fill;
        ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
      };
      if (loaded) drawGlow(0, 0, R * (0.85 + 0.12 * pulse), '206, 255, 90', 0.5 + 0.2 * pulse);
      for (let i = 0; i < 6; i++) {
        const a = turn + TAU / 6 * (i + 0.5), px = cos(a) * R * 0.56, py = sin(a) * R * 0.56;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(px, py);
        ctx.strokeStyle = loaded ? 'rgba(214, 255, 120, 0.7)' : 'rgba(120, 150, 90, 0.55)'; ctx.lineWidth = R * 0.055; ctx.stroke();
        ball(px, py, R * (0.13 + (loaded ? 0.015 * sin(t * 3 + i) : 0)), loaded);
      }
      ball(0, 0, R * (0.29 + (loaded ? 0.02 * pulse : 0)), loaded);
      stamp(bubble(), 0, 0, R * 0.62, 0, 0.8);
    }
    ctx.restore();
  }

  // ---------- The collar cell ----------
  // A ring of fine fingers around a whip that beats. While it filters the whip stirs up the water, and plankton is drawn in
  // from all around and slips through between the fingers. With nothing to filter, or no more room, it is folded up and still
  function stirs(entity, life) {
    const now = performance.now();
    if (now > (life.looksAt || 0)) {
      life.looksAt = now + 400;
      life.isFiltering = Landmarks.ventFiltering(entity.x, entity.y) > 0.02 && !entity.isHibernating && storedIn(entity) < storageOf(entity);
    }
    const passed = clamp((now - (life.stirredAt || now)) / 1000, 0, 0.1);
    life.stirredAt = now;
    life.filters = lerp(life.filters ?? (life.isFiltering ? 1 : 0), life.isFiltering ? 1 : 0, 1 - exp(-passed * 2.2));
    life.whip = (life.whip || life.seed % 6) + passed * (0.35 + 5.2 * life.filters);
    const has = floor(entity.food || 0);
    if (has > (life.had ?? has)) life.gulpAt = now; // Another one is in
    life.had = has;
    return life.filters;
  }
  function collar(R, turn, t, life) {
    const on = life.filters || 0, fingers = 28, out = lerp(0.56, 0.83, on), gulp = clamp(1 - (performance.now() - (life.gulpAt ?? -1e9)) / 600);
    const hollow = ctx.createRadialGradient(0, 0, 0, 0, 0, R * out);
    hollow.addColorStop(0, `rgba(210, 255, 236, ${0.34 + 0.4 * gulp})`);
    hollow.addColorStop(0.5, 'rgba(96, 204, 180, 0.26)');
    hollow.addColorStop(1, 'rgba(96, 204, 180, 0)');
    ctx.fillStyle = hollow;
    ctx.beginPath(); ctx.arc(0, 0, R * out, 0, TAU); ctx.fill();
    const ring = [new Path2D(), new Path2D()];
    for (let i = 0; i < fingers; i++) { // They sway as the water runs through, one after the other
      const a = turn + i / fingers * TAU, wave = on * 0.13 * sin(life.whip * 0.9 - a * 3), lean = 0.10 + 0.20 * on + wave, tip = R * (out + 0.03 * sin(i * 5.1) + 0.04 * on * sin(life.whip * 0.9 - a * 3));
      ring[i % 2].moveTo(cos(a) * R * 0.37, sin(a) * R * 0.37);
      ring[i % 2].quadraticCurveTo(cos(a + lean * 0.2) * R * 0.64, sin(a + lean * 0.2) * R * 0.64, cos(a + lean) * tip, sin(a + lean) * tip);
    }
    for (const [wide, style] of [[0.075, 'rgba(8, 54, 62, 0.55)'], [0.042, 'rgba(206, 255, 238, 0.92)']]) for (const path of ring) { ctx.lineWidth = R * wide; ctx.strokeStyle = style; ctx.stroke(path); }
    ctx.beginPath(); ctx.arc(0, 0, R * 0.37, 0, TAU);
    ctx.lineWidth = R * 0.07; ctx.strokeStyle = 'rgba(126, 232, 206, 0.9)'; ctx.stroke();
    const whip = new Path2D(); // Seen from above it winds outwards
    for (let k = 0; k <= 14; k++) { const u = k / 14, a = -life.whip + u * 3.4 + 0.35 * sin(life.whip * 1.7 - u * 5), d = R * u * lerp(0.44, 0.72, on); whip[k ? 'lineTo' : 'moveTo'](cos(a) * d, sin(a) * d); }
    for (const [wide, style] of [[0.11, 'rgba(8, 54, 62, 0.5)'], [0.062, 'rgba(255, 255, 255, 0.95)']]) { ctx.lineWidth = R * wide; ctx.strokeStyle = style; ctx.stroke(whip); }
    if (gulp) drawGlow(0, 0, R * (0.7 + 0.4 * (1 - gulp)), '180, 255, 214', 0.8 * gulp);
  }
  // Over its skin: what it draws in, faster and faster, in a long bend
  function drawnIn(R, life, t) {
    const on = life.filters || 0, count = 11;
    if (on < 0.03) return;
    for (let i = 0; i < count; i++) {
      const at = t * 0.36 + i / count + (life.seed % 89) / 89, n = floor(at), p = at - n, own = (k) => cellRandom(n, i * 7 + k, life.seed % 997), from = own(1) * TAU, far = lerp(2.5, 3.6, own(2));
      const spot = (q) => { const d = R * lerp(far, 0.5, q ** 1.9), a = from + 1.5 * q * q; return [cos(a) * d, sin(a) * d]; };
      const seen = on * rise(0, 0.22, p) * rise(1, 0.94, p), [x, y] = spot(p), [bx, by] = spot(max(0, p - 0.035 - 0.03 * p)), size = lerp(3.7, 2.2, p) * (0.8 + 0.4 * own(3)), rgb = PLANKTON_COLORS[i % PLANKTON_COLORS.length];
      if (seen <= 0.02) continue;
      ctx.globalAlpha = seen * 0.55;
      ctx.lineCap = 'round'; ctx.lineWidth = size * 1.1; ctx.strokeStyle = `rgba(${rgb}, 0.8)`;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(x, y); ctx.stroke();
      ctx.globalAlpha = 1;
      drawGlow(x, y, size * 3.2, rgb, 0.7 * seen);
      drawGlow(x, y, size * 1.2, '245, 255, 240', seen);
    }
  }

  // Walls: layer upon layer, woven and full of pores. Spines grow out of the same shell
  function shell(entity, points, R, turn, tint, t) {
    const at = (k) => { const path = new Path2D(); for (let i = 0; i < points.length; i += 2) path[i ? 'lineTo' : 'moveTo'](points[i] * k, points[i + 1] * k); path.closePath(); return path; };
    ctx.lineCap = ctx.lineJoin = 'round';
    if (entity.job === 'spikes') {
      for (let i = 0; i < 32; i++) {
        if (!isBare(entity.seams, i / 32)) continue;
        const long = i % 2 ? 1.24 : 1.5, a = turn + i / 32 * TAU + sin(t * 0.9 + i) * 0.012, half = i % 2 ? 0.026 : 0.045;
        const spine = ctx.createLinearGradient(cos(a) * R * 0.86, sin(a) * R * 0.86, cos(a) * R * long, sin(a) * R * long);
        spine.addColorStop(0, rgba(mixRgb(tint.body, [255, 120, 140], 0.4), 0.95));
        spine.addColorStop(0.6, 'rgba(255, 224, 226, 0.95)');
        spine.addColorStop(1, 'rgba(255, 255, 255, 1)');
        ctx.fillStyle = spine;
        ctx.beginPath();
        ctx.moveTo(cos(a - half) * R * 0.86, sin(a - half) * R * 0.86);
        ctx.quadraticCurveTo(cos(a - half * 0.3) * R * 1.05, sin(a - half * 0.3) * R * 1.05, cos(a) * R * long, sin(a) * R * long);
        ctx.quadraticCurveTo(cos(a + half * 0.3) * R * 1.05, sin(a + half * 0.3) * R * 1.05, cos(a + half) * R * 0.86, sin(a + half) * R * 0.86);
        ctx.fill();
      }
    }
    for (const [k, wide, rgb, alpha] of [[0.9, 0.2, mixRgb(tint.body, tint.deep, 0.35), 0.95], [0.9, 0.13, mixRgb(tint.body, LIGHT, 0.35), 0.9], [0.985, 0.05, tint.skin, 0.95], [0.81, 0.03, tint.skin, 0.65], [0.7, 0.022, tint.skin, 0.4], [0.6, 0.016, tint.skin, 0.25]]) {
      ctx.lineWidth = R * wide;
      ctx.strokeStyle = rgba(rgb, alpha);
      ctx.stroke(at(k));
    }
    const weave = new Path2D(), n = points.length / 2;
    for (let i = 0; i < n; i++) {
      const x = points[i * 2], y = points[i * 2 + 1], m = (i + 1) % n;
      weave.moveTo(x * 0.85, y * 0.85);
      weave.lineTo(points[m * 2] * 0.955, points[m * 2 + 1] * 0.955);
    }
    ctx.lineWidth = R * 0.022;
    ctx.strokeStyle = rgba(tint.deep, 0.5);
    ctx.stroke(weave);
  }

  // How tightly the plates of a Protector are closed. As its bubble opens they snap shut. Without one every other
  // plate is drawn in, and the rest hang loose
  const SHUTS = 0.35, OPENS = 0.5; // In seconds
  function platesOf(entity, life) {
    if (!entity.hasProtector) return 1;
    const want = Structures.isFrail(entity) ? 0 : 1, now = performance.now(), passed = min(0.1, (now - (life.platesAt ?? now)) / 1000);
    life.platesAt = now;
    life.plates = life.plates === undefined ? want : clamp(life.plates + (want ? passed / SHUTS : -passed / OPENS));
    return life.plates ** 2 * (3 - 2 * life.plates);
  }
  // What shows between them: soft and pink
  const RAW = [255, 146, 160];
  const soften = (tint, by) => ({ ...tint, body: mixRgb(tint.body, [214, 104, 134], 0.62 * by), light: mixRgb(tint.light, RAW, 0.7 * by), skin: mixRgb(tint.skin, [255, 178, 186], 0.75 * by) });

  // Overlapping plates all along the skin that faces the water
  function armour(entity, points, R, turn, shut, t) {
    const n = points.length / 2, count = 16, spiky = hasPerk(entity, 'spicules'), loose = 1 - shut;
    for (const start of [0, 1]) for (let i = start; i < count; i += 2) {
      if (!isBare(entity.seams, i / count) || (start && shut < 0.03)) continue;
      const f = i / count * n, k = floor(f), m = (k + 1) % n, part = f - k;
      const x = lerp(points[k * 2], points[m * 2], part), y = lerp(points[k * 2 + 1], points[m * 2 + 1], part), a = atan2(y, x);
      if (spiky) {
        ctx.beginPath();
        ctx.moveTo(x - sin(a) * R * 0.05, y + cos(a) * R * 0.05);
        ctx.lineTo(x * 1.3, y * 1.3);
        ctx.lineTo(x + sin(a) * R * 0.05, y - cos(a) * R * 0.05);
        ctx.fillStyle = 'rgba(238, 246, 255, 0.95)';
        ctx.fill();
      }
      const far = 0.965 + 0.05 * loose, tilt = loose * ((i % 4 ? -1 : 1) * 0.42 + 0.08 * sin(t * 1.9 + i * 1.3));
      stamp(plate(), x * far, y * far, R * (start ? 0.5 * shut : 0.5 - 0.16 * loose), a + PI / 2 + tilt, start ? shut : 1 - 0.16 * loose);
    }
  }

  // Scales of iron, three rows deep, each lying over the gap between two of the next
  const ironScale = () => pixels('ironScale', 64, (x, y) => {
    const v = (y + 0.9) / 1.8, half = 0.86 * (v < 0.45 ? 1 : max(0, 1 - ((v - 0.45) / 0.56) ** 2.2) ** 0.5), side = abs(x) / (half || 1);
    if (v < 0 || v > 1.01 || side > 1) return [0, 0, 0, 0];
    const edge = max(rise(0.72, 1, side), rise(0.80, 1, v)), ridge = exp(-((x / 0.11) ** 2)) * (1 - v) * 0.7, lit = clamp(0.30 + 0.46 * (1 - v) + 0.34 * ridge - 0.24 * (x * 0.5 + 0.5) + 0.42 * edge * (v > 0.5 ? 1 : 0.35));
    return [...mixRgb([34, 48, 84], [206, 226, 255], lit), rise(1, 0.93, side)];
  });
  function mail(entity, points, R, t) {
    const n = points.length / 2, count = 22, out = entity.hasProtector ? 1.06 : 1;
    for (const [row, far, size] of [[0, 0.70, 0.27], [1, 0.82, 0.29], [2, 0.945, 0.31]]) for (let i = 0; i < count; i++) {
      const f = (i + (row % 2) * 0.5) / count;
      if (!isBare(entity.seams, f % 1)) continue;
      const at = f * n % n, k = floor(at), m = (k + 1) % n, part = at - k, x = lerp(points[k * 2], points[m * 2], part), y = lerp(points[k * 2 + 1], points[m * 2 + 1], part), a = atan2(y, x);
      const gleam = max(0, cos(a + 2.3 - t * 0.5)) ** 24;
      stamp(ironScale(), x * far * out, y * far * out, R * size, a - PI / 2, 0.96);
      if (gleam > 0.05 && row === 2) drawGlow(x * far * out, y * far * out, R * 0.11, '220, 236, 255', 0.8 * gleam);
    }
  }

  // A hollow needle with barbs, fed by a sac of venom
  // grown: how much larger than a new one, see structures.js. Large ones have more barbs
  function stinger(R, turn, t, striking, grown = 1, isTipped = false) {
    ctx.save();
    ctx.rotate(turn);
    const from = R * 0.72, tip = R * (0.72 + 0.96 * grown + 0.42 * striking), girth = R * 0.16 * grown, wide = (u) => girth * (1 - u) ** 1.5 + R * 0.012 * (1 - u);
    const barbs = [0.45, 0.6, 0.75, ...(grown > 1.25 ? [0.31] : []), ...(grown > 1.55 ? [0.87] : [])];
    drawGlow(R * 0.62, 0, R * 0.42, '255, 80, 140', 0.55 + 0.2 * sin(t * 3));
    ctx.beginPath();
    for (let i = 0; i <= 10; i++) ctx.lineTo(lerp(from, tip, i / 10), -wide(i / 10));
    for (let i = 10; i >= 0; i--) ctx.lineTo(lerp(from, tip, i / 10), wide(i / 10));
    ctx.closePath();
    const glass = ctx.createLinearGradient(from, 0, tip, 0);
    for (const [at, color] of isTipped ? [[0, 'rgba(214, 58, 120, 0.95)'], [0.3, 'rgba(255, 176, 200, 0.95)'], [0.40, '#2c3c62'], [0.66, '#8fb0ea'], [1, '#f4f9ff']] : [[0, 'rgba(214, 58, 120, 0.95)'], [0.4, 'rgba(255, 176, 200, 0.95)'], [1, 'rgba(255, 255, 255, 1)']]) glass.addColorStop(at, color);
    ctx.fillStyle = glass;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 240, 246, 0.8)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.beginPath();
    for (const u of barbs) for (const s of [-1, 1]) {
      const x = lerp(from, tip, u);
      ctx.moveTo(x, s * wide(u));
      ctx.lineTo(x - R * 0.1 * grown, s * (wide(u) + R * 0.075 * grown));
    }
    ctx.moveTo(from, 0);
    ctx.lineTo(lerp(from, tip, 0.82), 0);
    ctx.lineWidth = R * 0.03;
    ctx.strokeStyle = 'rgba(255, 214, 228, 0.9)';
    ctx.stroke();
    if (striking > 0.02) shine(() => stamp(star(), tip, 0, R * 0.9, 0.3, striking));
    ctx.restore();
  }

  // One or two tails, drawn before the body they push
  function tails(entity, x, y, R) {
    const points = entity.cellTail, behind = (entity.angle || 0) + PI, root = { x: x + cos(behind) * R * 0.78, y: y + sin(behind) * R * 0.78 };
    if (!points || points.length < 2) return;
    const wide = R * Structures.tailGrowth(entity);
    if (!hasPerk(entity, 'twin')) return drawTaperedTail(points, root, wide * 0.56, '#e8f4ff');
    for (const s of [-1, 1]) {
      const off = (k) => ({ x: -sin(behind) * s * R * k, y: cos(behind) * s * R * k });
      drawTaperedTail(points.map((p, i) => { const o = off(0.24 + i * 0.05); return { x: p.x + o.x, y: p.y + o.y }; }), { x: root.x + off(0.2).x, y: root.y + off(0.2).y }, wide * 0.42, '#e8f4ff');
    }
  }

  // ---------- Big moments ----------
  // Specks of light drawn in from the water, circling closer
  function gather(R, t, seed, alpha, rgb = '190, 255, 232') {
    if (alpha <= 0.01) return;
    for (let i = 0; i < 18; i++) {
      const go = (t / 3.4 + i * 0.7549) % 1, a = i * 2.4 + seed + go * 2.6, d = R * (1.12 + 2.3 * (1 - go) ** 1.5), seen = sin(go * PI) * alpha;
      drawGlow(cos(a) * d, sin(a) * d, R * (0.09 + 0.09 * go), go > 0.6 ? '255, 226, 160' : rgb, seen * 0.95);
    }
  }

  // Sparks flying off and dying down
  function sparks(R, q, seed, { count = 22, reach = 2.4, rgb = '255, 228, 170', from = 0.9 } = {}) {
    if (q <= 0 || q >= 1) return;
    const out = 1 - (1 - q) ** 3;
    shine(() => {
      for (let i = 0; i < count; i++) {
        const a = i * 2.4 + seed, far = 0.45 + 0.55 * ((i * 0.7549) % 1), d = R * (from + reach * far * out), left = (1 - q) ** 1.3;
        const x = cos(a) * d, y = sin(a) * d + R * 0.5 * q * q;
        drawGlow(x, y, R * 0.2 * left, rgb, left);
        if (i % 3 === 0) stamp(star(), x, y, R * 0.62 * left, a, left * (0.6 + 0.4 * sin(q * 30 + i)));
      }
    });
  }

  // The four chromosomes copy themselves, line up, and each copy is pulled to its own side
  function chromosomes(R, p, half, mid, ux, uy, seed, t) {
    const seen = rise(0.04, 0.16, p) * (1 - rise(0.68, 0.84, p));
    if (seen <= 0.01) return;
    const line = rise(0.18, 0.33, p), part = rise(0.4, 0.62, p), away = part * (half + R * 0.24), h = R * 0.15;
    ctx.save();
    ctx.lineCap = 'round';
    for (let j = 0; j < 4; j++) {
      const a = j * TAU / 4 + seed, shake = (1 - part) * line * R * 0.012 * sin(t * 9 + j * 2);
      const across = lerp(cos(a) * R * 0.22, (j - 1.5) * R * 0.3 * lerp(1, 0.5, part), line), along = lerp(sin(a) * R * 0.22, 0, line) + shake;
      for (const s of [-1, 1]) {
        const lead = along + s * (R * 0.035 + away), bend = s * h * lerp(0.42, -0.85, part), spread = h * lerp(1, 0.62, part);
        const at = (u, v) => [mid.x + ux * u - uy * v, mid.y + uy * u + ux * v];
        const rgb = j % 2 ? [120, 236, 255] : [255, 128, 206];
        ctx.beginPath();
        ctx.moveTo(...at(lead + bend, across - spread));
        ctx.quadraticCurveTo(...at(lead - bend * 0.35, across), ...at(lead + bend, across + spread));
        ctx.lineWidth = R * 0.2; ctx.strokeStyle = rgba(rgb, 0.24 * seen); ctx.stroke();
        ctx.lineWidth = R * 0.095; ctx.strokeStyle = rgba(rgb, seen); ctx.stroke();
        ctx.lineWidth = R * 0.034; ctx.strokeStyle = `rgba(255, 255, 255, ${0.75 * seen})`; ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Fibres reaching from both ends of a dividing cell to its middle, and the stars they grow from
  function spindle(R, p, half, mid, ux, uy, t) {
    const seen = rise(0.1, 0.26, p) * (1 - rise(0.66, 0.8, p)), pole = half + R * lerp(0.12, 0.62, rise(0.05, 0.24, p)) * (1 - 0.3 * rise(0.6, 0.8, p));
    const at = (u, v) => [mid.x + ux * u - uy * v, mid.y + uy * u + ux * v], narrow = 1 - 0.8 * clamp(half / (R * 1.3));
    if (seen > 0.01) shine(() => {
      ctx.beginPath();
      for (let k = -4; k <= 4; k++) {
        ctx.moveTo(...at(-pole, 0));
        ctx.quadraticCurveTo(...at(0, k * R * 0.3 * narrow), ...at(pole, 0));
      }
      ctx.lineWidth = R * 0.075; ctx.strokeStyle = `rgba(110, 255, 214, ${0.1 * seen})`; ctx.stroke();
      ctx.lineWidth = max(0.6, R * 0.02); ctx.strokeStyle = `rgba(190, 255, 232, ${0.62 * seen})`; ctx.stroke();
    });
    const stars = rise(0.02, 0.1, p) * (1 - rise(0.7, 0.84, p));
    if (stars > 0.01) shine(() => {
      for (const s of [-1, 1]) {
        const [x, y] = at(s * pole, 0);
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
          const a = i / 12 * TAU + t * 0.3, d = R * (0.17 + 0.05 * sin(i * 5 + t * 2));
          ctx.moveTo(x, y); ctx.lineTo(x + cos(a) * d, y + sin(a) * d);
        }
        ctx.lineWidth = max(0.6, R * 0.02); ctx.strokeStyle = `rgba(190, 255, 232, ${0.55 * stars})`; ctx.stroke();
        drawGlow(x, y, R * 0.2, '200, 255, 236', stars);
      }
    });
  }

  // On which side the new cell comes out: behind it, or the nearest with room. Sides are counted as in structures.js
  function splitSide(cell) {
    const turn = cell.angle || 0, far = APART * cell.radius * cellSizeOf(cell), open = [2, 1, 3, 0].filter(side => !cell.seams?.[side]);
    const free = (side) => {
      const x = cell.x + cos(turn + side * QUARTER) * far, y = cell.y + sin(turn + side * QUARTER) * far;
      return Terrain.freeLine(cell.x, cell.y, x, y, cell.radius) && myTadpoles.every(t => t === cell || hypot(t.x - x, t.y - y) > t.radius + cell.radius);
    };
    return open.find(free) ?? open[0] ?? 2;
  }
  // Away from there. It turns along with what the cell is joined to
  const axisOf = (cell) => round(((cell.angle || 0) + cell.splitSide * QUARTER + PI) * 100) / 100;
  // The new cell, exactly where the drawing leaves it. One that stays joined has come back into the slot beside
  const childPlace = (cell) => {
    const far = cell.splitStays ? Structures.SLOT : APART * cell.radius * cellSizeOf(cell), away = axisOf(cell) + PI;
    return { x: cell.x + cos(away) * far, y: cell.y + sin(away) * far, angle: (cell.angle || 0) + PI, wiggleOffset: wiggleOf(cell.splitChild) };
  };
  const wiggleOf = (id) => hashOf(id) % 628 / 100;

  // A cell dividing. It stands at (0, 0); the new one parts from it against `axis`
  function divide(entity, act, R, turn, tint, life, t) {
    const p = act.p, r = BALL * R, axis = act.a ?? turn, ux = cos(axis), uy = sin(axis), childId = act.b || `${entity.id}+`, childSeed = hashOf(childId);
    const half = clamp((p - 0.36) / (SNAP - 0.36)) ** 1.35 * Math.SQRT2 * r, mid = { x: -ux * half, y: -uy * half };
    const over = clamp((p - SNAP) / (1 - SNAP)), rest = rise(0.25, 1, over), far = act.c ? lerp(1, Structures.SLOT / (APART * R), rise(0.2, 1, over)) : 1; // One that stays joined comes back
    const back = { x: mid.x * 2 * far, y: mid.y * 2 * far };
    if (life.child?.seed !== childSeed) life.child = { ...life, seed: childSeed, inside: insideOf(childSeed), lagX: 0, lagY: 0, child: null };
    const child = life.child, breath = breathOf({ wiggleOffset: wiggleOf(childId) });
    child.beat = life.beat;
    const childR = lerp(R, entity.radius * breath.swell, rest), childTurn = lerp(turn, (entity.angle || 0) + breath.sway, rest) + PI;
    let loops;
    if (p < SNAP) loops = [half < 0.02 * R ? skinPoints(R, turn, { life, t, ball: rise(0, 0.12, p), calm: rise(0, 0.12, p) }) : pinchedPoints(r, half, axis, mid.x, mid.y)];
    else {
      // Let go: what stretched between them springs back
      const k = exp(-7 * over) * cos(15 * over) * 0.42, loose = { ball: 1 - rest, calm: 1 - rest, t };
      loops = [skinPoints(R, turn, { ...loose, life, tips: [{ a: axis + PI, k, wide: 0.36 }] }),
        skinPoints(childR, childTurn, { ...loose, life: child, tips: [{ a: axis, k, wide: 0.36 }], cx: back.x, cy: back.y })];
    }
    const path = life.path = loop(loops[0]);
    if (loops[1]) path.addPath(loop(loops[1]));
    const long = 0.17 * lerp(1, 0.4, p < SNAP ? rise(0, 0.12, p) : 1 - rest);
    drawGlow(mid.x, mid.y, R * (2 + half / R), tint.light.join(', '), 0.2);
    loops.forEach((points, i) => cilia(points, i ? childR : R, tint, i ? child : life, t, { long, count: loops[1] ? 66 : 84 }));

    jelly(path, R + half, tint, { cx: mid.x, cy: mid.y, clear: 0.6 });
    const old = 1 - rise(0.3, 0.56, p), fresh = { alpha: rise(0.45, 0.85, p), core: rise(0.62, 0.95, p) };
    contents(R, turn, life, tint, t, { cx: mid.x, cy: mid.y, alpha: old, core: 1 - rise(0.03, 0.15, p) });
    contents(R, turn, life, tint, t, fresh);
    contents(childR, childTurn, child, tint, t, { ...fresh, cx: back.x, cy: back.y });
    meals(entity, R, turn, life, t);
    spindle(R, p, half, mid, ux, uy, t);
    chromosomes(R, p, half, mid, ux, uy, life.seed, t);
    const two = clamp(half / R);
    if (two < 1) stamp(sheen(), mid.x, mid.y, R * 1.86, 0, 1 - two);
    if (two > 0) { stamp(sheen(), 0, 0, R * 1.86, 0, two); stamp(sheen(), back.x, back.y, childR * 1.86, 0, two); }
    ctx.restore(); // The clip from jelly()
    rim(path, R, tint, { cx: mid.x, cy: mid.y, reach: R + half });

    // The ring that tightens around the middle, and the moment it lets go
    const tight = rise(0.5, 0.78, p) * (1 - rise(SNAP, SNAP + 0.04, p));
    if (tight > 0.01) shine(() => drawGlow(mid.x, mid.y, R * 0.55, '255, 236, 190', 0.75 * tight));
    if (over > 0) {
      ctx.save();
      ctx.translate(mid.x, mid.y);
      shine(() => { drawGlow(0, 0, R * (0.7 + 1.3 * over), '220, 250, 255', (1 - over) ** 2); stamp(star(), 0, 0, R * 1.9, 0.4, 1 - over * 2.4); });
      sparks(R * 0.8, over, life.seed, { count: 14, reach: 1.5, rgb: '196, 246, 255', from: 0.1 });
      ctx.restore();
    }
  }

  // ---------- Hibernating ----------
  // Two thumps and a rest, faster the closer the birth. Counted from the start, so it never jumps
  function heartbeat(p, time) {
    const T = time / 1000, beats = p * T * (0.42 + 0.3 * p), x = beats % 1;
    return exp(-(((x - 0.08) / 0.05) ** 2)) + 0.6 * exp(-(((x - 0.29) / 0.065) ** 2));
  }

  const facing = (seed, t) => seed + t * 0.16 + 0.12 * sin(t * 0.7);
  // The little one, curled around its yolk, stretching as the yolk is used up
  function embryo(R, p, t, way, bacterium, beat) {
    const size = R * (0.09 + 0.2 * p ** 0.75), yolk = R * lerp(0.3, 0.05, rise(0, 0.92, p));
    const kick = sin(t * 0.9) ** 24 * 0.8; // Now and then it kicks
    const long = R * lerp(0.42, 1.18, p), bend = lerp(4.4, 1.15, rise(0.1, 1, p)) - kick;
    // Its back, from the head; the yolk lies on the inside of the curve
    const spine = [{ x: 0, y: 0 }];
    let a = PI;
    for (let i = 0; i < 12; i++) {
      a += bend / 12;
      const w = a + sin(t * 4 - i * 0.7) * 0.05 * (0.4 + p + kick * 3);
      const last = spine[spine.length - 1];
      spine.push({ x: last.x + cos(w) * long / 12, y: last.y + sin(w) * long / 12 });
    }
    const middle = spine.reduce((s, o) => ({ x: s.x + o.x / 13, y: s.y + o.y / 13 }), { x: 0, y: 0 });
    const heart = { x: -long / bend * 0.12 - size * 0.6, y: -min(long / bend, R * 0.4) * lerp(0.92, 0.3, p) };
    ctx.save();
    ctx.rotate(way);
    ctx.translate(-lerp(heart.x, middle.x, p), -lerp(heart.y, middle.y, p));
    drawGlow(heart.x, heart.y, yolk * (2.5 + 0.5 * beat), '255, 196, 96', 0.75);
    const ball = ctx.createRadialGradient(heart.x - yolk * 0.3, heart.y - yolk * 0.35, 0, heart.x, heart.y, yolk);
    ball.addColorStop(0, 'rgba(255, 250, 214, 1)');
    ball.addColorStop(0.5, 'rgba(255, 206, 104, 0.95)');
    ball.addColorStop(1, 'rgba(214, 122, 44, 0.9)');
    ctx.fillStyle = ball;
    ctx.beginPath(); ctx.arc(heart.x, heart.y, yolk, 0, TAU); ctx.fill();
    if (bacterium) {
      ctx.translate(middle.x, middle.y);
      rod(R * lerp(0.12, 0.46, p), t, 1, { flex: 0.6 });
    } else {
      drawTaperedTail(spine.slice(1), spine[0], size * 1.5, '#FFFFFF', 0.95);
      ctx.beginPath();
      ctx.ellipse(0, 0, size * 1.2, size, 0, 0, TAU);
      fillJelly(size, '#FFFFFF', way);
      drawGlow(-size * 0.7, 0, size * (0.8 + 0.35 * beat), '255, 110, 130', 0.45 + 0.4 * beat); // Its own heart
      const open = rise(0.3, 0.6, p);
      if (open > 0) for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.arc(size * 0.42, s * size * 0.32, size * 0.24 * open, 0, TAU);
        ctx.fillStyle = 'rgba(14, 18, 34, 0.9)'; ctx.fill();
        ctx.beginPath(); ctx.arc(size * 0.5, s * size * 0.32 - size * 0.08, size * 0.08 * open, 0, TAU);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'; ctx.fill();
      }
    }
    ctx.restore();
  }

  // Lace: threads that weave in and out around a circle, from one share of the way round to another
  function lace(R, far, deep, t, from = 0, to = 1, strands = 6, waves = 7, first = 0) {
    const path = new Path2D(), steps = 170, a0 = round(from * steps), a1 = round(to * steps);
    for (let j = first; j < first + strands; j++) for (let i = a0; i <= a1; i++) {
      const a = -PI / 2 + i / steps * TAU, d = R * (far + deep * sin(waves * a + j * TAU / 6 + t * (j % 2 ? 0.45 : -0.45)));
      path[i > a0 ? 'lineTo' : 'moveTo'](cos(a) * d, sin(a) * d);
    }
    return path;
  }
  // Spun out of light around a sleeping cell. The lit part tells how far along it is
  function cocoon(R, p, seen, t, beat) {
    const veil = ctx.createRadialGradient(0, 0, R * 0.86, 0, 0, R * 1.42);
    veil.addColorStop(0, 'rgba(255, 236, 200, 0)');
    veil.addColorStop(0.18, `rgba(255, 236, 204, ${(0.34 + 0.12 * beat) * seen})`);
    veil.addColorStop(0.6, `rgba(255, 214, 170, ${0.13 * seen})`);
    veil.addColorStop(1, 'rgba(255, 210, 160, 0)');
    ctx.fillStyle = veil;
    ctx.beginPath(); ctx.arc(0, 0, R * 1.42, 0, TAU); ctx.fill();
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.lineWidth = max(0.6, R * 0.02);
    ctx.strokeStyle = `rgba(210, 232, 250, ${0.34 * seen})`;
    ctx.stroke(lace(R, 1.19, 0.135, t, p, 1));
    ctx.stroke(lace(R, 1.045, 0.03, t, p, 1, 3, 12));
    shine(() => {
      const lit = lace(R, 1.19, 0.135, t, 0, p), close = lace(R, 1.045, 0.03, t, 0, p, 3, 12), a = -PI / 2 + TAU * p;
      ctx.lineWidth = R * 0.11;
      ctx.strokeStyle = `rgba(255, 170, 76, ${(0.05 + 0.06 * beat) * seen})`;
      ctx.stroke(lit);
      ctx.lineWidth = max(0.7, R * 0.026);
      ctx.strokeStyle = `rgba(255, 222, 156, ${0.78 * seen})`;
      ctx.stroke(lit);
      ctx.stroke(close);
      drawGlow(cos(a) * R * 1.15, sin(a) * R * 1.15, R * 0.36, '255, 232, 180', seen);
      stamp(star(), cos(a) * R * 1.15, sin(a) * R * 1.15, R * 0.8, t * 0.6, 0.85 * seen);
    });
  }

  function sleepLight(R, p, seen, t, beat, seed) {
    drawGlow(0, 0, R * (2.1 + 0.35 * beat), '255, 190, 110', (0.2 + 0.16 * beat) * seen);
    gather(R, t, seed, seen);
    const last = rise(0.88, 1, p) * seen;
    if (last > 0.01) shine(() => { // Light breaking out just before the birth
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * TAU + t * 0.35 + sin(i * 3) * 0.2, far = R * (1.3 + 1.1 * last * (0.6 + 0.4 * sin(t * 3 + i * 2)));
        const ray = ctx.createRadialGradient(0, 0, R * 0.8, 0, 0, far);
        ray.addColorStop(0, `rgba(255, 224, 150, ${0.5 * last})`);
        ray.addColorStop(1, 'rgba(255, 214, 140, 0)');
        ctx.fillStyle = ray;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, far, a - 0.09, a + 0.09); ctx.fill();
      }
    });
  }

  // The cocoon bursts: the lace opens, comes apart and drifts away as light
  function burst(R, q, seed, t) {
    const out = 1 - (1 - q) ** 3, left = 1 - q;
    shine(() => {
      drawGlow(0, 0, R * (1.7 + 2.2 * out), '255, 216, 150', 0.85 * left ** 2.4);
      ctx.lineCap = 'round';
      for (let j = 0; j < 6; j++) { // Each thread breaks at places of its own
        const thread = lace(R, 1.19 + (0.9 + 0.14 * j) * out, 0.135 + 0.42 * out, t + out * 2.5, 0, 1, 1, 7, j);
        ctx.setLineDash([R * (0.03 + (0.5 + 0.09 * j) * left ** 2), R * (0.02 + (1.1 - 0.1 * j) * out)]);
        ctx.lineDashOffset = j * R * 1.7;
        ctx.lineWidth = R * 0.11; ctx.strokeStyle = `rgba(255, 180, 90, ${0.1 * left ** 1.5})`; ctx.stroke(thread);
        ctx.lineWidth = max(0.6, R * 0.03 * left); ctx.strokeStyle = `rgba(255, 230, 176, ${0.85 * left ** 1.5})`; ctx.stroke(thread);
      }
      ctx.setLineDash([]);
    });
    sparks(R, q, seed, { count: 26, reach: 2.3 });
  }

  // ---------- A cell ----------
  const outOfView = (x, y, reach) => abs(x - camera.x) > view.width / 2 + reach || abs(y - camera.y) > view.height / 2 + reach;

  function draw(entity, isMe, isNPC) {
    const x = entity.renderX || entity.x, y = entity.renderY || entity.y;
    if (outOfView(x, y, entity.radius * 4 + 60)) return;
    const life = lifeOf(entity, x, y), act = actOf(entity, life), t = performance.now() / 1000, shut = platesOf(entity, life), tint = shut < 1 ? soften(tintOf(entity, isMe, isNPC), 1 - shut) : tintOf(entity, isMe, isNPC);
    if (act?.kind === 'sleep') life.dream = act; // Still needed while it fades after waking up
    const pose = entity.pose || Combat.CALM; // What a fight does to it
    const { sway, swell } = breathOf(entity), seams = entity.seams, fused = life.fused, asleep = life.sleep, dream = asleep > 0.02 ? life.dream : null;
    const beat = dream ? heartbeat(dream.p, dream.time) : 0, born = act?.kind === 'birth' ? act.p : 0, grown = act?.kind === 'grown' ? act.p : 0;
    const shake = born || grown, wobble = shake ? 0.09 * exp(-4.5 * shake) * cos(20 * shake) : 0;
    const R = entity.radius * cellSizeOf(entity) * lerp(swell, 1 + 0.03 * beat, asleep) * (1 + wobble) * (1 - 0.07 * (1 - shut)), turn = (entity.angle || 0) + sway + pose.turn;

    if (entity.hasCellTail) tails(entity, x, y, R);
    const levels = seams ? 0 : (entity.healthLevel || 0) + (entity.strengthLevel || 0);
    ctx.save();
    ctx.translate(x, y);
    const q = (t / 2.7 + life.seed % 97 / 97) % 1, shiver = act?.kind === 'sleep' ? rise(0.9, 1, act.p) * 0.9 : (1 - shut) * rise(0.66, 0.72, q) * (1 - rise(0.9, 1, q)) * 0.9; // Now and then, without its bubble
    if (shiver) ctx.translate(sin(t * 61) * shiver, cos(t * 53) * shiver);
    if (pose.heat > 0.02) drawGlow(0, 0, R * 1.9, '255, 58, 58', 0.6 * pose.heat);
    ctx.rotate(pose.axis);
    ctx.scale(pose.long, pose.wide);
    ctx.rotate(-pose.axis);

    if (act?.kind === 'split') divide(entity, act, R, turn, tint, life, t);
    else {
      // Where a newborn squeezes out, the skin bulges
      const bulge = born && 0.02 * act.c * sin(clamp((act.p - 0.12) / 0.8) * PI) ** 2, tips = born ? Array.from({ length: act.b }, (_, i) => ({ a: act.a + i * PI, k: bulge, wide: 0.02 * act.c + 0.14 })) : pose.tips;
      const points = skinPoints(R, turn, { life, t, square: seams ? 1 : entity.calm || 0, ball: asleep, calm: asleep, tips }), path = life.path = loop(points);
      const walled = entity.job === 'wall' || entity.job === 'spikes';
      Bubbles.fit(entity, points, R, { seams, knots: entity.knots, turn });
      drawGlow(0, 0, R * 1.75, tint.light.join(', '), (0.17 + (isMe ? min(0.3, levels * 0.03) : 0)) * (1 - fused));
      if (dream) sleepLight(R, dream.p, asleep, t, beat, life.seed);
      if (entity.variant === 'boss') tentacles(R, turn, life, t, Combat.whipOf(entity));
      if (entity.hasSword) stinger(R, turn, t, pose.thrust, Structures.stingGrowth(entity), hasPerk(entity, 'tipped'));
      const outer = points.map(v => v * (1 + HIDE / FLAT * fused));
      if (!walled) cilia(outer, R, tint, life, t, { count: 66 + min(24, levels * 3), long: (0.17 + (seams ? 0 : (entity.strengthLevel || 0) * 0.013)) * (1 - 0.75 * asleep), seams });
      jelly(path, R, tint, { clear: lerp(0.66, 0.5, fused) });
      contents(R, turn, life, tint, t, { alpha: 1 - 0.78 * asleep, core: 1 - asleep, job: entity.job });
      if (entity.job === 'collector') stirs(entity, life);
      if (entity.job) organ(entity, R, turn, t, life);
      meals(entity, R, turn, life, t);
      if (life.rage > 0.02) drawGlow(life.lagX, life.lagY, R * (1.05 + 0.08 * sin(t * 13)), '255, 34, 40', 0.75 * life.rage);
      if (pose.heat > 0.02) drawGlow(life.lagX, life.lagY, R * (0.6 + 0.5 * pose.heat), '255, 70, 50', 0.85 * pose.heat);
      if (dream) {
        drawGlow(0, 0, R * (0.95 + 0.1 * beat), '255, 186, 104', (0.4 + 0.3 * beat) * asleep);
        ctx.globalAlpha = asleep;
        const pair = dream.b === 2;
        for (let i = 0; i < dream.b; i++) {
          ctx.save();
          const way = facing(life.seed % 628 / 100, t) + i * PI;
          if (pair) ctx.translate(cos(way) * R * 0.34, sin(way) * R * 0.34);
          embryo(R * (pair ? 0.66 : 1), dream.p, t, way, dream.a === 1, beat);
          ctx.restore();
        }
        ctx.globalAlpha = 1;
      }
      stamp(sheen(), 0, 0, R * 1.86, 0, lerp(1, 0.55, fused));
      ctx.restore(); // The clip from jelly()
      if (seams) septa(R, turn, seams, tint);
      if (fused < 0.98) {
        ctx.globalAlpha = 1 - fused;
        rim(path, R, life.rage > 0.02 ? { ...tint, light: mixRgb(tint.light, [255, 90, 90], life.rage * 0.7) } : tint);
        ctx.globalAlpha = 1;
      }
      if (walled) shell(entity, points, R, turn, tint, t);
      if (entity.job === 'collector') drawnIn(R, life, t);
      if (shut < 1) { // Raw skin
        ctx.lineWidth = R * 0.13;
        ctx.strokeStyle = rgba(RAW, 0.5 * (1 - shut));
        ctx.stroke(path);
      }
      if (hasPerk(entity, 'mail') && asleep < 0.5) mail(entity, points, R, t);
      if (entity.hasProtector && hasPerk(entity, 'lantern')) { // The light of the Behemoth
        const beat = 0.5 + 0.5 * sin(t * 1.7);
        drawGlow(0, 0, R * (2.6 + 0.2 * beat), '255, 220, 130', 0.34 + 0.1 * beat);
        shine(() => { drawGlow(0, 0, R * 0.62, '255, 244, 190', 0.85); stamp(star(), 0, 0, R * (1.15 + 0.15 * beat), t * 0.2, 0.7); });
      }
      if (entity.hasProtector) armour(entity, points.map(v => v * (1 + HIDE * 0.6 * fused)), R, turn, shut, t);
      if (dream) cocoon(R, dream.p, asleep, t, beat);
      if (born) burst(R, born, life.seed, t);
      if (grown) { shine(() => drawGlow(0, 0, R * (1.4 + 1.6 * grown), '170, 232, 255', (1 - grown) ** 2)); sparks(R, grown, life.seed, { count: 20, reach: 1.4, rgb: '176, 236, 255' }); }
    }
    ctx.restore();
    if (!seams) Combat.drawWounds(entity, x, y, R);
    drawNameTag(entity, x, y - entity.radius - 25, isMe);
  }

  // The arms of the Leviathan: long, curling, with rows of lights. One of them it strikes with
  function tentacles(R, turn, life, t, whip) {
    const arms = 13;
    if (whip) {
      // Drawn back to one side and curled up, then it swings round and out along its whole way
      const { angle, side, coil, flung, isBack, out } = whip, swing = 1 - flung ** 1.6, base = angle + side * 1.15 * swing * rise(0, 0.5, isBack ? 1 : coil + flung), n = 16;
      const long = (isBack ? lerp(R * 0.75, whip.far - R * 0.8, max(0, out)) : lerp(R * (0.55 + 0.35 * coil), whip.far - R * 0.8, flung ** 1.4)), curl = isBack ? 1.3 * (1 - max(0, out)) : 2.6 * swing * (0.3 + 0.7 * coil + flung);
      const spine = [{ x: cos(base) * R * 0.8, y: sin(base) * R * 0.8 }];
      for (let k = 1; k <= n; k++) { const last = spine[k - 1], w = base + side * curl * (k / n) ** 1.5; spine.push({ x: last.x + cos(w) * long / n, y: last.y + sin(w) * long / n }); }
      drawTaperedTail(spine.slice(1), spine[0], R * 0.62, '#d8405a', 1);
      shine(() => { for (let k = 1; k <= n; k++) drawGlow(spine[k].x, spine[k].y, R * (0.3 - k * 0.011), '255, 96, 84', 0.3 + 0.6 * max(coil, isBack ? max(0, out) : flung)); });
    }
    for (let i = 0; i < arms; i++) {
      const a = i / arms * TAU + turn * 0.3 + sin(t * 0.35 + i) * 0.06, long = R * (0.62 + 0.14 * sin(i * 4.7)), bend = (k) => a + 0.55 * k * sin(t * 1.15 + i * 1.7 - k * 1.6) + 0.4 * k * k * (i % 2 ? 1 : -1);
      const spine = [{ x: cos(a) * R * 0.86, y: sin(a) * R * 0.86 }];
      for (let k = 1; k <= 9; k++) { const last = spine[k - 1], w = bend(k / 9); spine.push({ x: last.x + cos(w) * long / 9, y: last.y + sin(w) * long / 9 }); }
      drawTaperedTail(spine.slice(1), spine[0], R * 0.3, '#a04bd0', 0.95);
      shine(() => {
        for (let k = 1; k < 9; k += 2) drawGlow(spine[k].x, spine[k].y, R * (0.075 - k * 0.004), '255, 190, 255', 0.5 + 0.5 * sin(t * 3 - k * 0.9 + i));
        drawGlow(spine[9].x, spine[9].y, R * 0.16, '255, 120, 230', 0.6 + 0.3 * sin(t * 2.2 + i));
      });
    }
  }

  // Thin walls between joined cells, with pores that let light through
  function septa(R, turn, seams, tint) {
    ctx.lineCap = 'round';
    const corners = octagon(R, turn);
    ctx.beginPath();
    for (let i = 1; i < 8; i += 2) { ctx.moveTo(...corners[i]); ctx.lineTo(...corners[(i + 1) % 8]); }
    ctx.lineWidth = R * 0.03;
    ctx.strokeStyle = rgba(tint.light, 0.22);
    ctx.stroke();
    for (let side = 0; side < 4; side++) {
      const a = turn + side * QUARTER, x = cos(a) * R * FLAT, y = sin(a) * R * FLAT, hx = -sin(a) * R * EDGE, hy = cos(a) * R * EDGE;
      ctx.beginPath();
      ctx.moveTo(x - hx, y - hy);
      ctx.lineTo(x + hx, y + hy);
      ctx.lineWidth = R * (seams[side] ? 0.055 : 0.03);
      ctx.strokeStyle = rgba(tint.light, seams[side] ? 0.4 : 0.22);
      ctx.stroke();
      if (seams[side]) for (const k of [-0.5, 0, 0.5]) drawGlow(x + hx * k, y + hy * k, R * 0.1, '220, 250, 255', 0.6);
    }
  }

  // One skin around all cells of a body, drawn underneath them. Gold when the body is selected
  function drawSkins(creatures) {
    const bodies = new Map(), INNER = 0.72;
    for (const c of creatures) if (c.seams) bodies.set(c.body.id, [...(bodies.get(c.body.id) || []), c]);
    for (const mates of bodies.values()) {
      const { sway, swell } = breathOf(mates[0]), R = BODY_CELL * swell, mine = mates[0].isPicture || myTadpoles.includes(mates[0]), first = mates.find(c => !c.job) || mates[0];
      const tint = tintOf({ ...first, job: null }, mine, !mine && !!npcs[first.id]), chosen = mine && mates.some(c => selectedTadpoles.has(c.id));
      for (const c of mates) drawGlow(c.renderX + (c.renderX - camera.x) * 0.012 + 4, c.renderY + (c.renderY - camera.y) * 0.012 + 7, BODY_CELL * 1.75, '3, 12, 22', 0.6);
      if (!mates[0].isPicture) for (const c of mates) { // Among tentacles the shade is wider, as in drawShade
        const among = Anemones.thicknessAt(c.renderX, c.renderY);
        if (among > 0.05) drawGlow(c.renderX, c.renderY, BODY_CELL * 1.6 + 40, '5, 6, 24', among * 0.6);
      }
      const path = new Path2D();
      let near = Infinity, far = -Infinity, cx = 0, cy = 0;
      for (const c of mates) {
        const r = R * INNER * lerp(0.55, 1, lives.get(c.id)?.fused ?? 1); // Around a newcomer it grows out from underneath
        octagon(r, (c.angle || 0) + sway).forEach(([px, py], i) => path[i ? 'lineTo' : 'moveTo'](c.renderX + px, c.renderY + py));
        path.closePath();
        const along = c.renderX * SUN.x + c.renderY * SUN.y;
        near = max(near === Infinity ? along : near, along);
        far = far === -Infinity ? along : min(far, along);
        cx += c.renderX / mates.length;
        cy += c.renderY / mates.length;
      }
      // Where four of them meet the skin is closed: the border only runs around the outside
      const gaps = new Path2D(), slots = new Map(mates.map(c => [`${c.body.col},${c.body.row}`, c]));
      for (const { body: { col, row } } of mates) {
        const four = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([dc, dr]) => slots.get(`${col + dc},${row + dr}`));
        if (!four.every(c => c && (lives.get(c.id)?.fused ?? 1) > 0.9)) continue;
        four.forEach((c, i) => path[i ? 'lineTo' : 'moveTo'](c.renderX, c.renderY));
        path.closePath();
        const [a, b, c, d] = four, k = R * (FLAT - EDGE) * 1.04 / Structures.SLOT, x = (a.renderX + c.renderX) / 2, y = (a.renderY + c.renderY) / 2;
        [[b, a], [d, a], [a, b], [a, d]].forEach(([to, from], i) => gaps[i ? 'lineTo' : 'moveTo'](x + (to.renderX - from.renderX) * k, y + (to.renderY - from.renderY) * k));
        gaps.closePath();
      }
      const reach = (near - far) / 2 + R;
      const line = ctx.createLinearGradient(cx + SUN.x * reach, cy + SUN.y * reach, cx - SUN.x * reach, cy - SUN.y * reach);
      const tones = chosen ? [[255, 236, 160], [255, 213, 74], [255, 200, 60]] : [mixRgb(tint.skin, LIGHT, 0.8), mixRgb(tint.skin, [170, 170, 255], 0.35), mixRgb(tint.skin, [170, 255, 230], 0.5)];
      tones.forEach((rgb, i) => line.addColorStop(i / 2, rgba(rgb, 1)));
      ctx.lineJoin = 'round';
      for (const [beyond, style] of [[0.46, rgba(tint.light, 0.07)], [0.3, rgba(tint.light, 0.12)], [HIDE + (chosen ? 0.035 : 0.012), line], [HIDE - 0.035, rgba(mixRgb(tint.deep, tint.body, 0.75), 1)]]) {
        ctx.lineWidth = R * 2 * (beyond + FLAT * (1 - INNER));
        ctx.strokeStyle = style;
        ctx.stroke(path);
      }
      ctx.fillStyle = rgba(mixRgb(tint.deep, tint.body, 0.35), 1);
      ctx.fill(path);
      ctx.fillStyle = rgba(mixRgb(tint.deep, tint.body, 0.75), 1);
      ctx.fill(gaps);
    }
  }

  // The border of a selected cell, following its skin. Joined ones have it around their whole body,
  // and those of them that are picked a ring of their own. The one whose upgrades are shown is the brightest
  function outline(entity) {
    if (entity.seams && !isPicked(entity)) return;
    const path = entity.seams ? ringIn(entity) : lives.get(entity.id)?.path;
    if (!path || myTadpoles.length < 2) return; // A lone creature needs no marking
    ctx.save();
    ctx.translate(entity.renderX || entity.x, entity.renderY || entity.y);
    if (entity.seams) { ctx.fillStyle = `rgba(255, 213, 74, ${entity === selectedCreature() ? 0.2 : 0.08})`; ctx.fill(path); }
    goldLine(path);
    ctx.restore();
  }
  function ringIn(entity) {
    const { sway, swell } = breathOf(entity), path = new Path2D();
    octagon(BODY_CELL * swell * 0.93, (entity.angle || 0) + sway).forEach((at, i) => path[i ? 'lineTo' : 'moveTo'](...at));
    path.closePath();
    return path;
  }
  function goldLine(path) {
    ctx.lineJoin = 'round';
    for (const [wide, alpha] of [[7, 0.22], [2.6, 1]]) {
      ctx.lineWidth = wide;
      ctx.strokeStyle = `rgba(255, 213, 74, ${alpha})`;
      ctx.stroke(path);
    }
  }

  // ---------- Bacteria ----------
  const GREEN = { deep: [14, 78, 62], body: [74, 196, 118], light: [190, 255, 196], skin: [226, 255, 224] };
  const PALE = { deep: [52, 66, 78], body: [146, 164, 172], light: [220, 232, 236], skin: [240, 248, 250] };

  // A rod with round ends around (0, 0), r half as long as it is, pointing right
  function rod(r, t, seed, { flex = 1, tint = GREEN, seen = 1, glow = 0, grown = false, chosen = false, dna = 1 } = {}) {
    const bend = (0.1 * sin(t * 1.1 + seed) + 0.05 * sin(t * 2.3 + seed * 2)) * flex, n = 36, points = new Float32Array(n * 2);
    const place = (u, v) => [u * r, v * r + bend * r * (u * u * 2 - 0.7)];
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU, c = cos(a), s = sin(a);
      const [x, y] = place(Math.sign(c) * abs(c) ** 0.72, Math.sign(s) * abs(s) ** 0.62 * 0.56);
      points[i * 2] = x; points[i * 2 + 1] = y;
    }
    const path = loop(points);
    // The slime around it
    ctx.lineJoin = 'round';
    ctx.lineWidth = r * 0.42; ctx.strokeStyle = rgba(tint.light, 0.12 * seen); ctx.stroke(path);
    ctx.lineWidth = r * 0.2; ctx.strokeStyle = rgba(tint.light, 0.14 * seen); ctx.stroke(path);
    const fill = ctx.createLinearGradient(0, -r * 0.6, 0, r * 0.6);
    fill.addColorStop(0, rgba(mixRgb(tint.body, tint.light, 0.45), 0.95));
    fill.addColorStop(0.5, rgba(tint.body, 0.92));
    fill.addColorStop(1, rgba(tint.deep, 0.95));
    ctx.fillStyle = fill;
    ctx.fill(path);
    ctx.save();
    ctx.clip(path);
    if (grown) { // Folded skins that catch the light
      for (const k of [0.8, 0.6, 0.4]) {
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.98 * k, r * 0.55 * k, 0, 0, TAU);
        ctx.lineWidth = r * 0.07;
        ctx.strokeStyle = `rgba(214, 255, 120, ${(0.35 + 0.4 * glow * (0.5 + 0.5 * sin(t * 3 - k * 6))) * seen})`;
        ctx.stroke();
      }
    }
    shine(() => { stamp(threads(seed % 3 | 0), ...place(0.02, 0), r * 1.35, sin(t * 0.3 + seed) * 0.12, 0.62 * dna * seen, r * 0.86); });
    const roll = dice(seed * 1000 | 0);
    for (let i = 0; i < 13; i++) {
      const [x, y] = place(roll() * 1.6 - 0.8 + sin(t * 0.5 + i) * 0.03, roll() * 0.76 - 0.38);
      ctx.beginPath(); ctx.arc(x, y, r * (0.026 + 0.03 * roll()), 0, TAU);
      ctx.fillStyle = rgba(i % 3 ? tint.skin : tint.deep, 0.55 * seen); ctx.fill();
    }
    ctx.beginPath(); // The light along its back
    for (let i = 0; i <= 10; i++) ctx.lineTo(...place(-0.66 + i * 0.13, -0.33));
    ctx.lineCap = 'round';
    ctx.lineWidth = r * 0.17; ctx.strokeStyle = `rgba(255, 255, 255, ${0.26 * seen})`; ctx.stroke();
    ctx.lineWidth = r * 0.07; ctx.strokeStyle = `rgba(255, 255, 255, ${0.6 * seen})`; ctx.stroke();
    ctx.restore();
    ctx.lineWidth = max(0.9, r * 0.075); ctx.strokeStyle = rgba(tint.light, 0.65 * seen); ctx.stroke(path);
    ctx.lineWidth = max(0.7, r * 0.035); ctx.strokeStyle = rgba(tint.skin, 0.95 * seen); ctx.stroke(path);
    if (chosen) goldLine(path);
    return points;
  }

  function drawBacterium(entity, isMe, isSelected) {
    const x = entity.renderX || entity.x, y = entity.renderY || entity.y, r = entity.radius;
    if (outOfView(x, y, r * 5 + 60)) return;
    const life = lifeOf(entity, x, y), t = performance.now() / 1000, seed = life.seed % 628 / 100, tint = isMe ? GREEN : PALE, farming = !!entity.isFarming;
    const coming = entity.bornFrom ? clamp((Date.now() - entity.bornFrom.at) / BIRTH_TIME) : 1, squeeze = sin(clamp((coming - 0.35) / 0.5) * PI), size = lerp(0.8, 1, rise(0, 0.5, coming));
    ctx.save();
    ctx.translate(x, y);
    if (farming) {
      const pulse = 0.5 + 0.5 * sin(t * 2.2);
      drawGlow(0, 0, r * (2.6 + 0.3 * pulse), '130, 255, 150', 0.4 + 0.12 * pulse);
      shine(() => { // The light it lives on
        const ray = ctx.createLinearGradient(SUN.x * r * 5, SUN.y * r * 5, 0, 0);
        ray.addColorStop(0, 'rgba(226, 255, 170, 0)');
        ray.addColorStop(1, `rgba(226, 255, 170, ${0.16 + 0.05 * pulse})`);
        ctx.fillStyle = ray;
        ctx.beginPath();
        ctx.moveTo(SUN.x * r * 5 - r * 0.5, SUN.y * r * 5); ctx.lineTo(SUN.x * r * 5 + r * 0.5, SUN.y * r * 5);
        ctx.lineTo(r * 1.05, 0); ctx.lineTo(-r * 1.05, 0);
        ctx.fill();
      });
      for (let i = 0; i < 6; i++) { // Bubbles of oxygen
        const go = (t * 0.42 + i * 0.618) % 1;
        stamp(bubble(), sin(i * 2.4) * r * 0.9 + sin(t * 2 + i) * 2, -r * (0.4 + 2.2 * go), r * (0.14 + 0.2 * go), 0, sin(go * PI) * 0.95);
      }
    }
    const pose = entity.pose || Combat.CALM;
    if (pose.heat > 0.02) drawGlow(0, 0, r * 2.4, '255, 58, 58', 0.6 * pose.heat);
    ctx.rotate(pose.axis);
    ctx.scale(pose.long, pose.wide);
    ctx.rotate((entity.angle || 0) + pose.turn - pose.axis + 0.04 * sin(t * 1.5 + seed));
    if (coming < 1) ctx.scale(size * (1 + 0.22 * squeeze), size * (1 - 0.24 * squeeze));
    // Fine hairs, and the tails that turn like a screw
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 22; i++) {
      const a = i / 22 * TAU + 0.14, bx = Math.sign(cos(a)) * abs(cos(a)) ** 0.72 * r, by = Math.sign(sin(a)) * abs(sin(a)) ** 0.62 * r * 0.56, L = 0.24 + 0.07 * sin(i * 5 + seed);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + (cos(a) * 0.7 + sin(t * 3 + i * 1.3) * 0.1) * r * L, by + (sin(a) + cos(t * 3 + i) * 0.08) * r * L);
    }
    ctx.lineWidth = 0.8; ctx.strokeStyle = rgba(tint.light, 0.5); ctx.stroke();
    ctx.beginPath();
    for (const s of [-1, 0, 1]) for (let i = 0; i <= 16; i++) {
      const u = i / 16, sx = -r * (0.9 + 1.75 * u * (s ? 0.86 : 1)), sy = s * r * (0.16 + 0.3 * u) + sin(u * 11 - life.beat * 2.2 + s) * r * 0.16 * (0.2 + u);
      ctx[i ? 'lineTo' : 'moveTo'](sx, sy);
    }
    ctx.lineWidth = r * 0.12; ctx.strokeStyle = rgba(tint.light, 0.16); ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = rgba(tint.skin, 0.75); ctx.stroke();
    const points = rod(r, t, seed, { tint, glow: farming ? 1 : 0, grown: farming || hasPerk(entity, 'chloro'), chosen: isMe && isSelected && myTadpoles.length > 1 });
    if (!entity.seams) Bubbles.fit(entity, points, r * 0.72, { grow: 1.17 });
    ctx.restore();
    if (entity.seams) Bubbles.fitJoined(entity, x, y);
    Combat.drawWounds(entity, x, y, r);

    drawNameTag(entity, x, y - r - 20, isMe);
    if ((isMe && !entity.isPicture) || entity.isIdlePlayer) drawBar(x, y + r + 8, r * 1.5, ((entity.food || 0) + Structures.itemsIn(entity)) / storageOf(entity), '150, 235, 170');
  }

  // ---------- Being born ----------
  // Which way the little one inside looks, and so where it will come out
  const birthAngle = (cell) => facing(hashOf(cell.id) % 628 / 100, performance.now() / 1000);
  // A newborn starts where it grew and squeezes out through its mother's skin. Called every step
  function emerge(tad) {
    const from = tad.bornFrom, mother = myTadpoles.find(t => t.id === from.id) || from, p = (Date.now() - from.at) / BIRTH_TIME;
    const out = rise(0.08, 0.9, p) * (mother.radius * 1.12 + tad.radius * 1.2), x = mother.x + cos(from.angle) * out, y = mother.y + sin(from.angle) * out;
    Object.assign(tad, { vx: x - tad.x, vy: y - tad.y, x, y, renderX: x, renderY: y, angle: from.angle });
    if (p >= 1) { Object.assign(tad, { vx: cos(from.angle) * 2, vy: sin(from.angle) * 2 }); delete tad.bornFrom; }
  }
  // The light that comes with a tadpole just born
  function newborn(entity, x, y) {
    const q = (Date.now() - entity.bornFrom.at) / BIRTH_TIME;
    ctx.save();
    ctx.translate(x, y);
    drawGlow(0, 0, entity.radius * (2.6 + 1.6 * q), '255, 226, 170', 0.85 * clamp(1 - q) ** 1.2);
    ctx.restore();
  }

  // ---------- A tadpole turning into a cell ----------
  // A clear skin grows around it; what was its body stays behind as the nucleus
  function drawTurning(entity, p, isMe, isSelected) {
    const x = entity.renderX || entity.x, y = entity.renderY || entity.y;
    if (outOfView(x, y, 160)) return;
    const { sway, swell } = breathOf(entity), calm = rise(0.8, 1, p), size = cellSizeOf(entity);
    const life = lifeOf(entity, x, y), t = performance.now() / 1000, tint = isMe ? OWN : tintOf({ color: entity.color }, false, false), small = TADPOLE_RADIUS * size, turn = (entity.angle || 0) + sway * calm;
    const R = lerp(small * 1.25, CELL_RADIUS * size, rise(0.06, 0.94, p)) * lerp(1 + 0.02 * sin(t * 4), swell, calm), skin = rise(0.03, 0.2, p), ball = 1 - rise(0.55, 0.95, p), inside = rise(0.4, 0.9, p), core = rise(0.45, 0.85, p);
    // The tail is drawn in, bit by bit
    const left = 1 - rise(0.08, 0.5, p);
    if (left > 0.03 && entity.tail?.length > 1) drawTaperedTail(entity.tail.map(o => ({ x: lerp(x, o.x, left), y: lerp(y, o.y, left) })), { x, y }, small * 1.5 * lerp(0.6, 1, left), entity.color, min(1, left * 1.6));
    ctx.save();
    ctx.translate(x, y);
    const busy = rise(0.02, 0.15, p) * (1 - rise(0.88, 1, p));
    drawGlow(0, 0, R * 2.3, '150, 220, 255', 0.3 * busy + 0.17 * core);
    gather(max(R, small * 2), t, life.seed, busy, '170, 236, 255');
    const points = skinPoints(R, turn, { life, t, ball, calm: ball }), path = life.path = loop(points);
    cilia(points, R, tint, life, t, { long: 0.17 * rise(0.65, 1, p) });
    ctx.globalAlpha = skin;
    jelly(path, R, tint);
    contents(R, turn, life, tint, t, { alpha: inside, core });
    // Its body, eyes closing, turning into the nucleus
    const body = 1 - rise(0.5, 0.85, p), a = life.inside.core.a + turn, d = life.inside.core.d * R * core;
    ctx.globalAlpha = 1;
    if (body > 0.01) {
      ctx.save();
      ctx.translate(cos(a) * d, sin(a) * d);
      ctx.globalAlpha = body;
      ctx.rotate(turn);
      ctx.beginPath();
      ctx.ellipse(0, 0, small * lerp(1.2, 1.05, core), small, 0, 0, TAU);
      fillJelly(small, entity.color, turn);
      const open = 1 - rise(0.25, 0.5, p);
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(small * 0.4, s * small * 0.28, small * 0.25, max(0.4, small * 0.25 * open), 0, 0, TAU);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.8)'; ctx.fill();
      }
      ctx.restore();
    }
    // A braid of DNA circling it while it works
    const braid = rise(0.12, 0.3, p) * (1 - rise(0.72, 0.92, p));
    if (braid > 0.01) shine(() => {
      for (const s of [0, PI]) {
        ctx.beginPath();
        for (let i = 0; i <= 90; i++) {
          const u = i / 90 * TAU, r = R * (0.72 + 0.075 * sin(u * 9 + t * 2.4 + s));
          ctx.lineTo(cos(u + t * 0.25) * r, sin(u + t * 0.25) * r);
        }
        ctx.lineWidth = 2.6; ctx.strokeStyle = s ? `rgba(255, 120, 206, ${0.16 * braid})` : `rgba(110, 230, 255, ${0.16 * braid})`; ctx.stroke();
        ctx.lineWidth = 0.9; ctx.strokeStyle = s ? `rgba(255, 176, 226, ${0.9 * braid})` : `rgba(176, 244, 255, ${0.9 * braid})`; ctx.stroke();
      }
    });
    stamp(sheen(), 0, 0, R * 1.86, 0, skin);
    ctx.restore(); // The clip from jelly()
    rim(path, R, tint, { alpha: skin });
    if (isMe && isSelected && myTadpoles.length > 1) goldLine(path);
    ctx.globalAlpha = 1;
    ctx.restore();
    drawNameTag(entity, x, y - R - 25, isMe);
  }

  // Light around a tadpole that was just born; returns how big it is by now
  function newborn(entity, x, y) {
    if (!entity.birthTime) return 1;
    const q = (Date.now() - entity.birthTime) / (entity.birthDuration || 800);
    if (q >= 1) { entity.birthTime = entity.birthDuration = null; return 1; }
    ctx.save();
    ctx.translate(x, y);
    drawGlow(0, 0, entity.radius * (2.4 + 2.2 * q), '255, 226, 170', 0.9 * (1 - q) ** 1.4);
    sparks(entity.radius * 1.6, q, hashOf(entity.id), { count: 10, reach: 1.7 });
    ctx.restore();
    return lerp(0.35, 1, rise(0, 0.35, q)) + 0.28 * sin(clamp(q / 0.75) * PI) * exp(-2 * q);
  }

  // The colours of any creature, for what is left of it
  function toneOf(entity, isMe, isNPC) {
    const who = entity || {};
    if (Wildlife.isOne(who)) return Wildlife.toneOf(who);
    if (who.look) return { light: who.look[0].split(',').map(Number), body: who.look[1].split(',').map(Number) }; // Dickinsonia
    if (who.variant === 'phage') return { light: [223, 242, 180], body: [127, 166, 72] };
    if (who.variant === 'sentinel') return { light: [201, 168, 245], body: [130, 92, 190], core: [60, 34, 100] };
    if (who.variant === 'golden') return { light: [255, 240, 176], body: [255, 205, 60] };
    if (who.type === 'bacteria') return isMe ? GREEN : PALE;
    if (who.type === 'cell') return tintOf(who, isMe, isNPC);
    const rgb = lookRgb(who.color || '#ffffff');
    return { light: mixRgb(rgb, [255, 255, 255], 0.6), body: mixRgb(rgb, [214, 232, 240], 0.45) };
  }

  return {
    toneOf, mito, SPLIT_TIME, BIRTH_TIME, draw, drawSkins, drawBacterium, drawTurning, outline, newborn, emerge, birthAngle, splitSide, childPlace, report,
    actOf: (entity) => actOf(entity, lifeOf(entity, entity.renderX || entity.x, entity.renderY || entity.y)),
    tools: { SUN, clamp, lerp, rise, rgba, dice, lifeOf, loop, jelly, rim, nucleus, stamp, sheen, plasma, bubble, shine, sparks } // For wildlife.js
  };
})();

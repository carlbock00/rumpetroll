// What breaks, dies or is left lying about ends up on the sea floor: shards, scraps of
// skin and dust sink away under everything that swims, get smaller and dimmer on the way,
// and raise a little silt where they land. Where a piece is follows from its age alone.
// Drawn from world.js. Loaded before game.js.
const Dust = (() => {
  const { PI, sin, cos, min, max, abs, exp, sqrt, random, floor, round, atan2 } = Math, TAU = PI * 2;
  const MOST = 700;                    // Pieces at a time: beyond that the oldest are gone
  const DEPTH = 110, SLOPE = 17;       // Down to the floor, and how much wider rock is there (as in sea.js)
  const LIGHT = atan2(-0.68, -0.52);   // Where the sun stands (as in sea.js)
  const DRAG = 3.4, HEAVY = 1.7;       // How soon a flung piece slows down, and one let go falls at full speed
  let pieces = [];
  let water, flow;                     // Around the place where pieces are being made

  const clock = () => performance.now() / 1000;
  const between = (a, b) => a + random() * (b - a);
  const some = (n, make) => { for (let i = 0; i < n; i++) make(i, i / n * TAU); };
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const css = (c, alpha) => `rgba(${round(c[0])}, ${round(c[1])}, ${round(c[2])}, ${alpha})`;

  // How far down a piece is after a while: 0 with the swimmers, 1 on the floor
  const sunk = (age, fall) => (age - (1 - exp(-age * HEAVY)) / HEAVY) / fall;
  function landsAt(land, fall) {
    let age = land * fall + 0.5;
    for (let i = 0; i < 6; i++) age = land * fall + (1 - exp(-age * HEAVY)) / HEAVY;
    return age;
  }
  // Where something that deep shows, and how much smaller
  function see(x, y, deep) {
    const k = 1 / (1 + Sea.LEAN * deep);
    return [camera.x + (x - camera.x) * k, camera.y + (y - camera.y) * k, k];
  }

  // Nothing is made that no one sees
  function near(x, y) {
    if (abs(x - camera.x) > view.width * 0.65 + 120 || abs(y - camera.y) > view.height * 0.65 + 120) return false;
    const pull = Landmarks.currentAt(x, y);
    flow = { x: pull.x * 34, y: pull.y * 34 };
    water = Biomes.at(x, y).water;
    return true;
  }

  // One piece, flung `out` that `way`, that takes `fall` seconds to the floor. from: how deep it starts
  function add(shape, x, y, { way = random() * TAU, out = 0, fall = 4, from = 0, wait = 0, last = 0, ...more }) {
    const far = out / DRAG, toX = x + cos(way) * far + flow.x * fall * 0.7, toY = y + sin(way) * far + flow.y * fall * 0.7;
    const land = max(from + 0.02, min(1, Terrain.distanceAt(toX, toY) / SLOPE));
    pieces.push({
      shape, x, y, way, out, fall, from, land, last, water, flow, born: clock() + wait, lands: last || landsAt(land - from, fall), lie: last ? 0 : between(2.5, 5.5),
      size: 2, tone: [200, 200, 200], sway: between(1, 5), seed: random() * TAU, turn: random() * TAU, spin: between(-1.8, 1.8), flip: between(1, 3), skew: between(-0.5, 0.5), pale: PALE.has(shape), ...more
    });
  }

  // ---------- Pictures ----------
  // A puff of dust: many soft blots
  const puff = (tone, i) => lookSprite(`dust${tone.map(round)}/${i}`, 96, (g, c) => {
    for (let n = 0; n < 26; n++) {
      const a = n * 2.4 + i * 1.7, d = c * 0.62 * sqrt((n * 0.7549 + i * 0.31) % 1), r = c * (0.18 + 0.2 * ((n * 0.5698) % 1)), x = c + cos(a) * d, y = c + sin(a) * d;
      const blot = g.createRadialGradient(x, y, 0, x, y, r);
      blot.addColorStop(0, css(tone, 0.2));
      blot.addColorStop(1, css(tone, 0));
      g.fillStyle = blot;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  const ball = (tone) => lookSprite(`sinker${tone.map(round)}`, 64, (g, c) => {
    const round3 = g.createRadialGradient(c * 0.7, c * 0.62, 0, c, c, c * 0.96);
    round3.addColorStop(0, css(mix(tone, [255, 255, 255], 0.75), 1));
    round3.addColorStop(0.3, css(tone, 0.95));
    round3.addColorStop(0.8, css(mix(tone, [10, 16, 40], 0.5), 0.9));
    round3.addColorStop(1, css(mix(tone, [10, 16, 40], 0.7), 0));
    g.fillStyle = round3;
    g.fillRect(0, 0, c * 2, c * 2);
  });
  const shade = () => lookSprite('sinkerShade', 48, (g, c) => {
    const soft = g.createRadialGradient(c, c, 0, c, c, c);
    soft.addColorStop(0, 'rgba(0, 4, 10, 0.9)');
    soft.addColorStop(0.45, 'rgba(0, 4, 10, 0.5)');
    soft.addColorStop(1, 'rgba(0, 4, 10, 0)');
    g.fillStyle = soft;
    g.fillRect(0, 0, c * 2, c * 2);
  });
  function stamp(picture, x, y, r, alpha, turn = 0) {
    if (alpha < 0.01) return;
    ctx.globalAlpha = min(1, alpha);
    if (turn) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(turn);
      ctx.drawImage(picture, -r, -r, r * 2, r * 2);
      ctx.restore();
    } else ctx.drawImage(picture, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
  }

  // ---------- How pieces look ----------
  // The colour of a piece down there, lit more or less
  const toned = (p, light, tone = p.tone) => mix([0, 0, 0], mix(tone, p.water, 0.08 + (p.pale ? 0.3 : 0.44) * p.deep), light * (1 - (p.pale ? 0.12 : 0.26) * p.deep));
  const flatness = (p) => 0.4 + 0.6 * abs(cos(p.flip * p.t + p.seed));

  const SHAPES = {
    // A splinter, each face as bright as it is turned to the sun
    shard(p) {
      const turn = p.turn + p.spin * p.t, c = cos(turn), s = sin(turn), flat = flatness(p), size = p.size * p.k;
      const at = (x, y) => [p.sx + (x * c - y * flat * s) * size, p.sy + (x * s + y * flat * c) * size];
      const peak = at(...p.peak), rim = p.corners.map(([x, y]) => at(x, y)), alpha = p.seen * (p.clear ? 0.82 : 1);
      ctx.beginPath();
      rim.forEach(([x, y]) => ctx.lineTo(x, y));
      ctx.closePath();
      ctx.fillStyle = css(toned(p, 0.62), alpha);
      ctx.fill();
      rim.forEach(([x, y], i) => {
        const [x2, y2] = rim[(i + 1) % rim.length], facing = cos(atan2((y + y2) / 2 - peak[1], (x + x2) / 2 - peak[0]) - LIGHT);
        ctx.fillStyle = css(toned(p, 0.72 + 0.5 * facing), alpha);
        ctx.beginPath(); ctx.moveTo(...peak); ctx.lineTo(x, y); ctx.lineTo(x2, y2); ctx.closePath(); ctx.fill();
      });
      if (!p.glints) return;
      const glint = max(0, sin(p.flip * p.t * 2 + p.seed)) ** 26 * (1 - p.deep) * p.seen;
      if (glint > 0.05) drawGlint(peak[0], peak[1], size * 2.4 * glint, glint);
    },
    grain(p) {
      ctx.fillStyle = css(toned(p, 1), p.seen * (0.9 - 0.35 * p.deep));
      ctx.beginPath(); ctx.arc(p.sx, p.sy, p.size * p.k, 0, TAU); ctx.fill();
    },
    cloud(p) {
      const q = p.age / p.last;
      stamp(puff(p.tone, p.kind), p.sx, p.sy, p.size * p.k * (0.55 + 1.1 * (1 - exp(-p.age * 1.7))), p.thick * min(1, p.age * 7) * (1 - q) ** 1.4, p.turn + p.age * 0.12 * p.spin);
    },
    // Torn skin: bent like the creature it comes from, curling up as it sinks
    scrap(p) {
      const bend = p.bend * (1 + 0.3 * p.t), r = p.size * p.k / bend, seen = p.seen * (1 - 0.35 * p.deep), loose = 1 - exp(-p.t * 1.5);
      ctx.save();
      ctx.translate(p.sx, p.sy);
      ctx.rotate(p.turn + p.spin * p.t * loose);
      ctx.scale(1 - loose * (1 - flatness(p)), 1);
      const wide = p.wide * p.k, tip = r * (cos(bend / 2) - 1);
      ctx.beginPath(); // A flap: its outer edge, and back across the inside
      ctx.arc(-r, 0, r, -bend / 2, bend / 2);
      ctx.quadraticCurveTo(-2 * wide - tip, r * p.skew, tip, -r * sin(bend / 2));
      ctx.fillStyle = css(toned(p, 0.95), 0.62 * seen);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-r, 0, r, -bend / 2, bend / 2);
      ctx.lineCap = 'round';
      ctx.lineWidth = max(0.7, min(2, p.wide * 0.22) * p.k); ctx.strokeStyle = css(toned(p, 1, p.edge), 0.85 * seen); ctx.stroke();
      ctx.restore();
    },
    ball(p) { stamp(ball(p.tone), p.sx, p.sy, p.size * p.k * (1 - 0.2 * p.deep), p.seen * (1 - 0.5 * p.deep)); },
    picture(p) { stamp(p.picture, p.sx, p.sy, p.size * p.k, p.seen * (1 - 0.55 * p.deep), p.turn + p.spin * p.t); },
    // A tail without its tadpole
    tail(p) {
      const n = 9, step = p.size * p.k / n, points = [], loose = 1 - exp(-p.t);
      let a = p.turn + p.spin * 0.3 * p.t, x = p.sx, y = p.sy;
      for (let i = 0; i <= n; i++) {
        const half = p.wide * p.k * (i ? (1 - i / n) ** 0.8 * 0.5 : 0.3) + 0.2;
        points.push([x - sin(a) * half, y + cos(a) * half, x + sin(a) * half, y - cos(a) * half]);
        a += (0.24 * sin(i * 0.8 - p.t * 2.4 + p.seed) + 0.16 * p.t * (p.spin > 0 ? 1 : -1)) * loose;
        x += cos(a) * step; y += sin(a) * step;
      }
      ctx.beginPath();
      points.forEach(([px, py]) => ctx.lineTo(px, py));
      points.reverse().forEach(([, , px, py]) => ctx.lineTo(px, py));
      ctx.closePath();
      ctx.fillStyle = css(toned(p, 1), 0.75 * p.seen * (1 - 0.3 * p.deep));
      ctx.fill();
    },
    // Half a bacterium
    rod(p) {
      const turn = p.turn + p.spin * p.t, dx = cos(turn) * p.size * p.k, dy = sin(turn) * p.size * p.k, wide = p.wide * p.k, seen = p.seen * (1 - 0.3 * p.deep);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p.sx - dx, p.sy - dy); ctx.lineTo(p.sx + dx, p.sy + dy);
      ctx.lineWidth = wide; ctx.strokeStyle = css(toned(p, 1.1, p.edge), 0.55 * seen); ctx.stroke();
      ctx.lineWidth = wide * 0.78; ctx.strokeStyle = css(toned(p, 0.8), 0.9 * seen); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.sx - dx - wide * 0.1, p.sy - dy - wide * 0.17); ctx.lineTo(p.sx + dx - wide * 0.1, p.sy + dy - wide * 0.17);
      ctx.lineWidth = wide * 0.16; ctx.strokeStyle = css(toned(p, 1.1, p.edge), 0.7 * seen); ctx.stroke();
    },
    item(p) {
      ctx.save();
      ctx.globalAlpha = p.seen * (1 - 0.6 * p.deep);
      ctx.translate(p.sx, p.sy);
      ctx.rotate(p.spin * 0.6 * p.t);
      drawItemShape(ctx, p.item, 0, 0, p.size * p.k * (1 - 0.25 * p.deep));
      ctx.restore();
    },
    speck(p) { drawPlankton({ id: p.kind }, p.sx, p.sy, p.size * p.k, p.seen * (0.95 - 0.6 * p.deep)); },
    ember(p) {
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(p.sx, p.sy, p.size * p.k, p.tone.map(round).join(', '), p.seen * (1 - p.deep) * (0.7 + 0.3 * sin(p.age * 9 + p.seed)));
      ctx.globalCompositeOperation = 'source-over';
    },
    bubble(p) { const q = p.age / p.last; drawBubble(p.sx, p.sy - p.age * p.rise, p.size, 0.85 * (1 - q) * min(1, p.age * 8)); },
    flash(p) { const q = p.age / p.last; drawGlow(p.sx, p.sy, p.size * (1 + 1.3 * q), p.tone.map(round).join(', '), 0.8 * (1 - min(1, q)) ** 2); }
  };
  const FLOATS = new Set(['bubble', 'flash']), PALE = new Set(['scrap', 'tail', 'rod', 'grain']);
  const SHADOW = { shard: 0.42, ball: 0.34, picture: 0.34, rod: 0.34, item: 0.34, tail: 0.2, scrap: 0.12 }; // How dark

  function draw() {
    if (!pieces.length) return;
    const now = clock(), shown = [];
    pieces = pieces.filter(p => now < p.born + p.lands + p.lie).slice(-MOST);
    for (const p of pieces) {
      p.age = now - p.born;
      if (p.age < 0) continue;
      const t = p.t = min(p.age, p.lands), loose = 1 - exp(-t * 1.2), out = p.out * (1 - exp(-t * DRAG)) / DRAG;
      p.deep = FLOATS.has(p.shape) ? 0 : min(p.land, p.from + sunk(t, p.fall));
      p.rest = p.age - p.lands;
      p.seen = p.rest > 0 ? min(1, (1 - p.rest / p.lie) / 0.6) : 1;
      p.wx = p.x + cos(p.way) * out + p.flow.x * t * 0.7 + sin(t * 1.4 + p.seed) * p.sway * loose;
      p.wy = p.y + sin(p.way) * out + p.flow.y * t * 0.7 + cos(t * 1.1 + p.seed * 2) * p.sway * loose;
      [p.sx, p.sy, p.k] = see(p.wx, p.wy, p.deep);
      if (abs(p.sx - camera.x) > view.width / 2 + 60 || abs(p.sy - camera.y) > view.height / 2 + 60) continue;
      if (p.deep > 0.05 && Terrain.distanceAt(p.sx, p.sy) < 0) continue; // Behind rock
      shown.push(p);
    }
    shown.sort((a, b) => b.deep - a.deep);
    for (const p of shown) {
      if (!SHADOW[p.shape]) continue;
      // Its shadow waits on the floor and meets it there
      const close = p.deep / p.land, high = (p.land - p.deep) * DEPTH, [x, y, k] = see(p.wx + high * 0.84, p.wy + high * 1.1, p.land);
      const size = p.shape === 'scrap' || p.shape === 'tail' ? p.size * 0.45 : p.size;
      stamp(shade(), x, y, size * k * (2.6 - close), SHADOW[p.shape] * close * close * p.seen);
      if (p.rest < 0 || p.rest > 1.6) continue;
      const q = p.rest / 1.6, silt = mix(p.water, [196, 204, 190], 0.4);
      stamp(puff(silt, round(p.seed) % 3), p.sx, p.sy, 5 + size * k * 1.4 + (10 + size * 1.5) * sqrt(q), 0.85 * (1 - q) ** 1.5, p.seed);
    }
    for (const p of shown) SHAPES[p.shape](p);
  }

  // ---------- What there is to fall ----------
  const STONE = () => some5(5 + floor(random() * 2), () => between(0.72, 1.1));
  const GEM = () => { const w = between(0.24, 0.4); return [[-1, -w], [0.55, -w], [1, 0], [0.55, w], [-1, w]]; };
  const CUBE = () => [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]];
  const some5 = (n, far) => Array.from({ length: n }, (_, i) => { const a = (i + between(-0.25, 0.25)) / n * TAU, d = far(); return [cos(a) * d, sin(a) * d]; });
  function shard(x, y, form, options) {
    const corners = form();
    add('shard', x, y, { corners, peak: form === GEM ? [between(-0.1, 0.4), between(-0.12, 0.12)] : [between(-0.25, 0.25), between(-0.25, 0.25)], ...options });
  }

  // How each thing comes apart
  const MADE = {
    pumice: { form: STONE, count: 17, bubbles: 9 },
    meteorite: { form: STONE, count: 16, embers: [170, 110, 255] },
    dome: { form: STONE, count: 14, scraps: [86, 176, 112] },
    bloomVent: { form: STONE, count: 14, embers: [90, 240, 160] },
    pyrite: { form: CUBE, count: 13, glints: true },
    sulfur: { form: GEM, count: 16, long: 1.5, clear: true, glints: true },
    ice: { form: GEM, count: 16, long: 1.6, clear: true, glints: true },
    geode: { form: GEM, count: 13, long: 1.4, clear: true, glints: true, crust: [118, 108, 112] },
    spawner: { count: 9, flesh: true, scraps: [206, 96, 116], embers: [255, 84, 104] },
    vesicles: { count: 0, scraps: [255, 206, 124], bubbles: 14 }
  };

  const lying = (o) => min(0.85, Minerals.seenAt(o).deep); // Some things are down on the floor already

  // Something to break open is broken
  function crumble(o) {
    if (!near(o.x, o.y)) return;
    const R = o.radius, how = MADE[o.kind] || MADE.pumice, [light, dark] = Minerals.tones(o), tone = () => mix(light, dark, random() ** 1.4), low = lying(o);
    const spot = (far) => { const way = random() * TAU, d = R * far * sqrt(random()); return [o.x + cos(way) * d, o.y + sin(way) * d, way]; };
    some(8, (i) => {
      const [x, y, way] = spot(0.6);
      add('cloud', x, y, { way, out: between(8, 34), fall: 9, from: low, last: between(1.9, 3.4), size: R * between(0.6, 1.05), tone: mix(light, dark, 0.45), kind: i % 3, thick: 0.8 });
    });
    some(how.count, () => {
      const [x, y, way] = spot(0.75), from = max(low, random() * R / DEPTH * 0.7), size = R * between(0.1, 0.24), fling = { way, from, out: between(12, 95), fall: between(2.2, 3.8) };
      if (how.flesh) return add('ball', x, y, { ...fling, size: size * 1.1, tone: tone() });
      shard(x, y, how.form, { ...fling, size: size * (how.long || 1), tone: how.crust && random() < 0.4 ? how.crust : tone(), clear: how.clear, glints: how.glints });
    });
    some(26, () => {
      const [x, y, way] = spot(0.9);
      add('grain', x, y, { way, from: max(low, random() * R / DEPTH), out: between(10, 130), fall: between(3.2, 6.5), size: between(0.5, 1.7), tone: tone() });
    });
    if (how.scraps) some(9, () => {
      const [x, y, way] = spot(0.8);
      add('scrap', x, y, { way, out: between(15, 80), fall: between(3.4, 5.5), size: R * between(0.35, 0.75), bend: between(0.7, 1.7), wide: R * between(0.12, 0.24), tone: how.scraps, edge: mix(how.scraps, [255, 255, 255], 0.55), turn: way });
    });
    if (how.embers) some(10, () => {
      const [x, y, way] = spot(0.6);
      add('ember', x, y, { way, from: low, out: between(20, 110), fall: between(3, 5), size: between(4, 9), tone: how.embers });
    });
    if (how.bubbles) some(how.bubbles, () => {
      const [x, y, way] = spot(0.8);
      add('bubble', x, y, { way, out: between(6, 40), wait: random() * 0.5, last: between(1, 2.1), rise: between(26, 48), size: between(1.2, 3.6) });
    });
  }
  // A hit that doesn't break it yet knocks off a crumb or two
  function chip(o) {
    if (!near(o.x, o.y)) return;
    const R = o.radius, how = MADE[o.kind] || MADE.pumice, [light, dark] = Minerals.tones(o), way = random() * TAU;
    some(5, (i) => {
      const a = way + between(-0.5, 0.5), at = [o.x + cos(a) * R * 0.75, o.y + sin(a) * R * 0.75], fling = { way: a, from: lying(o), out: between(20, 90), fall: between(2.6, 5), tone: mix(light, dark, random()) };
      if (i < 2 && how.form) shard(...at, how.form, { ...fling, size: R * between(0.06, 0.12) * (how.long || 1), clear: how.clear });
      else add('grain', ...at, { ...fling, size: between(0.5, 1.4) });
    });
  }
  // A vent that closes by itself leaves some silt in the water
  function settle(x, y, R) {
    if (!near(x, y)) return;
    some(6, (i, way) => add('cloud', x + cos(way) * R * 0.6, y + sin(way) * R * 0.6, { way, out: between(6, 22), fall: 30, from: 0.75, last: between(2, 3.6), size: R * between(0.5, 0.9), tone: mix(water, [196, 204, 190], 0.45), kind: i % 3, thick: 0.5 }));
  }

  // A finger of ice breaks (see scenery.js)
  function splinter(x, y, tone) {
    if (!near(x, y)) return;
    some(22, () => {
      const way = random() * TAU, fling = { way, from: random() * 0.7, out: between(8, 60), fall: between(1.8, 3.2), tone: mix(tone, [90, 150, 200], random() * 0.6) };
      shard(x + cos(way) * 5, y + sin(way) * 5, GEM, { ...fling, size: between(3, 9), clear: true, glints: true });
    });
    some(16, (i, way) => add('grain', x, y, { way, from: random() * 0.8, out: between(10, 70), fall: between(2.5, 5), size: between(0.5, 1.4), tone }));
  }
  // Sand knocked loose from a fall
  function sift(x, y, R, vx, vy) {
    if (!near(x, y)) return;
    const tone = SAND[Biomes.idAt(x, y)] || SAND.lostcity, way = atan2(vy, vx);
    add('cloud', x, y, { way: way + between(-0.5, 0.5), out: between(8, 34), fall: 8, last: between(1.1, 2), size: R * between(0.35, 0.6) + 4, tone, kind: floor(random() * 3), thick: 0.42 });
    some(4, () => add('grain', x + between(-1, 1) * R * 0.6, y + between(-1, 1) * R * 0.6, { way: way + between(-0.9, 0.9), out: between(15, 80), fall: between(2.6, 5), size: between(0.5, 1.3), tone: mix(tone, [255, 255, 255], random() * 0.25) }));
  }
  const SAND = { iron: [205, 140, 84], lostcity: [206, 216, 198] };
  // A bubble bursts against someone
  const pop = (x, y, size) => { if (near(x, y)) add('flash', x, y, { size: size * 1.2, last: 0.22, tone: [215, 245, 255] }); };

  // An item nobody wanted lets go of its glow and sinks, crumbling
  function decay(item) {
    if (!near(item.x, item.y)) return;
    if (item.kind === 'plankton') {
      some(min(16, item.n), (i) => {
        const a = i * 2.4, d = item.n > 1 ? 5 * sqrt(i + 0.5) : 0;
        speck(item.x + cos(a) * d, item.y + sin(a) * d, 2.4, i, a);
      });
      return;
    }
    const tone = Landmarks.ITEMS[item.kind].color.split(',').map(Number), fall = 3.8;
    add('item', item.x, item.y, { item: item.kind, size: 9, fall, sway: 4, lie: 1.6, turn: 0 });
    some(16, (i) => {
      const wait = i * 0.17;
      add('grain', item.x + between(-5, 5), item.y + between(-5, 5), { wait, from: min(0.85, sunk(wait, fall)), out: between(4, 26), fall: between(4, 6.5), size: between(0.5, 1.5), tone: mix(tone, [255, 255, 255], random() * 0.5) });
    });
  }
  const speck = (x, y, size, kind, way) => add('speck', x, y, { way, out: between(2, 12), fall: between(4.5, 7), sway: between(4, 9), size, kind, lie: 1.5 });
  // Plankton no one ate
  function wilt(food) {
    if (near(food.x, food.y)) speck(food.x, food.y, (food.radius || 4) * 0.8, food.id, 0);
  }

  // ---------- Wounds ----------
  // A blow that comes along `way`: sap sprays back out of the wound, some of it goes on with the blow
  function splash(x, y, way, power, { light, body }) {
    if (!near(x, y)) return;
    some(round(6 + 12 * power), (i) => {
      const back = i % 3 > 0, a = way + (back ? PI + between(-1.25, 1.25) : between(-0.6, 0.6));
      add('grain', x + between(-2, 2), y + between(-2, 2), { way: a, out: between(40, back ? 170 : 300) * (0.6 + 0.6 * power), fall: between(2.4, 5), size: between(0.6, 1.4 + power), tone: mix(body, light, random()) });
    });
    some(2 + round(3 * power), (i) => add('cloud', x, y, { way: way + PI + between(-1.1, 1.1), out: between(16, 70), fall: 9, last: between(0.5, 1.2), size: between(6, 9) + 12 * power, tone: mix(body, light, 0.35), kind: i % 3, thick: 0.75 }));
    some(1 + round(4 * power), () => add('bubble', x, y, { way: way + PI + between(-1.4, 1.4), out: between(30, 90), last: between(0.4, 1), rise: between(20, 40), size: between(0.8, 2.2) }));
    if (power > 0.45) some(round(4 * power), () => add('scrap', x, y, { way: way + PI + between(-1.2, 1.2), out: between(30, 110), fall: between(3, 5), size: between(3, 7), bend: between(0.6, 1.4), wide: between(1.5, 3), tone: body, edge: light }));
  }
  // What seeps out of one that is badly hurt
  function leak(x, y, way, { light, body }, R) {
    if (!near(x, y)) return;
    add('cloud', x, y, { way, out: between(3, 14), fall: 8, last: between(0.9, 1.8), size: 3 + R * between(0.14, 0.26), tone: mix(body, light, 0.4), kind: floor(random() * 3), thick: 0.6 });
    if (random() < 0.5) add('grain', x, y, { way: way + between(-0.5, 0.5), out: between(6, 26), fall: between(2.6, 4.4), size: between(0.5, 1.2), tone: mix(body, light, random()) });
  }

  // ---------- The dead ----------
  // Its skin tears along the outline, and what was inside sinks
  function die(x, y, R, who, isMe, isNPC) {
    if (!near(x, y)) return;
    const look = Cells.toneOf(who, isMe, isNPC), { light, body } = look, facing = who?.angle || 0, variant = who?.variant;
    const type = Wildlife.remainsOf(who) || (variant === 'boss' || variant === 'sentinel' || variant === 'dickinsonia' ? 'cell' : variant === 'phage' ? 'phage' : who?.type || (R > 24 ? 'cell' : 'tadpole'));
    const big = type === 'cell' ? min(2, R / 34) : 0.6;
    const inside = (far) => { const way = random() * TAU, d = R * far * sqrt(random()); return [x + cos(way) * d, y + sin(way) * d, way]; };
    // The skin, torn at random places
    const scraps = (n, radius, wide) => {
      const cuts = Array.from({ length: n }, () => between(0.45, 1.5)), whole = cuts.reduce((a, b) => a + b);
      let from = random() * TAU;
      for (const cut of cuts) {
        const bend = cut / whole * TAU, a = from + bend / 2;
        from += bend;
        add('scrap', x + cos(a) * radius, y + sin(a) * radius, { way: a, out: between(18, 75) * (0.6 + 0.4 * big), fall: between(3.2, 5.4), turn: a, bend: bend * 0.97, size: bend * radius * 0.97, wide: wide * between(0.7, 1.3), tone: body, edge: light });
      }
    };
    add('flash', x, y, { last: 0.45, size: R * 1.5, tone: light });
    some(type === 'cell' ? 6 : 3, (i) => {
      const [cx, cy, way] = inside(0.5);
      add('cloud', cx, cy, { way, out: between(4, 24), fall: 9, last: between(1.7, 3), size: R * between(0.6, 1), tone: mix(body, light, 0.25), kind: i % 3, thick: 0.6 });
    });
    some(round(8 + 12 * big), () => {
      const [cx, cy, way] = inside(0.9);
      add('grain', cx, cy, { way, out: between(8, 90), fall: between(3.4, 6.5), size: between(0.5, 1.6), tone: mix(body, light, random()) });
    });
    if (type === 'phage') {
      shard(x, y, () => some5(6, () => 1), { out: 12, fall: 3.2, size: R * 0.8, tone: body });
      some(5, () => add('scrap', x, y, { out: between(20, 60), fall: between(3, 4.5), bend: 0.4, size: R, wide: 1, tone: body, edge: light }));
      return;
    }
    if (type === 'bacteria') {
      const long = R * 0.5;
      for (const side of [-1, 1]) add('rod', x + cos(facing) * long * side, y + sin(facing) * long * side, { way: facing + (side < 0 ? PI : 0) + between(-0.4, 0.4), out: between(20, 45), fall: between(3, 4.4), turn: facing, spin: between(0.4, 1.1) * side, size: long * 0.72, wide: R * 0.85, tone: body, edge: light });
      scraps(4, R * 0.6, 3);
      return;
    }
    if (type === 'tadpole') {
      add('tail', x - cos(facing) * R * 0.7, y - sin(facing) * R * 0.7, { way: facing + PI, out: 14, fall: 4, turn: facing + PI, size: R * 3.2, wide: R * 0.95, tone: body, edge: light, spin: between(0.5, 1.2) * (random() < 0.5 ? -1 : 1) });
      scraps(5, R * 0.9, 3.2);
      return;
    }
    scraps(round(6 + 2 * big), R * 0.95, R * 0.26);
    if (look.core) add('ball', x, y, { out: between(4, 22), fall: between(3, 3.8), size: R * 0.3, tone: look.core });
    some(round(3 * big), () => { const [cx, cy, way] = inside(0.6); add('picture', cx, cy, { way, out: between(12, 50), fall: between(3.2, 4.6), size: R * 0.17, picture: Cells.mito() }); });
    some(5, () => { const [cx, cy, way] = inside(0.7); add('bubble', cx, cy, { way, out: between(5, 30), wait: random() * 0.4, last: between(0.9, 1.8), rise: between(24, 44), size: between(1.2, 3.4) }); });
  }

  return { draw, crumble, chip, settle, decay, wilt, splash, leak, die, splinter, pop, sift, get count() { return pieces.length; } };
})();

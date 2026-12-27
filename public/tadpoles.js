// How wild tadpoles look: larvae with a fat head, golden eyes, a fin above and below the tail, and
// a skin one can see through. They wear the colours of the water they live in. When they are angry
// they flush, and spread their fins. Also here: the sticky arms some creatures have, once they
// have taken them from a grabber. Loaded before game.js, sharing its scope.
const Tadpoles = (() => {
  const { PI, sin, cos, min, max, hypot, atan2, sqrt, abs } = Math, TAU = PI * 2;
  const SUN = -PI * 0.62; // Where the light comes from

  // back, skin, belly, fin
  const COLORS = {
    open: [[42, 72, 88], [96, 146, 156], [214, 238, 226], [138, 206, 214]],
    shallows: [[52, 84, 44], [138, 170, 92], [240, 246, 206], [186, 222, 142]],
    rift: [[74, 34, 30], [184, 98, 70], [255, 222, 190], [255, 168, 120]],
    ice: [[52, 84, 124], [142, 182, 220], [240, 250, 255], [196, 226, 255]],
    abyss: [[38, 26, 74], [108, 84, 170], [214, 206, 255], [160, 138, 240]],
    lostcity: [[28, 78, 78], [98, 168, 158], [224, 250, 238], [150, 226, 208]],
    gardens: [[78, 32, 82], [180, 104, 172], [255, 224, 244], [238, 160, 224]],
    iron: [[70, 52, 24], [166, 130, 66], [246, 232, 190], [214, 180, 104]],
    anemones: [[96, 46, 52], [214, 138, 118], [255, 236, 220], [255, 188, 164]],
    // Those that come for a reason
    golden: [[166, 104, 10], [255, 206, 66], [255, 250, 214], [255, 226, 120]],
    swarm: [[92, 14, 42], [214, 66, 106], [255, 206, 218], [255, 122, 158]],
    raider: [[92, 44, 14], [222, 128, 62], [255, 228, 196], [255, 172, 104]],
    phage: [[56, 82, 26], [168, 210, 96], [240, 255, 210], [204, 240, 140]]
  };
  const ANGRY = [[104, 18, 20], [226, 74, 58], [255, 214, 196], [255, 118, 92]];
  const EYE = [255, 204, 84], ANGRY_EYE = [255, 84, 52];

  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  // Two strong colours make a dull one halfway between them. Not here
  const vivid = (c, k) => { const grey = (c[0] + c[1] + c[2]) / 3; return c.map(v => max(0, min(255, grey + (v - grey) * k))); };
  const rgba = (c, a) => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${a})`;
  const seedOf = (id) => [...String(id)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);

  // What belongs to one of them for good: its colours, a little different from the others', and its spots
  const lives = new WeakMap();
  function lifeOf(npc) {
    let life = lives.get(npc);
    if (life) return life;
    const seed = seedOf(npc.id), dice = (k) => abs(sin(seed * 12.9898 + k * 78.233) * 43758.5453) % 1;
    const own = COLORS[npc.variant] || COLORS[Biomes.idAt(npc.x, npc.y)] || COLORS.open, light = (dice(1) - 0.5) * 0.34, warm = (dice(2) - 0.5) * 26;
    const colors = own.map((c, i) => mix(c, light > 0 ? [255, 255, 255] : [10, 24, 40], abs(light) * (i === 2 ? 0.4 : 1)).map((v, k) => max(0, min(255, v + [warm, 0, -warm][k]))));
    const spots = Array.from({ length: 5 + (dice(3) * 4 | 0) }, (_, i) => ({ u: 0.72 - 1.5 * dice(10 + i), v: (dice(30 + i) - 0.5) * 1.15, r: 0.07 + 0.11 * dice(50 + i) }));
    lives.set(npc, life = { colors, spots, seed, plump: 0.94 + 0.16 * dice(4), rage: 0, striped: npc.variant === 'raider' || dice(5) > 0.72 });
    return life;
  }

  // From above: a blunt snout, wide cheeks, and a rump that runs into the tail
  function outline(R, plump) {
    const w = R * plump;
    ctx.beginPath();
    ctx.moveTo(R * 1.24, 0);
    ctx.bezierCurveTo(R * 1.24, -w * 0.6, R * 0.74, -w * 1.02, R * 0.1, -w);
    ctx.bezierCurveTo(-R * 0.55, -w * 0.96, -R * 0.95, -w * 0.5, -R * 1.45, -w * 0.2);
    ctx.lineTo(-R * 1.45, w * 0.2);
    ctx.bezierCurveTo(-R * 0.95, w * 0.5, -R * 0.55, w * 0.96, R * 0.1, w);
    ctx.bezierCurveTo(R * 0.74, w * 1.02, R * 1.24, w * 0.6, R * 1.24, 0);
    ctx.closePath();
  }

  // The tail: muscle in the middle, and a fin on each side of it, clear as glass, with fine rays
  function tail(npc, x, y, R, [back, skin, , fin], rage, t) {
    if (!npc.tail || npc.tail.length < 3) return;
    const line = [{ x, y }, ...npc.tail], last = line.length - 1;
    const sides = line.map((p, i) => {
      const a = line[max(0, i - 1)], b = line[min(last, i + 1)], long = hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: -(b.y - a.y) / long, y: (b.x - a.x) / long };
    });
    const shape = (half) => {
      const one = line.map((p, i) => [p.x + sides[i].x * half(i / last, 1), p.y + sides[i].y * half(i / last, 1)]), two = line.map((p, i) => [p.x - sides[i].x * half(i / last, -1), p.y - sides[i].y * half(i / last, -1)]).reverse(), all = [...one, ...two];
      ctx.beginPath();
      ctx.moveTo(...all[0]);
      for (let i = 1; i < all.length - 1; i++) ctx.quadraticCurveTo(...all[i], (all[i][0] + all[i + 1][0]) / 2, (all[i][1] + all[i + 1][1]) / 2);
      ctx.closePath();
    };
    const tip = line[last], along = ctx.createLinearGradient(x, y, tip.x + 0.01, tip.y), spread = 1 + 0.35 * rage;
    const wide = (u, side) => R * spread * (0.3 + 0.78 * sin(PI * min(1, 0.1 + u * 0.92)) ** 0.75) * (1 - 0.55 * u) + 0.5 * sin(t * 7 - u * 9 + side) * u;
    along.addColorStop(0, rgba(fin, 0.1));
    along.addColorStop(0.3, rgba(fin, 0.5));
    along.addColorStop(1, rgba(fin, 0.26));
    shape(wide);
    ctx.fillStyle = along;
    ctx.fill();
    ctx.lineWidth = max(0.6, R * 0.07);
    ctx.strokeStyle = rgba(mix(fin, [255, 255, 255], 0.45), 0.55);
    ctx.stroke();
    ctx.beginPath(); // Rays
    for (let i = 2; i <= last; i++) for (const side of [1, -1]) {
      const p = line[i], from = line[i - 1], w = wide(i / last, side) * 0.86 * side;
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(p.x + sides[i].x * w, p.y + sides[i].y * w);
    }
    ctx.lineWidth = max(0.4, R * 0.045);
    ctx.strokeStyle = rgba(fin, 0.4);
    ctx.stroke();
    shape((u) => R * 0.44 * (1 - u) ** 0.85 + 0.25);
    const flesh = ctx.createLinearGradient(x, y, tip.x + 0.01, tip.y);
    flesh.addColorStop(0, rgba(skin, 0.98));
    flesh.addColorStop(1, rgba(back, 0.72));
    ctx.fillStyle = flesh;
    ctx.fill();
  }

  function draw(npc, x, y) {
    const life = lifeOf(npc), R = npc.radius * 1.08, t = performance.now() / 1000 + life.seed, angle = npc.angle || 0, pose = npc.pose || Combat.CALM;
    life.rage += ((npc.provoked && npc.variant !== 'golden' ? 1 : 0) - life.rage) * 0.06;
    const own = npc.variant ? 0.35 : 0.85, colors = life.colors.map((c, i) => inWater(vivid(mix(c, ANGRY[i], life.rage * own), 1.12 + 1.5 * sin(PI * life.rage) * own))), [back, skin, belly, fin] = colors, eye = mix(EYE, ANGRY_EYE, life.rage);
    if (npc.variant === 'golden') drawGlow(x, y, R * 4.4, '255, 214, 90', 0.4 + 0.12 * sin(t * 3));
    else if (life.rage > 0.05) drawGlow(x, y, R * 2.9, '255, 90, 60', 0.26 * life.rage);
    tail(npc, x, y, R, colors, life.rage, t);
    if (pose.heat > 0.02) drawGlow(x, y, R * 2.6, '255, 58, 58', 0.6 * pose.heat);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(pose.axis);
    ctx.scale(pose.long, pose.wide);
    ctx.rotate(angle + pose.turn - pose.axis);
    const breath = 1 + 0.025 * sin(t * 2.4), up = SUN - angle, lx = cos(up) * R * 0.5, ly = sin(up) * R * 0.5;

    outline(R * breath, life.plump);
    const body = ctx.createRadialGradient(lx, ly, R * 0.05, -R * 0.05, 0, R * 1.42);
    body.addColorStop(0, rgba(mix(skin, belly, 0.72), 0.97));
    body.addColorStop(0.42, rgba(skin, 0.94));
    body.addColorStop(1, rgba(back, 0.93));
    ctx.fillStyle = body;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // Seen through its belly: the coiled gut, and a heart that beats
    ctx.beginPath();
    for (let a = 0; a < 11; a += 0.5) ctx.lineTo(-R * 0.28 + cos(a) * a * R * 0.043, sin(a) * a * R * 0.043);
    ctx.lineWidth = R * 0.085;
    ctx.strokeStyle = rgba(mix(back, [20, 10, 10], 0.3), 0.27);
    ctx.stroke();
    drawGlow(R * 0.3, 0, R * (0.3 + 0.06 * sin(t * 6)), '255, 96, 88', 0.55);
    // A darker back with spots, or stripes
    ctx.fillStyle = rgba(back, 0.62);
    if (life.striped) for (const u of [0.42, 0, -0.42, -0.84]) { ctx.beginPath(); ctx.ellipse(R * u, 0, R * 0.09, R * 0.86, 0, 0, TAU); ctx.fill(); }
    else for (const s of life.spots) { ctx.beginPath(); ctx.arc(R * s.u, R * s.v, R * s.r, 0, TAU); ctx.fill(); }
    ctx.restore();
    outline(R * breath, life.plump);
    ctx.lineWidth = max(0.7, R * 0.085);
    ctx.strokeStyle = rgba(mix(skin, [255, 255, 255], 0.55), 0.7);
    ctx.stroke();

    // Eyes that stand out at the sides, and look where it swims
    for (const side of [1, -1]) {
      const ex = R * 0.62, ey = side * R * 0.66 * life.plump;
      ctx.fillStyle = rgba(back, 0.95);
      ctx.beginPath(); ctx.arc(ex, ey, R * 0.34, 0, TAU); ctx.fill();
      ctx.fillStyle = rgba(eye, 1);
      ctx.beginPath(); ctx.arc(ex + R * 0.03, ey, R * 0.265, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(8, 8, 16, 0.96)';
      ctx.beginPath(); ctx.ellipse(ex + R * 0.08, ey, R * (0.15 - 0.05 * life.rage), R * 0.15, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.beginPath(); ctx.arc(ex + cos(up) * R * 0.11, ey + sin(up) * R * 0.11, R * 0.065, 0, TAU); ctx.fill();
    }
    drawGlow(lx * 0.9, ly * 0.9, R * 0.42, '255, 255, 255', 0.5); // Wet
    ctx.restore();
    if (npc.held) wrapped(npc, x, y);
    Combat.drawWounds(npc, x, y, R);
  }

  // ---------- Sticky arms ----------
  // Those a creature has grown from a grabber's: a crown of them around its mouth, with suckers, drops of glue and a web
  // between them. At rest they curl, when it swims they stream back along it, and they reach for whoever it goes for
  const SIDES = [-1, -0.62, -0.26, 0.26, 0.62, 1], LINKS = 11;
  const moods = new WeakMap(); // creature → { reach, stream, at }: these change slowly
  function strip(points, wide, tone) { // A band that gets thinner towards its end
    const left = [], right = [], n = points.length - 1;
    points.forEach(([x, y], k) => {
      const [ax, ay] = points[max(0, k - 1)], [bx, by] = points[min(n, k + 1)], long = hypot(bx - ax, by - ay) || 1, w = wide(k / n);
      left.push([x - (by - ay) / long * w, y + (bx - ax) / long * w]);
      right.unshift([x + (by - ay) / long * w, y - (bx - ax) / long * w]);
    });
    ctx.beginPath();
    const all = [...left, ...right];
    all.forEach((p, k) => { const q = all[(k + 1) % all.length]; ctx[k ? 'quadraticCurveTo' : 'moveTo'](...(k ? [...p, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2] : [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])); });
    ctx.closePath();
    ctx.fillStyle = tone;
    ctx.fill();
  }
  function oneArm(points, R, t, i) {
    const [x0, y0] = points[0], [x1, y1] = points.at(-1), wide = (u) => R * 0.23 * (1 - u) ** 0.75 + R * 0.05, tone = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [at, color] of [[0, 'rgb(222, 240, 214)'], [0.35, 'rgb(150, 200, 112)'], [0.72, 'rgb(236, 170, 92)'], [1, 'rgb(255, 112, 84)']]) tone.addColorStop(at, color);
    strip(points, (u) => wide(u) + R * 0.075, 'rgba(24, 44, 30, 0.85)');
    strip(points, wide, tone);
    // Suckers along its inner side, the light on its back, and glue at its end
    const inner = i < SIDES.length / 2 ? 1 : -1;
    for (let k = 2; k < LINKS; k++) {
      const [x, y] = points[k], [ax, ay] = points[k - 1], [bx, by] = points[k + 1] || points[k], long = hypot(bx - ax, by - ay) || 1, w = wide(k / LINKS), nx = -(by - ay) / long, ny = (bx - ax) / long;
      ctx.fillStyle = 'rgba(255, 232, 214, 0.95)';
      ctx.beginPath(); ctx.arc(x + nx * w * 0.62 * inner, y + ny * w * 0.62 * inner, w * 0.46, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(150, 62, 58, 0.85)';
      ctx.beginPath(); ctx.arc(x + nx * w * 0.62 * inner, y + ny * w * 0.62 * inner, w * 0.18, 0, TAU); ctx.fill();
      if (k < LINKS - 3) { ctx.fillStyle = 'rgba(255, 255, 255, 0.34)'; ctx.beginPath(); ctx.arc(x - nx * w * 0.42 * inner, y - ny * w * 0.42 * inner, w * 0.26, 0, TAU); ctx.fill(); }
    }
    const beat = 0.5 + 0.5 * sin(t * 1.7 + i * 1.3);
    drawGlow(x1, y1, R * (0.5 + 0.16 * beat), '255, 150, 96', 0.55 + 0.25 * beat);
    ctx.fillStyle = 'rgb(255, 214, 170)';
    ctx.beginPath(); ctx.arc(x1, y1, R * 0.13, 0, TAU); ctx.fill();
  }
  function arms(c, x, y) {
    const R = min(c.radius || 9, 17) * 1.12, t = performance.now() / 1000 + seedOf(c.id), angle = c.angle || 0, speed = hypot(c.vx || 0, c.vy || 0);
    let mood = moods.get(c);
    if (!mood) moods.set(c, mood = { reach: 0, stream: 0, at: t });
    const foe = (c.attackTarget && c.attackTarget.health > 0 ? c.attackTarget : null) || Object.values(npcs).find(n => n.held && hypot(n.x - c.x, n.y - c.y) < (n.radius || 20) + 80), fx = foe ? (foe.renderX ?? foe.x) - x : 0, fy = foe ? (foe.renderY ?? foe.y) - y : 0, far = hypot(fx, fy), isNear = foe && far < 120 + (foe.radius || 20);
    const ease = 1 - Math.exp(-min(0.1, max(0, t - mood.at)) * 5);
    mood.at = t;
    mood.reach += ((isNear ? 1 : 0) - mood.reach) * ease;
    mood.stream += (min(1, speed / 2.4) * (1 - mood.reach) - mood.stream) * ease;
    if (isNear) mood.to = wrapAngle(atan2(fy, fx) - angle);
    const { reach, stream } = mood, long = R * (2.9 + reach * min(2.6, max(0, far - R * 2) / R * 0.6));
    const lines = SIDES.map((side, i) => {
      const way = Math.sign(side), from = side * 1.32, points = [[x + cos(angle + from) * R * 0.72, y + sin(angle + from) * R * 0.72]];
      for (let k = 1; k <= LINKS; k++) {
        const u = k / LINKS, sway = 0.3 * u * sin(t * 1.5 - u * 3 + i * 1.9), curl = way * u * u * (1.9 + 0.45 * sin(t * 0.8 + i * 2.3)); // Rolled up at its end
        const rests = from * 0.86 + sway + curl * (1 - reach), streams = way * (2.86 - 0.3 * abs(side)) + sway * 0.6, grabs = (mood.to || 0) + side * (1.15 - 2.5 * u) + sway * 0.5;
        const a = angle + rests + (streams - rests) * stream * min(1, u * 1.7) + (grabs - rests) * reach * min(1, u * 2.2), [px, py] = points[k - 1];
        points.push([px + cos(a) * long / LINKS, py + sin(a) * long / LINKS]);
      }
      return points;
    });
    ctx.save();
    ctx.lineJoin = 'round';
    // The web, thin as a film, between those beside each other
    ctx.fillStyle = 'rgba(176, 226, 168, 0.26)';
    ctx.strokeStyle = 'rgba(222, 250, 206, 0.4)';
    ctx.lineWidth = R * 0.05;
    for (let i = 0; i < lines.length - 1; i++) {
      const a = lines[i], b = lines[i + 1], n = 5, [ax, ay] = a[n], [bx, by] = b[n], mx = (a[2][0] + b[2][0]) / 2, my = (a[2][1] + b[2][1]) / 2;
      if (hypot(ax - bx, ay - by) > R * 2.6) continue;
      ctx.beginPath(); ctx.moveTo(...a[0]);
      for (let k = 1; k <= n; k++) ctx.lineTo(...a[k]);
      ctx.quadraticCurveTo(mx, my, bx, by);
      for (let k = n - 1; k >= 0; k--) ctx.lineTo(...b[k]);
      ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx, my, bx, by); ctx.stroke();
    }
    lines.forEach((points, i) => oneArm(points, R, t, i));
    ctx.restore();
  }
  // Held fast by such arms: they lie around it and pull tight
  function wrapped(c, x, y) {
    const R = c.radius || 11, t = performance.now() / 1000 + seedOf(c.id), tight = 1.04 + 0.05 * sin(t * 7), size = min(12, max(6, R * 0.7));
    for (let i = 0; i < 4; i++) {
      const from = i / 4 * TAU + 0.12 * sin(t * 2 + i), points = Array.from({ length: LINKS + 1 }, (_, k) => { const u = k / LINKS, a = from + u * 2.3, far = R * (1.5 * tight - 0.42 * min(1, u * 2.4)) + size * 0.06 * sin(t * 6 + k); return [x + cos(a) * far, y + sin(a) * far]; });
      oneArm(points, size, t, i);
    }
  }
  // ---------- Guards ----------
  // Three plates around the front of its head, which shine while it is on duty. Painted where it is, turned its way
  function visor(R, isOnDuty) {
    ctx.save();
    if (isOnDuty) drawGlow(0, 0, R * 2.6, '128, 236, 222', 0.4);
    const [edge, plate, shine] = isOnDuty ? ['rgba(10, 58, 72, 0.95)', 'rgb(104, 224, 212)', 'rgba(236, 255, 252, 0.95)'] : ['rgba(34, 50, 66, 0.9)', 'rgb(140, 162, 178)', 'rgba(230, 240, 246, 0.8)'];
    for (const from of [-1.04, -0.32, 0.40]) for (const [far, wide, color] of [[0, 0.46, edge], [0, 0.3, plate], [0.09, 0.08, shine]]) {
      ctx.beginPath(); ctx.ellipse(0, 0, R * (1.42 + far), R * (1.24 + far), 0, from + (wide < 0.4 ? 0.04 : 0), from + 0.64 - (wide < 0.4 ? 0.04 : 0));
      ctx.lineWidth = R * wide; ctx.strokeStyle = color; ctx.stroke();
    }
    ctx.restore();
  }
  // Cheeks of one that gathers. full: how much it carries, from 0 to 1: they swell, and one sees the plankton in them
  function pouches(R, full, isOnDuty) {
    const k = Math.min(1, Math.max(0, full)), t = performance.now() / 1000, wide = R * (0.4 + 0.34 * k), far = R * (0.92 + 0.2 * k);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(-R * 0.18, side * far);
      if (k > 0.05) drawGlow(0, 0, wide * 2.1, '132, 255, 190', 0.35 * k);
      ctx.beginPath(); ctx.ellipse(0, 0, wide * 1.18, wide, side * 0.25, 0, Math.PI * 2);
      const skin = ctx.createRadialGradient(-wide * 0.3, -wide * 0.4, 0, 0, 0, wide * 1.2);
      skin.addColorStop(0, isOnDuty ? 'rgba(214, 255, 232, 0.85)' : 'rgba(214, 226, 232, 0.6)');
      skin.addColorStop(1, isOnDuty ? 'rgba(74, 176, 138, 0.78)' : 'rgba(104, 124, 138, 0.6)');
      ctx.fillStyle = skin; ctx.fill();
      ctx.lineWidth = R * 0.1; ctx.strokeStyle = isOnDuty ? 'rgba(226, 255, 240, 0.95)' : 'rgba(206, 220, 228, 0.7)'; ctx.stroke();
      for (let i = 0; i < Math.round(k * 5); i++) { // What it has found
        const a = i * 2.4 + t * 0.5 * side, d = i ? wide * 0.48 : 0;
        drawGlow(Math.cos(a) * d, Math.sin(a) * d * 0.8, R * 0.34, '190, 255, 210', 0.95);
      }
      ctx.restore();
    }
  }
  // Its shape, for when the film of a bubble bursts open around it (bubbles.js): the head, and the tail almost to its end
  function dress(entity, x, y, R) {
    const line = [{ x, y }, ...entity.tail.slice(0, Math.max(3, Math.ceil(entity.tail.length * 0.7))).filter(p => Math.hypot(p.x - x, p.y - y) > R * 1.15)], n = line.length - 1, a = entity.angle || 0, sides = [[], []];
    for (let i = 1; i <= n; i++) {
      const p = line[i - 1], q = line[Math.min(n, i + 1)], long = Math.hypot(q.x - p.x, q.y - p.y) || 1, half = entity.radius * 0.75 * (1 - 0.8 * i / n) + 2.6;
      sides[0].push(line[i].x - (q.y - p.y) / long * half - x, line[i].y + (q.x - p.x) / long * half - y);
      sides[1].unshift(line[i].x + (q.y - p.y) / long * half - x, line[i].y - (q.x - p.x) / long * half - y);
    }
    const head = [], from = Math.PI * 0.68;
    for (let k = 0; k <= 12; k++) { const b = from - 2 * from * k / 12, u = Math.cos(b) * (R * 1.2 + 3.4), v = Math.sin(b) * (R + 3.4); head.push(Math.cos(a) * u - Math.sin(a) * v, Math.sin(a) * u + Math.cos(a) * v); }
    ctx.save();
    ctx.translate(x, y);
    Bubbles.fit(entity, [...head, ...sides[0], ...sides[1]], R + 3, { grow: 1 });
    ctx.restore();
  }

  return { draw, arms, wrapped, visor, pouches, dress };
})();

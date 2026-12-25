// How the animals with ways of their own look, and what they do in the browser: darts in flight,
// the grip of a snare, a burster going off, cleaners at work. How they behave is up to the
// server (wildlife.js there). Drawn from above, see-through like the cells. Loaded before game.js.
const Wildlife = (() => {
  const { PI, sin, cos, min, max, abs, exp, hypot, atan2, random } = Math, TAU = PI * 2;
  const { SUN, clamp, lerp, rise, rgba, lifeOf, loop, jelly, rim, nucleus, stamp, sheen, plasma, bubble, shine, sparks } = Cells.tools;
  // What a snare does to whom it holds. It closes tighter and tighter: whoever doesn't tear loose is
  // dead after five or six seconds, unless it has a lot of health. Cells it can't squeeze like that
  const STING = 6, TIGHTER = 2, STING_EVERY = 650;
  const STRUGGLE = 1400;                 // Whoever has no orders tears itself loose after so long
  const BURST_REACH = 100;               // As on the server
  const NEAR_BURST = 0.85;               // Within this share of its reach a burst hurts in full, beyond it half
  const CLEANED = 3;                     // So much faster wounds heal under cleaners
  const THREAD = 700;                    // How long a dart still trails its thread

  const AMOEBA = { deep: [16, 48, 46], body: [84, 150, 134], light: [176, 230, 210], skin: [218, 248, 234], core: [226, 160, 70] };
  const ANGRY = { deep: [84, 18, 22], body: [208, 92, 72], light: [255, 186, 158], skin: [255, 226, 212], core: [255, 196, 92] }; // An amoeba that somebody has struck
  const TINTS = {
    hunter: { deep: [62, 18, 24], body: [212, 98, 58], light: [255, 194, 144], skin: [255, 228, 200], core: [255, 176, 84] },
    amoeba: AMOEBA, amoebaHalf: AMOEBA, amoebaQuarter: AMOEBA,
    harpooner: { deep: [52, 14, 48], body: [180, 72, 132], light: [250, 176, 216], skin: [255, 218, 238], core: [255, 120, 160] },
    snare: { deep: [30, 42, 14], body: [122, 146, 66], light: [214, 230, 138], skin: [242, 250, 196], core: [240, 104, 74] },
    burster: { deep: [70, 38, 8], body: [224, 160, 48], light: [255, 226, 140], skin: [255, 244, 206], core: [255, 116, 46] },
    grazer: { deep: [58, 46, 62], body: [196, 170, 150], light: [240, 224, 206], skin: [252, 242, 230], core: [150, 120, 200] },
    glimmer: { deep: [8, 52, 84], body: [84, 208, 238], light: [190, 246, 255], skin: [232, 252, 255], core: [255, 255, 255] },
    bell: { deep: [30, 32, 88], body: [122, 136, 228], light: [204, 212, 255], skin: [234, 238, 255], core: [250, 150, 218] },
    cleaner: { deep: [6, 34, 84], body: [36, 128, 222], light: [150, 236, 255], skin: [226, 250, 255], core: [255, 236, 120] }
  };
  const isOne = (npc) => !!npc && Object.hasOwn(TINTS, npc.variant || '');
  const isLurking = (npc) => npc.variant === 'snare' && !npc.grip;
  const isHidden = (npc) => npc.variant === 'glimmer' || npc.variant === 'cleaner' || isLurking(npc); // Not on the maps
  const hasTail = ({ variant }) => variant === 'glimmer' || variant === 'cleaner';
  const remainsOf = (npc) => (isOne(npc) ? hasTail(npc) ? 'tadpole' : 'cell' : null); // What is left of it, see dust.js
  const toneOf = (npc) => ({ light: TINTS[npc.variant].light, body: TINTS[npc.variant].body });

  const spot = (c) => ({ x: c.renderX ?? c.x, y: c.renderY ?? c.y });
  const isInView = (x, y, room) => abs(x - camera.x) < view.width / 2 + room && abs(y - camera.y) < view.height / 2 + room;
  const creatures = () => [...myTadpoles, ...Object.values(strangers)];
  const softness = (tad) => (tad.type === 'cell' ? CELL_DAMAGE_RESISTANCE : 1);

  // ---------- Every step ----------
  let darts = [];     // { by, x, y, angle, speed, reach, damage, crit, at, far, met }
  let slack = [];     // Threads of darts that are gone: { x, y, angle, far, at, by }
  let sweptAt = 0;

  function step() {
    const now = Date.now();
    fly(now);
    for (const npc of Object.values(npcs)) if (npc.grip) hold(npc, now);
    if (now - sweptAt < 300) return;
    sweptAt = now;
    cleaners = Object.values(npcs).filter(n => n.variant === 'cleaner');
  }

  // Which way one of them faces: how it swims, or what it is after
  function face(npc, time) {
    const speed = hypot(npc.vx || 0, npc.vy || 0), strikes = Combat.aimOf(npc);
    if (npc.fuse && !npc.litAt) npc.litAt = Date.now();
    if (npc.health < (npc.healthSeen ?? npc.health)) npc.hurtAt = Date.now();
    npc.healthSeen = npc.health;
    npc.bend ??= 0;
    if (npc.variant === 'snare') return;
    let want = strikes ?? (speed > 0.12 ? atan2(npc.vy, npc.vx) : null), most = 0.12;
    if (npc.variant === 'harpooner') {
      const at = gazeOf(npc);
      if (at) want = atan2(at.y - npc.y, at.x - npc.x);
    } else if (npc.variant === 'hunter' || npc.variant === 'glimmer' || npc.variant === 'cleaner') most = 0.3;
    const turn = want === null ? 0 : wrapAngle(want - (npc.angle || 0));
    npc.angle = wrapAngle((npc.angle || 0) + clamp(turn * 0.2, -most, most));
    npc.bend += (turn - npc.bend) * 0.05; // What trails behind it follows late
    if (!hasTail(npc)) return;
    if (!npc.tail) initializeTadpole(npc);
    swimTail(npc.tail, spot(npc), npc.angle + PI, speed, time, { length: npc.variant === 'glimmer' ? 17 : 13, sweep: 3.4, offset: npc.wiggleOffset });
  }
  // Whom a harpooner has its eye on: the one it aims at, or else whoever is nearest
  function gazeOf(npc) {
    const aimed = npc.aimsAt && creatures().find(c => c.id === npc.aimsAt);
    if (aimed) return aimed;
    let best = null, far = 560;
    for (const c of creatures()) {
      const dist = distanceBetween(c, npc);
      if (dist < far) { far = dist; best = c; }
    }
    return best;
  }

  // ---------- Darts ----------
  function fly(now) {
    darts = darts.filter(d => {
      for (const to = d.speed * (now - d.at) / 1000; d.far < to;) {
        d.far = min(to, d.far + 7);
        const at = tipOf(d);
        if (d.far >= d.reach) return end(d);
        if (Terrain.distanceAt(at.x, at.y) < 1) {
          Dust.splash(at.x, at.y, d.angle, 0.12, { light: [214, 226, 236], body: [130, 146, 160] });
          return end(d);
        }
        const met = creatures().find(c => c.health > 0 && distanceBetween(c, at) < (c.radius || 9) * 0.85 + 5 && !Combat.isSlipping(c));
        if (met) return strike(d, met, at);
        warn(d, at);
      }
      return true;
    });
    slack = slack.filter(s => now - s.at < 500);
  }
  const tipOf = (d) => ({ x: d.x + cos(d.angle) * d.far, y: d.y + sin(d.angle) * d.far });
  function end(d) {
    if (Date.now() - d.at < THREAD) slack.push({ x: d.x, y: d.y, angle: d.angle, far: d.far, at: Date.now() });
    return false;
  }
  function strike(d, met, at) {
    if (!myTadpoles.includes(met)) Combat.show(met, d.angle, 0.3);
    else if (!isSecondaryWindow && !testMode) takeHit(met, { id: d.by, ...at }, d.damage * softness(met), { crit: d.crit, angle: d.angle });
    return end(d);
  }
  // Those who are not being steered may see it coming, and get out of its way
  function warn(d, at) {
    if (isSecondaryWindow) return;
    for (const tad of myTadpoles) {
      const dx = tad.x - at.x, dy = tad.y - at.y, ahead = dx * cos(d.angle) + dy * sin(d.angle), aside = dy * cos(d.angle) - dx * sin(d.angle);
      if (ahead < 20 || ahead > 85 || abs(aside) > tad.radius + 6 || d.met.has(tad.id)) continue;
      d.met.add(tad.id);
      if (isSteered(tad) || random() > Strikes.styleOf(tad).dodge) continue;
      Combat.slip(tad, d.angle + (aside < 0 ? -1 : 1) * PI / 2);
    }
  }

  // ---------- The snare's grip ----------
  const holderOf = (tad) => Object.values(npcs).find(n => n.grip === tad.id && !(n.lostAt && Date.now() - n.lostAt < 600)) || null;
  function hold(npc, now) {
    const tad = myTadpoles.find(t => t.id === npc.grip);
    if (npc.heldId !== npc.grip) Object.assign(npc, { heldId: npc.grip, heldAt: now, stungAt: now - STING_EVERY + 250, stings: 0 });
    if (!tad || isSecondaryWindow || testMode || holderOf(tad) !== npc) return;
    const lead = anchorOf(tad), dx = npc.x - tad.x, dy = npc.y - tad.y, dist = hypot(dx, dy) || 1, weight = matesOf(tad).length;
    const pull = clamp(dist - npc.radius - tad.radius * 0.8 - 8, -6, 40) * 0.09 / weight;
    lead.x += dx / dist * pull;
    lead.y += dy / dist * pull;
    lead.vx *= 0.88;
    lead.vy *= 0.88;
    if (lead.dash && now < lead.dash.until) return tearLoose(lead);
    if (!selectedTadpoles.has(tad.id) && now - npc.heldAt > STRUGGLE) return Combat.slip(lead, atan2(-dy, -dx));
    if (now - npc.stungAt < STING_EVERY) return;
    npc.stungAt = now;
    takeHit(tad, npc, tad.type === 'cell' ? STING * softness(tad) : STING + TIGHTER * npc.stings++);
  }
  // It gets away. Told to the server like any dodge
  function tearLoose(tad) {
    socket.emit('dodge', { id: holdsOf(tad)?.grip || tad.id, angle: tad.angle || 0 });
    slipped(tad);
  }
  const holdsOf = (tad) => { for (const t of matesOf(tad)) { const npc = holderOf(t); if (npc) return npc; } return null; };
  function slipped(tad) { // Called for every dodge of ours, see slip() in combat.js
    const npc = holdsOf(tad);
    if (!npc) return;
    if (npc.grip !== tad.id) socket.emit('dodge', { id: npc.grip, angle: tad.angle || 0 }); // It was one of the cells joined to it
    npc.lostAt = Date.now();
  }

  // ---------- A burst ----------
  function burst({ id, x, y, radius, damage }) {
    const npc = npcs[id] || { variant: 'burster', type: 'tadpole' };
    delete npcs[id];
    areaEffects.push({ x, y, radius, kind: 'burst', at: Date.now() });
    if (isInView(x, y, radius)) Dust.die(x, y, 24, npc, false, true);
    if (isSecondaryWindow || testMode || isDead) return;
    for (const tad of [...myTadpoles]) {
      const dist = distanceBetween(tad, { x, y }) - tad.radius * 0.7;
      if (dist > radius || Combat.isSlipping(tad) || !Terrain.sees({ x, y }, tad)) continue; // Rock keeps it off
      takeHit(tad, { id, x, y }, damage * softness(tad) * (dist < radius * NEAR_BURST ? 1 : 0.5));
    }
  }

  // Who gives light of its own. floor: bright enough to be seen on the sea floor
  function lights() {
    const t = performance.now() / 1000, all = [];
    for (const npc of Object.values(npcs)) {
      if (npc.variant === 'bell') all.push({ thing: npc, reach: 135, strength: 0.8 + 0.15 * sin(t * 1.3 + npc.x), floor: [0.55, 0.6, 1] });
      else if (npc.variant === 'glimmer') all.push({ thing: npc, reach: 34, strength: 0.85 });
      else if (npc.variant === 'cleaner') all.push({ thing: npc, reach: 30, strength: 0.7 });
      else if (npc.litAt) all.push({ thing: npc, reach: 150, strength: 0.9, floor: [1, 0.45, 0.15] });
    }
    return all;
  }

  let cleaners = [];
  const healing = (tad) => (cleaners.some(n => npcs[n.id] && distanceBetween(n, tad) < tad.radius + 32) ? CLEANED : 1);

  // ---------- The looks ----------
  // A skin along points given in radii, as { x, y } pairs in one flat list
  const skinOf = (points, R) => loop(Float32Array.from(points, v => v * R));
  const ring = (n, at) => { const points = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const [x, y] = at(i / n * TAU, i); points[i * 2] = x; points[i * 2 + 1] = y; } return points; };
  const line = (points, wide, color) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y));
    ctx.lineWidth = wide;
    ctx.strokeStyle = color;
    ctx.stroke();
  };

  // A barrel with a snout, spinning along behind two belts of beating hairs
  const SIDE = [[-0.98, 0.36], [-0.72, 0.7], [-0.28, 0.85], [0.2, 0.84], [0.52, 0.7], [0.74, 0.44], [0.86, 0.22]];
  const halfAt = (x) => { for (let i = 1; i < SIDE.length; i++) if (x <= SIDE[i][0]) { const [ax, ay] = SIDE[i - 1], [bx, by] = SIDE[i]; return lerp(ay, by, (x - ax) / (bx - ax)); } return 0.2; };
  function hunter(npc, R, t, life, pose) {
    const tint = TINTS.hunter, long = 1.42 + 0.5 * max(0, pose.thrust), spin = t * 4.2 + life.beat * 0.5;
    const snout = [[1.06, 0.16], [long, 0.045]];
    const upper = [...SIDE, ...snout], path = skinOf([-1.02, 0, ...upper.flatMap(([x, y]) => [x, -y]), long + 0.05, 0, ...upper.reverse().flat()], R);
    const belt = (x, isFront) => {
      const fine = new Path2D(), half = halfAt(x) * R;
      for (let k = 0; k < 26; k++) {
        const a = spin + k / 26 * TAU, near = cos(a);
        if (near > 0 !== isFront) continue;
        const y = sin(a) * half, beat = 0.5 + 0.5 * sin(t * 17 - k * 0.85), out = abs(sin(a));
        fine.moveTo(x * R, y);
        fine.quadraticCurveTo((x - 0.08) * R, y * (1 + 0.2 * out), (x - 0.24 - 0.2 * beat) * R, y * (1 + (0.34 + 0.14 * beat) * out));
      }
      ctx.lineWidth = max(0.8, R * 0.075);
      ctx.strokeStyle = rgba(tint.skin, isFront ? 0.85 : 0.4);
      ctx.stroke(fine);
    };
    ctx.lineCap = 'round';
    belt(0.42, false); belt(-0.36, false);
    jelly(path, R, tint, { clear: 0.8 });
    nucleus(-0.28 * R + life.lagX * 0.1, 0, R * 0.34, tint, t, life.seed, 0.9);
    for (let k = 0; k < 10; k++) { // Ribs along it show that it spins
      const a = spin + k / 10 * TAU, near = cos(a);
      if (near < 0.05) continue;
      line([-0.86, -0.5, -0.1, 0.35, 0.7].map(x => [x * R, sin(a) * halfAt(x) * R * 0.96]), R * 0.05, rgba(tint.light, 0.34 * near));
    }
    ctx.fillStyle = rgba(tint.deep, 0.62); // The mouth at the tip of the snout
    ctx.beginPath(); ctx.moveTo(0.78 * R, -0.3 * R); ctx.quadraticCurveTo(0.96 * R, 0, 0.78 * R, 0.3 * R); ctx.lineTo(long * R, 0); ctx.fill();
    stamp(sheen(), -0.08 * R, 0, R * 1.8, -npc.angle, 0.75, R * 1.6);
    ctx.restore();
    rim(path, R, tint);
    belt(0.42, true); belt(-0.36, true);
    if (pose.heat > 0.02) drawGlow(long * R, 0, R * 0.8 * pose.heat, '255, 96, 60', 0.9 * pose.heat);
  }

  // A flowing blob. Its skin reaches ahead in lobes, and in a strike it closes around its prey
  function amoeba(npc, R, t, life, pose) {
    life.anger = clamp((life.anger ?? (npc.calm ? 0 : 1)) + (npc.calm ? -0.012 : 0.05)); // It reddens at once, and takes its time to calm down
    const tint = Object.fromEntries(Object.keys(AMOEBA).map(part => [part, mixRgb(AMOEBA[part], ANGRY[part], life.anger * 0.8)])), s = life.seed % 100, way = atan2(life.vy, life.vx), go = clamp(hypot(life.vx, life.vy) / 42);
    const skin = (scale, late = 0) => ring(56, (a) => {
      const u = t - late;
      let far = 1 + 0.1 * sin(2 * a + u * 0.7 + s) + 0.085 * sin(3 * a - u * 0.9 + s * 1.7) + 0.045 * sin(5 * a + u * 1.3 + s * 0.6);
      for (const k of [-0.75, 0, 0.7]) far += go * 0.24 * (0.55 + 0.45 * sin(u * 1.9 + k * 7 + s)) * exp(-((wrapAngle(a - way - k) / 0.27) ** 2));
      for (const tip of pose.tips) far *= 1 + tip.k * 1.15 * exp(-((wrapAngle(a - tip.a) / tip.wide) ** 2));
      return [cos(a) * R * far * scale, sin(a) * R * far * scale];
    });
    const outer = loop(skin(1)), inner = loop(skin(0.84, 0.25));
    drawGlow(0, 0, R * 1.7, tint.light.join(', '), 0.12 + 0.1 * life.anger);
    jelly(outer, R, tint, { clear: 0.42 });
    ctx.fillStyle = rgba(mixRgb(tint.deep, tint.body, 0.35), 0.4); // Thicker within, with grains that stream along
    ctx.fill(inner);
    stamp(plasma(0), life.lagX * 0.6, life.lagY * 0.6, R * 1.7, s + t * 0.05, 0.85);
    stamp(plasma(1), life.lagX, life.lagY, R * 1.35, s - t * 0.07, 0.7);
    for (let i = 0; i < 6; i++) { // What it has swallowed
      const a = i * 2.4 + s + t * 0.09, d = R * (0.36 + 0.09 * i), size = R * (0.13 + 0.05 * ((i * 0.618 + s) % 1)), x = life.lagX + cos(a) * d, y = life.lagY + sin(a) * d;
      drawGlow(x, y, size * 1.3, i % 3 ? '150, 220, 120' : '236, 170, 96', 0.5);
      ctx.fillStyle = i % 3 ? 'rgba(96, 150, 62, 0.7)' : 'rgba(178, 104, 48, 0.7)';
      ctx.beginPath(); ctx.arc(x, y, size * 0.5, 0, TAU); ctx.fill();
      stamp(bubble(), x, y, size * 2, 0, 0.8);
    }
    const fills = (t / 6 + s) % 1, sap = R * 0.27 * rise(0, 0.8, fills) * (1 - rise(0.92, 0.97, fills)); // Fills with water, then squeezes it out
    if (sap > 1) stamp(bubble(), cos(s) * R * 0.5 + life.lagX, sin(s) * R * 0.5 + life.lagY, sap * 2, 0, 0.95);
    nucleus(cos(s + 2.6) * R * 0.22 + life.lagX, sin(s + 2.6) * R * 0.22 + life.lagY, R * 0.27, tint, t, life.seed);
    stamp(sheen(), 0, 0, R * 1.8, 0, 0.7);
    ctx.restore();
    rim(outer, R, tint, { alpha: 0.85 });
  }

  // A round body with one great eye, and beside it the harpoon, which takes a while to grow back
  function harpooner(npc, R, t, life) {
    const tint = TINTS.harpooner, now = Date.now(), aims = npc.aimTime ? clamp((now - npc.aimFrom) / npc.aimTime) : 0, loaded = npc.firedAt ? clamp((now - npc.firedAt - 250) / 1900) : 1;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) for (const [wide, alpha] of [[R * 0.16, 0.2], [R * 0.07, 0.85]]) { // Two whips drive it
      line(Array.from({ length: 13 }, (_, k) => [-R * (0.85 + k * 0.17), side * R * 0.32 + sin(t * 9 - k * 0.75 + side) * R * 0.028 * (k + 2) + npc.bend * k * R * 0.05]), wide, rgba(tint.light, alpha));
    }
    ctx.scale(1 - 0.12 * aims, 1 + 0.1 * aims);
    const path = loop(ring(36, (a) => { const far = R * (1 + 0.06 * cos(2 * a) + 0.03 * sin(3 * a + t * 1.6)); return [cos(a) * far * 1.08, sin(a) * far * 0.96]; }));
    drawGlow(0, 0, R * 1.8, tint.light.join(', '), 0.16);
    jelly(path, R, tint, { clear: 0.72 });
    stamp(plasma(2), life.lagX * 0.1, 0, R * 1.8, life.seed, 0.7);
    stamp(sheen(), 0, 0, R * 1.9, -npc.angle, 0.8);
    ctx.restore();
    rim(path, R, tint);
    if (loaded > 0.05) { // The harpoon, wound up in its capsule
      const from = lerp(-0.1, -0.42, aims) * R, to = (from + R * 1.25 * loaded), y = R * 0.5;
      line([[from, y], [to, y * 0.94]], R * 0.34, rgba(tint.deep, 0.7));
      line([[from, y], [to, y * 0.94]], R * 0.24, rgba([255, 214, 224], 0.5 + 0.4 * loaded));
      line(Array.from({ length: 15 }, (_, k) => [lerp(from, to - R * 0.2, k / 14), y + (k % 2 ? -1 : 1) * R * 0.08]), R * 0.045, rgba([196, 40, 96], 0.9));
      barb(to + R * 0.18, y * 0.94, 0, R * 0.3 * loaded, 1);
      if (aims) drawGlow(to, y, R * 1.5 * aims, '255, 92, 128', 0.95 * aims);
    }
    const ex = R * 0.3, ey = -R * 0.3, wide = 0.5 + 0.12 * aims; // The eye, which never leaves you
    ctx.fillStyle = 'rgba(34, 6, 26, 0.94)';
    ctx.beginPath(); ctx.arc(ex, ey, R * wide * 0.92, 0, TAU); ctx.fill();
    const iris = ctx.createRadialGradient(ex + R * 0.12, ey, 0, ex + R * 0.1, ey, R * wide * 0.8);
    iris.addColorStop(0, 'rgba(16, 2, 16, 1)');
    iris.addColorStop(0.34, 'rgba(24, 2, 18, 1)');
    iris.addColorStop(0.42, aims ? 'rgba(255, 84, 70, 1)' : 'rgba(255, 184, 92, 1)');
    iris.addColorStop(1, 'rgba(150, 34, 74, 0.95)');
    ctx.fillStyle = iris;
    ctx.beginPath(); ctx.arc(ex + R * 0.09, ey, R * wide * 0.7, 0, TAU); ctx.fill();
    stamp(bubble(), ex + R * 0.09, ey, R * wide * 1.62, -npc.angle, 0.95);
  }
  function barb(x, y, turn, size, alpha) { // The point of a harpoon
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.fillStyle = `rgba(255, 244, 248, ${alpha})`;
    ctx.beginPath();
    ctx.moveTo(size, 0); ctx.lineTo(-size * 0.7, -size * 0.62); ctx.lineTo(-size * 0.25, 0); ctx.lineTo(-size * 0.7, size * 0.62);
    ctx.fill();
    ctx.restore();
  }

  // Looks like something that grows on the rock: a stalk, and arms with sticky drops at their
  // ends. Each arm is a chain of points around the snare. over: only the arms above its prey
  const ARMS = 11;
  function armsOf(npc, t) {
    const R = npc.radius, base = npc.angle || 0, seed = parseInt(npc.id.split('_').pop(), 10) || 0, now = Date.now();
    const prey = npc.grip && !(npc.lostAt && now - npc.lostAt < 600) && creatures().find(c => c.id === npc.grip), at = prey && spot(prey), me = spot(npc);
    const want = prey ? 1 : 0, dt = clamp((now - (npc.armsAt || now)) / 1000, 0, 0.1);
    npc.armsAt = now;
    npc.closed = lerp(npc.closed || 0, want, 1 - exp(-dt * (want ? 16 : 3.2)));
    npc.tension = lerp(npc.tension || 0, npc.isTense ? 1 : 0, 1 - exp(-dt * 9));
    if (at) npc.preyAt = { x: at.x - me.x, y: at.y - me.y, r: prey.radius || 9 };
    return Array.from({ length: ARMS }, (_, i) => {
      const share = i / (ARMS - 1) * 2 - 1, a = base + share * 1.95, long = 70 + 12 * sin(i * 5.1 + seed), n = 9, points = [];
      const root = { x: cos(a) * R * 0.72, y: sin(a) * R * 0.72 };
      let x = root.x, y = root.y;
      for (let k = 1; k <= n; k++) {
        const u = k / n, sway = 0.5 * u * sin(t * 0.75 + i * 1.9 - u * 1.8) + 0.3 * u * u * (i % 2 ? 1 : -1), shiver = npc.tension * 0.12 * sin(t * 46 + i * 2 + k);
        const w = a + sway * (1 - 0.7 * npc.tension) + shiver;
        x += cos(w) * long / n;
        y += sin(w) * long / n;
        let px = x, py = y;
        if (npc.closed > 0.01 && npc.preyAt) { // Bends over and around what it holds
          const p = npc.preyAt, to = atan2(p.y, p.x) + share * 0.5 * (1 - u), curl = share * 2.6 * u, d = hypot(p.x, p.y);
          const cx = lerp(root.x, p.x + cos(to + curl) * (p.r * 0.9 + 3), u ** 0.8), cy = lerp(root.y, p.y + sin(to + curl) * (p.r * 0.9 + 3), u ** 0.8);
          const bow = sin(u * PI) * share * min(26, d * 0.4);
          px = lerp(px, cx - sin(to) * bow, npc.closed);
          py = lerp(py, cy + cos(to) * bow, npc.closed);
        }
        points.push({ x: px, y: py });
      }
      return { i, root, points };
    });
  }
  function drawArms(npc, arms, t) {
    const tint = TINTS.snare;
    for (const { i, root, points } of arms) {
      drawTaperedTail(points, root, npc.radius * 0.4, '#86a04c', 0.86);
      for (let k = 2; k < points.length; k += 2) stamp(bubble(), points[k].x, points[k].y, 5.4 - k * 0.2, 0, 0.8);
      const tip = points[points.length - 1], shimmer = 0.6 + 0.4 * sin(t * 2.2 + i * 1.3);
      drawGlow(tip.x, tip.y, 10 + 5 * npc.tension, npc.closed > 0.5 || npc.tension > 0.3 ? '255, 122, 84' : '255, 214, 120', 0.55 * shimmer + 0.35 * npc.tension + npc.closed * min(0.5, (npc.stings || 0) * 0.07));
      ctx.fillStyle = rgba(tint.core, 0.85);
      ctx.beginPath(); ctx.arc(tip.x, tip.y, 2.5, 0, TAU); ctx.fill();
      stamp(bubble(), tip.x, tip.y, 9.5, 0, 0.95);
    }
  }
  function snare(npc, R, t, life) {
    const tint = TINTS.snare, base = npc.angle || 0, back = { x: -cos(base) * R * 1.7, y: -sin(base) * R * 1.7 };
    npc.arms = armsOf(npc, t);
    // Its foot holds on to the rock behind it: narrow in the middle, spread out where it sticks
    ctx.save();
    ctx.rotate(base);
    const bob = sin(t * 0.6) * R * 0.05, foot = skinOf([-0.5, -0.62, -1.1, -0.42 + bob / R, -1.62, -0.78, -2.02, -1.12, -2.2, -0.62, -2.12, -0.2, -2.24, 0.24, -2.14, 0.7, -1.94, 1.08, -1.58, 0.74, -1.1, 0.4 + bob / R, -0.5, 0.62], R);
    jelly(foot, R * 1.2, tint, { cx: -R * 1.3, clear: 0.84 });
    for (const y of [-0.34, 0, 0.34]) line([[-R * 0.8, y * R * 0.7], [-R * 1.2, y * R * 0.6 + bob], [-R * 1.95, y * R * 1.7]], R * 0.07, rgba(tint.light, 0.28));
    ctx.restore();
    ctx.restore();
    drawArms(npc, npc.arms.filter(({ i }) => !(npc.closed > 0.3 && i % 3 === 1)), t);
    const path = loop(ring(40, (a, i) => { const far = R * (0.94 + 0.05 * (i % 4 < 2 ? 1 : -1) + 0.02 * sin(t * 1.3 + a * 2)); return [cos(a) * far, sin(a) * far]; }));
    jelly(path, R, tint, { clear: 0.84 });
    const gape = 0.3 + 0.1 * sin(t * 1.1) + 0.22 * npc.closed; // The mouth in the middle, with a ring of teeth
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU + base, tooth = R * (gape + 0.16);
      line([[cos(a) * tooth, sin(a) * tooth], [cos(a) * R * gape * 0.6, sin(a) * R * gape * 0.6]], R * 0.09, rgba(tint.skin, 0.75));
      line([[cos(a + 0.26) * R * 0.92, sin(a + 0.26) * R * 0.92], [cos(a + 0.26) * tooth, sin(a + 0.26) * tooth]], R * 0.06, rgba(tint.light, 0.35));
    }
    ctx.fillStyle = 'rgba(38, 8, 10, 0.9)';
    ctx.beginPath(); ctx.arc(0, 0, R * gape * 0.75, 0, TAU); ctx.fill();
    drawGlow(0, 0, R * gape, tint.core.join(', '), 0.5 + 0.4 * npc.closed);
    stamp(sheen(), 0, 0, R * 1.85, 0, 0.7);
    ctx.restore();
    rim(path, R, tint);
  }

  // A ball of spines around a glowing core. Lit, it swells and flickers faster and faster
  function burster(npc, R, t, life) {
    const tint = TINTS.burster, lit = npc.litAt ? clamp((Date.now() - npc.litAt) / npc.fuse) : 0, size = 1 + 0.55 * lit ** 1.4, blink = lit ? 0.5 + 0.5 * sin(26 * lit * lit * PI) : 0;
    const hot = { ...tint, body: mixRgb(tint.body, [255, 84, 40], lit), light: mixRgb(tint.light, [255, 236, 214], blink), core: tint.core }, r = R * size, turn = life.seed + t * 0.35;
    if (lit) {
      ctx.save();
      ctx.scale(1 / (npc.pose?.long || 1), 1 / (npc.pose?.wide || 1));
      ctx.beginPath(); ctx.arc(0, 0, BURST_REACH, 0, TAU);
      ctx.fillStyle = `rgba(255, 120, 50, ${0.03 + 0.1 * lit * blink})`; ctx.fill();
      ctx.lineWidth = 1.4; ctx.strokeStyle = `rgba(255, 176, 96, ${0.16 + 0.42 * lit})`; ctx.setLineDash([7, 9]); ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
      if (blink > 0.5) ctx.translate(sin(t * 91) * 1.6 * lit, cos(t * 83) * 1.6 * lit);
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const a = turn + i / 18 * TAU, long = r * (1.38 + 0.2 * (i % 3) + 0.05 * sin(t * 3 + i * 2)) + 5 * lit, x = cos(a), y = sin(a);
      line([[x * r * 0.9, y * r * 0.9], [x * long, y * long]], 2.3, rgba(hot.body, 0.9));
      line([[x * r * 0.9, y * r * 0.9], [x * long, y * long]], 0.9, rgba(hot.skin, 0.9));
      ctx.fillStyle = rgba(hot.light, 0.95);
      ctx.beginPath(); ctx.arc(x * long, y * long, 1.5, 0, TAU); ctx.fill();
    }
    const path = loop(ring(26, (a) => [cos(a) * r, sin(a) * r]));
    drawGlow(0, 0, r * 2.2, lit ? '255, 110, 50' : tint.light.join(', '), 0.2 + 0.6 * lit * blink);
    jelly(path, r, hot, { clear: 0.7 });
    for (let i = 0; i < 7; i++) { // Pressed full of drops that want out
      const a = i * 2.4 - turn * 2, d = r * (i ? 0.52 : 0) * (1 + 0.05 * sin(t * (2 + 9 * lit) + i));
      drawGlow(cos(a) * d, sin(a) * d, r * 0.42, '255, 150, 60', 0.75 + 0.25 * blink);
      stamp(bubble(), cos(a) * d, sin(a) * d, r * 0.5, 0, 0.8);
    }
    if (blink) drawGlow(0, 0, r * 1.05, '255, 244, 220', 0.85 * blink * lit);
    stamp(sheen(), 0, 0, r * 1.86, 0, 0.9);
    ctx.restore();
    rim(path, r, hot);
  }

  // A ribbed shell over a soft frilled foot, which it pulls in when something hurts it
  const GROOVES = Array.from({ length: 13 }, (_, i) => (i / 12 - 0.5) * 2.5);
  function grazer(npc, R, t, life) {
    const tint = TINTS.grazer, now = Date.now(), tucked = npc.hurtAt ? 1 - rise(700, 1700, now - npc.hurtAt) : 0, speed = hypot(life.vx, life.vy), rush = clamp(speed / 100), out = 1 - 0.32 * tucked;
    const frill = loop(ring(66, (a) => {
      const ruffle = 1 + 0.075 * sin(a * 11 - t * (3 + 9 * rush)) + 0.03 * sin(a * 23 + t * 2);
      return [cos(a) * R * 1.5 * out * ruffle, sin(a) * R * 1.14 * out * ruffle];
    }));
    // A soft head in front, whose arm rakes in what it eats
    const rake = sin(t * 2.4 + life.seed) * (1 - rush), head = R * (1.42 - 0.5 * tucked);
    ctx.lineCap = 'round';
    line([[head * 0.7, 0], [head + R * 0.3, rake * R * 0.22], [head + R * 0.52, rake * R * 0.6]], R * 0.16, 'rgba(186, 160, 226, 0.85)');
    ctx.fillStyle = 'rgba(168, 140, 214, 0.9)';
    ctx.beginPath(); ctx.ellipse(head * 0.92, 0, R * 0.34, R * 0.27, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(150, 122, 206, 0.6)';
    ctx.fill(frill);
    ctx.lineWidth = 1.3; ctx.strokeStyle = 'rgba(226, 208, 255, 0.85)'; ctx.stroke(frill);
    // The shell, grown ring by ring from its peak
    const peak = { x: -R * 0.3, y: 0 };
    const oval = (k) => { ctx.beginPath(); ctx.ellipse(lerp(peak.x, 0, k), 0, R * 1.14 * k, R * 0.82 * k, 0, 0, TAU); };
    oval(1);
    const light = { x: SUN.x * cos(npc.angle || 0) + SUN.y * sin(npc.angle || 0), y: SUN.y * cos(npc.angle || 0) - SUN.x * sin(npc.angle || 0) }; // The sun stays where it is when it turns
    const dome = ctx.createRadialGradient(peak.x + light.x * R * 0.4, light.y * R * 0.4, 0, 0, 0, R * 1.25);
    dome.addColorStop(0, 'rgba(255, 248, 232, 1)');
    dome.addColorStop(0.45, 'rgba(222, 192, 164, 1)');
    dome.addColorStop(1, 'rgba(118, 84, 92, 1)');
    ctx.fillStyle = dome;
    ctx.fill();
    ctx.save();
    ctx.clip();
    for (let i = 5; i; i--) { oval(i / 5.4); ctx.lineWidth = R * 0.05; ctx.strokeStyle = i % 2 ? 'rgba(120, 78, 84, 0.42)' : 'rgba(255, 240, 220, 0.5)'; ctx.stroke(); }
    for (const a of GROOVES) for (const way of [0, PI]) line([[peak.x + cos(a + way) * R * 0.16, sin(a + way) * R * 0.12], [cos(a + way) * R * 1.3, sin(a + way) * R]], R * 0.05, 'rgba(98, 62, 74, 0.32)');
    shine(() => { ctx.lineWidth = R * 0.1; ctx.strokeStyle = 'rgba(140, 190, 255, 0.2)'; oval(0.86); ctx.stroke(); });
    ctx.restore();
    oval(1);
    ctx.lineWidth = R * 0.07; ctx.strokeStyle = 'rgba(255, 238, 216, 0.75)'; ctx.stroke();
    drawGlow(peak.x + light.x * R * 0.34, light.y * R * 0.34, R * 0.42, '255, 255, 255', 0.6);
  }

  // One spark of a shoal
  function glimmer(npc, R, t, life) {
    const tint = TINTS.glimmer, speed = hypot(life.vx, life.vy), flash = clamp((speed - 90) / 130), beat = 0.7 + 0.3 * sin(t * 3.1 + life.seed);
    drawGlow(0, 0, R * (3 + 2.4 * flash), tint.light.join(', '), 0.34 * beat + 0.4 * flash);
    ctx.rotate(npc.angle || 0);
    const body = ctx.createLinearGradient(-R * 1.4, 0, R * 1.4, 0);
    body.addColorStop(0, rgba(tint.body, 0.65));
    body.addColorStop(1, rgba(tint.skin, 0.98));
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, 0, R * 1.35, R * 0.66, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(8, 34, 60, 0.9)';
    ctx.beginPath(); ctx.arc(R * 0.72, 0, R * 0.2, 0, TAU); ctx.fill();
    shine(() => drawGlow(-R * 0.2, 0, R * 1.1, '255, 255, 255', 0.8 * beat));
  }

  // A great bell. It draws together, shoots forward, and glides on while its arms trail behind
  function bell(npc, R, t, life) {
    const tint = TINTS.bell, speed = hypot(life.vx, life.vy);
    npc.squeeze = lerp(npc.squeeze || 0, clamp((speed - 16) / 52), 0.07);
    const q = npc.squeeze, wide = 1.04 - 0.22 * q, long = 0.86 + 0.16 * q, seed = life.seed % 100, lag = clamp(npc.bend, -1, 1);
    const trail = (x, y, length, sway, phase, n) => Array.from({ length: n + 1 }, (_, k) => {
      const u = k / n;
      return [x - length * u, y * (1 - 0.4 * u * (0.4 + q)) + sin(t * 1.9 - u * 5 + phase) * sway * u + lag * length * 0.75 * u * u];
    });
    ctx.lineCap = ctx.lineJoin = 'round';
    drawGlow(0, 0, R * 2, tint.light.join(', '), 0.2 + 0.08 * sin(t * 0.9 + seed));
    for (let i = 0; i < 15; i++) { // Fine threads along its edge
      const y = (i / 14 * 2 - 1) * R * 0.92 * wide, points = trail(-R * 0.2, y, R * (1.5 + 0.55 * sin(i * 3.7 + seed) ** 2), R * 0.13, i * 0.9, 12);
      const [x0, y0] = points[0], [x1, y1] = points[12], fade = ctx.createLinearGradient(x0, y0, x1, y1);
      fade.addColorStop(0, rgba(tint.light, 0.62));
      fade.addColorStop(1, rgba(tint.light, 0));
      line(points, 1.5, fade);
    }
    for (let i = 0; i < 4; i++) { // Four frilled arms from its middle
      const y = (i - 1.5) * R * 0.2, points = trail(R * 0.05, y, R * 1.3, R * 0.16, i * 1.7 + seed, 14), [x1, y1] = points[14], fade = ctx.createLinearGradient(0, y, x1, y1);
      fade.addColorStop(0, 'rgba(255, 190, 236, 0.75)');
      fade.addColorStop(1, 'rgba(214, 170, 255, 0)');
      line(points, R * 0.13, fade);
      line(points.map(([x, py], k) => [x, py + (k % 2 ? 1 : -1) * R * 0.055]), 1.2, fade);
    }
    // The bell itself, open at the back, with a scalloped edge
    const edge = [];
    for (let i = 0; i <= 26; i++) { const a = -PI * 0.56 + i / 26 * PI * 1.12; edge.push(cos(a) * long + 0.02, sin(a) * 0.98 * wide); }
    for (let i = 1; i < 18; i++) { const u = 1 - i / 18 * 2; edge.push(-0.15 - 0.1 * (1 - u * u) + (i % 2 ? -0.07 : 0.03) * (1 + 0.4 * sin(t * 2.4 + i)), u * 0.92 * wide); }
    const path = skinOf(edge, R);
    jelly(path, R, tint, { cx: R * 0.25, clear: 0.34 });
    ctx.lineWidth = 1;
    for (let i = 0; i < 13; i++) { // Canals from its middle to the edge
      const a = -PI * 0.55 + i / 12 * PI * 1.1, x = R * 0.3;
      line([[x + cos(a) * R * 0.14, sin(a) * R * 0.14], [x * 0.6 + cos(a) * R * long * 0.6, sin(a) * R * 0.62 * wide], [cos(a) * R * long, sin(a) * R * wide]], 1.1, rgba(tint.light, 0.3));
    }
    const glow = 0.75 + 0.25 * sin(t * 1.3 + seed);
    for (let i = 0; i < 4; i++) { // Four horseshoes of light
      const a = i / 4 * TAU + PI / 4, x = R * 0.3 + cos(a) * R * 0.23, y = sin(a) * R * 0.23 * wide;
      drawGlow(x, y, R * 0.3, tint.core.join(', '), 0.5 * glow);
      ctx.beginPath(); ctx.arc(x, y, R * 0.13, a - 2.1, a + 2.1);
      ctx.lineWidth = R * 0.055; ctx.strokeStyle = `rgba(255, 196, 238, ${0.9 * glow})`; ctx.stroke();
    }
    stamp(sheen(), R * 0.22, 0, R * 1.6, -npc.angle, 0.75, R * 1.75 * wide);
    ctx.restore();
    rim(path, R, tint, { alpha: 0.9 });
    shine(() => { // Lights that run along the edge
      for (let i = 0; i < 9; i++) {
        const u = i / 8 * 2 - 1, on = 0.5 + 0.5 * sin(t * 3.2 - i * 0.8 + seed);
        drawGlow(-R * (0.17 + 0.1 * (1 - u * u)), u * R * 0.9 * wide, R * 0.13, '196, 226, 255', 0.25 + 0.75 * on ** 3);
      }
    });
  }

  // Slim and quick, with a stripe that shows from afar what it does for a living
  function cleaner(npc, R, t, life) {
    const tint = TINTS.cleaner;
    drawGlow(0, 0, R * 2.4, tint.light.join(', '), 0.28);
    ctx.rotate(npc.angle || 0);
    const body = ctx.createLinearGradient(0, -R * 0.7, 0, R * 0.7);
    body.addColorStop(0, rgba(tint.deep, 0.95));
    body.addColorStop(0.5, rgba(tint.body, 0.95));
    body.addColorStop(1, rgba(tint.deep, 0.95));
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, 0, R * 1.6, R * 0.62, 0, 0, TAU); ctx.fill();
    ctx.lineCap = 'round';
    line([[-R * 1.4, 0], [R * 1.25, 0]], R * 0.34, 'rgba(120, 246, 255, 0.95)');
    line([[-R * 1.2, 0], [R * 1.1, 0]], R * 0.12, 'rgba(255, 255, 255, 0.9)');
    for (const side of [-1, 1]) line([[R * 0.3, side * R * 0.5], [-R * 0.1, side * R * (1.05 + 0.2 * sin(t * 24 + side + life.seed))]], 1, rgba(tint.light, 0.75));
  }

  const LOOKS = { hunter, amoeba, amoebaHalf: amoeba, amoebaQuarter: amoeba, harpooner, snare, burster, grazer, glimmer, bell, cleaner };
  const TURNS = ['hunter', 'harpooner', 'grazer', 'bell']; // Drawn facing right, then turned
  function draw(npc, x, y) {
    if (!isInView(x, y, npc.radius * 3 + 90)) return;
    if (npc.bend === undefined) face(npc, Date.now() / 1000); // It has only just come
    const t = performance.now() / 1000, pose = npc.pose || Combat.CALM, R = npc.radius, life = lifeOf(npc, x, y), tint = TINTS[npc.variant];
    if (npc.tail && hasTail(npc)) drawTaperedTail(npc.tail, { x, y }, R * 1.05, npc.color, 0.9);
    ctx.save();
    ctx.translate(x, y);
    if (pose.heat > 0.02) drawGlow(0, 0, R * 2.1, '255, 58, 58', 0.6 * pose.heat);
    ctx.rotate(pose.axis);
    ctx.scale(pose.long, pose.wide);
    ctx.rotate(pose.turn - pose.axis);
    if (TURNS.includes(npc.variant)) ctx.rotate(npc.angle || 0);
    LOOKS[npc.variant](npc, R, t, life, pose);
    ctx.restore();
    if (tint === AMOEBA) Combat.drawWounds(npc, x, y, R);
  }

  // ---------- Over all creatures ----------
  function drawOver() {
    const now = Date.now(), t = performance.now() / 1000;
    for (const npc of Object.values(npcs)) {
      if (npc.variant === 'snare' && npc.closed > 0.3 && npc.arms) {
        const { x, y } = spot(npc);
        ctx.save();
        ctx.translate(x, y);
        drawArms(npc, npc.arms.filter(({ i }) => i % 3 === 1), t);
        ctx.restore();
      }
      if (npc.variant === 'cleaner') pick(npc, t);
    }
    for (const s of slack) thread(s, s.far, 0.5 * (1 - (now - s.at) / 500), t, 1 + (now - s.at) / 90);
    for (const d of darts) {
      const at = tipOf(d), age = now - d.at;
      if (!isInView(at.x, at.y, 60)) continue;
      if (age < THREAD) thread(d, d.far - 12, 0.75 * (1 - age / THREAD), t, 1);
      const back = { x: at.x - cos(d.angle) * 30, y: at.y - sin(d.angle) * 30 }, wake = ctx.createLinearGradient(back.x, back.y, at.x, at.y);
      wake.addColorStop(0, 'rgba(255, 130, 170, 0)');
      wake.addColorStop(1, 'rgba(255, 206, 222, 0.95)');
      ctx.lineCap = 'round';
      line([[back.x, back.y], [at.x, at.y]], 3.4, wake);
      drawGlow(at.x, at.y, 15, '255, 110, 156', 0.75 + 0.2 * sin(t * 20));
      barb(at.x, at.y, d.angle, 7.5, 1);
    }
    for (const tad of myTadpoles) hint(tad, now);
  }
  function thread({ x, y, angle }, far, alpha, t, loose) {
    if (alpha <= 0) return;
    line(Array.from({ length: 17 }, (_, k) => {
      const u = k / 16, off = sin(u * 13 + t * 9) * 2.4 * loose * sin(u * PI);
      return [x + cos(angle) * far * u - sin(angle) * off, y + sin(angle) * far * u + cos(angle) * off];
    }), 1.1, `rgba(255, 206, 226, ${alpha})`);
  }
  // Where a cleaner picks at a wound, it glitters
  function pick(npc, t) {
    const tad = creatures().find(c => c.health < (c.maxHealth || maxHealthOf(c)) && distanceBetween(c, npc) < (c.radius || 9) + 24);
    if (!tad) return;
    const { x, y } = spot(npc), a = npc.angle || 0, on = max(0, sin(t * 6 + x)) ** 6;
    if (on > 0.05) drawGlint(x + cos(a) * 10, y + sin(a) * 10, 5 * on, 0.9 * on);
  }
  // Held fast: the key that sets it free
  function hint(tad, now) {
    const npc = selectedTadpoles.has(tad.id) && holderOf(tad);
    if (!npc || now - npc.heldAt < 350 || isSecondaryWindow) return;
    const { x, y } = spot(tad), up = y - tad.radius - 34 - 2 * abs(sin(now / 150)), wide = 52;
    ctx.save();
    ctx.globalAlpha = clamp((now - npc.heldAt - 350) / 200);
    ctx.beginPath(); ctx.roundRect(x - wide / 2, up - 10, wide, 20, 5);
    ctx.fillStyle = 'rgba(6, 20, 40, 0.82)'; ctx.fill();
    ctx.lineWidth = 1.3; ctx.strokeStyle = 'rgba(214, 240, 255, 0.85)'; ctx.stroke();
    ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#eaf8ff'; ctx.fillText(Phone.isSmall ? 'DODGE' : 'SPACE', x, up + 0.5); // On a phone there is a button that says so
    ctx.restore();
  }

  function listen() {
    socket.on('aim', ({ id, to, time }) => {
      const npc = npcs[id], target = myTadpoles.find(t => t.id === to);
      if (!npc) return;
      Object.assign(npc, { aimsAt: to, aimFrom: Date.now(), aimTime: time });
      if (target) raiseAlarm(target, npc);
    });
    socket.on('dart', (d) => {
      const npc = npcs[d.id];
      if (npc) Object.assign(npc, { aimTime: 0, firedAt: Date.now() });
      darts.push({ ...d, by: d.id, at: Date.now(), far: 0, met: new Set() });
    });
    socket.on('burst', burst);
  }

  return { isOne, isHidden, isLurking, remainsOf, lights, toneOf, step, face, draw, drawOver, holderOf, holdsOf, slipped, healing, listen };
})();

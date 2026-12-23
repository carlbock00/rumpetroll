// Landmarks in the browser: drawing, their effects on your creatures, the
// minimap and discovery messages. Where they are comes from landmarks.js.
// Loaded after landmarks.js and before game.js, sharing its global scope.
const VENT_DAMAGE = 0.03;      // Share of max health lost per quarter second in a plume

let soupTimers = {};           // landmark id → time its ribozyme is ready (0 = ready now)

// Called from initExpansion, once game.js has made the socket
function initLandmarks() {
  Terrain.setBroken(isBroken); // Broken boulders are no longer in the way
  socket.on('foodDrift', (moved) => {
    for (const [id, x, y] of moved) {
      if (food[id]) Object.assign(food[id], { fixX: x - food[id].x, fixY: y - food[id].y });
    }
  });
  socket.on('soupState', (state) => {
    const now = Date.now();
    soupTimers = {};
    for (const [id, remaining] of Object.entries(state)) soupTimers[id] = remaining > 0 ? now + remaining : 0;
  });
}

// Reefs heal; vents help bacteria farm (they love the heat)
function reefHealFactor(tad) {
  const reef = Landmarks.reefAt(tad.x, tad.y);
  return reef && reefStands(reef) ? 3 + 2 * mutationCount('reef') : 1;
}
// Currents carry your creatures, faster with Current Riders
function colonyFlow(tad, near) {
  const flow = Landmarks.currentAt(tad.x, tad.y, near);
  const boost = 1 + 0.35 * mutationCount('rider');
  return { x: flow.x * boost, y: flow.y * boost };
}
function ventFarmFactor(tad) {
  return Landmarks.ventFeeding(tad.x, tad.y, isBroken);
}

// ---------- Drifting food and items ----------
// Moved once per drawn frame, by the real time passed, so they glide as smoothly
// as the creatures do. (Physics steps come unevenly: some frames get none, some two.)
function glide(thing, tad, range, topSpeed, steps) {
  // Pull eases in from nothing at the edge of the range, and out again
  let wantX = 0, wantY = 0;
  if (tad) {
    const dx = tad.x - thing.x, dy = tad.y - thing.y, dist = Math.hypot(dx, dy);
    if (dist > 1 && dist < range) {
      const speed = topSpeed * (1 - (dist / range) ** 2);
      wantX = dx / dist * speed;
      wantY = dy / dist * speed;
    }
  }
  const ease = 1 - Math.pow(0.86, steps);
  thing.pullX = (thing.pullX || 0) + (wantX - (thing.pullX || 0)) * ease;
  thing.pullY = (thing.pullY || 0) + (wantY - (thing.pullY || 0)) * ease;
  const flow = Landmarks.currentAt(thing.x, thing.y);
  thing.x += (thing.pullX + flow.x) * steps;
  thing.y += (thing.pullY + flow.y) * steps;

  // The server only knows about currents. Blend its corrections in, but not while being pulled
  if (tad) thing.fixX = thing.fixY = 0;
  if (thing.fixX || thing.fixY) {
    const blend = 1 - Math.pow(0.92, steps);
    thing.x += thing.fixX * blend;
    thing.y += thing.fixY * blend;
    thing.fixX *= 1 - blend;
    thing.fixY *= 1 - blend;
  }
}

const RECEPTOR_RANGE = 130;
function glideAll() {
  const steps = Math.min(renderDeltaTime / PHYSICS_TIMESTEP, 4);
  const receptors = isDead || isSecondaryWindow ? [] : myTadpoles.filter(t => hasPerk(t, 'magnet'));
  for (const item of Object.values(food)) {
    let puller = null, best = RECEPTOR_RANGE;
    for (const tad of receptors) {
      if ((tad.food || 0) >= getFoodCapacity(tad)) continue;
      const dist = Math.hypot(tad.x - item.x, tad.y - item.y);
      if (dist < best && Terrain.sees(tad, item)) { best = dist; puller = tad; }
    }
    glide(item, puller, RECEPTOR_RANGE, 2.4, steps);
  }
  for (const item of Object.values(looseItems)) glide(item, item.puller, PULL_RANGE, 3.5, steps);
}

// ---------- Effects on your creatures (every frame) ----------
function updateLandmarks(now) {
  for (const tad of myTadpoles) {
    const near = Landmarks.landmarksNear(tad.x, tad.y, 0);

    if (!tad.isHibernating) {
      const flow = colonyFlow(tad, near);
      tad.x += flow.x;
      tad.y += flow.y;
    }

    // Bacteria are heat lovers: the plume doesn't hurt them
    if (tad.type !== 'bacteria' && !hasTech('thermophily') && now > (tad.ventBurnAt || 0) && Landmarks.ventPlumeAt(tad.x, tad.y, near)) burn(tad, now);

    for (const l of near) {
      const id = `mark:${l.kind}`;
      if (hasFound(id) || landmarkDistance(l, tad) > 300) continue;
      announce(`${Landmarks.KINDS[l.kind].name} +${FOUND_XP.mark} XP`, 'discovery');
      find(id, FOUND_XP.mark);
    }
  }
}

function burn(tad, now) {
  tad.ventBurnAt = now + 250;
  tad.health -= maxHealthOf(tad) * VENT_DAMAGE;
  if (now <= (tad.ventWarnAt || 0)) return;
  tad.ventWarnAt = now + 1500;
  spawnDamageText(tad.x, tad.y, 0, 'Too hot!');
}

// Distance to a landmark's edge-ish centre (a current's nearest point on its axis)
function landmarkDistance(l, p) {
  if (l.kind !== 'current') return Math.hypot(p.x - l.x, p.y - l.y);
  const { along } = Landmarks.currentLocate(l, p.x, p.y);
  const nearest = Landmarks.currentPoint(l, Math.max(-l.length / 2, Math.min(l.length / 2, along)));
  return Math.hypot(p.x - nearest.x, p.y - nearest.y);
}

// ---------- Drawing (in world space, under creatures and food) ----------
function drawLandmarks() {
  glideAll();
  drawScenery();
  drawPlaces();
  drawAmbienceBack();
  drawGlowingPlankton();
  const t = performance.now() / 1000; // A small clock: canvas arcs vanish at huge angles
  const range = Math.max(view.width, view.height) / 2 + 400;
  const visible = Landmarks.landmarksNear(camera.x, camera.y, range);
  const order = { current: 0, soup: 1, reef: 2, vent: 3 };
  visible.sort((a, b) => order[a.kind] - order[b.kind]);
  ctx.save();
  for (const l of visible) {
    if (l.kind === 'vent') drawVent(l, t);
    else if (l.kind === 'reef') drawReef(l, t);
    else if (l.kind === 'soup') {
      if (isBroken(`${l.id}:n0`)) ctx.globalAlpha = 0.5; // A beaten pool lies still
      drawSoup(l, t);
      ctx.globalAlpha = 1;
    }
    else drawCurrent(l, t);
  }
  ctx.restore();
  Scenery.drawBelow();
  Dust.draw();
  drawObjects(t);
  drawLines();
}

// An irregular rock outline, the same every frame
function rockPath(x, y, radius, seed, points = 11) {
  ctx.beginPath();
  for (let i = 0; i <= points; i++) {
    const a = (i % points) / points * Math.PI * 2;
    const r = radius * (0.78 + 0.22 * Math.abs(Math.sin(seed * 12.9898 + (i % points) * 78.233)));
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function glow(x, y, radius, color, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, `rgba(${color}, ${alpha})`);
  g.addColorStop(1, `rgba(${color}, 0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawVent(l, t) {
  const { plume, feed } = Landmarks.KINDS.vent, solid = Minerals.draws('chimney');
  if (!solid) {
    glow(l.x, l.y, feed, '255, 110, 40', 0.16 + Math.sin(t * 1.3 + l.seed) * 0.03);
    glow(l.x, l.y, plume * 1.6, '255, 150, 60', 0.22);
  }

  // Pale mineral crust (sulfides) spread round the vent
  if (!solid) for (let i = 0; i < 9; i++) {
    const a = l.seed + i * 0.7;
    const d = 60 + ((i * 37) % 70);
    rockPath(l.x + Math.cos(a) * d, l.y + Math.sin(a) * d, 7 + (i % 4) * 3, l.seed + i, 7);
    ctx.fillStyle = i % 3 ? 'rgba(200, 180, 120, 0.22)' : 'rgba(230, 230, 200, 0.18)';
    ctx.fill();
  }

  // Hot zone: a slowly turning dashed ring
  ctx.setLineDash([5, 9]);
  ctx.lineDashOffset = -t * 12;
  ctx.strokeStyle = 'rgba(255, 130, 60, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(l.x, l.y, plume, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  const chimney = (x, y, size, seed) => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    rockPath(x + 4, y + 5, size, seed);
    ctx.fill();
    rockPath(x, y, size, seed);
    ctx.fillStyle = '#3a2a24';
    ctx.fill();
    ctx.strokeStyle = 'rgba(190, 120, 70, 0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();
    rockPath(x - size * 0.08, y - size * 0.1, size * 0.66, seed + 3, 9);
    ctx.fillStyle = '#54392d';
    ctx.fill();
    const pulse = 0.85 + Math.sin(t * 3 + seed) * 0.15;
    const mouth = ctx.createRadialGradient(x, y, 0, x, y, size * 0.5);
    mouth.addColorStop(0, `rgba(255, 240, 170, ${pulse})`);
    mouth.addColorStop(0.4, `rgba(255, 120, 40, ${pulse * 0.95})`);
    mouth.addColorStop(1, 'rgba(120, 30, 10, 0)');
    ctx.fillStyle = mouth;
    ctx.beginPath();
    ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
    ctx.fill();
  };
  if (!solid) for (const c of l.chimneys) {
    chimney(l.x + Math.cos(c.angle) * c.dist, l.y + Math.sin(c.angle) * c.dist, c.size + 4, l.seed + c.angle);
  }
  if (!solid) chimney(l.x, l.y, 44, l.seed);

  // Smoke billowing out of the main chimney, lit orange near the mouth, plus sparks
  if (!solid) for (let i = 0; i < 16; i++) {
    const phase = (t * 0.22 + i / 16) % 1;
    const a = l.seed + i * 2.399 + Math.sin(t * 0.4 + i) * 0.35;
    const d = 10 + phase * plume * 2.3;
    const warm = Math.max(0, 1 - phase * 2.5);
    ctx.fillStyle = `rgba(${Math.round(70 + 150 * warm)}, ${Math.round(60 + 60 * warm)}, ${Math.round(60 + 10 * warm)}, ${0.45 * (1 - phase)})`;
    ctx.beginPath();
    ctx.arc(l.x + Math.cos(a) * d, l.y + Math.sin(a) * d, 6 + phase * 20, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 9; i++) {
    const phase = (t * 0.6 + i / 9) % 1;
    const a = l.seed * 3 + i * 0.7;
    const d = 12 + phase * plume * 1.5;
    ctx.fillStyle = `rgba(255, 190, 90, ${0.9 * (1 - phase)})`;
    ctx.beginPath();
    ctx.arc(l.x + Math.cos(a) * d, l.y + Math.sin(a) * d, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

const REEF_BANDS = ['#56614a', '#66704f', '#5b6a50', '#707656'];

function drawReef(l, t) {
  const stands = reefStands(l);
  // The sheltered area
  if (stands) glow(l.x, l.y, l.radius, '110, 210, 160', 0.08);
  ctx.setLineDash([4, 12]);
  ctx.strokeStyle = `rgba(120, 220, 170, ${stands ? 0.3 : 0.08})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(l.x, l.y, l.radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Lumpy domes built up in fine layers, lit from the top left, with a living green mat on top
  if (!Minerals.draws('dome')) for (const [index, d] of l.domes.entries()) {
    const id = `${l.id}:d${index}`;
    const x = l.x + d.x + shakeOf(id), y = l.y + d.y;
    const seed = l.seed + index * 13;
    if (isBroken(id)) {
      drawRubble(x, y, d.size, seed, 'rgba(130, 135, 105, 0.4)');
      continue;
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    rockPath(x + 5, y + 6, d.size, seed, 13);
    ctx.fill();
    const bands = Math.max(4, Math.floor(d.size / 5));
    for (let k = 0; k < bands; k++) {
      const r = d.size * (1 - k / (bands + 1));
      rockPath(x - k * d.size * 0.025, y - k * d.size * 0.03, r, seed + k * 0.37, 13);
      ctx.fillStyle = REEF_BANDS[(k + index) % REEF_BANDS.length];
      ctx.fill();
      ctx.strokeStyle = 'rgba(30, 35, 25, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    const mx = x - d.size * 0.25, my = y - d.size * 0.3;
    const mat = ctx.createRadialGradient(mx, my, 0, mx, my, d.size * 0.5);
    mat.addColorStop(0, `rgba(100, 225, 150, ${0.7 + Math.sin(t + index) * 0.1})`);
    mat.addColorStop(1, 'rgba(60, 160, 110, 0)');
    ctx.fillStyle = mat;
    ctx.beginPath();
    ctx.arc(mx, my, d.size * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Oxygen bubbles from the cyanobacteria mats
  for (let i = 0; i < 12; i++) {
    const d = l.domes[i % l.domes.length];
    if (isBroken(`${l.id}:d${i % l.domes.length}`)) continue;
    const phase = (t * 0.18 + i * 0.137 + l.seed * 0.001) % 1;
    const x = l.x + d.x + Math.sin(i * 7.1 + t * 1.5) * d.size * 0.5;
    const y = l.y + d.y - d.size * 0.3 - phase * 120;
    ctx.strokeStyle = `rgba(200, 255, 235, ${0.6 * (1 - phase)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, 1.5 + (i % 3), 0, Math.PI * 2);
    ctx.stroke();
  }
}

// Shimmering pool with a slowly wobbling shore
function drawFlatPool(l, t, R) {
  ctx.beginPath();
  for (let i = 0; i <= 28; i++) {
    const a = i / 28 * Math.PI * 2;
    const r = R * (1 + 0.07 * Math.sin(3 * a + t * 0.8 + l.seed) + 0.04 * Math.sin(5 * a - t * 1.1));
    const px = l.x + Math.cos(a) * r, py = l.y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const pool = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, R * 1.1);
  pool.addColorStop(0, 'rgba(170, 100, 230, 0.4)');
  pool.addColorStop(0.55, 'rgba(70, 150, 170, 0.28)');
  pool.addColorStop(1, 'rgba(40, 70, 110, 0.15)');
  ctx.fillStyle = pool;
  ctx.fill();
  ctx.strokeStyle = 'rgba(200, 150, 255, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Oily swirls
  for (let i = 0; i < 2; i++) {
    ctx.strokeStyle = i ? 'rgba(120, 255, 220, 0.22)' : 'rgba(255, 160, 230, 0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(l.x, l.y, R * (0.45 + i * 0.2), t * (i ? -0.5 : 0.4) + i, t * (i ? -0.5 : 0.4) + i + 2.2);
    ctx.stroke();
  }
}

function drawSoup(l, t) {
  const R = l.radius;
  if (!Minerals.draws('soup')) drawFlatPool(l, t, R);

  // Drifting building blocks: ring molecules and short strands
  for (let i = 0; i < 10; i++) {
    const a = t * (0.15 + (i % 3) * 0.05) * (i % 2 ? 1 : -1) + i * 1.7;
    const d = R * (0.3 + ((i * 0.37) % 0.5));
    const x = l.x + Math.cos(a) * d, y = l.y + Math.sin(a) * d;
    ctx.strokeStyle = ['rgba(255, 210, 120, 0.75)', 'rgba(140, 255, 200, 0.75)', 'rgba(255, 150, 220, 0.75)'][i % 3];
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (i % 2) {
      for (let k = 0; k <= 6; k++) {
        const ha = k / 6 * Math.PI * 2 + a;
        const px = x + Math.cos(ha) * 4.5, py = y + Math.sin(ha) * 4.5;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
    } else {
      for (let k = 0; k <= 8; k++) {
        const px = x + (k - 4) * 2.2 * Math.cos(a), py = y + (k - 4) * 2.2 * Math.sin(a) + Math.sin(k + t * 4) * 2;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
  }

  // How far along the next ribozyme is
  const readyAt = soupTimers[l.id];
  if (readyAt === undefined) return;
  const progress = readyAt === 0 ? 1 : 1 - Math.max(0, readyAt - Date.now()) / Landmarks.KINDS.soup.formTime;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(l.x, l.y, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = readyAt === 0 ? `rgba(255, 220, 120, ${0.7 + Math.sin(t * 5) * 0.3})` : 'rgba(210, 160, 255, 0.85)';
  ctx.beginPath();
  ctx.arc(l.x, l.y, 22, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
  ctx.stroke();
}

// ---------- Guards of the soup pools ----------
function drawGuard(npc, x, y) {
  const t = performance.now() / 1000, seed = npc.id.length + parseInt(npc.id.split('_').pop(), 10);
  const angry = npc.provoked;
  const pose = npc.pose || Combat.CALM, aim = Combat.aimOf(npc);
  ctx.save();
  ctx.translate(x, y);
  if (pose.heat > 0.02) drawGlow(0, 0, npc.radius * 2.4, '255, 58, 58', 0.6 * pose.heat);
  ctx.rotate(pose.axis);
  ctx.scale(pose.long, pose.wide);
  ctx.rotate(pose.turn - pose.axis);
  if (npc.variant === 'phage') {
    // A virus: six-sided head, stalk and thin legs, feet first towards its victim
    const heading = aim !== null ? aim : angry && Math.hypot(npc.vx, npc.vy) > 0.2 ? Math.atan2(npc.vy, npc.vx) : t * 0.6 + seed;
    npc.drawAngle = npc.drawAngle ?? heading;
    npc.drawAngle += Math.atan2(Math.sin(heading - npc.drawAngle), Math.cos(heading - npc.drawAngle)) * 0.12;
    ctx.rotate(npc.drawAngle - Math.PI / 2);
    const r = npc.radius;
    ctx.strokeStyle = angry ? '#ffb27a' : '#cfe8a0';
    ctx.lineWidth = 1.5;
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
      const kick = Math.sin(t * (angry ? 14 : 4) + i * 1.3 + seed) * 1.5;
      ctx.beginPath();
      ctx.moveTo(0, r * 0.9);
      ctx.lineTo(side * r * (0.7 + i * 0.3), r * (0.5 + i * 0.2));
      ctx.lineTo(side * r * (0.7 + i * 0.35) + kick, r * 1.7);
      ctx.stroke();
    }
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, r); ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 6; i++) ctx.lineTo(Math.sin(i / 6 * Math.PI * 2) * r * 0.85, -r * 0.6 - Math.cos(i / 6 * Math.PI * 2) * r);
    ctx.closePath();
    ctx.fillStyle = angry ? '#d9623f' : '#7fa648';
    ctx.fill();
    ctx.strokeStyle = angry ? '#ffd0a8' : '#dff2b4';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  } else {
    // A sentinel: a heavy amoeba whose rim grows teeth when it is angry
    const r = npc.radius;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = i / 48 * Math.PI * 2;
      const wobble = 1 + 0.07 * Math.sin(3 * a + t * 1.4 + seed) + 0.05 * Math.sin(5 * a - t * 2);
      const teeth = angry && i % 4 === 2 ? 1.22 : 1;
      let far = r * wobble * teeth;
      for (const tip of pose.tips) far *= 1 + tip.k * Math.exp(-((wrapAngle(a - tip.a) / tip.wide) ** 2));
      ctx.lineTo(Math.cos(a) * far, Math.sin(a) * far);
    }
    ctx.closePath();
    const body = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 1.2);
    body.addColorStop(0, angry ? 'rgba(230, 110, 130, 0.95)' : 'rgba(150, 110, 210, 0.95)');
    body.addColorStop(1, angry ? 'rgba(110, 30, 70, 0.9)' : 'rgba(60, 35, 105, 0.9)');
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = angry ? '#ffb0b8' : '#c9a8f5';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(20, 8, 35, 0.75)';
    ctx.beginPath(); ctx.ellipse(r * 0.12, -r * 0.05, r * 0.36, r * 0.3, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255, 235, 200, 0.45)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath(); ctx.arc(Math.cos(i * 1.9 + seed) * r * 0.62, Math.sin(i * 1.9 + seed) * r * 0.62, r * 0.08, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

function drawCurrent(l, t) {
  // Streaks flowing along the current, thickest and fastest at the core
  ctx.lineCap = 'round';
  for (let i = 0; i < 90; i++) {
    const start = ((i * 0.7548776662) % 1) * l.length;
    const lane = ((i * 0.5698402910 + 0.31) % 1) * 2 - 1;
    const across = lane * l.width * 0.95 + Math.sin(t * 0.9 + i) * 6;
    const speed = 1 - lane * lane * 0.5;
    const along = ((start + t * l.strength * 60 * speed) % l.length) - l.length / 2;
    const { x, y } = Landmarks.currentPoint(l, along, across);
    const pull = Landmarks.currentPull(l, x, y);
    if (pull <= 0.02) continue;
    const len = 12 + pull * 30;
    ctx.strokeStyle = `rgba(160, 220, 255, ${0.55 * pull})`;
    ctx.lineWidth = 1 + pull * 1.6;
    ctx.beginPath();
    const mid = Landmarks.currentPoint(l, along - len / 2, across), tail = Landmarks.currentPoint(l, along - len, across);
    ctx.moveTo(tail.x, tail.y);
    ctx.lineTo(mid.x, mid.y);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

// ---------- Minimap: landmarks you've explored ----------
function drawLandmarksOnMinimap(mapX, mapY, size, scale, centerX, centerY) {
  const range = Math.min(size / scale / 2, 12000);
  for (const l of Landmarks.landmarksNear(centerX, centerY, range)) {
    if (!hasTech('chemotaxis') && !isExplored(l.x, l.y)) continue;
    const x = mapX + size / 2 + (l.x - centerX) * scale;
    const y = mapY + size / 2 + (l.y - centerY) * scale;
    if (x < mapX || x > mapX + size || y < mapY || y > mapY + size) continue;
    const color = Landmarks.KINDS[l.kind].color;
    if (l.kind === 'current') {
      ctx.strokeStyle = `rgba(${color}, 0.7)`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = -6; i <= 6; i++) {
        const p = Landmarks.currentPoint(l, i / 12 * l.length);
        const px = x + (p.x - l.x) * scale, py = y + (p.y - l.y) * scale;
        if (i === -6) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    } else {
      const r = l.kind === 'reef' ? Math.max(3, l.radius * scale) : 2.5;
      ctx.fillStyle = `rgba(${color}, ${l.kind === 'reef' ? 0.45 : 0.9})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ---------- Ambience: sunlight, drifting microfossils, glowing plankton ----------
// Pure decoration, placed by the same kind of cell hash as the landmarks so it
// stays put as you swim. Nothing here affects play.
const DEEP_CELL = 520;      // One microfossil at most per cell this size
const BEAM_CELL = 900;      // At most one sunlight shaft per cell
const GLOW_CELL = 230;      // Glowing plankton cells
const glowLevels = new Map(); // speck id → { level, angle, next }: a speck darting off, glowing

const cellRandom = (cx, cy, salt) => {
  let h = Math.imul(cx, 2654435761) ^ Math.imul(cy, 1597334677) ^ Math.imul(salt, 805459861);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
};

// Visible cells of a layer, in that layer's own coordinates
function forVisibleCells(size, centerX, centerY, pad, fn) {
  const halfW = view.width / 2 + pad, halfH = view.height / 2 + pad;
  for (let cx = Math.floor((centerX - halfW) / size); cx <= Math.floor((centerX + halfW) / size); cx++) {
    for (let cy = Math.floor((centerY - halfH) / size); cy <= Math.floor((centerY + halfH) / size); cy++) fn(cx, cy);
  }
}

function drawAmbienceBack() {
  const t = performance.now() / 1000;
  ctx.save();

  // Sunlight shafts from the surface, fixed in the world like the landmarks.
  // The sun is the same for everyone, so every shaft slants the same way.
  const beamPad = BEAM_CELL * 1.8;
  if (!Sea.on) forVisibleCells(BEAM_CELL, camera.x, camera.y, beamPad, (cx, cy) => {
    const r = (salt) => cellRandom(cx, cy, salt + 300);
    if (r(1) > 0.4) return;
    const x = (cx + r(2)) * BEAM_CELL, y = (cy + r(3)) * BEAM_CELL;
    // Bright in the shallows, dim under the ice and by the rift, none in the Abyss
    const mix = Biomes.mixAt(x, y + 500);
    const sun = (mix.open || 0) + (mix.shallows || 0) * 2.6 + (mix.ice || 0) * 0.9 + (mix.rift || 0) * 0.3;
    if (sun < 0.05) return;
    const length = 1100 + r(4) * 600, width = 50 + r(5) * 90;
    const angle = 0.32 + Math.sin(t * 0.12 + r(6) * 6) * 0.03; // A gentle sway
    const ex = x + Math.sin(angle) * length, ey = y + Math.cos(angle) * length;
    const alpha = (0.035 + Math.sin(t * 0.2 + r(7) * 6) * 0.012) * sun;
    const ray = ctx.createLinearGradient(x, y, ex, ey);
    ray.addColorStop(0, 'rgba(150, 200, 255, 0)');
    ray.addColorStop(0.3, `rgba(150, 200, 255, ${alpha})`);
    ray.addColorStop(1, 'rgba(150, 200, 255, 0)');
    ctx.fillStyle = ray;
    const nx = Math.cos(angle), ny = -Math.sin(angle); // Across the shaft
    ctx.beginPath();
    ctx.moveTo(x - nx * width / 2, y - ny * width / 2);
    ctx.lineTo(x + nx * width / 2, y + ny * width / 2);
    ctx.lineTo(ex + nx * width, ey + ny * width);
    ctx.lineTo(ex - nx * width, ey - ny * width);
    ctx.closePath();
    ctx.fill();
  });
  ctx.restore();

  // Glassy microfossils, swimming on their own paths through the world
  ctx.save();
  forVisibleCells(DEEP_CELL, camera.x, camera.y, 260, (cx, cy) => {
    const r = (salt) => cellRandom(cx, cy, salt);
    if (r(1) > 0.55) return;
    // Each one wanders on its own smooth path around its home spot
    const path = (time) => ({
      x: (cx + r(2)) * DEEP_CELL + Math.sin(time * (0.05 + r(11) * 0.05) + r(3) * 6) * 170 + Math.sin(time * 0.13 + r(12) * 6) * 40,
      y: (cy + r(4)) * DEEP_CELL + Math.cos(time * (0.04 + r(13) * 0.05) + r(5) * 6) * 170 + Math.cos(time * 0.11 + r(14) * 6) * 40
    });
    const here = path(t), ahead = path(t + 0.5);
    const heading = Math.atan2(ahead.y - here.y, ahead.x - here.x);
    drawMicrofossil(here.x, here.y, 6 + r(6) * 9, Math.floor(r(7) * 3), heading, t, r(9), r(10));
  });
  ctx.restore();
}

function drawMicrofossil(x, y, size, kind, heading, t, phase, hue) {
  const color = hue < 0.5 ? '170, 225, 255' : '235, 220, 160';
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = `rgba(${color}, 0.4)`;
  ctx.fillStyle = `rgba(${color}, 0.07)`;
  ctx.lineWidth = 1;
  if (kind === 0) {
    // Radiolarian: a lattice sphere with glass spines, slowly turning
    ctx.rotate(t * 0.15 + phase * 6);
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      const reach = (i % 2 ? 1.5 : 1.9) + Math.sin(t * 1.5 + i + phase * 6) * 0.08;
      ctx.moveTo(Math.cos(a) * size, Math.sin(a) * size);
      ctx.lineTo(Math.cos(a) * size * reach, Math.sin(a) * size * reach);
    }
    ctx.stroke();
  } else if (kind === 1) {
    // Centric diatom: a ribbed disc
    ctx.rotate(t * -0.1 + phase * 6);
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      ctx.moveTo(Math.cos(a) * size * 0.3, Math.sin(a) * size * 0.3);
      ctx.lineTo(Math.cos(a) * size * 0.92, Math.sin(a) * size * 0.92);
    }
    ctx.stroke();
  } else {
    // Rod-shaped bacterium swimming head first, its flagellum lashing behind
    ctx.rotate(heading);
    const half = size * 1.1, w = size * 0.42;
    ctx.beginPath();
    ctx.moveTo(-half, 0);
    for (let i = 0; i <= 14; i++) {
      const x = -half - i * size * 0.16;
      ctx.lineTo(x, Math.sin(t * 9 + i * 0.9 + phase * 6) * w * 0.6 * (i / 14));
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-half + w, -w);
    ctx.lineTo(half - w, -w);
    ctx.arc(half - w, 0, w, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(-half + w, w);
    ctx.arc(-half + w, 0, w, Math.PI / 2, Math.PI * 1.5);
    ctx.closePath();
    ctx.fillStyle = `rgba(${color}, 0.12)`;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = `rgba(${color}, 0.35)`;
    for (const gx of [-0.45, 0.05, 0.5]) {
      ctx.beginPath();
      ctx.arc(gx * half, (gx * 3 % 1) * w * 0.3, w * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// Glowing plankton: barely-there specks that dart off with a short glowing
// streak, like a tiny shooting star, when a creature swims past
function drawGlowingPlankton() {
  const now = Date.now();
  const t = now / 1000;
  const swimmers = [...myTadpoles, ...Object.values(npcs)];
  swimmers.push(...Object.values(strangers));
  ctx.save();
  ctx.lineCap = 'round';
  forVisibleCells(GLOW_CELL, camera.x, camera.y, 40, (cx, cy) => {
    const r = (salt) => cellRandom(cx, cy, salt);
    if (r(1) > 0.5) return;
    const homeX = (cx + r(2)) * GLOW_CELL + Math.sin(t * 0.4 + r(3) * 9) * 10;
    const homeY = (cy + r(4)) * GLOW_CELL + Math.cos(t * 0.35 + r(5) * 9) * 10;
    const id = `${cx},${cy}`;
    let state = glowLevels.get(id);
    if (!state || now > state.next) {
      const by = swimmers.find(s => s && Math.abs(s.x - homeX) < 70 && Math.abs(s.y - homeY) < 70);
      if (by) {
        state = { level: 1, angle: Math.atan2(homeY - by.y, homeX - by.x) + (r(6) - 0.5), next: now + 3000 };
        glowLevels.set(id, state);
      }
    }
    let x = homeX, y = homeY, level = 0;
    if (state) {
      level = state.level;
      state.level *= 0.94;
      const travelled = (1 - level) * 40;
      x += Math.cos(state.angle) * travelled;
      y += Math.sin(state.angle) * travelled;
      if (level > 0.03) {
        const tail = 6 + level * 16;
        ctx.strokeStyle = `rgba(140, 215, 255, ${level * 0.4})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x - Math.cos(state.angle) * tail, y - Math.sin(state.angle) * tail);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      if (now > state.next) glowLevels.delete(id);
    }
    const twinkle = 0.03 + Math.max(0, Math.sin(t * (0.8 + r(7)) + r(8) * 20)) * 0.05;
    ctx.fillStyle = `rgba(150, 225, 255, ${twinkle + level * 0.45})`;
    ctx.beginPath();
    ctx.arc(x, y, 1 + level * 0.6, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
  if (glowLevels.size > 3000) glowLevels.clear();
}

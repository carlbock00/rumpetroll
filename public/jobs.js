// Cells with jobs, in the browser: their work each second, toxin glands shooting,
// other players' walls in the way. How a job shows on a cell is in cells.js.
// The rules themselves live in structures.js. Loaded before game.js, sharing its scope.
const JOB_COLORS = { storage: '110, 170, 215', wall: '92, 168, 176', spikes: '196, 110, 122', power: '232, 140, 78', ribo: '158, 122, 224', gland: '132, 190, 76' };
let toxinShots = []; // { x, y, tx, ty, at }

// ---------- Work ----------
function workJobs() {
  if (isDead || isSecondaryWindow) return;
  const done = new Set();
  for (const tad of myTadpoles) {
    if (done.has(tad)) continue;
    const mates = matesOf(tad);
    mates.forEach(t => done.add(t));
    if (mates.some(t => t.job || (t.type === 'bacteria' && t.isFarming))) Structures.shareStep(mates, null, (c) => Biomes.valueAt('atp', c.x, c.y));
  }
  // Never more plankton than fits
  for (const tad of myTadpoles) if (tad.job) tad.food = Math.min(tad.food || 0, getFoodCapacity(tad));
}

// Toxin glands shoot whatever wild thing comes for the colony
const isFoe = (n) => !n.isIdlePlayer && n.variant !== 'golden' && n.health > 0 && (n.provoked || !!n.variant || n.type === 'cell');
function fireGlands() {
  if (isDead || isSecondaryWindow) return;
  const now = Date.now();
  for (const gland of myTadpoles) {
    if (gland.job !== 'gland' || (gland.atp || 0) < 1 || now - (gland.shotAt || 0) < Structures.GLAND_COOLDOWN) continue;
    let foe = null, best = Structures.GLAND_RANGE;
    for (const n of Object.values(npcs)) {
      const d = Math.hypot(n.x - gland.x, n.y - gland.y);
      if (d < best && isFoe(n) && Terrain.sees(gland, n)) { best = d; foe = n; }
    }
    if (!foe) continue;
    gland.shotAt = now;
    gland.atp -= 1;
    socket.emit('glandShoot', { npcId: foe.id, gland: gland.id, x: gland.x, y: gland.y });
  }
}

// Others' walls keep my creatures out too
function blockBySolidCells() {
  const solid = [];
  for (const p of Object.values(players)) for (const c of p.creatures || []) if (Structures.isSolid(c)) solid.push(c);
  for (const n of Object.values(npcs)) if (n.isIdlePlayer && Structures.isSolid(n) && n.ownerName !== myTadpoles[0]?.name) solid.push(n);
  if (!solid.length) return;
  for (const tad of myTadpoles) {
    if (isCarried(tad)) continue;
    const touched = Structures.pushOut(tad, solid);
    if (touched) { tad.vx *= 0.5; tad.vy *= 0.5; }
  }
}

// ---------- Looks ----------
function drawToxinShots() {
  const now = Date.now();
  toxinShots = toxinShots.filter(s => now - s.at < 260);
  for (const s of toxinShots) {
    const p = (now - s.at) / 250;
    const x = s.x + (s.tx - s.x) * p, y = s.y + (s.ty - s.y) * p;
    drawGlow(x, y, 14, '226, 255, 120', 0.6);
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(226, 255, 120, 0.95)'; ctx.fill();
  }
}

function initJobs() {
  setInterval(workJobs, 1000);
  setInterval(fireGlands, 200);
  socket.on('glandShot', (shot) => toxinShots.push({ ...shot, at: Date.now() }));
  socket.on('colonyNews', ({ text, kind }) => announce(text, kind));
  // Cells owed from an old base: they wake up around the first creature
  socket.on('connect', () => setTimeout(() => socket.emit('colonyHello'), 4000));
  socket.on('colonyGrant', (list) => {
    const lead = myTadpoles[0];
    if (!lead || !Array.isArray(list)) return;
    list.forEach((data, i) => {
      const type = ['cell', 'bacteria', 'tadpole'].includes(data.type) ? data.type : 'cell';
      const a = i * 2.4, d = 90 + 26 * Math.sqrt(i);
      const c = {
        perks: [], items: {}, ...data, type, id: `g${Date.now().toString(36)}${i}${Math.random().toString(36).slice(2, 5)}`,
        x: lead.x + Math.cos(a) * d, y: lead.y + Math.sin(a) * d, vx: 0, vy: 0, angle: 0, body: null, tail: null,
        radius: type === 'cell' ? CELL_RADIUS : type === 'bacteria' ? BACTERIA_RADIUS : TADPOLE_RADIUS,
        name: lead.name, color: lead.color, lastHit: 0, lastAttack: 0
      };
      initializeTadpole(c);
      applyColonyTech(c);
      c.health = maxHealthOf(c);
      myTadpoles.push(c);
    });
    syncCreaturesToServer();
    updateSelectionCount();
  });
}

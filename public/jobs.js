// Cells with jobs, in the browser: their work each second, toxin glands shooting,
// other players' walls in the way. How a job shows on a cell is in cells.js.
// The rules themselves live in structures.js. Loaded before game.js, sharing its scope.
const JOB_COLORS = { collector: '78, 190, 168', storage: '110, 170, 215', wall: '92, 168, 176', spikes: '196, 110, 122', power: '232, 140, 78', ribo: '158, 122, 224', gland: '132, 190, 76', drill: '176, 124, 96', smelter: '236, 112, 54', press: '206, 176, 88', forge: '112, 142, 206' };
let toxinShots = []; // { x, y, tx, ty, at }

// ---------- Work ----------
// How fast a Powerhouse or a drill works where it is
const paceAt = (c) => (c.job === 'drill' ? Ores.paceAt(c.x, c.y) : Biomes.valueAt('atp', c.x, c.y));
function workJobs() {
  if (isPlaying()) Structures.workStep(Structures.shiftOf(myTadpoles, Base.poolsOf(myTadpoles)), Factory.made, paceAt, Factory.heard);
}

// Toxin glands shoot whatever wild thing comes for the colony, and other players' creatures that have just hurt one of ours
const isFoe = (n) => (!n.isIdlePlayer || (n.isWild && n.provoked)) && !n.calm && n.variant !== 'golden' && n.health > 0 && (n.provoked || !!n.variant || n.type === 'cell') && isOurBusiness(n);
function fireGlands() {
  if (!isPlaying()) return;
  const now = Date.now(), attackers = strangersAtUs();
  for (const gland of myTadpoles) {
    if (gland.job !== 'gland' || now - (gland.shotAt || 0) < Structures.GLAND_COOLDOWN || Home.atp(gland) < 1) continue;
    let foe = null, best = Structures.grown(gland, 'range');
    for (const n of [...Object.values(npcs).filter(isFoe), ...attackers]) {
      const d = Math.hypot(n.x - gland.x, n.y - gland.y);
      if (d < best && Terrain.sees(gland, n)) { best = d; foe = n; }
    }
    if (!foe) continue;
    gland.shotAt = now;
    Home.spend(1, gland);
    socket.emit('glandShoot', { [npcs[foe.id] ? 'npcId' : 'preyId']: foe.id, gland: gland.id, x: gland.x, y: gland.y });
  }
}

// Others' walls keep my creatures out too
function blockBySolidCells() {
  const solid = [];
  for (const c of Object.values(strangers)) if (Structures.isSolid(c)) solid.push(c);
  for (const n of Object.values(npcs)) if (n.isIdlePlayer && Structures.isSolid(n)) solid.push(n);
  if (!solid.length) return;
  for (const tad of myTadpoles) {
    if (isCarried(tad) || Home.isKept(tad)) continue; // In a bubble nobody pushes them about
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
  Home.init();
  Safety.init();
  Vents.init();
  Wild.init();
  Factory.init();
  Journeys.init();
  Badges.init();
  Sound.init();
  setInterval(workJobs, 1000);
  setInterval(fireGlands, 200);
  socket.on('glandShot', (shot) => toxinShots.push({ ...shot, at: Date.now() }));
  socket.on('colonyNews', ({ text, kind }) => announce(text, kind));
}

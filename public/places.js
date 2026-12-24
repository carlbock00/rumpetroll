// Great and small structures of rock in the browser: the strands of ancient genes
// at their hearts, rewards for finding things, what grows on the walls, geodes,
// and rock on the maps. Their shape comes from terrain.js, the rock itself is
// drawn by sea.js. Loaded before game.js, sharing its scope.

// ---------- Finding things ----------
// A colony remembers what it has found; the first time earns XP
const FOUND_XP = { biome: 12, place: 8, mark: 5 };
const hasFound = (id) => (colony.found || []).includes(id);
function find(id, xp) {
  (colony.found ||= []).push(id);
  gainXp(xp);
}

const STRAND_REACH = 46;     // Touching a strand takes it in
const FIRST_STRAND_XP = 12;  // In the crater near the start
const takenStrands = [];     // Strands dissolving right now: { x, y, at }

// Worth more in dangerous waters, and never beside the point for a large colony
function strandXp(heart) {
  if (heart.id[0] !== 'g') return FIRST_STRAND_XP;
  return Math.round((18 + xpNeeded(colony.level) * 0.25) * Biomes.valueAt('danger', heart.x, heart.y));
}

let lookAroundAt = 0;
function updatePlaces(now) {
  for (const tad of myTadpoles) {
    // Lava burns, except those who love heat
    if (tad.type !== 'bacteria' && !hasTech('thermophily') && now > (tad.ventBurnAt || 0) && Terrain.heatAt(tad.x, tad.y) > 0.62) burn(tad, now);
    for (const heart of Terrain.heartsNear(tad.x, tad.y, STRAND_REACH + 40)) {
      const id = `strand:${heart.id}`;
      if (hasFound(id) || Math.hypot(heart.x - tad.x, heart.y - tad.y) > STRAND_REACH + tad.radius) continue;
      const xp = strandXp(heart);
      takenStrands.push({ x: heart.x, y: heart.y, at: performance.now() });
      spawnDamageText(heart.x, heart.y - 20, 0, `+${xp} XP`);
      announce(`Ancient genes +${xp} XP`, 'strand');
      find(id, xp);
    }
  }
  if (now < lookAroundAt) return;
  lookAroundAt = now + 500;
  const tad = activeCreature() || myTadpoles[0];
  if (!tad) return;
  for (const s of Terrain.structuresNear(tad.x, tad.y, 90)) {
    const id = `place:${s.kind}`;
    if (hasFound(id)) continue;
    announce(`${Terrain.KINDS[s.kind].name} +${FOUND_XP.place} XP`, 'discovery');
    find(id, FOUND_XP.place);
  }
}

// ---------- Drawing (in world space, over the sea and under everything else) ----------
function drawPlaces() {
  const t = performance.now() / 1000;
  drawTufts(t);
  const range = Math.max(view.width, view.height) / 2 + 120;
  for (const heart of Terrain.heartsNear(camera.x, camera.y, range)) if (!hasFound(`strand:${heart.id}`)) drawStrand(heart.x, heart.y, t, 1);
  for (let i = takenStrands.length - 1; i >= 0; i--) {
    const s = takenStrands[i], gone = (performance.now() - s.at) / 1400;
    if (gone >= 1) { takenStrands.splice(i, 1); continue; }
    drawStrand(s.x, s.y, t, 1 - gone, gone);
  }
}

// A double helix of light, turning slowly. While it dissolves its rungs fly apart
function drawStrand(x, y, t, alpha, apart = 0) {
  const tall = 78, wide = 15, steps = 26;
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 1.1) * 4);
  ctx.globalAlpha = alpha;
  drawGlow(0, 0, 95 + apart * 120, '120, 255, 215', 0.30);
  drawGlow(0, 0, 44, '255, 236, 160', 0.35);
  ctx.rotate(0.35);
  const at = (k, side) => {
    const u = k / steps - 0.5, a = u * 9 + t * 1.3 + (side > 0 ? 0 : Math.PI);
    return { x: Math.cos(a) * wide * (1 + apart * 3), y: u * tall * (1 + apart), near: Math.sin(a) };
  };
  ctx.lineCap = 'round';
  for (let k = 1; k < steps; k += 2) {
    const a = at(k, 1), b = at(k, -1);
    ctx.strokeStyle = k % 4 === 1 ? 'rgba(255, 226, 140, 0.75)' : 'rgba(150, 235, 255, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x + apart * (k % 4 - 2) * 40, b.y - apart * 60);
    ctx.stroke();
  }
  for (const side of [1, -1]) {
    for (let k = 0; k < steps; k++) {
      const a = at(k, side), b = at(k + 1, side), light = 0.55 + 0.45 * a.near;
      ctx.strokeStyle = side > 0 ? `rgba(190, 255, 232, ${0.35 + light * 0.65})` : `rgba(255, 244, 200, ${0.35 + light * 0.65})`;
      ctx.lineWidth = 2.4 + light * 2.2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  ctx.rotate(-0.35);
  for (let i = 0; i < 7; i++) { // Sparks circling it
    const a = t * (0.5 + i * 0.07) + i * 2.4, d = 34 + 14 * Math.sin(t * 0.7 + i * 1.9) + apart * 90;
    drawGlow(Math.cos(a) * d, Math.sin(a) * d * 0.8, 5, '220, 255, 240', 0.6 + 0.4 * Math.sin(t * 3 + i));
  }
  ctx.restore();
}

// ---------- What grows on the walls ----------
const TUFT_CELL = 118;
const tufts = new Map();     // "cx,cy" → where a tuft is rooted, or null
// Per style of rock: colours, how many strands, how long, how much they sway
const GROWTH = [
  { colors: ['122, 150, 116', '98, 128, 110'], count: 4, long: 17, sway: 0.5, wide: 1.6 },
  { colors: ['96, 214, 150', '58, 176, 140', '150, 220, 120'], count: 7, long: 40, sway: 1, wide: 2.6 },
  { colors: ['255, 170, 110', '240, 214, 190'], count: 5, long: 15, sway: 1.4, wide: 1.4 },
  { colors: ['214, 242, 255', '150, 212, 246'], count: 5, long: 22, sway: 0, wide: 5 },
  { colors: ['110, 226, 255', '196, 120, 255'], count: 5, long: 30, sway: 0.9, wide: 1.5, tips: true },
  { colors: ['214, 240, 226', '160, 216, 194'], count: 6, long: 21, sway: 1.2, wide: 1.5 },
  { colors: ['240, 130, 200', '172, 110, 226', '130, 220, 160'], count: 7, long: 21, sway: 0.8, wide: 2.2 },
  { colors: ['226, 142, 74', '186, 94, 48'], count: 6, long: 24, sway: 0.7, wide: 1.8 },
  { colors: ['236, 206, 214', '190, 128, 236'], count: 5, long: 13, sway: 1.1, wide: 2.4 }
];

function tuftIn(cx, cy) {
  const key = cx + ',' + cy;
  let tuft = tufts.get(key);
  if (tuft !== undefined) return tuft;
  tuft = null;
  const r = (salt) => cellRandom(cx, cy, salt + 700);
  const x = (cx + r(1)) * TUFT_CELL, y = (cy + r(2)) * TUFT_CELL, d = Terrain.distanceAt(x, y);
  const n = Math.abs(d) < 62 && Terrain.normalAt(x, y);
  if (n && r(5) < 0.5) {
    const root = { x: x - n.x * d, y: y - n.y * d };
    const chunk = Terrain.chunkAt(Math.floor(root.x / Terrain.CHUNK), Math.floor(root.y / Terrain.CHUNK));
    if (chunk && Math.abs(Terrain.distanceAt(root.x, root.y)) < 4 && Terrain.heatAt(root.x, root.y) < 0.4) {
      const i = Math.floor((root.x - Math.floor(root.x / Terrain.CHUNK) * Terrain.CHUNK) / Terrain.STEP), j = Math.floor((root.y - Math.floor(root.y / Terrain.CHUNK) * Terrain.CHUNK) / Terrain.STEP);
      tuft = { ...root, angle: Math.atan2(n.y, n.x), style: chunk.style[j * Terrain.N + i], seed: r(3) * 100, size: 0.65 + r(4) * 0.7 };
    }
  }
  if (tufts.size > 4000) tufts.clear();
  tufts.set(key, tuft);
  return tuft;
}

function drawTufts(t) {
  ctx.save();
  ctx.lineCap = 'round';
  forVisibleCells(TUFT_CELL, camera.x, camera.y, 60, (cx, cy) => {
    const tuft = tuftIn(cx, cy);
    if (!tuft) return;
    const kind = GROWTH[tuft.style] || GROWTH[0], across = tuft.angle + Math.PI / 2;
    const r = (salt) => cellRandom(cx, cy, salt + 720);
    for (let i = 0; i < kind.count; i++) {
      const off = ((i + 0.5) / kind.count - 0.5) * (12 + kind.count * 4) * tuft.size, long = kind.long * tuft.size * (0.55 + r(i) * 0.8);
      const x = tuft.x + Math.cos(across) * off - Math.cos(tuft.angle) * 3, y = tuft.y + Math.sin(across) * off - Math.sin(tuft.angle) * 3;
      const lean = tuft.angle + (r(20 + i) - 0.5) * 0.9 + off * 0.012;
      const color = kind.colors[Math.floor(r(40 + i) * kind.colors.length)];
      if (!kind.sway) { // Needles of ice
        const tx = x + Math.cos(lean) * long, ty = y + Math.sin(lean) * long, w = kind.wide * (0.5 + r(60 + i) * 0.5), nx = Math.cos(lean + Math.PI / 2) * w, ny = Math.sin(lean + Math.PI / 2) * w;
        ctx.fillStyle = `rgba(${color}, 0.55)`;
        polygon(ctx, [[x - nx, y - ny], [tx, ty], [x + nx, y + ny]]);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        polygon(ctx, [[x, y], [tx, ty], [x + nx, y + ny]]);
        ctx.fill();
        continue;
      }
      const bend = Math.sin(t * 1.1 + tuft.seed + i * 0.7) * 0.32 * kind.sway + Math.sin(t * 0.43 + tuft.seed * 2) * 0.2 * kind.sway;
      const mx = x + Math.cos(lean + bend * 0.4) * long * 0.55, my = y + Math.sin(lean + bend * 0.4) * long * 0.55;
      const tx = mx + Math.cos(lean + bend * 1.8) * long * 0.5, ty = my + Math.sin(lean + bend * 1.8) * long * 0.5;
      for (const [width, alpha] of [[kind.wide * 2.2, 0.2], [kind.wide, 0.5]]) {
        ctx.lineWidth = width;
        ctx.strokeStyle = `rgba(${color}, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(mx, my, tx, ty);
        ctx.stroke();
      }
      if (kind.tips) drawGlow(tx, ty, 7, color, 0.55 + 0.4 * Math.sin(t * 1.7 + i + tuft.seed));
    }
  });
  ctx.restore();
}

// ---------- Geodes ----------
const CRYSTALS = [
  ['255, 214, 150', '255, 244, 214'], ['120, 236, 214', '220, 255, 246'], ['255, 196, 70', '255, 240, 160'], ['150, 214, 255', '240, 250, 255'],
  ['190, 120, 255', '140, 236, 255'], ['170, 240, 200', '246, 255, 240'], ['255, 130, 206', '255, 224, 244'], ['240, 186, 90', '255, 236, 190']
];
function drawGeode(o, x, y, t) {
  const R = o.radius, [deep, bright] = CRYSTALS[o.style] || CRYSTALS[0];
  drawGlow(x, y, R * 2.6, deep, 0.34 + Math.sin(t * 1.4 + o.seed) * 0.08);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  rockPath(x + 4, y + 6, R, o.seed, 12);
  ctx.fill();
  rockPath(x, y, R, o.seed, 12);
  ctx.fillStyle = '#3a3640';
  ctx.fill();
  ctx.strokeStyle = 'rgba(170, 160, 170, 0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  rockPath(x, y, R * 0.74, o.seed + 2, 10);
  ctx.fillStyle = `rgba(${deep}, 0.4)`;
  ctx.fill();
  for (let i = 0; i < 8; i++) { // Crystals pointing out of the hollow
    const a = o.seed + i / 8 * Math.PI * 2 + (i % 2) * 0.25, long = R * (0.5 + 0.42 * Math.abs(Math.sin(o.seed + i * 2.1))), w = R * 0.16;
    const fx = Math.cos(a), fy = Math.sin(a), bx = x + fx * R * 0.12, by = y + fy * R * 0.12, tx = bx + fx * long, ty = by + fy * long;
    const sx = bx + fx * long * 0.62, sy = by + fy * long * 0.62;
    ctx.fillStyle = `rgba(${deep}, 0.95)`;
    polygon(ctx, [[bx + fy * w, by - fx * w], [sx + fy * w, sy - fx * w], [tx, ty], [sx - fy * w, sy + fx * w], [bx - fy * w, by + fx * w]]);
    ctx.fill();
    ctx.fillStyle = `rgba(${bright}, 0.9)`;
    polygon(ctx, [[bx, by], [sx + fy * w * 0.3, sy - fx * w * 0.3], [tx, ty], [sx + fy * w, sy - fx * w], [bx + fy * w, by - fx * w]]);
    ctx.fill();
  }
  const glint = Math.max(0, Math.sin(t * 1.2 + o.seed)) ** 14;
  if (glint > 0.05) drawGlow(x + R * 0.2, y - R * 0.3, 16, '255, 255, 255', glint);
}

// ---------- Maps ----------
// What is explored is painted once, on blocks of canvas that both maps are put together from
const MAP_BLOCK = 32;        // Explored squares per block, each way
const MAP_DOT = 8;           // Pixels per explored square
const mapBlocks = new Map(); // "bx,by" → canvas
const mapPainted = new Set();
let mapQueue = [];

function paintMap() {
  if (exploredRegions.size < mapPainted.size) { // Another colony's map
    mapPainted.clear();
    mapBlocks.clear();
    mapQueue = [];
  }
  if (exploredRegions.size > mapPainted.size && !mapQueue.length) mapQueue = [...exploredRegions].filter(key => !mapPainted.has(key));
  for (const key of mapQueue.splice(0, 40)) {
    mapPainted.add(key);
    const [rx, ry] = key.split(',').map(Number);
    const bx = Math.floor(rx / MAP_BLOCK), by = Math.floor(ry / MAP_BLOCK), at = bx + ',' + by;
    let block = mapBlocks.get(at);
    if (!block) {
      block = document.createElement('canvas');
      block.width = block.height = MAP_BLOCK * MAP_DOT;
      mapBlocks.set(at, block);
    }
    const g = block.getContext('2d'), px = (rx - bx * MAP_BLOCK) * MAP_DOT, py = (ry - by * MAP_BLOCK) * MAP_DOT;
    const [r, gr, b] = mapRgb(rx, ry), image = g.createImageData(MAP_DOT, MAP_DOT), dot = FOG_REGION_SIZE / MAP_DOT;
    for (let j = 0; j < MAP_DOT; j++) for (let i = 0; i < MAP_DOT; i++) {
      const x = rx * FOG_REGION_SIZE + (i + 0.5) * dot, y = ry * FOG_REGION_SIZE + (j + 0.5) * dot, d = Terrain.distanceAt(x, y), o = (j * MAP_DOT + i) * 4;
      const wall = Math.min(1, Math.max(0, 0.5 - d / dot)), hot = Terrain.heatAt(x, y) > 0.62;
      image.data[o] = hot ? 255 : r + (225 - r) * 0.62 * wall;
      image.data[o + 1] = hot ? 120 : gr + (232 - gr) * 0.62 * wall;
      image.data[o + 2] = hot ? 40 : b + (228 - b) * 0.62 * wall;
      image.data[o + 3] = 105 + 130 * Math.max(wall, hot ? 0.8 : 0);
    }
    g.putImageData(image, px, py);
  }
}

// left, top, size: the frame on screen. scale: screen pixels per world pixel around (cx, cy)
function drawExplored(left, top, size, scale, cx, cy) {
  paintMap();
  const wide = MAP_BLOCK * FOG_REGION_SIZE;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (const [key, block] of mapBlocks) {
    const [bx, by] = key.split(',').map(Number);
    const x = left + size / 2 + (bx * wide - cx) * scale, y = top + size / 2 + (by * wide - cy) * scale, w = wide * scale;
    if (x > left + size || y > top + size || x + w < left || y + w < top) continue;
    ctx.drawImage(block, x, y, w, w);
  }
}

// Strands not taken yet shimmer on the maps: where you have been, and faintly within a few minutes' swim
const STRAND_SCENT = 3200;
const STRAND_FAR = 7000; // The next one shows as a shimmer at the edge of the small map from here
const strandAhead = { at: -1e9, heart: null };
function drawStrandsOnMap(left, top, size, scale, cx, cy, names = false) {
  const t = performance.now() / 1000, range = Math.min(size / scale / 2 * 1.42, 14000);
  const me = myTadpoles[0];
  // The nearest strand still to be found shimmers at the edge of the small map
  if (!names) {
    const now = performance.now();
    if (now - strandAhead.at > 700) {
      const open = Terrain.heartsNear(cx, cy, STRAND_FAR).filter(h => !hasFound(`strand:${h.id}`));
      strandAhead.heart = open.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0];
      strandAhead.at = now;
    }
    const h = strandAhead.heart, half = size / 2 - 7;
    if (h && Math.max(Math.abs(h.x - cx), Math.abs(h.y - cy)) * scale > size / 2) {
      const dx = h.x - cx, dy = h.y - cy, k = half / Math.max(Math.abs(dx), Math.abs(dy));
      const x = left + size / 2 + dx * k, y = top + size / 2 + dy * k, pulse = 0.6 + 0.4 * Math.sin(t * 2.4);
      drawGlow(x, y, 11, '150, 255, 220', 0.75 * pulse);
      drawGlow(x, y, 4, '235, 255, 245', 0.9 * pulse);
    }
  }
  for (const heart of Terrain.heartsNear(cx, cy, range)) {
    const known = isExplored(heart.x, heart.y), taken = hasFound(`strand:${heart.id}`);
    if (!known && (taken || !me || Math.hypot(heart.x - me.x, heart.y - me.y) > STRAND_SCENT)) continue;
    const x = left + size / 2 + (heart.x - cx) * scale, y = top + size / 2 + (heart.y - cy) * scale;
    if (x < left || x > left + size || y < top || y > top + size) continue;
    if (!taken) {
      const pulse = 0.65 + 0.35 * Math.sin(t * 2.4);
      drawGlow(x, y, names ? 16 : 9, '150, 255, 220', pulse);
      ctx.fillStyle = `rgba(235, 255, 245, ${known ? 1 : 0.75})`;
      ctx.beginPath();
      ctx.arc(x, y, names ? 3.5 : 2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!names || !known) continue;
    ctx.font = `12px ${LOOK_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(230, 242, 251, ${taken ? 0.5 : 0.85})`;
    ctx.fillText(Terrain.KINDS[heart.kind].name, x, y + 20);
  }
}

// ---------- Dickinsonia ----------
// A quilted oval that glides over the floor, one of the first large animals. One lives at
// the heart of each great structure, coloured like its home
const DICKINSONIA_COLORS = { // light, body, edge
  open: ['214, 196, 160', '150, 122, 92', '74, 58, 52'], shallows: ['244, 226, 160', '196, 156, 84', '104, 78, 44'],
  rift: ['255, 176, 110', '178, 74, 42', '72, 26, 24'], ice: ['226, 246, 255', '126, 176, 206', '48, 84, 118'],
  abyss: ['176, 150, 255', '74, 54, 134', '22, 16, 52'], lostcity: ['232, 255, 240', '132, 190, 166', '48, 92, 84'],
  gardens: ['255, 190, 236', '176, 72, 146', '74, 26, 74'], iron: ['255, 196, 130', '176, 88, 40', '70, 32, 20'],
  anemones: ['255, 232, 206', '196, 140, 176', '84, 50, 96']
};
const DICKINSONIA_RIBS = 13;

function drawDickinsonia(npc, x, y) {
  const t = performance.now() / 1000, angry = npc.provoked, r = npc.radius, moving = Math.hypot(npc.vx, npc.vy) > 0.25;
  if (!npc.look) npc.look = DICKINSONIA_COLORS[Biomes.idAt(npc.x, npc.y)] || DICKINSONIA_COLORS.open;
  const [light, body, edge] = npc.look;
  const pose = npc.pose || Combat.CALM, heading = Combat.aimOf(npc) ?? (moving ? Math.atan2(npc.vy, npc.vx) : npc.drawAngle ?? 0);
  npc.drawAngle = (npc.drawAngle ?? heading) + Math.atan2(Math.sin(heading - (npc.drawAngle ?? heading)), Math.cos(heading - (npc.drawAngle ?? heading))) * 0.07;
  npc.heat = (npc.heat || 0) + ((angry ? 1 : 0) - (npc.heat || 0)) * 0.08;
  const long = r * 1.75, wide = r * 1.12, pace = angry ? 7 : 2.4;
  // The rim at s = 0 (head) to 1 (tail): an egg shape, scalloped by its ribs, with waves running down it
  const rim = (s) => wide * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.8)), 0.62) * (1 + 0.035 * Math.cos(Math.PI * 2 * DICKINSONIA_RIBS * s) + 0.05 * Math.sin(t * pace - s * 10));
  const at = (s) => long * (1 - 2 * s) * 0.5 * 1.15;
  ctx.save();
  ctx.translate(x, y);
  if (pose.heat > 0.02) drawGlow(0, 0, long * 1.3, '255, 58, 58', 0.6 * pose.heat);
  ctx.rotate(pose.axis);
  ctx.scale(pose.long, pose.wide);
  ctx.rotate(npc.drawAngle + pose.turn - pose.axis);
  if (npc.heat > 0.03) drawGlow(0, 0, long * 1.25, '255, 96, 70', 0.42 * npc.heat);
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) ctx.lineTo(at(i / 60), rim(i / 60));
  for (let i = 60; i >= 0; i--) ctx.lineTo(at(i / 60), -rim(i / 60));
  ctx.closePath();
  const skin = ctx.createRadialGradient(long * 0.12, 0, r * 0.1, 0, 0, long * 0.72);
  skin.addColorStop(0, `rgb(${light})`);
  skin.addColorStop(0.42, `rgb(${body})`);
  skin.addColorStop(1, `rgb(${edge})`);
  ctx.fillStyle = skin;
  ctx.fill();
  ctx.lineJoin = 'round';
  for (const [shift, color, width] of [[0, `rgba(${edge}, 0.75)`, 2], [-1.6, `rgba(${light}, 0.4)`, 1.1]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let k = 1; k < DICKINSONIA_RIBS; k++) {
      const s = k / DICKINSONIA_RIBS, out = Math.min(0.995, s + (s - 0.32) * 0.16);
      for (const side of [-1, 1]) {
        ctx.moveTo(at(s) + shift, side * 1.5);
        ctx.quadraticCurveTo(at(s) + (at(out) - at(s)) * 0.25 + shift, side * rim(out) * 0.6, at(out) + shift, side * rim(out) * 0.97);
      }
    }
    ctx.stroke();
  }
  ctx.strokeStyle = `rgba(${light}, 0.8)`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(at(0.06), 0);
  ctx.lineTo(at(0.96), 0);
  ctx.stroke();
  ctx.strokeStyle = angry ? `rgba(255, 150, 110, ${0.5 + 0.4 * npc.heat})` : `rgba(${light}, 0.55)`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) ctx.lineTo(at(i / 60), rim(i / 60));
  for (let i = 60; i >= 0; i--) ctx.lineTo(at(i / 60), -rim(i / 60));
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

// ---------- Rock without WebGL ----------
// Browsers that can't draw the sea (sea.js) get plain rock, one cached picture per stretch
const ROCK_COLORS = [[92, 88, 92], [206, 186, 140], [58, 54, 66], [170, 204, 224], [52, 40, 86], [196, 216, 200], [150, 92, 128], [150, 78, 44], [206, 176, 190]];
const rockPictures = new Map();

function drawPlainRock() {
  const { CHUNK, N, STEP } = Terrain, size = 192;
  const halfW = view.width / 2, halfH = view.height / 2;
  ctx.save();
  ctx.translate(halfW - camera.x, halfH - camera.y);
  for (let cx = Math.floor((camera.x - halfW) / CHUNK); cx <= Math.floor((camera.x + halfW) / CHUNK); cx++) {
    for (let cy = Math.floor((camera.y - halfH) / CHUNK); cy <= Math.floor((camera.y + halfH) / CHUNK); cy++) {
      const chunk = Terrain.chunkAt(cx, cy);
      if (!chunk) continue;
      let picture = rockPictures.get(chunk);
      if (!picture) {
        if (rockPictures.size > 80) rockPictures.delete(rockPictures.keys().next().value);
        picture = document.createElement('canvas');
        picture.width = picture.height = size;
        const g = picture.getContext('2d'), pixels = g.createImageData(size, size), px = pixels.data;
        for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
          const u = (i + 0.5) / size * CHUNK / STEP, v = (j + 0.5) / size * CHUNK / STEP, iu = Math.min(N - 2, u | 0), iv = Math.min(N - 2, v | 0), fu = u - iu, fv = v - iv, o = iv * N + iu;
          const blend = (f) => (f[o] * (1 - fu) + f[o + 1] * fu) * (1 - fv) + (f[o + N] * (1 - fu) + f[o + N + 1] * fu) * fv;
          const d = blend(chunk.d), hot = blend(chunk.glow) / 255, k = (j * size + i) * 4;
          if (d < 2) {
            const [r, green, b] = ROCK_COLORS[chunk.style[o]] || ROCK_COLORS[0], lit = 0.62 + 0.38 * Math.exp(d / 14);
            px[k] = r * lit; px[k + 1] = green * lit; px[k + 2] = b * lit;
            px[k + 3] = Math.min(1, (2 - d) / 3.5) * 255;
          } else if (hot > 0.35) {
            px[k] = 255; px[k + 1] = 70 + 130 * hot; px[k + 2] = 40; px[k + 3] = Math.min(1, (hot - 0.35) * 2.2) * 235;
          } else {
            px[k] = 2; px[k + 1] = 8; px[k + 2] = 18; px[k + 3] = Math.max(0, 1 - d / 40) * 110;
          }
        }
        g.putImageData(pixels, 0, 0);
        rockPictures.set(chunk, picture);
      }
      ctx.drawImage(picture, cx * CHUNK, cy * CHUNK, CHUNK + 0.5, CHUNK + 0.5);
    }
  }
  ctx.restore();
}

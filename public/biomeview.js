// Biomes in the browser: the colour of the water, scenery, the dark of the
// Abyss, the map and the marker beside the minimap. What and where the
// biomes are comes from biomes.js. Loaded before game.js, sharing its scope.
const WATER_TILE = 160;        // The water's colour is worked out once per square this size
const SIGHT = 390;             // How far your creatures see in the dark
const DARK_SCALE = 4;          // The darkness is drawn this much smaller, then stretched

const waterTiles = new Map();  // "tx,ty" → [r, g, b]
const waterCanvas = document.createElement('canvas');
const darkCanvas = document.createElement('canvas');
let currentBiome = 'open';
let biomeCandidate = null;     // { id, since }: where you seem to have moved to

// Smooth random values, 0 to 1
function waterCloud(x, y) {
  const cx = Math.floor(x), cy = Math.floor(y), smooth = (v) => v * v * (3 - 2 * v);
  const fx = smooth(x - cx), fy = smooth(y - cy), at = (i, j) => cellRandom(cx + i, cy + j, 881);
  return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
}

function waterColor(tx, ty) {
  const key = tx + ',' + ty;
  let color = waterTiles.get(key);
  if (!color) {
    const mix = Biomes.mixAt((tx + 0.5) * WATER_TILE, (ty + 0.5) * WATER_TILE);
    color = [0, 0, 0];
    for (const biome in mix) Biomes.BIOMES[biome].water.forEach((c, i) => { color[i] += c * mix[biome]; });
    // Clouds of lighter and darker water
    const cloud = 0.78 + 0.5 * waterCloud(tx / 7, ty / 7) + 0.18 * waterCloud(tx / 2.6 + 40, ty / 2.6);
    color = color.map(c => c * cloud);
    if (waterTiles.size > 6000) waterTiles.clear();
    waterTiles.set(key, color);
  }
  return color;
}

// The background, in screen space: one pixel per tile, stretched smoothly so
// that borders stay where they are in the world
function drawWater() {
  const left = Math.floor((camera.x - view.width / 2) / WATER_TILE) - 1, top = Math.floor((camera.y - view.height / 2) / WATER_TILE) - 1;
  const w = Math.ceil(view.width / WATER_TILE) + 3, h = Math.ceil(view.height / WATER_TILE) + 3;
  if (waterCanvas.width !== w || waterCanvas.height !== h) { waterCanvas.width = w; waterCanvas.height = h; }
  const g = waterCanvas.getContext('2d');
  const image = g.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = waterColor(left + i, top + j), at = (j * w + i) * 4;
    image.data[at] = c[0]; image.data[at + 1] = c[1]; image.data[at + 2] = c[2]; image.data[at + 3] = 255;
  }
  g.putImageData(image, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(waterCanvas, left * WATER_TILE - camera.x + view.width / 2, top * WATER_TILE - camera.y + view.height / 2, w * WATER_TILE, h * WATER_TILE);
  // A little deeper towards the bottom, as before
  const depth = ctx.createLinearGradient(0, 0, 0, view.height);
  depth.addColorStop(0, 'rgba(0, 0, 0, 0)');
  depth.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
  ctx.fillStyle = depth;
  ctx.fillRect(0, 0, view.width, view.height);
  ctx.restore();
}

// ---------- Scenery (world space, under everything else). Decoration only ----------
const SCENERY_CELL = 420;
const SCENERY = { shallows: drawAlgae, rift: drawEmbers, ice: drawSnow, abyss: drawLures, gardens: drawMats, lostcity: drawWarmth, iron: drawRust, anemones: drawPlainAnemones };

function drawScenery() {
  const t = Date.now() / 1000;
  ctx.save();
  forVisibleCells(SCENERY_CELL, camera.x, camera.y, 460, (cx, cy) => {
    const r = (salt) => cellRandom(cx, cy, salt + 600);
    const x = (cx + 0.15 + r(1) * 0.7) * SCENERY_CELL, y = (cy + 0.15 + r(2) * 0.7) * SCENERY_CELL;
    const mix = Biomes.mixAt(x, y);
    for (const biome in SCENERY) {
      if (!(mix[biome] > 0.05) || r(3) > 0.75 || Terrain.distanceAt(x, y) < 70) continue;
      ctx.globalAlpha = Math.min(1, mix[biome] * 1.3);
      SCENERY[biome](x, y, r, t);
    }
  });
  ctx.restore();
}

// Where something above the sea floor appears: at height 0 it lies on the floor, at 1 it is
// level with the swimmers. The floor is further away, so it looks smaller (see sea.js)
function risen(x, y, height) {
  const k = 1 + Sea.LEAN * (1 - height);
  return [camera.x + (x - camera.x) / k, camera.y + (y - camera.y) / k];
}

// Ribbons rooted in the floor, reaching up towards you and swaying together
function drawRibbons(x, y, r, t, { count, spread, tall, wide, colors, sway = 1, alpha = 0.5 }) {
  for (let i = 0; i < count; i++) {
    const a = r(100 + i) * Math.PI * 2, d = Math.sqrt(r(120 + i)) * spread, rx = x + Math.cos(a) * d, ry = y + Math.sin(a) * d * 0.8;
    const top = tall * (0.55 + r(140 + i) * 0.45), half = wide * (0.6 + r(160 + i) * 0.7), lean = (r(180 + i) - 0.5) * 60, tilt = (r(190 + i) - 0.5) * 60;
    const steps = 7, line = [];
    for (let k = 0; k <= steps; k++) {
      const up = k / steps, move = up * up * sway;
      line.push(risen(rx + lean * up + (Math.sin(t * 0.8 + rx * 0.008 - up * 2.6) * 30 + Math.sin(t * 0.37 + i) * 12) * move, ry + tilt * up + Math.cos(t * 0.6 + ry * 0.008 - up * 2.2) * 20 * move, up * top));
    }
    const left = [], right = [];
    line.forEach((p, k) => {
      const q = line[Math.min(steps, k + 1)], o = line[Math.max(0, k - 1)], len = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
      const up = k / steps, w = half * (0.45 + 0.75 * up) * (1 - up ** 4) * (0.9 + 0.1 * Math.sin(up * 14 + i)) + 0.3, nx = -(q[1] - o[1]) / len * w, ny = (q[0] - o[0]) / len * w;
      left.push([p[0] + nx, p[1] + ny]);
      right.unshift([p[0] - nx, p[1] - ny]);
    });
    const [deep, bright] = colors[i % colors.length], [bx, by] = line[0], [tx, ty] = line[steps];
    const shade = ctx.createLinearGradient(bx, by, tx + 0.01, ty);
    shade.addColorStop(0, `rgba(${deep}, ${alpha * 0.25})`);
    shade.addColorStop(0.45, `rgba(${deep}, ${alpha * 0.8})`);
    shade.addColorStop(1, `rgba(${bright}, ${alpha})`);
    ctx.fillStyle = shade;
    ctx.beginPath();
    [...left, ...right].forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.fill();
  }
}

function drawAlgae(x, y, r, t) {
  drawRibbons(x, y, r, t, {
    count: 6 + Math.floor(r(4) * 7), spread: 50 + r(5) * 70, tall: 0.95, wide: 6, alpha: 0.62,
    colors: [['22, 84, 62', '116, 214, 132'], ['28, 96, 80', '86, 200, 150'], ['60, 104, 48', '176, 220, 110']]
  });
}

// Only where the graphics card can't grow the real ones (see anemones.js)
function drawPlainAnemones(x, y, r, t) {
  if (Sea.on) return;
  for (let i = 0; i < 5; i++) {
    const px = x + (r(5 + i) - 0.5) * 400, py = y + (r(15 + i) - 0.5) * 400;
    if (Terrain.distanceAt(px, py) > 40) drawRibbons(px, py, (salt) => r(salt + 100 * i), t, {
      count: 10, spread: 34, tall: 1, wide: 5, alpha: 0.8, colors: i % 3 ? [['84, 62, 84', '214, 170, 206']] : [['98, 62, 36', '236, 190, 120']]
    });
  }
}

// Purple threads, and bubbles of oxygen from the mats
function drawMats(x, y, r, t) {
  if (r(6) < 0.6) drawRibbons(x, y, r, t, { count: 5 + Math.floor(r(4) * 5), spread: 60, tall: 0.6, wide: 3.6, alpha: 0.5, sway: 0.8, colors: [['88, 30, 96', '236, 134, 206'], ['60, 40, 110', '176, 130, 236']] });
  for (let i = 0; i < 8; i++) {
    const phase = (t * (0.07 + r(60 + i) * 0.05) + r(30 + i)) % 1, size = (1.2 + r(40 + i) * 3) * (0.5 + phase * 0.7);
    const [px, py] = risen(x + (r(50 + i) - 0.5) * 130 + Math.sin(t * 1.3 + i * 2) * 8 * phase, y + (r(70 + i) - 0.5) * 110, phase);
    ctx.strokeStyle = `rgba(255, 226, 250, ${0.65 * Math.sin(phase * Math.PI)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(px, py, size, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(255, 255, 255, ${0.5 * Math.sin(phase * Math.PI)})`;
    ctx.beginPath();
    ctx.arc(px - size * 0.35, py - size * 0.35, size * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Milky warm water welling up between the chalk
function drawWarmth(x, y, r, t) {
  for (let i = 0; i < 7; i++) {
    const phase = (t * 0.05 + i / 7) % 1, [px, py] = risen(x + Math.sin(t * 0.3 + i * 1.7 + r(4) * 6) * 26 * phase + (r(20 + i) - 0.5) * 16, y + Math.cos(t * 0.23 + i * 2.1) * 20 * phase, phase * 0.95);
    drawGlow(px, py, 16 + phase * 62, '214, 246, 232', 0.24 * Math.sin(phase * Math.PI) * (1 - phase * 0.4));
  }
}

// Flakes of rust, tumbling as they sink
function drawRust(x, y, r, t) {
  for (let i = 0; i < 12; i++) {
    const phase = (t * (0.025 + r(60 + i) * 0.03) + r(30 + i)) % 1, turn = t * (0.4 + r(70 + i)) + i * 2;
    const [px, py] = risen(x + (r(40 + i) - 0.5) * 420 + Math.sin(t * 0.5 + i) * 18, y + (r(50 + i) - 0.5) * 420 + Math.cos(t * 0.4 + i) * 14, 1 - phase);
    const long = 1.6 + r(80 + i) * 3, flat = long * Math.abs(Math.sin(turn));
    ctx.fillStyle = `rgba(${i % 3 ? '226, 130, 62' : '240, 186, 110'}, ${0.55 * Math.sin(phase * Math.PI)})`;
    ctx.beginPath();
    ctx.ellipse(px, py, long, Math.max(0.5, flat), turn * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Embers rising from the hot ground
function drawEmbers(x, y, r, t) {
  for (let i = 0; i < 7; i++) {
    const phase = (t * (0.07 + r(30 + i) * 0.06) + r(20 + i)) % 1, size = 1 + r(40 + i) * 1.6;
    const px = x + (r(50 + i) - 0.5) * 260 + Math.sin(t * 0.9 + i * 2) * 12, py = y + 90 - phase * 210;
    const glowing = Math.sin(phase * Math.PI);
    drawGlow(px, py, size * 5, '255, 120, 40', 0.4 * glowing);
    ctx.fillStyle = `rgba(255, ${170 + (i % 3) * 25}, 90, ${0.85 * glowing})`;
    ctx.beginPath();
    ctx.arc(px, py, size, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Slow snow of ice needles
function drawSnow(x, y, r, t) {
  ctx.lineWidth = 1;
  for (let i = 0; i < 9; i++) {
    const phase = (t * (0.03 + r(60 + i) * 0.03) + r(30 + i)) % 1, turn = t * (r(70 + i) - 0.5) + i;
    const px = x + (r(40 + i) - 0.5) * 400 + Math.sin(t * 0.6 + i) * 14, py = y - 200 + phase * 400, half = 1.5 + r(80 + i) * 2.5;
    ctx.strokeStyle = `rgba(235, 246, 255, ${0.6 * Math.sin(phase * Math.PI)})`;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = turn + k * Math.PI / 3;
      ctx.moveTo(px - Math.cos(a) * half, py - Math.sin(a) * half);
      ctx.lineTo(px + Math.cos(a) * half, py + Math.sin(a) * half);
    }
    ctx.stroke();
  }
}

// Living lights, blinking in chains
function drawLures(x, y, r, t) {
  const color = r(4) < 0.5 ? '90, 200, 255' : '205, 120, 255', turn = r(5) * 6;
  for (let i = 0; i < 6; i++) {
    const on = Math.max(0, Math.sin(t * 1.4 - i * 0.7 + r(6) * 20));
    const px = x + Math.cos(turn + Math.sin(t * 0.3 + i * 0.5) * 0.4) * i * 13, py = y + Math.sin(turn + Math.sin(t * 0.3 + i * 0.5) * 0.4) * i * 13;
    ctx.fillStyle = `rgba(${color}, ${0.12 + on * 0.6})`;
    ctx.beginPath();
    ctx.arc(px, py, 1.4 + on * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------- Darkness (screen space, over the world and under the arrows) ----------
function drawDarkness() {
  const dark = Biomes.valueAt('dark', camera.x, camera.y);
  if (dark < 0.02) return;
  const w = Math.ceil(view.width / DARK_SCALE), h = Math.ceil(view.height / DARK_SCALE);
  if (darkCanvas.width !== w || darkCanvas.height !== h) { darkCanvas.width = w; darkCanvas.height = h; }
  const g = darkCanvas.getContext('2d');
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, w, h);
  g.fillStyle = `rgba(2, 1, 8, ${dark})`;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-out';
  const light = (thing, radius, strength) => {
    const x = ((thing.renderX ?? thing.x) - camera.x + view.width / 2) / DARK_SCALE, y = ((thing.renderY ?? thing.y) - camera.y + view.height / 2) / DARK_SCALE;
    const r = radius / DARK_SCALE;
    if (x < -r || x > w + r || y < -r || y > h + r) return;
    const shine = g.createRadialGradient(x, y, 0, x, y, r);
    shine.addColorStop(0, `rgba(0, 0, 0, ${strength})`);
    shine.addColorStop(0.55, `rgba(0, 0, 0, ${strength * 0.85})`);
    shine.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = shine;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  for (const tad of myTadpoles) light(tad, SIGHT, 1);
  // What glows by itself shows from afar
  for (const l of Landmarks.landmarksNear(camera.x, camera.y, view.width / 2 + 300)) {
    if (l.kind === 'vent') light(l, 170, 0.8);
    else if (l.kind === 'soup') light(l, 230, 0.7);
  }
  for (const item of Object.values(looseItems)) light(item, 60, 0.8);
  for (const { thing, reach, strength } of Wildlife.lights()) light(thing, reach, strength);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  if (Sea.on) ctx.globalCompositeOperation = 'source-atop'; // The sea has a darkness of its own
  ctx.drawImage(darkCanvas, 0, 0, view.width, view.height);
  ctx.restore();
}

// ---------- Where you are ----------
// What a biome changes: a sign, and in a few words what more or less of it means
const BIOME_SIGNS = {
  speed: ['🌊', 'You swim faster', 'You swim slower'],
  heal: ['❤️‍🩹', 'Wounds heal faster', 'Wounds heal slower'],
  farm: ['🦠', 'Bacteria farm faster', 'Bacteria farm slower'],
  food: ['plankton', 'More plankton', 'Less plankton'],
  atp: ['ATP', 'Powerhouses make more ATP', 'Powerhouses make less ATP'],
  loot: ['🎒', 'Creatures drop more', 'Creatures drop less'],
  danger: ['☠️', 'Wild creatures are stronger', 'Wild creatures are weaker'],
  sight: ['👁️', 'Hunters see farther', 'Hunters see less far']
};
const BETTER_LOW = ['danger', 'sight'];
let markedBiome = null; // What the marker shows

function markBiome(id) {
  markedBiome = id;
  const biome = Biomes.BIOMES[id];
  document.getElementById('biomeMark').className = `biome-mark biome-${id}`;
  document.getElementById('biomeName').textContent = biome.name;
  document.getElementById('biomeSigns').innerHTML = biomeSigns(id).map(({ sign, percent, means, isGood }) => (
    `<span class="sign ${isGood ? 'good' : 'bad'}" data-tip="${means}"><i>${Landmarks.ITEMS[sign] ? `<img src="${itemIcon(sign)}" alt="">` : sign}</i>${percent > 0 ? '+' : '−'}${Math.abs(percent)}%</span>`)).join('');
}
// What a biome changes: { sign, percent, means: in words, isGood }
const biomeSigns = (id) => (Biomes.BIOMES[id].marks || []).map(key => {
  const [sign, more, less] = BIOME_SIGNS[key], percent = Math.round((Biomes.BIOMES[id][key] - 1) * 100);
  return { sign, percent, means: percent > 0 ? more : less, isGood: (percent > 0) !== BETTER_LOW.includes(key) };
});

// A finger can't point without touching: there the meaning shows for a moment
document.getElementById('biomeSigns').addEventListener('click', (e) => {
  const sign = e.target.closest('.sign');
  if (!sign) return;
  sign.classList.add('told');
  setTimeout(() => sign.classList.remove('told'), 2500);
});
// From the middle of the sea: to the right and up, in steps of ten pixels, or the numbers would only flicker
const coordinates = document.getElementById('coordinates');
const steps = (n) => String(Math.round(n / 10) || 0).replace('-', '−');

let lookedUnderAt = 0;
// Are there anemones under the words at the edge? They stand beyond the forest's border as well, and lean over
function isOverForest() {
  const left = camera.x - view.width / 2, top = camera.y - view.height / 2, reach = 50;
  const words = ['colonyHud', 'biomeMark'].map(id => document.getElementById(id).getBoundingClientRect());
  const isUnder = ({ x, y }) => words.some(r => x - left > r.left - reach && x - left < r.right + reach && y - top > r.top - reach && y - top < r.bottom + reach);
  return Anemones.shown.some(({ tufts }) => tufts.some(isUnder));
}

function updateBiome(now) {
  const tad = activeCreature() || myTadpoles[0];
  if (!tad) return;
  const where = `${steps(tad.x)}, ${steps(-tad.y)}`;
  if (coordinates.textContent !== where) coordinates.textContent = where;
  const id = Biomes.idAt(tad.x, tad.y);
  if (now - lookedUnderAt > 400) {
    lookedUnderAt = now;
    document.body.classList.toggle('over-forest', isOverForest());
  }
  if (!markedBiome || (id === currentBiome && markedBiome !== id)) markBiome(id);
  if (id === currentBiome) {
    biomeCandidate = null;
    return;
  }
  // Settle first, so the marker doesn't flicker along a border
  if (biomeCandidate?.id !== id) biomeCandidate = { id, since: now };
  if (now - biomeCandidate.since < 1200) return;
  currentBiome = id;
  biomeCandidate = null;
  markBiome(id);
  if (id === 'open' || hasFound(`biome:${id}`)) return;
  announce(`${Biomes.BIOMES[id].name} +${FOUND_XP.biome} XP`, `biome-${id}`);
  find(`biome:${id}`, FOUND_XP.biome);
}

// Explored squares on the maps take the colour of their biome
const mapRgb = (rx, ry) => Biomes.at((rx + 0.5) * FOG_REGION_SIZE, (ry + 0.5) * FOG_REGION_SIZE).map.split(',').map(Number);

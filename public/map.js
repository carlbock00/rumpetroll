// The map: the small one in the corner, and the large one it opens into. Both can be pushed about
// with the pointer, the wheel or a finger, and both say what lies under the pointer. They show what
// the colony has explored, and as dots whom it sees right now. Loaded before game.js, sharing its scope.
const SeaMap = (() => {
  const { abs, atan2, cos, exp, hypot, max, min, round, sin, PI } = Math, TAU = PI * 2;
  const SMALL_WIDE = 3200;      // The small one shows what lies within a short swim, in pixels of the sea
  const BACK_AFTER = 5000;      // Pushed away and then left alone, it goes back to where we are, after so long
  const NO_CLICK = 5;           // Whoever moves this far while pressing is dragging, in pixels
  const CLOSEST = 0.32;         // Pixels of the large map per pixel of the sea
  const TOLD_FOR = 6000;        // What a finger has asked for stays this long
  const byId = (id) => document.getElementById(id);
  const pad = byId('mapPad'), back = byId('seaMap'), sheet = byId('seaMapCanvas'), tip = byId('mapTip'), note = byId('mapNote');
  const clamp = (v, lo, hi) => max(lo, min(hi, v));

  // A map: its place on the screen, what of the sea is in its middle, and pixels per pixel of the sea
  const small = { left: 0, top: 0, wide: 150, high: 150, x: 0, y: 0, scale: 0.05, isAway: false, usedAt: 0 };
  const large = { left: 0, top: 0, wide: 1, high: 1, x: 0, y: 0, scale: 0.05, least: 0.05 };
  const across = (f, x) => f.left + f.wide / 2 + (x - f.x) * f.scale, down = (f, y) => f.top + f.high / 2 + (y - f.y) * f.scale;
  const seaAt = (f, px, py) => ({ x: f.x + (px - f.left - f.wide / 2) / f.scale, y: f.y + (py - f.top - f.high / 2) / f.scale });
  const isOn = (f, px, py, more = 0) => px > f.left - more && px < f.left + f.wide + more && py > f.top - more && py < f.top + f.high + more;
  const isOpen = () => !back.classList.contains('hidden');

  // ---------- The explored sea ----------
  // Painted once, on blocks of canvas that both maps are put together from. The sea is painted a square
  // further than it is explored, and fades out there, or the edge would be all steps
  const BLOCK = 32, DOT = 8;    // Squares per block, and pixels per square, each way
  const blocks = new Map();     // "bx,by" → { sea, known: one pixel per square, and one more all around, shown: both together, isNew }
  const seen = new Set(), painted = new Set(); // Squares that are explored, and those painted
  const canvasOf = (size) => Object.assign(document.createElement('canvas'), { width: size, height: size });
  let queue = [];

  function blockAt(bx, by) {
    const at = `${bx},${by}`;
    if (!blocks.has(at)) blocks.set(at, { bx, by, sea: canvasOf(BLOCK * DOT), known: canvasOf(BLOCK + 2), shown: canvasOf(BLOCK * DOT), isNew: true });
    return blocks.get(at);
  }
  function paintNews() {
    if (exploredRegions.size < seen.size) { // Another colony's map
      for (const memory of [seen, painted, blocks]) memory.clear();
      queue = [];
    }
    if (exploredRegions.size > seen.size && !queue.length) queue = [...exploredRegions].filter(key => !seen.has(key));
    for (const key of queue.splice(0, 40)) {
      seen.add(key);
      const [rx, ry] = key.split(',').map(Number), bx = Math.floor(rx / BLOCK), by = Math.floor(ry / BLOCK);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        paintSquare(rx + i, ry + j);
        // The blocks beside it have to know as well, if it lies at their edge
        const x = rx - (bx + i) * BLOCK, y = ry - (by + j) * BLOCK;
        if (x < -1 || y < -1 || x > BLOCK || y > BLOCK) continue;
        const block = blockAt(bx + i, by + j);
        block.known.getContext('2d').fillRect(x + 1, y + 1, 1, 1);
        block.isNew = true;
      }
    }
    for (const block of blocks.values()) if (block.isNew) {
      const g = block.shown.getContext('2d'), size = BLOCK * DOT;
      g.globalCompositeOperation = 'copy';
      g.drawImage(block.sea, 0, 0);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(block.known, 1, 1, BLOCK, BLOCK, 0, 0, size, size);
      block.isNew = false;
    }
  }
  function paintSquare(rx, ry) {
    const key = `${rx},${ry}`;
    if (painted.has(key)) return;
    painted.add(key);
    const bx = Math.floor(rx / BLOCK), by = Math.floor(ry / BLOCK), g = blockAt(bx, by).sea.getContext('2d');
    const [r, gr, b] = mapRgb(rx, ry), image = g.createImageData(DOT, DOT), dot = FOG_REGION_SIZE / DOT; // Its biome's colour, and light where there is rock
    for (let j = 0; j < DOT; j++) for (let i = 0; i < DOT; i++) {
      const x = rx * FOG_REGION_SIZE + (i + 0.5) * dot, y = ry * FOG_REGION_SIZE + (j + 0.5) * dot, o = (j * DOT + i) * 4;
      const wall = clamp(0.5 - Terrain.distanceAt(x, y) / dot, 0, 1), hot = isHot(x, y);
      image.data[o] = hot ? 255 : r + (225 - r) * 0.62 * wall;
      image.data[o + 1] = hot ? 120 : gr + (232 - gr) * 0.62 * wall;
      image.data[o + 2] = hot ? 40 : b + (228 - b) * 0.62 * wall;
      image.data[o + 3] = 105 + 130 * max(wall, hot ? 0.8 : 0);
    }
    g.putImageData(image, (rx - bx * BLOCK) * DOT, (ry - by * BLOCK) * DOT);
  }
  const isHot = (x, y) => Terrain.heatAt(x, y) > 0.62;

  function paintSea(g, f) {
    const wide = BLOCK * FOG_REGION_SIZE, w = wide * f.scale;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    for (const { bx, by, shown } of blocks.values()) {
      const x = across(f, bx * wide), y = down(f, by * wide);
      if (x < f.left + f.wide && y < f.top + f.high && x + w > f.left && y + w > f.top) g.drawImage(shown, x, y, w, w);
    }
  }
  // How far one can push a map: as far as the colony has come
  function explored() {
    const area = { left: small.x - 500, right: small.x + 500, top: small.y - 500, bottom: small.y + 500 };
    for (const key of exploredRegions) {
      const [rx, ry] = key.split(',').map(n => n * FOG_REGION_SIZE);
      Object.assign(area, { left: min(area.left, rx), right: max(area.right, rx + FOG_REGION_SIZE), top: min(area.top, ry), bottom: max(area.bottom, ry + FOG_REGION_SIZE) });
    }
    return area;
  }

  // ---------- What is on it ----------
  // Everything painted can be pointed at. Those of a lower rank come first where several lie together
  const CREATURE = 0, STRAND = 1, PLACE = 2;
  const things = []; // { rank, far: pixels from a point on the map, tell }. Only while somebody points
  function mark(f, rank, px, py, r, tell) {
    if (pointer?.map === f) things.push({ rank, far: (x, y) => max(0, hypot(x - px, y - py) - r), tell });
  }
  function dot(g, px, py, r, color, corners = 0) {
    g.fillStyle = color;
    g.beginPath();
    if (corners) for (let i = 0; i < corners; i++) g.lineTo(px + cos(TAU * (i + 0.5) / corners) * r, py + sin(TAU * (i + 0.5) / corners) * r);
    else g.arc(px, py, r, 0, TAU);
    g.fill();
  }
  function shimmer(g, px, py, r, rgb, alpha) {
    const glow = g.createRadialGradient(px, py, 0, px, py, r);
    for (const [at, a] of [[0, 1], [0.35, 0.42], [0.7, 0.1], [1, 0]]) glow.addColorStop(at, `rgba(${rgb}, ${a * alpha})`);
    dot(g, px, py, r, glow);
  }

  // Thin lines every 1000 steps give an idea of how far things are
  function paintGrid(g, f, isLarge) {
    const every = 1000, a = seaAt(f, f.left, f.top), b = seaAt(f, f.left + f.wide, f.top + f.high);
    g.strokeStyle = `rgba(170, 214, 240, ${isLarge ? 0.06 : 0.075})`;
    g.lineWidth = 1;
    g.beginPath();
    for (let x = Math.ceil(a.x / every) * every; x < b.x; x += every) { g.moveTo(across(f, x), f.top); g.lineTo(across(f, x), f.top + f.high); }
    for (let y = Math.ceil(a.y / every) * every; y < b.y; y += every) { g.moveTo(f.left, down(f, y)); g.lineTo(f.left + f.wide, down(f, y)); }
    g.stroke();
  }

  // A great vent: a crown in the colour of whoever holds it, and on the large map their name
  function paintGreat(g, f, l, px, py, isLarge) {
    const { whose, text } = Vents.about(l), tone = Vents.TONES[whose], R = GreatVents.REACH * f.scale;
    if (R > 5) { g.strokeStyle = `rgba(${tone}, 0.6)`; g.lineWidth = 1.2; g.setLineDash([4, 3]); g.beginPath(); g.arc(px, py, R, 0, TAU); g.stroke(); g.setLineDash([]); }
    shimmer(g, px, py, isLarge ? 20 : 13, tone, 0.45);
    const y = py - (R > 12 ? R + 2 : 0); // On top of the ring, where nobody stands
    Vents.crown(g, px, y, isLarge ? 7 : 5, `rgb(${tone})`);
    mark(f, STRAND, px, y, isLarge ? 9 : 7, () => ({ title: 'Great vent', about: text }));
  }
  // Vents, reefs, soup and currents. Who can taste them from afar sees them before they are explored
  function paintPlaces(g, f, isLarge) {
    const range = min(hypot(f.wide, f.high) / f.scale / 2, 12000);
    for (const l of Landmarks.landmarksNear(f.x, f.y, range)) {
      const isGreat = GreatVents.isGreat(l); // Everybody has heard of those
      if (!isGreat && !hasTech('chemotaxis') && !isExplored(l.x, l.y)) continue;
      const px = across(f, l.x), py = down(f, l.y), color = Landmarks.KINDS[l.kind].color, tell = () => tellPlace(l);
      if (l.kind === 'current') {
        g.strokeStyle = `rgba(${color}, 0.7)`;
        g.lineWidth = isLarge ? 2.2 : 1.5;
        g.beginPath();
        for (let i = -6; i <= 6; i++) {
          const p = Landmarks.currentPoint(l, i / 12 * l.length), x = across(f, p.x), y = down(f, p.y);
          g.lineTo(x, y);
          mark(f, PLACE, x, y, l.length * f.scale / 24, tell);
        }
        g.stroke();
      } else if (isOn(f, px, py, l.radius * f.scale || 0)) {
        if (isGreat) { paintGreat(g, f, l, px, py, isLarge); continue; }
        const r = l.kind === 'reef' ? max(3, l.radius * f.scale) : isLarge ? 5 : 3.4;
        shimmer(g, px, py, r * 2.6, color, 0.4);
        if (l.kind === 'vent') pin(g, px, py, r, `rgb(${color})`, { corners: 3, turn: -PI / 6 - PI / 3 * 2 + PI / 3, edge: 1.2 }); // A small cone
        else if (l.kind === 'reef') { dot(g, px, py, r, `rgba(${color}, 0.4)`); g.strokeStyle = `rgba(${color}, 0.9)`; g.lineWidth = 1.2; g.stroke(); }
        else pin(g, px, py, r, `rgb(${color})`, { edge: 1.2 });
        mark(f, PLACE, px, py, r, tell);
      }
    }
  }

  // Ore fields: a lump of ore, in the colour of whoever has it. On the large map its name as well
  function paintFields(g, f, isLarge) {
    for (const o of Ores.near(f.x, f.y, min(hypot(f.wide, f.high) / f.scale / 2, 14000))) {
      if (!hasTech('chemotaxis') && !isExplored(o.x, o.y)) continue;
      const px = across(f, o.x), py = down(f, o.y), { whose, title, text } = Wild.about(o), tone = Wild.TONES[whose], size = isLarge ? clamp(f.scale * 420, 7, 15) : 11;
      if (!isOn(f, px, py)) continue;
      shimmer(g, px, py, size * 1.3, tone, 0.5);
      g.strokeStyle = `rgb(${tone})`; g.lineWidth = 1.4; g.beginPath(); g.arc(px, py, size * 0.72, 0, TAU); g.fillStyle = 'rgba(5, 14, 26, 0.9)'; g.fill(); g.stroke();
      Works.picture('ore', px, py, size, g);
      if (isLarge && whose === 'wild' && size > 10) { g.font = '700 11px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3; g.strokeStyle = 'rgba(3, 12, 24, 0.9)'; g.strokeText(o.level, px + 11, py - 9); g.fillStyle = `rgb(${tone})`; g.fillText(o.level, px + 11, py - 9); }
      mark(f, STRAND, px, py, size * 0.75, () => ({ title, about: text }));
    }
  }
  // Bloom vents: little flowers
  function paintBlooms(g, f, isLarge) {
    for (const b of Landmarks.bloomsNear(f.x, f.y, min(hypot(f.wide, f.high) / f.scale / 2, 12000))) {
      if (!hasTech('chemotaxis') && !isExplored(b.x, b.y)) continue;
      const px = across(f, b.x), py = down(f, b.y), r = isLarge ? 2.6 : 1.9;
      if (!isOn(f, px, py)) continue;
      shimmer(g, px, py, r * 4.6, '150, 255, 190', 0.45);
      for (const [more, color] of [[1.1, 'rgba(3, 12, 24, 0.9)'], [0, 'rgb(150, 255, 190)']]) { g.fillStyle = color; g.beginPath(); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU - PI / 2; g.moveTo(px + cos(a) * r, py + sin(a) * r); g.arc(px + cos(a) * r, py + sin(a) * r, r * 0.82 + more, 0, TAU); } g.fill(); }
      dot(g, px, py, r * 0.62, 'rgb(255, 250, 200)');
      mark(f, PLACE, px, py, r * 1.9, () => ({ title: 'Bloom Vent', about: 'Plankton, all the time. The best place for collar cells' }));
    }
  }

  // Strands of ancient genes shimmer until they are taken: where one has been, and faintly within a few
  // minutes' swim. The next one also shows at the edge of the small map
  const SCENT = 3200, SEEN_FAR = 7000;
  const ahead = { at: -1e9, heart: null };
  function paintStrands(g, f, isLarge) {
    const t = performance.now() / 1000, range = min(hypot(f.wide, f.high) / f.scale / 2, 14000), { x: ourX, y: ourY } = camera;
    if (!isLarge && !small.isAway) {
      if (t - ahead.at > 0.7) {
        const open = Terrain.heartsNear(ourX, ourY, SEEN_FAR).filter(h => !hasFound(`strand:${h.id}`));
        ahead.heart = open.sort((a, b) => hypot(a.x - ourX, a.y - ourY) - hypot(b.x - ourX, b.y - ourY))[0];
        ahead.at = t;
      }
      const h = ahead.heart, half = f.wide / 2 - 7, far = h ? max(abs(h.x - ourX), abs(h.y - ourY)) : 0;
      if (far * f.scale > f.wide / 2) {
        const px = f.left + f.wide / 2 + (h.x - ourX) / far * half, py = f.top + f.high / 2 + (h.y - ourY) / far * half, pulse = 0.6 + 0.4 * sin(t * 2.4);
        shimmer(g, px, py, 11, '150, 255, 220', 0.75 * pulse);
        shimmer(g, px, py, 4, '235, 255, 245', 0.9 * pulse);
        mark(f, STRAND, px, py, 4, () => ({ title: 'Ancient genes', about: 'Somewhere in this direction' }));
      }
    }
    for (const heart of Terrain.heartsNear(f.x, f.y, range)) {
      const known = isExplored(heart.x, heart.y), taken = hasFound(`strand:${heart.id}`), { name } = Terrain.KINDS[heart.kind];
      if (!known && (taken || hypot(heart.x - ourX, heart.y - ourY) > SCENT)) continue;
      const px = across(f, heart.x), py = down(f, heart.y);
      if (!isOn(f, px, py)) continue;
      if (!taken) {
        shimmer(g, px, py, isLarge ? 16 : 9, '150, 255, 220', 0.65 + 0.35 * sin(t * 2.4));
        dot(g, px, py, isLarge ? 3.5 : 2, `rgba(235, 255, 245, ${known ? 1 : 0.75})`);
      }
      mark(f, STRAND, px, py, 3, () => (taken ? { title: name, about: 'You have taken the ancient genes from here' } : { title: 'Ancient genes', about: known ? `Waiting in the middle: ${name}` : 'Somewhere around here' }));
      if (!isLarge || !known) continue;
      g.font = `12px ${LOOK_FONT}`;
      g.textAlign = 'center';
      g.fillStyle = `rgba(230, 242, 251, ${taken ? 0.5 : 0.85})`;
      const half = g.measureText(name).width / 2 + 8;
      g.fillText(name, clamp(px, f.left + half, f.left + f.wide - half), py + 20);
    }
  }

  // Everything that lives has a dark edge, so it stands out on whatever lies below it
  function pin(g, px, py, r, color, { corners = 0, turn = 0, edge = 1.6, rim = 'rgba(3, 12, 24, 0.9)' } = {}) {
    g.beginPath();
    if (corners) for (let i = 0; i < corners; i++) g.lineTo(px + cos(turn + TAU * (i + 0.5) / corners) * r, py + sin(turn + TAU * (i + 0.5) / corners) * r);
    else g.arc(px, py, r, 0, TAU);
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = edge * 2;
    g.strokeStyle = rim;
    g.stroke();
    g.fillStyle = color;
    g.fill();
  }
  // A marker at the edge, for what lies further out
  function edgePin(g, f, x, y, size, color, tell) {
    const px = across(f, x), py = down(f, y), aim = atan2(py - f.top - f.high / 2, px - f.left - f.wide / 2), far = 13 * size, at = [clamp(px, f.left + far, f.left + f.wide - far), clamp(py, f.top + far, f.top + f.high - far)];
    g.save();
    g.translate(...at);
    g.rotate(aim);
    g.beginPath();
    for (const [i, j] of [[8, 0], [-4, -5.5], [-1.5, 0], [-4, 5.5]]) g.lineTo(i * size, j * size);
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(3, 12, 24, 0.9)';
    g.stroke();
    g.fillStyle = color;
    g.fill();
    g.restore();
    mark(f, CREATURE, ...at, 7, tell);
  }

  // Bubbles, in the shape they have grown together to. Ours glows, and a ring runs out from it now and then
  const shapes = new Map();      // Working one out takes a moment: key → { nums, points }
  function paintBases(g, f, isLarge) {
    const colonies = new Map(), size = isLarge ? 1.5 : 1;
    for (const p of [...myTadpoles, ...Object.values(strangers), ...Object.values(npcs)]) if (p.hasProtector) colonies.set(p.ownerName || p.playerId || '', [...(colonies.get(p.ownerName || p.playerId || '') || []), p]);
    for (const [owner, protectors] of colonies) {
      const isMine = !owner, open = protectors.filter(p => p.circle > 0);
      for (const part of Base.partsOf(Base.shapeOf(open))) {
        const key = part.discs.map(d => d.p.id).join(' '), nums = part.discs.flatMap(d => [d.x, d.y, d.r]), old = shapes.get(key), points = old?.nums.length === nums.length && old.nums.every((n, i) => abs(n - nums[i]) < 4) ? old.points : Base.skinOf(part, 26);
        if (points !== old?.points) shapes.set(key, { nums, points });
        const x = part.discs.reduce((n, d) => n + d.x, 0) / part.discs.length, y = part.discs.reduce((n, d) => n + d.y, 0) / part.discs.length, px = across(f, x), py = down(f, y), wide = max(...part.discs.map(d => hypot(d.x - x, d.y - y) + d.r)) * f.scale;
        const tell = () => ({ title: isMine ? 'Your base' : `Base of ${protectors[0].ownerName || players[protectors[0].playerId]?.name || 'somebody'}`, about: isMine ? `${Safety.inWords(Home.hours())} of ATP` : 'Whoever is inside is well protected' });
        if (!isMine && !isExplored(x, y)) continue;
        if (!isOn(f, px, py, wide)) { if (isMine && !(small.isAway && f === small)) edgePin(g, f, x, y, size, 'rgb(128, 240, 224)', tell); continue; }
        const isWild = !!protectors[0].isWild, tone = isMine ? '128, 240, 224' : isWild ? '255, 138, 104' : '190, 176, 255';
        if (isMine) {
          const beat = performance.now() / 3200 % 1;
          g.strokeStyle = `rgba(${tone}, ${0.55 * (1 - beat)})`;
          g.lineWidth = 1.4 * size;
          g.beginPath(); g.arc(px, py, max(wide, 6) + 16 * size * beat, 0, TAU); g.stroke();
          shimmer(g, px, py, max(wide, 7) * 1.9, tone, 0.34);
        }
        g.beginPath();
        for (const p of points) g.lineTo(across(f, p.x), down(f, p.y));
        g.closePath();
        g.lineJoin = 'round';
        g.lineWidth = 4 * size; g.strokeStyle = 'rgba(3, 12, 24, 0.6)'; g.stroke();
        g.fillStyle = `rgba(${tone}, ${isMine ? 0.3 : 0.2})`; g.fill();
        g.lineWidth = 1.7 * size; g.strokeStyle = `rgb(${tone})`; g.stroke();
        mark(f, PLACE, px, py, wide, tell);
      }
    }
    if (shapes.size > 40) shapes.clear();
  }

  // Whoever is in sight. Peaceful ones are small green dots, dangerous ones red diamonds, players and those of theirs that sleep orange
  const kindOnMap = (c) => (c.isWild ? { color: c.provoked ? 'rgb(255, 92, 84)' : 'rgb(232, 132, 100)', r: c.hasProtector ? 3.4 : 2.4 } : c.isIdlePlayer || !npcs[c.id] ? { color: c.isIdlePlayer ? 'rgb(226, 176, 116)' : 'rgb(255, 196, 92)', r: 3 } : c.variant === 'behemoth' ? { color: c.calm ? 'rgb(255, 216, 130)' : 'rgb(255, 92, 88)', r: 6.5 } : c.calm ? { color: 'rgba(130, 225, 170, 0.85)', r: 1.7, edge: 1 }
    : c.provoked || c.type === 'cell' || c.variant ? { color: 'rgb(255, 92, 88)', r: c.variant === 'boss' ? 6 : 3.4, corners: 4, turn: PI / 4 } : { color: 'rgb(226, 234, 244)', r: 2, edge: 1.1 });
  // Cave pearls that somebody of ours has come by. Those that are broken grow again
  function paintPearls(g, f, isLarge) {
    if (!isLarge && f.scale < 0.02) return;
    for (const o of Terrain.geodesNear(f.x, f.y, min(hypot(f.wide, f.high) / f.scale / 2, 6000))) {
      if (o.kind !== 'pearls' || !isExplored(o.x, o.y)) continue;
      const px = across(f, o.x), py = down(f, o.y), isGone = isBroken(o.id);
      if (!isOn(f, px, py)) continue;
      pin(g, px, py, isLarge ? 3 : 2, isGone ? 'rgba(150, 165, 200, 0.6)' : 'rgb(230, 238, 255)', { edge: 1 });
      mark(f, STRAND, px, py, 3, () => ({ title: 'Cave pearls', about: isGone ? 'Taken. They grow again' : 'In a hollow rock. Only a tadpole fits through the gap' }));
    }
  }
  function paintCreatures(g, f, isLarge) {
    const size = isLarge ? 1.5 : 1;
    // What the screen shows right now
    const left = across(f, camera.x - view.width / 2), top = down(f, camera.y - view.height / 2);
    g.strokeStyle = 'rgba(214, 236, 250, 0.3)';
    g.lineWidth = 1;
    g.beginPath(); g.roundRect(left, top, view.width * f.scale, view.height * f.scale, 3); g.stroke();
    paintBases(g, f, isLarge);
    for (const c of [...Object.values(npcs), ...Object.values(strangers)]) {
      const px = across(f, c.x), py = down(f, c.y);
      if (c.health <= 0 || !isOn(f, px, py) || Wildlife.isHidden(c) || !isExplored(c.x, c.y)) continue;
      const { color, r, corners = c.type === 'cell' ? 8 : 0, ...how } = kindOnMap(c);
      pin(g, px, py, r * size, color, { corners, ...how });
      mark(f, CREATURE, px, py, r * size, () => tellCreature(c));
    }
    const lead = activeCreature() || myTadpoles[0], head = lead && anchorOf(unitOf(lead));
    for (const tad of [...myTadpoles].sort((a, b) => (a === head) - (b === head))) {
      const px = across(f, tad.x), py = down(f, tad.y), r = (tad.type === 'tadpole' ? 2.6 : 3.4) * size;
      if (!isOn(f, px, py)) continue;
      if (Alerts.isCalling(tad)) { // Attacked right now
        const beat = (performance.now() % 1000) / 1000;
        g.strokeStyle = `rgba(255, 98, 92, ${1 - beat})`;
        g.lineWidth = 2 * size;
        g.beginPath(); g.arc(px, py, r + 10 * size * beat, 0, TAU); g.stroke();
      }
      if (tad === head) { // The one that is steered: an arrow that points where it looks
        shimmer(g, px, py, 13 * size, '255, 236, 160', 0.55);
        const a = tad.angle || 0;
        g.beginPath();
        for (const [i, j] of [[7.5, 0], [-4.5, -5], [-2, 0], [-4.5, 5]]) g.lineTo(px + (cos(a) * i - sin(a) * j) * size, py + (sin(a) * i + cos(a) * j) * size);
        g.closePath();
        g.lineJoin = 'round';
        g.lineWidth = 3.4; g.strokeStyle = 'rgba(3, 12, 24, 0.95)'; g.stroke();
        g.fillStyle = 'rgb(255, 226, 120)'; g.fill();
      } else pin(g, px, py, r, tad.hasProtector ? 'rgb(236, 255, 252)' : tad.type === 'tadpole' ? 'rgb(120, 214, 255)' : 'rgb(120, 240, 200)', { corners: tad.type === 'cell' ? 8 : 0 });
      mark(f, CREATURE, px, py, r, () => ({ tad, title: `Your ${bodyOf(tad) ? `creature of ${bodyOf(tad).mates.length} cells` : kindOf(tad).name}`, about: tad === head ? 'You are here' : doingOf(tad) }));
    }
    // Pushed away: the way back to us
    if (!isOn(f, across(f, camera.x), down(f, camera.y), -6)) edgePin(g, f, camera.x, camera.y, size, 'rgb(255, 226, 120)', () => ({ title: 'You', about: 'Your creatures are in this direction' }));
  }

  // ---------- Where they are going ----------
  // The whole way, in dots that run along it, and a flag where it ends
  function paintTrips(g, f, isLarge) {
    const done = new Set(), color = '255, 226, 120';
    for (const tad of myTadpoles) {
      const trip = Journeys.tripOf(tad), goal = trip?.points.at(-1), key = goal && `${round(goal.x)},${round(goal.y)},${anchorOf(tad).id}`;
      if (!trip || trip.far < 260 || done.has(key)) continue;
      done.add(key);
      const spots = trip.points.map(p => [across(f, p.x), down(f, p.y)]), [px, py] = spots.at(-1), high = isLarge ? 15 : 9;
      g.save();
      g.lineCap = g.lineJoin = 'round';
      for (const [wide, style] of [[isLarge ? 4.5 : 3.5, 'rgba(3, 12, 24, 0.6)'], [isLarge ? 2.4 : 1.7, `rgba(${color}, 0.95)`]]) {
        g.lineWidth = wide; g.strokeStyle = style;
        g.setLineDash([0.1, isLarge ? 8 : 6]);
        g.lineDashOffset = -performance.now() / 90;
        g.beginPath(); for (const [x, y] of spots) g.lineTo(x, y); g.stroke();
      }
      g.setLineDash([]);
      for (const [wide, style] of [[3.4, 'rgba(3, 12, 24, 0.95)'], [1.4, '#fff']]) { g.lineWidth = wide; g.strokeStyle = style; g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - high); g.stroke(); }
      g.beginPath(); g.moveTo(px, py - high); g.lineTo(px + high * 0.72, py - high * 0.72); g.lineTo(px, py - high * 0.42); g.closePath();
      g.lineWidth = 1; g.strokeStyle = 'rgba(3, 12, 24, 0.95)'; g.stroke(); g.fillStyle = `rgb(${color})`; g.fill();
      g.restore();
      const unit = unitOf(tad), name = bodyOf(tad) ? `Body of ${matesOf(tad).length}` : kindOf(tad).name;
      mark(f, STRAND, px + high * 0.3, py - high * 0.6, high * 0.6, () => ({ title: `${name}: there in ${Journeys.inTime(trip.left)}`, about: '', unit }));
    }
  }

  // ---------- Something one is looking for ----------
  // A goal has asked the way to it (badges.js). It shows on both maps, and as an arrow at the edge of the screen, until one is there
  let sought = null;             // { x, y, name, isOver: is it gone? }
  function seek(place) { sought = place; }
  function soughtNow() {
    if (sought && (sought.isOver?.() || myTadpoles.some(t => hypot(t.x - sought.x, t.y - sought.y) < 230))) sought = null;
    return sought;
  }
  function paintSought(g, f, isLarge) {
    if (!soughtNow()) return;
    const px = across(f, sought.x), py = down(f, sought.y), tell = () => ({ title: sought?.name || '', about: 'You are looking for this' }), beat = performance.now() / 1300 % 1, size = isLarge ? 1.5 : 1;
    if (!isOn(f, px, py, -4)) return edgePin(g, f, sought.x, sought.y, size, 'rgb(244, 240, 255)', tell);
    g.strokeStyle = `rgba(244, 240, 255, ${1 - beat})`;
    g.lineWidth = 1.8 * size;
    g.beginPath(); g.arc(px, py, (4 + 12 * beat) * size, 0, TAU); g.stroke();
    pin(g, px, py, 3.2 * size, 'rgb(244, 240, 255)');
    mark(f, STRAND, px, py, 5, tell);
  }

  function paint(g, f, isLarge) {
    things.length = 0;
    paintNews();
    g.save();
    g.beginPath();
    g.roundRect(f.left, f.top, f.wide, f.high, isLarge ? 0 : 16);
    if (isLarge) g.fillStyle = 'rgb(5, 12, 22)'; // Not explored yet
    else {
      const deep = g.createRadialGradient(f.left + f.wide / 2, f.top + f.high * 0.4, 8, f.left + f.wide / 2, f.top + f.high / 2, f.wide * 0.8);
      deep.addColorStop(0, 'rgba(10, 32, 54, 0.88)');
      deep.addColorStop(1, 'rgba(3, 10, 20, 0.92)');
      g.fillStyle = deep;
    }
    g.fill();
    g.clip();
    paintSea(g, f);
    paintGrid(g, f, isLarge);
    paintPlaces(g, f, isLarge);
    paintBlooms(g, f, isLarge);
    paintFields(g, f, isLarge);
    paintPearls(g, f, isLarge);
    paintStrands(g, f, isLarge);
    if (isExplored(0, 0)) {
      const px = across(f, 0), py = down(f, 0);
      dot(g, px, py, isLarge ? 5 : 3, 'rgba(150, 180, 220, 0.5)');
      mark(f, PLACE, px, py, 3, () => ({ title: 'The middle of the sea', about: 'New colonies begin around here' }));
    }
    paintRoutes(g, f, isLarge);
    paintTrips(g, f, isLarge);
    paintCreatures(g, f, isLarge);
    paintSought(g, f, isLarge);
    if (isLarge) paintAsked(g, f);
    if (pointer?.map === f && pointer.isFinger) {
      g.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(pointer.x, pointer.y, 13, 0, TAU);
      g.stroke();
    }
    g.restore();
  }

  // ---------- What it says ----------
  const ABOUT = {
    vent: 'Plankton grows around it, but its plume burns',
    reef: 'Wounds heal much faster between its domes',
    soup: 'Every few minutes a ribozyme forms in it',
    current: 'It carries you along'
  };
  function tellPlace(l) {
    let about = ABOUT[l.kind];
    if (l.kind === 'reef' && !reefStands(l)) about = 'Its domes are broken, so it heals nobody';
    if (l.kind === 'soup' && soupTimers[l.id] === 0) about = 'A ribozyme is ready in it';
    else if (l.kind === 'soup' && soupTimers[l.id]) about = `The next ribozyme forms in ${max(1, Math.ceil((soupTimers[l.id] - Date.now()) / 60000))} min`;
    return { title: Landmarks.KINDS[l.kind].name, about };
  }
  function tellCreature(c) {
    if (c.isWild) return { title: c.ownerName, about: kindOf(c).name };
    if (c.isIdlePlayer || !npcs[c.id]) return { title: c.ownerName || c.name, about: `${kindOf(c).name}${c.isIdlePlayer ? ', asleep' : ''}` };
    const kind = Species.kindOf(c);
    return { title: hasFound(`creature:${kind}`) ? Species.nameOf(kind) : 'Something unknown', about: c.provoked ? 'Angry' : c.calm ? 'Peaceful' : '' };
  }
  // Nothing in particular: what kind of water it is, and what that does
  function tellWater({ x, y }) {
    const id = Biomes.idAt(x, y), rock = Terrain.structuresNear(x, y, 0)[0], signs = biomeSigns(id).map(({ means }, i) => (i ? means[0].toLowerCase() + means.slice(1) : means)).join(', ');
    const about = isHot(x, y) ? 'Lava. It burns' : signs;
    return { title: rock ? Terrain.KINDS[rock.kind].name : Biomes.BIOMES[id].name, about, isWater: !rock };
  }
  function whatIsAt(f, { x, y, isFinger }) {
    const at = seaAt(f, x, y), reach = isFinger ? 18 : 7;
    const [thing] = things.map(({ rank, far, tell }) => ({ rank, tell, far: far(x, y) })).filter(o => o.far <= reach).sort((a, b) => a.rank - b.rank || a.far - b.far);
    if (!thing && !isExplored(at.x, at.y)) return { title: 'Not explored yet' };
    const { title, about, isWater, tad } = thing ? thing.tell() : tellWater(at);
    return { title, about, tad, where: `${isWater ? '' : `${Biomes.BIOMES[Biomes.idAt(at.x, at.y)].name} · `}${steps(at.x)}, ${steps(-at.y)}` };
  }

  let pointer = null; // { map, x, y: there; atX, atY: on the screen; isFinger, until }
  let told = '';
  function tellPointer() {
    if (pointer?.isFinger && Date.now() > pointer.until) pointer = null;
    if (!pointer) {
      if (told) tip.classList.add('hidden');
      return void (told = '');
    }
    const { title, about, where, tad } = whatIsAt(pointer.map, pointer), does = pointer.map === large ? wouldDo(tad) : '', now = [title, about, where, does, pointer.atX, pointer.atY].join('|');
    if (now === told) return;
    told = now;
    const part = (tag, className, textContent) => Object.assign(document.createElement(tag), { className, textContent });
    tip.replaceChildren(part('strong', '', title), ...(about ? [part('p', '', about)] : []), ...(where ? [part('p', 'where', where)] : []));
    if (does && pointer.isFinger) { // Nobody points at things with a finger before they tap
      const { map: f, x, y } = pointer, button = Object.assign(part('button', 'map-send', does), { type: 'button' });
      button.onclick = () => { act(f, x, y); pointer = null; };
      tip.append(button);
    } else if (does) tip.append(part('p', 'tip-hint', `Click: ${does[0].toLowerCase()}${does.slice(1)}`));
    tip.classList.remove('hidden');
    const { width, height } = tip.getBoundingClientRect(), { atX, atY, isFinger } = pointer;
    const x = isFinger ? atX - width / 2 : atX + 14 + width > innerWidth - 8 ? atX - width - 12 : atX + 14;
    const y = isFinger ? (atY - height - 24 > 8 ? atY - height - 24 : atY + 24) : atY + 16 + height > innerHeight - 8 ? atY - height - 10 : atY + 16;
    Object.assign(tip.style, { left: `${clamp(x, 8, innerWidth - width - 8)}px`, top: `${max(8, y)}px` });
  }

  // ---------- Choosing a base ----------
  // Something wants to know one of these places: { spots: [{ x, y, title, about }], words, does: what a click does, pick, from }
  let asking = null;
  function ask(what) {
    if (!isOpen()) open();
    asking = what;
    // As close as all of them fit in
    const shown = [...what.spots, ...(what.from ? [what.from] : [])], xs = shown.map(s => s.x), ys = shown.map(s => s.y), [left, right, top, bottom] = [min(...xs), max(...xs), min(...ys), max(...ys)];
    Object.assign(area, { left: min(area.left, left), right: max(area.right, right), top: min(area.top, top), bottom: max(area.bottom, bottom) });
    const scale = min(large.wide / max(right - left + 900, 2400), large.high / max(bottom - top + 900, 2400)) * 0.72;
    large.least = min(large.least, scale);
    Object.assign(large, { x: (left + right) / 2, y: (top + bottom) / 2, scale });
    say(what.words);
  }
  const askedAt = (f, x, y, reach) => asking?.spots.map(s => ({ s, far: hypot(across(f, s.x) - x, down(f, s.y) - y) })).filter(o => o.far < reach).sort((a, b) => a.far - b.far)[0]?.s || null;
  function answer(f, x, y, isFinger) {
    const spot = askedAt(f, x, y, isFinger ? 40 : 30), { pick } = asking;
    if (!spot) return;
    asking = null;
    pick(spot);
  }
  function paintAsked(g, f) {
    if (!asking) return;
    const beat = (performance.now() % 1200) / 1200, over = pointer && askedAt(f, pointer.x, pointer.y, 30);
    for (const s of asking.spots) {
      const px = across(f, s.x), py = down(f, s.y);
      g.strokeStyle = `rgba(255, 226, 120, ${1 - beat})`; g.lineWidth = 2.5; g.beginPath(); g.arc(px, py, 13 + 15 * beat, 0, TAU); g.stroke();
      g.strokeStyle = 'rgb(255, 226, 120)'; g.lineWidth = s === over ? 3.4 : 2; g.beginPath(); g.arc(px, py, 13, 0, TAU); g.stroke();
      g.font = '700 12px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      for (const [words, dy, color] of [[s.title, 27, 'rgb(255, 236, 170)'], [s.about, 42, 'rgba(220, 236, 248, 0.9)']]) { g.strokeStyle = 'rgba(3, 12, 24, 0.9)'; g.lineWidth = 3.5; g.strokeText(words, px, py + dy); g.fillStyle = color; g.fillText(words, px, py + dy); }
    }
  }
  // The routes of the convoys, with arrows that run along them
  function paintRoutes(g, f, isLarge) {
    for (const { a, b, n } of Convoys.routes()) {
      const x1 = across(f, a.x), y1 = down(f, a.y), x2 = across(f, b.x), y2 = down(f, b.y), long = hypot(x2 - x1, y2 - y1);
      if (long < 14) continue;
      const mx = (x1 + x2) / 2 - (y2 - y1) * 0.12, my = (y1 + y2) / 2 + (x2 - x1) * 0.12, at = (s) => [(1 - s) ** 2 * x1 + 2 * s * (1 - s) * mx + s * s * x2, (1 - s) ** 2 * y1 + 2 * s * (1 - s) * my + s * s * y2];
      g.save();
      g.lineCap = g.lineJoin = 'round';
      g.strokeStyle = 'rgba(150, 190, 255, 0.45)'; g.lineWidth = isLarge ? 2.2 : 1.5; g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo(mx, my, x2, y2); g.stroke();
      const count = max(1, round(long / 42)), go = performance.now() / 2400 % 1;
      g.strokeStyle = 'rgb(190, 214, 255)'; g.lineWidth = isLarge ? 1.9 : 1.4;
      for (let i = 0; i < count; i++) { const s = (i + go) / count, [x, y] = at(s), [u, v] = at(min(1, s + 0.02)), w = atan2(v - y, u - x), r = isLarge ? 5 : 3.4; g.beginPath(); for (const side of [-1, 1]) { g.moveTo(x, y); g.lineTo(x - cos(w + side * 0.6) * r, y - sin(w + side * 0.6) * r); } g.stroke(); }
      g.restore();
      const [px, py] = at(0.5);
      mark(f, PLACE, px, py, 9, () => ({ title: 'Convoy', about: `${n} ${n === 1 ? 'carrier' : 'carriers'}` }));
    }
  }

  // ---------- Sending somebody there ----------
  // What a click there does, in words. tad: one of ours that lies there
  const isTaken = (tad) => !!tad && !selectedTadpoles.has(tad.id);
  function wouldDo(tad) {
    if (asking) return askedAt(large, pointer.x, pointer.y, 30) ? asking.does[0].toUpperCase() + asking.does.slice(1) : '';
    if (isTaken(tad)) return 'Select it';
    const who = tad ? '' : Journeys.whoGoes();
    return who && `Send ${who} here`;
  }
  function act(f, x, y, isFinger) {
    if (asking) return answer(f, x, y, isFinger);
    const { tad } = whatIsAt(f, { x, y });
    if (isTaken(tad)) {
      moveTarget = attackTarget = null; // The others go on with what they were told
      selectThose(matesOf(tad));
      updateSelectionCount();
      return say(`${Journeys.whoGoes()} selected`);
    }
    const who = Journeys.whoGoes();
    if (tad || !Journeys.sendTo(seaAt(f, x, y))) return;
    const trip = Journeys.tripOf(activeCreature() || myTadpoles[0]);
    say(`${who} ${who.endsWith('s') ? 'are' : 'is'} on ${who.endsWith('s') ? 'their' : 'its'} way${trip ? ` · ${Journeys.inTime(trip.left)}` : ''}`);
  }
  function say(words) {
    note.textContent = words;
    note.classList.remove('read');
  }

  // ---------- Pushing it about ----------
  let area = null, areaAt = 0;
  function keepWithin(f) {
    if (!area || Date.now() - areaAt > 1000) [area, areaAt] = [explored(), Date.now()];
    f.x = clamp(f.x, area.left, area.right);
    f.y = clamp(f.y, area.top, area.bottom);
    if (f === small) Object.assign(small, { isAway: true, usedAt: Date.now() });
    else note.classList.add('read');
  }
  function push(f, dx, dy) {
    f.x += dx / f.scale;
    f.y += dy / f.scale;
    keepWithin(f);
  }
  const homeScale = () => small.wide / SMALL_WIDE;
  // times: closer if more than 1. What is under the pointer stays there
  function zoom(f, times, px = f.left + f.wide / 2, py = f.top + f.high / 2) {
    const [least, most] = f === small ? [homeScale() * 0.4, homeScale() * 3] : [large.least, max(large.least, CLOSEST)], at = seaAt(f, px, py);
    f.scale = clamp(f.scale * times, least, most);
    f.x = at.x - (px - f.left - f.wide / 2) / f.scale;
    f.y = at.y - (py - f.top - f.high / 2) / f.scale;
    keepWithin(f);
  }

  function handle(surface, f) {
    const fingers = new Map(); // Pointers that press right now → where
    let from = null, isDragging = false, spread = 1;
    const local = ({ clientX, clientY }) => { const r = surface.getBoundingClientRect(); return [f.left + clientX - r.left, f.top + clientY - r.top]; };
    const point = (e, more) => { const [x, y] = local(e); pointer = { map: f, x, y, atX: e.clientX, atY: e.clientY, ...more }; };
    surface.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      surface.setPointerCapture(e.pointerId);
      if (!fingers.size) [from, isDragging] = [e, false];
      fingers.set(e.pointerId, e);
    });
    surface.addEventListener('pointermove', (e) => {
      const was = fingers.get(e.pointerId);
      if (!was) return void (e.pointerType !== 'touch' && point(e));
      if (!isDragging && hypot(e.clientX - from.clientX, e.clientY - from.clientY) < NO_CLICK) return;
      if (!isDragging) surface.classList.add('dragged');
      isDragging = true;
      pointer = null;
      const [other] = [...fingers].filter(([id]) => id !== e.pointerId).map(([, there]) => there);
      if (other) { // Two of them: the sea stays under both
        const apart = (a) => max(20, hypot(a.clientX - other.clientX, a.clientY - other.clientY));
        zoom(f, apart(e) / apart(was), ...local({ clientX: (e.clientX + other.clientX) / 2, clientY: (e.clientY + other.clientY) / 2 }));
      }
      push(f, (was.clientX - e.clientX) / fingers.size, (was.clientY - e.clientY) / fingers.size);
      fingers.set(e.pointerId, e);
    });
    for (const kind of ['pointerup', 'pointercancel']) surface.addEventListener(kind, (e) => {
      fingers.delete(e.pointerId);
      if (!fingers.size) surface.classList.remove('dragged');
      if (e.pointerType !== 'touch' && isDragging) point(e); // Something else lies under it now
    });
    surface.addEventListener('pointerleave', () => { if (pointer?.map === f && !pointer.isFinger) pointer = null; });
    surface.addEventListener('wheel', (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey) zoom(f, exp(-e.deltaY * unit * 0.01), ...local(e)); // Two fingers drawn apart on a touchpad say so
      else push(f, e.deltaX * unit, e.deltaY * unit);
      point(e);
    }, { passive: false });
    // Safari has words of its own for that. On a phone the pointers above do it
    surface.addEventListener('gesturestart', (e) => { e.preventDefault(); spread = 1; });
    surface.addEventListener('gesturechange', (e) => {
      e.preventDefault();
      if (!fingers.size) zoom(f, e.scale / spread, ...local(e));
      spread = e.scale;
    });
    // Only a click if nothing was dragged
    surface.addEventListener('click', (e) => {
      if (isDragging) return;
      if (f === small) open();
      else if (asking) act(f, ...local(e), e.pointerType === 'touch');
      else if (e.pointerType === 'touch') point(e, { isFinger: true, until: Date.now() + TOLD_FOR });
      else act(f, ...local(e));
    });
  }

  // ---------- The large one ----------
  function open() {
    if (!myTadpoles.length || isDead) return;
    pointer = null;
    small.isAway = false;
    back.classList.remove('hidden', 'closing');
    note.classList.remove('read');
    fit();
  }
  function close() {
    if (!isOpen()) return;
    pointer = asking = null;
    back.classList.add('hidden');
  }
  // All that is explored, as large as it goes
  function fit() {
    measure();
    const { left, right, top, bottom } = area = explored();
    areaAt = Date.now();
    large.least = min(large.wide / max(right - left, 2400), large.high / max(bottom - top, 2400)) * 0.92;
    Object.assign(large, { x: (left + right) / 2, y: (top + bottom) / 2, scale: large.least });
  }
  function measure() {
    const { clientWidth: wide, clientHeight: high } = sheet, dense = min(2, devicePixelRatio || 1);
    if (sheet.width !== round(wide * dense) || sheet.height !== round(high * dense)) Object.assign(sheet, { width: round(wide * dense), height: round(high * dense) });
    Object.assign(large, { wide, high });
    return dense;
  }

  // Every frame, over the sea
  function draw() {
    const isThere = myTadpoles.length > 0 && !isDead, isSmallThere = isThere && !isOpen() && !window.Ranks?.isOpen(); // That window lies over it
    if (!isThere) close();
    pad.classList.toggle('hidden', !isSmallThere);
    if (!isSmallThere && pointer?.map === small) pointer = null;
    const { x, y, side } = Phone.map;
    if (small.left !== x || small.top !== y || small.wide !== side || !pad.style.width) {
      Object.assign(small, { left: x, top: y, wide: side, high: side });
      Object.assign(pad.style, { left: `${x}px`, top: `${y}px`, width: `${side}px`, height: `${side}px` });
    }
    if (small.isAway) goBack();
    if (!small.isAway) Object.assign(small, { x: camera.x, y: camera.y, scale: homeScale() });
    if (isSmallThere) {
      paint(ctx, small, false);
      ctx.strokeStyle = pointer?.map === small || small.isAway ? 'rgba(150, 225, 240, 0.6)' : 'rgba(150, 215, 240, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, y, side, side, 16);
      ctx.stroke();
    } else if (isOpen()) {
      const dense = measure(), g = sheet.getContext('2d');
      g.setTransform(dense, 0, 0, dense, 0, 0);
      paint(g, large, true);
    }
    tellPointer();
  }
  // Once nobody looks at what it shows any more
  function goBack() {
    if (pointer?.map === small) small.usedAt = Date.now();
    if (Date.now() - small.usedAt < BACK_AFTER) return;
    const dx = camera.x - small.x, dy = camera.y - small.y, k = homeScale() / small.scale;
    if (hypot(dx, dy) * small.scale < 1.5 && abs(k - 1) < 0.02) return void (small.isAway = false);
    const ease = 1 - exp(-min(renderDeltaTime, 60) / 130);
    Object.assign(small, { x: small.x + dx * ease, y: small.y + dy * ease, scale: small.scale * k ** ease });
  }

  handle(pad, small);
  handle(sheet, large);
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  byId('mapClose').onclick = close;
  byId('mapIn').onclick = () => zoom(large, 1.6);
  byId('mapOut').onclick = () => zoom(large, 1 / 1.6);
  byId('mapHome').onclick = () => {
    Object.assign(large, { x: camera.x, y: camera.y });
    if (large.scale < homeScale()) zoom(large, homeScale() * 1.4 / large.scale);
  };
  // Buttons that were clicked would keep the keys: Space dodges, it doesn't press them again
  back.addEventListener('click', (e) => { if (e.detail && back.contains(document.activeElement)) document.activeElement.blur(); });
  document.addEventListener('keydown', (e) => { // Before anybody else
    if (!isOpen() || e.target.closest?.('input, textarea')) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (['r', 't', 'u', 'v', 'b'].includes(e.key.toLowerCase()) && !e.ctrlKey && !e.metaKey && !e.altKey) close(); // Another window takes its place
  }, true);
  if (matchMedia('(pointer: coarse)').matches) note.textContent = 'Tap a place to send the selected creature there. Drag to move the map.';

  return { draw, open, close, ask, say, seek, soughtNow, get isOpen() { return isOpen(); }, view: () => ({ ...(isOpen() ? large : small) }) };
})();

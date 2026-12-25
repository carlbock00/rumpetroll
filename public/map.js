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

  // Vents, reefs, soup and currents. Who can taste them from afar sees them before they are explored
  function paintPlaces(g, f, isLarge) {
    const range = min(hypot(f.wide, f.high) / f.scale / 2, 12000);
    for (const l of Landmarks.landmarksNear(f.x, f.y, range)) {
      if (!hasTech('chemotaxis') && !isExplored(l.x, l.y)) continue;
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
        const r = l.kind === 'reef' ? max(3, l.radius * f.scale) : isLarge ? 4 : 2.5;
        dot(g, px, py, r, `rgba(${color}, ${l.kind === 'reef' ? 0.45 : 0.9})`);
        mark(f, PLACE, px, py, r, tell);
      }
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

  // Whoever is in sight. Those that harm nobody are green, those that do red, players yellow
  const colorOf = (c) => (c.isIdlePlayer ? 'rgba(232, 184, 110, 0.85)' : !npcs[c.id] ? 'rgba(255, 240, 100, 0.95)' : c.calm ? 'rgba(130, 225, 200, 0.75)'
    : c.provoked || c.type === 'cell' ? 'rgba(255, 100, 100, 0.9)' : 'rgba(255, 255, 255, 0.8)');
  function paintCreatures(g, f, isLarge) {
    const size = isLarge ? 1.5 : 1;
    for (const p of [...Object.values(npcs), ...Object.values(strangers), ...myTadpoles]) { // How far a Protector's circle reaches
      if (!p.circle || !isExplored(p.x, p.y)) continue;
      g.strokeStyle = myTadpoles.includes(p) ? 'rgba(128, 236, 222, 0.6)' : 'rgba(176, 196, 255, 0.5)';
      g.lineWidth = size;
      g.beginPath();
      g.arc(across(f, p.x), down(f, p.y), across(f, p.x + p.circle) - across(f, p.x), 0, TAU);
      g.stroke();
    }
    for (const c of [...Object.values(npcs), ...Object.values(strangers)]) {
      const px = across(f, c.x), py = down(f, c.y);
      if (c.health <= 0 || !isOn(f, px, py) || Wildlife.isHidden(c) || !isExplored(c.x, c.y)) continue;
      const r = (c.type === 'tadpole' ? 2 : 3) * size;
      dot(g, px, py, r, colorOf(c), c.type === 'cell' ? 8 : 0);
      mark(f, CREATURE, px, py, r, () => tellCreature(c));
    }
    for (const tad of myTadpoles) {
      const px = across(f, tad.x), py = down(f, tad.y), r = (tad.type === 'tadpole' ? 3 : 4) * size;
      if (!isOn(f, px, py)) continue;
      if (Alerts.isCalling(tad)) { // Attacked right now
        const beat = (performance.now() % 1000) / 1000;
        g.strokeStyle = `rgba(255, 98, 92, ${1 - beat})`;
        g.lineWidth = 2 * size;
        g.beginPath();
        g.arc(px, py, r + 10 * size * beat, 0, TAU);
        g.stroke();
      }
      if (isLarge) dot(g, px, py, r + 4, 'rgba(143, 240, 207, 0.22)');
      dot(g, px, py, r, tad.type === 'tadpole' ? 'rgb(120, 214, 255)' : 'rgb(143, 240, 207)', tad.type === 'cell' ? 8 : 0);
      mark(f, CREATURE, px, py, r, () => ({ title: `Your ${bodyOf(tad) ? `creature of ${bodyOf(tad).mates.length} cells` : kindOf(tad).name}`, about: 'You are here' }));
    }
    // Pushed away: the way back to us
    const px = across(f, camera.x), py = down(f, camera.y);
    if (isOn(f, px, py, -6)) return;
    const aim = atan2(py - f.top - f.high / 2, px - f.left - f.wide / 2), x = clamp(px, f.left + 12, f.left + f.wide - 12), y = clamp(py, f.top + 12, f.top + f.high - 12);
    g.save();
    g.translate(x, y);
    g.rotate(aim);
    g.fillStyle = 'rgb(143, 240, 207)';
    g.beginPath();
    for (const [i, j] of [[7, 0], [-5, -5.5], [-2, 0], [-5, 5.5]]) g.lineTo(i * size, j * size);
    g.fill();
    g.restore();
    mark(f, CREATURE, x, y, 6, () => ({ title: 'You', about: 'Your creatures are in this direction' }));
  }

  function paint(g, f, isLarge) {
    things.length = 0;
    paintNews();
    g.save();
    g.beginPath();
    g.roundRect(f.left, f.top, f.wide, f.high, isLarge ? 0 : 16);
    g.fillStyle = isLarge ? 'rgb(5, 12, 22)' : 'rgba(5, 14, 26, 0.82)'; // Not explored yet
    g.fill();
    g.clip();
    paintSea(g, f);
    paintPlaces(g, f, isLarge);
    paintStrands(g, f, isLarge);
    if (isExplored(0, 0)) {
      const px = across(f, 0), py = down(f, 0);
      dot(g, px, py, isLarge ? 5 : 3, 'rgba(150, 180, 220, 0.5)');
      mark(f, PLACE, px, py, 3, () => ({ title: 'The middle of the sea', about: 'New colonies begin around here' }));
    }
    paintCreatures(g, f, isLarge);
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
    const { title, about, isWater } = thing ? thing.tell() : tellWater(at);
    return { title, about, where: `${isWater ? '' : `${Biomes.BIOMES[Biomes.idAt(at.x, at.y)].name} · `}${steps(at.x)}, ${steps(-at.y)}` };
  }

  let pointer = null; // { map, x, y: there; atX, atY: on the screen; isFinger, until }
  let told = '';
  function tellPointer() {
    if (pointer?.isFinger && Date.now() > pointer.until) pointer = null;
    if (!pointer) {
      if (told) tip.classList.add('hidden');
      return void (told = '');
    }
    const { title, about, where } = whatIsAt(pointer.map, pointer), now = [title, about, where, pointer.atX, pointer.atY].join('|');
    if (now === told) return;
    told = now;
    const part = (tag, className, textContent) => Object.assign(document.createElement(tag), { className, textContent });
    tip.replaceChildren(part('strong', '', title), ...(about ? [part('p', '', about)] : []), ...(where ? [part('p', 'where', where)] : []));
    tip.classList.remove('hidden');
    const { width, height } = tip.getBoundingClientRect(), { atX, atY, isFinger } = pointer;
    const x = isFinger ? atX - width / 2 : atX + 14 + width > innerWidth - 8 ? atX - width - 12 : atX + 14;
    const y = isFinger ? (atY - height - 24 > 8 ? atY - height - 24 : atY + 24) : atY + 16 + height > innerHeight - 8 ? atY - height - 10 : atY + 16;
    Object.assign(tip.style, { left: `${clamp(x, 8, innerWidth - width - 8)}px`, top: `${max(8, y)}px` });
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
      else if (e.pointerType === 'touch') point(e, { isFinger: true, until: Date.now() + TOLD_FOR });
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
    pointer = null;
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
  if (matchMedia('(pointer: coarse)').matches) note.textContent = 'Drag to move around. Tap anything to see what it is.';

  return { draw, open, close, get isOpen() { return isOpen(); }, view: () => ({ ...(isOpen() ? large : small) }) };
})();

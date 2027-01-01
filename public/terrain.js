// Terrain: rock, ice and coral that nothing can swim through. Every region of
// the ocean has one great structure in its middle and smaller ones scattered
// around it, in the style of its biome. Like the landmarks they follow a fixed
// pattern that the server and every browser compute alike.
//
// A structure is a set of parts that each say how far a point is from their
// surface (negative inside). The world is cut into chunks, and the distances are
// worked out once per chunk on a fine grid. Bumping into things, seeing past
// them, finding a way round and the picture all read that grid, so what you see
// is what you bump into. Loaded after landmarks.js, and by the server.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const Biomes = node ? require('./biomes') : root.Biomes;
  const Landmarks = node ? require('./landmarks') : root.Landmarks;
  const { createMemory, squareKey } = node ? require('./memory') : root.Memory;
  const { hash } = Biomes;
  const TAU = Math.PI * 2;

  const CHUNK = 640;           // World pixels per chunk
  const STEP = 10;             // One sample every so many pixels
  const N = CHUNK / STEP + 1;  // Samples per side; neighbours share their borders
  const FAR = 90;              // Distances are only kept up to this
  const SMALL_CELL = 1900;     // At most one small structure per cell this size
  const START_CLEAR = 700;     // Open water around the middle of the world

  // style: how it is drawn (see sea.js). size: of the great one, small: of the others (from, to).
  // chance: that a cell holds a small one. rough: how uneven its surface is. most: none of its
  // parts is further from its middle than this many times its size.
  const KINDS = {
    crater: { style: 0, biome: 'open', size: 560, small: [230, 330], chance: 0.5, rough: 9, most: 2.4, name: 'Impact Crater' },
    atoll: { style: 1, biome: 'shallows', size: 760, small: [240, 360], chance: 0.6, rough: 8, most: 1.5, name: 'Atoll' },
    causeway: { style: 2, biome: 'rift', size: 820, small: [280, 420], chance: 0.65, rough: 0, most: 1.5, name: 'Basalt Causeway' },
    glacier: { style: 3, biome: 'ice', size: 800, small: [270, 400], chance: 0.65, rough: 6, most: 1.4, name: 'Glacier Caves' },
    spiral: { style: 4, biome: 'abyss', size: 780, small: [270, 370], chance: 0.6, rough: 5, most: 1.6, name: 'Obsidian Spiral' },
    labyrinth: { style: 5, biome: 'lostcity', size: 900, small: [380, 480], chance: 0.95, rough: 6, most: 2, name: 'Chalk Labyrinth' },
    pillows: { style: 6, biome: 'gardens', size: 860, small: [380, 520], chance: 0.95, rough: 5, most: 1.5, name: 'Stromatolite Garden' },
    canyons: { style: 7, biome: 'iron', size: 880, small: [400, 540], chance: 0.9, rough: 4, most: 2.4, name: 'Iron Canyons' },
    anemone: { style: 8, biome: 'anemones', size: 800, small: [250, 400], chance: 0.6, rough: 3, most: 1.5, name: 'Great Anemone' }
  };
  const BY_BIOME = Object.fromEntries(Object.entries(KINDS).map(([kind, k]) => [k.biome, kind]));

  // ---------- Shapes ----------
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  function toSegment(x, y, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.hypot(x - ax - dx * t, y - ay - dy * t);
  }
  // The smaller of two distances, with the corner between them filled in
  function melt(a, b, k) {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k / 4;
  }
  // Smooth random values from 0 to 1
  function noise(x, y, salt) {
    const cx = Math.floor(x), cy = Math.floor(y), fx = x - cx, fy = y - cy;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const top = hash(cx, cy, salt) * (1 - u) + hash(cx + 1, cy, salt) * u;
    const low = hash(cx, cy + 1, salt) * (1 - u) + hash(cx + 1, cy + 1, salt) * u;
    return top * (1 - v) + low * v;
  }

  // Parts, in the structure's own coordinates. Nothing of a part lies further than `reach` from (x, y)
  const disc = (x, y, r) => ({ x, y, reach: r, d: (px, py) => Math.hypot(px - x, py - y) - r });
  const bar = (ax, ay, bx, by, r) => ({
    x: (ax + bx) / 2, y: (ay + by) / 2, reach: Math.hypot(ax - bx, ay - by) / 2 + r, d: (px, py) => toSegment(px, py, ax, ay, bx, by) - r
  });
  // Openings in a ring, each { angle, half }: free water that far to both sides of a ray from the middle
  const gated = (gates) => {
    const rays = gates.map(g => ({ c: Math.cos(g.angle), s: Math.sin(g.angle), half: g.half }));
    return (d, x, y) => {
      for (const g of rays) if (x * g.c + y * g.s > 0) d = Math.max(d, g.half - Math.abs(y * g.c - x * g.s));
      return d;
    };
  };
  const WIDE = 105, DOOR = 62, PORE = 17; // Half widths: for whole bodies, for cells, for small creatures only

  // ---------- The great structures ----------
  // Each maker gets random numbers r(n) and a size, and returns
  //   solids, holes  - parts of rock, and parts cut out of it
  //   heart          - the place worth reaching
  //   lava           - how close a point is to lava (negative = in it)
  const MAKERS = {
    // The rim of an old impact, with rocks flung out around it
    crater(r, size) {
      const a = r(1) * TAU, big = size > 400;
      const open = gated([{ angle: a, half: big ? WIDE : 75 }, { angle: a + 1.9 + r(2) * 2.2, half: big ? 80 : PORE }, ...(big ? [{ angle: a + 4.6 + r(3), half: PORE }] : [])]);
      const rim = size * 0.8, thick = big ? 40 : 27;
      const solids = [{
        x: 0, y: 0, reach: size * 1.1, d(x, y) {
          const at = Math.atan2(y, x), len = Math.hypot(x, y);
          const d = Math.abs(len - rim * (1 + 0.05 * Math.sin(at * 3 + r(4) * 9) + 0.03 * Math.sin(at * 7 + r(5) * 9))) - thick * (1 + 0.35 * Math.sin(at * 2 + r(6) * 9));
          return open(d, x, y);
        }
      }];
      if (big) solids.push(disc(Math.cos(a + 2.6) * 120, Math.sin(a + 2.6) * 120, 62), disc(Math.cos(a + 3.3) * 150, Math.sin(a + 3.3) * 150, 40));
      for (let i = 0; i < (big ? 13 : 6); i++) {
        const at = r(20 + i) * TAU, far = size * (1.12 + r(40 + i) * 0.6);
        solids.push(disc(Math.cos(at) * far, Math.sin(at) * far, 13 + r(60 + i) ** 2 * (big ? 40 : 24)));
      }
      return { solids, heart: big ? { x: 0, y: 0 } : { x: -Math.cos(a) * rim * 0.4, y: -Math.sin(a) * rim * 0.4 } };
    },

    // A ring of coral-like rock round a lagoon, with heads of rock inside
    atoll(r, size) {
      const a = r(1) * TAU, big = size > 400, rim = size * 0.84;
      const open = gated([
        { angle: a, half: big ? WIDE : 70 }, { angle: a + 2 + r(2) * 0.7, half: big ? DOOR : PORE },
        ...(big ? [{ angle: a + 3.9 + r(3) * 0.8, half: 80 }, { angle: a + 5.3, half: PORE }] : [])
      ]);
      const solids = [{
        x: 0, y: 0, reach: size * 1.15, d(x, y) {
          const at = Math.atan2(y, x);
          const wave = 1 + 0.06 * Math.sin(at * 2 + r(4) * 9) + 0.045 * Math.sin(at * 5 + r(5) * 9);
          return open(Math.abs(Math.hypot(x, y) - rim * wave) - (big ? 46 : 30) * (1 + 0.4 * Math.sin(at * 4 + r(6) * 9)), x, y);
        }
      }];
      if (big) {
        // A small cay in the middle that only small creatures get into
        const pore = gated([{ angle: a + 2.4, half: PORE }, { angle: a + 5.2, half: PORE }]);
        solids.push({ x: 0, y: 0, reach: 170, d: (x, y) => pore(Math.abs(Math.hypot(x, y) - 118) - 23, x, y) });
        for (let i = 0; i < 9; i++) {
          const at = i / 9 * TAU + r(20 + i) * 0.5, far = 250 + r(40 + i) * (rim - 400);
          solids.push(disc(Math.cos(at) * far, Math.sin(at) * far, 24 + r(60 + i) * 36));
        }
      }
      return { solids, heart: { x: 0, y: 0 } };
    },

    // Six-sided basalt columns along both banks of a river of lava
    causeway(r, size) {
      const S = 56, big = size > 500, bank = big ? 150 : 95;
      const wave = (u) => Math.sin(u / 260 + r(2) * 6) * 100 * (big ? 1 : 0.5) + Math.sin(u / 120 + r(3) * 6) * 28;
      const gates = [];
      for (let i = 0; i < (big ? 6 : 3); i++) gates.push({ side: i % 2 ? 1 : -1, u: (Math.floor(i / 2) - (big ? 1 : 0) + (r(10 + i) - 0.5) * 0.5) * size * 0.55, half: i % 3 === 2 ? 30 : 70 });
      // Which columns stand
      const M = Math.ceil(size / S * 1.6) + 4, side = 2 * M + 1, kept = new Uint8Array(side * side), shift = r(4) * 6;
      for (let j = -M; j <= M; j++) for (let i = -M; i <= M; i++) {
        const u = (i + j / 2) * S, v = j * S * 0.8660254, off = v - wave(u), bankSide = off > 0 ? 1 : -1, deep = Math.abs(off) - bank;
        const wide = (big ? 118 : 74) + 44 * Math.sin(u / 165 + bankSide * 2 + shift);
        kept[(j + M) * side + i + M] = Math.hypot(u, v) < size && ((deep > 0 && deep < wide && !gates.some(g => g.side === bankSide && Math.abs(g.u - u) < g.half)) ||
          (deep > wide + 60 && deep < wide + 260 && hash(i, j, 77) < 0.06)) ? 1 : 0;
      }
      const stands = (i, j) => i >= -M && i <= M && j >= -M && j <= M && kept[(j + M) * side + i + M] === 1;
      return {
        solids: [{
          x: 0, y: 0, reach: size + 40, d(x, y) {
            const j0 = Math.round(y / (S * 0.8660254)), i0 = Math.round(x / S - j0 / 2);
            let best = 130; // None within two rings: at least this far
            for (let j = j0 - 2; j <= j0 + 2; j++) for (let i = i0 - 3; i <= i0 + 3; i++) {
              if (!stands(i, j)) continue;
              const px = Math.abs(x - (i + j / 2) * S), py = Math.abs(y - j * S * 0.8660254);
              if (px * px + py * py > 16900) continue;
              const d = Math.max(px, px * 0.5 + py * 0.8660254) - S / 2; // To the closest of its six sides
              if (d < best) best = d;
            }
            return best;
          }
        }],
        lava: (x, y) => Math.abs(y - wave(x)) - (big ? 44 : 30) * Math.min(1, (size * 0.9 - Math.abs(x)) / 160) - 8 * Math.sin(x / 60), // Runs dry at both ends
        heart: big ? { x: size * 0.3, y: wave(size * 0.3) + bank * 0.66 } : null
      };
    },

    // Halls and tunnels in a block of ice
    glacier(r, size) {
      const big = size > 500, halls = [{ x: 0, y: 0, r: big ? 130 : 95 }], holes = [];
      for (let i = 0; i < (big ? 9 : 2); i++) {
        for (let tries = 0; tries < 8; tries++) {
          const at = r(20 + i * 8 + tries) * TAU, far = size * (0.25 + r(120 + i * 8 + tries) * 0.5), hall = { x: Math.cos(at) * far, y: Math.sin(at) * far, r: 72 + r(220 + i) * 42 };
          if (halls.some(h => Math.hypot(h.x - hall.x, h.y - hall.y) < h.r + hall.r + 34)) continue;
          // A tunnel to the closest hall that is there already
          const near = [...halls].sort((p, q) => Math.hypot(p.x - hall.x, p.y - hall.y) - Math.hypot(q.x - hall.x, q.y - hall.y));
          holes.push(bar(hall.x, hall.y, near[0].x, near[0].y, 48));
          if (near[1] && r(240 + i) < 0.4) holes.push(bar(hall.x, hall.y, near[1].x, near[1].y, r(250 + i) < 0.55 ? PORE : 44));
          halls.push(hall);
          break;
        }
      }
      // Ways out, from the halls furthest from the middle
      const outer = [...halls].sort((p, q) => Math.hypot(q.x, q.y) - Math.hypot(p.x, p.y)).slice(0, big ? 4 : 2);
      outer.forEach((h, i) => {
        const at = Math.hypot(h.x, h.y) > 20 ? Math.atan2(h.y, h.x) : r(260) * TAU + i * 2.4;
        holes.push(bar(h.x, h.y, h.x + Math.cos(at) * size, h.y + Math.sin(at) * size, i === 0 ? 74 : 54));
      });
      holes.push(...halls.map(h => disc(h.x, h.y, h.r)));
      return {
        solids: [{
          x: 0, y: 0, reach: size, d(x, y) {
            const at = Math.atan2(y, x);
            // Straight edges, like broken ice
            const facet = Math.cos(((at * 9 / TAU + r(7)) % 1 + 1) % 1 * TAU / 9 - TAU / 18);
            return Math.hypot(x, y) * facet - size * (0.86 + 0.09 * Math.sin(at * 3 + r(5) * 9));
          }
        }],
        holes, heart: { x: 0, y: 0 }
      };
    },

    // One long wall of black glass, winding in on itself
    spiral(r, size) {
      const big = size > 500, turns = big ? 3.1 : 1.7, gap = size / (turns + 0.45), start = gap * 0.42;
      const wide = (t) => (big ? 24 : 20) + 7 * Math.sin(t * 2.3 + r(2) * 9);
      const pores = Array.from({ length: big ? 5 : 1 }, (_, i) => (0.9 + i * 0.55 + r(10 + i) * 0.3) * TAU);
      const solids = [{
        x: 0, y: 0, reach: size, d(x, y) {
          const len = Math.hypot(x, y), at = (Math.atan2(y, x) + TAU) % TAU;
          let best = 400;
          for (let k = 0; k <= turns; k++) {
            const t = at + k * TAU;
            if (t > turns * TAU) break;
            let d = Math.abs(len - start - gap * t / TAU) - wide(t);
            for (const p of pores) d = Math.max(d, PORE - Math.abs(t - p) * len);
            if (d < best) best = d;
          }
          return best;
        }
      }];
      const end = (t) => ({ x: Math.cos(t) * (start + gap * t / TAU), y: Math.sin(t) * (start + gap * t / TAU) });
      const tip = end(turns * TAU), root = end(0);
      solids.push(disc(tip.x, tip.y, wide(turns * TAU) + 9), disc(root.x, root.y, wide(0) + 3));
      // Thorns of glass along the outside
      for (let i = 0; i < (big ? 16 : 6); i++) {
        const t = (turns - 0.98 + i / (big ? 16 : 6) * 0.95) * TAU, p = end(t), q = 1 + (42 + r(40 + i) * 34) / Math.hypot(p.x, p.y);
        solids.push(bar(p.x, p.y, p.x * q, p.y * q, 9));
      }
      return { solids, heart: { x: 0, y: 0 } };
    },

    // Chambers between crooked walls of chalk, with a tower on every corner
    labyrinth(r, size) {
      const cell = 184, n = Math.max(4, Math.round(size * 2 / cell)), half = n * cell / 2;
      const is = (i, j) => i >= 0 && j >= 0 && i < n && j < n && Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2) < n / 2 + 0.15;
      const corner = (i, j) => {
        const k = j * (n + 1) + i;
        return { x: i * cell - half + (r(1000 + k) - 0.5) * 56, y: j * cell - half + (r(1300 + k) - 0.5) * 56, r: 21 + r(1600 + k) ** 2 * 24 };
      };
      // Every wall by its key: 'i,j,1' right of a chamber, 'i,j,0' below it
      const walls = new Map();
      for (let i = -1; i < n; i++) for (let j = -1; j < n; j++) for (const side of [0, 1]) {
        const a = is(i, j), b = side ? is(i + 1, j) : is(i, j + 1);
        if (a || b) walls.set(`${i},${j},${side}`, { i, j, side, outer: a !== b });
      }
      const between = (i, j, di, dj) => (di ? `${Math.min(i, i + di)},${j},1` : `${i},${Math.min(j, j + dj)},0`);
      // Dig from the middle until every chamber can be reached
      const mid = Math.floor(n / 2), seen = new Set([mid + ',' + mid]), stack = [[mid, mid]];
      let k = 2000;
      while (stack.length) {
        const [i, j] = stack[stack.length - 1];
        const next = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([di, dj]) => is(i + di, j + dj) && !seen.has(`${i + di},${j + dj}`));
        if (!next.length) { stack.pop(); continue; }
        const [di, dj] = next[Math.floor(r(k++) * next.length)];
        walls.delete(between(i, j, di, dj));
        seen.add(`${i + di},${j + dj}`);
        stack.push([i + di, j + dj]);
      }
      // Ways round and pores, so that dead ends are rarely the end
      for (const [key, w] of [...walls]) {
        const roll = r(k++);
        if (w.outer) w.pore = roll < 0.12;
        else if (roll < 0.17) walls.delete(key);
        else w.pore = roll < 0.42;
      }
      // Three ways in, wide apart
      const outer = [...walls].filter(([, w]) => w.outer).map(([key, w]) => ({ key, at: Math.atan2(w.j + (w.side ? 0.5 : 1) - n / 2, w.i + (w.side ? 1 : 0.5) - n / 2) }));
      for (let g = 0; g < 3; g++) {
        const want = r(3000) * TAU + g * TAU / 3 + r(3001 + g) * 0.6;
        const best = outer.reduce((a, b) => (Math.cos(b.at - want) > Math.cos(a.at - want) ? b : a));
        walls.delete(best.key);
      }
      // One big hall in the middle
      for (const key of [`${mid - 1},${mid - 1},1`, `${mid - 1},${mid - 1},0`, `${mid - 1},${mid},1`, `${mid},${mid - 1},0`]) walls.delete(key);
      const solids = [], towers = new Set();
      for (const w of walls.values()) {
        const from = w.side ? [w.i + 1, w.j] : [w.i, w.j + 1], to = [w.i + 1, w.j + 1];
        const a = corner(...from), b = corner(...to), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const wall = bar(a.x, a.y, b.x, b.y, 15);
        if (w.pore) {
          const len = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, whole = wall.d;
          wall.d = (x, y) => Math.max(whole(x, y), PORE - Math.abs((x - mx) * ux + (y - my) * uy));
        }
        solids.push(wall);
        for (const c of [from, to]) towers.add(c.join());
      }
      for (const t of towers) {
        const c = corner(...t.split(',').map(Number));
        solids.push(disc(c.x, c.y, c.r));
      }
      const c = (mid - n / 2) * cell;
      return { solids, heart: { x: c, y: c } };
    },

    // Stromatolites in a sunflower pattern, some grown together into winding walls
    pillows(r, size) {
      const c = 129, count = Math.floor((size / c) ** 2), solids = [], domes = [], avenues = size > 600 ? 3 : 1;
      // Winding avenues lead whole bodies to the middle. How far a point is from the closest one
      const offAvenue = (x, y) => {
        const far = Math.hypot(x, y), at = Math.atan2(y, x) - 0.9 * far / size - 0.35 * Math.sin(far / 170) - r(3) * TAU;
        const turn = TAU / avenues, apart = at - Math.round(at / turn) * turn;
        return Math.abs(apart) < Math.PI / 2 ? far * Math.sin(Math.abs(apart)) : far;
      };
      for (let i = 0; i < count; i++) {
        const at = i * 2.39996 + r(1) * TAU, far = c * Math.sqrt(i + 0.6), x = Math.cos(at) * far, y = Math.sin(at) * far;
        const room = Math.min(offAvenue(x, y), far) - 88; // What stands too close to an avenue is smaller, or missing
        const wide = Math.min(42 + r(20 + i) * 34, room);
        domes.push({ x, y, r: i < 2 || wide < 26 ? 0 : wide });
      }
      domes.forEach((p, i) => {
        if (!p.r) return;
        solids.push({ ...disc(p.x, p.y, p.r), soft: true });
        // Two of every eight arms are closed walls, with a gap here and there
        const q = domes[i + 8];
        if (!(i % 8 === 1 || i % 8 === 5) || !q?.r || r(200 + i) >= 0.78) return;
        for (let k = 1; k < 6; k++) if (offAvenue(p.x + (q.x - p.x) * k / 6, p.y + (q.y - p.y) * k / 6) < 88 + 24) return;
        solids.push({ ...bar(p.x, p.y, q.x, q.y, 24), soft: true });
      });
      return { solids, heart: { x: 0, y: 0 } };
    },

    // Bands of iron and stone, folded into long ridges
    canyons(r, size) {
      const lane = 244, folds = (u) => Math.sin(u / 330 + r(1) * 9) * 92 + Math.sin(u / 150 + r(2) * 9) * 26;
      const K = Math.floor(size / lane), solids = [];
      for (let k = -K; k <= K; k++) {
        const y0 = (k + 0.5) * lane, long = Math.sqrt(Math.max(0, size * size - y0 * y0)) * 1.12;
        if (long < 170) continue;
        const holes = [{ u: (r(20 + k + K) - 0.5) * long * 0.7 - long * 0.42, half: DOOR }, { u: (r(40 + k + K) - 0.5) * long * 0.7 + long * 0.42, half: 92 }, { u: (r(60 + k + K) - 0.5) * long * 0.5, half: PORE }];
        solids.push({
          x: 0, y: y0, reach: long + 160, d(x, y) {
            let d = Math.abs(y - y0 - folds(x)) * 0.93 - 25 - 8 * Math.sin(x / 85 + k * 2);
            for (const h of holes) d = Math.max(d, h.half - Math.abs(x - h.u));
            return Math.max(d, Math.abs(x) - long);
          }
        });
        // A bar across the lane turns it into a dead end for all but the small
        if (k < K && r(80 + k + K) < 0.75) {
          const u = (r(100 + k + K) - 0.5) * long * 1.1, wall = bar(u, y0 + folds(u), u + (r(120 + k + K) - 0.5) * 120, y0 + lane + folds(u), 20), mid = y0 + lane / 2 + folds(u);
          const whole = wall.d;
          if (r(140 + k + K) < 0.6) wall.d = (x, y) => Math.max(whole(x, y), PORE - Math.abs(y - mid));
          solids.push(wall);
        }
      }
      return { solids, heart: { x: 0, y: folds(0) } };
    },

    // The trunks of a giant anemone, in rings of six, twelve, eighteen... round its mouth. Some have grown together
    anemone(r, size) {
      const big = size > 500, apart = big ? 168 : 138, rings = Math.floor((size - 60) / apart), ways = big ? 3 : 1, solids = [];
      // Winding ways lead whole bodies to the middle. How far a point is from the closest one
      const offWay = (x, y) => {
        const far = Math.hypot(x, y), at = Math.atan2(y, x) + 0.9 * far / size + 0.3 * Math.sin(far / 150) - r(3) * TAU;
        const turn = TAU / ways, apart = at - Math.round(at / turn) * turn;
        return Math.abs(apart) < Math.PI / 2 ? far * Math.sin(Math.abs(apart)) : far;
      };
      for (let k = 1; k <= rings; k++) {
        const count = 6 * k, ring = Array.from({ length: count }, (_, i) => {
          const n = 100 * k + i, at = r(1) * TAU + (i + k % 2 / 2 + (r(n) - 0.5) * 0.4) / count * TAU, far = apart * k * (0.94 + r(n + 1000) * 0.12);
          const x = Math.cos(at) * far, y = Math.sin(at) * far, wide = Math.min(24 + r(n + 2000) * 20, offWay(x, y) - 88);
          return { x, y, r: wide < 22 ? 0 : wide };
        });
        ring.forEach((p, i) => {
          if (!p.r) return;
          solids.push({ ...disc(p.x, p.y, p.r), soft: true });
          const q = ring[(i + 1) % count];
          if (k === 1 || !q.r || r(3000 + 100 * k + i) > 0.4) return;
          for (let s = 1; s < 6; s++) if (offWay(p.x + (q.x - p.x) * s / 6, p.y + (q.y - p.y) * s / 6) < 88 + 18) return;
          solids.push({ ...bar(p.x, p.y, q.x, q.y, 18), soft: true });
        });
      }
      return { solids, heart: { x: 0, y: 0 } };
    }
  };

  // ---------- Hollow rocks ----------
  // Beside or between the parts of a structure lie hollow ones, with a gap that only a tadpole fits through. Cave pearls
  // grow in there (cavesOf()). They stand clear of everything else, so nobody is shut in between
  const HOLLOW = { outer: 90, wall: 18, gap: 17 }; // wall: half as thick as it is. gap: half as wide
  function hollows(made, r, size, count) {
    const out = [], room = (x, y) => {
      let mine = Infinity;
      for (const p of made.solids) mine = Math.min(mine, p.d(x, y));
      if ((made.holes || []).some(p => p.d(x, y) < HOLLOW.outer + 30)) return 0;
      if (made.lava && made.lava(x, y) < HOLLOW.outer + 40) return 0;
      return Math.min(mine, made.heart ? Math.hypot(x - made.heart.x, y - made.heart.y) : Infinity, ...out.map(h => Math.hypot(h.x - x, h.y - y) - HOLLOW.outer));
    };
    for (let n = 0; n < count; n++) for (let tries = 0; tries < 40; tries++) {
      const at = r(7000 + n * 90 + tries) * TAU, far = size * (0.35 + 1.05 * r(7040 + n * 90 + tries)), x = Math.cos(at) * far, y = Math.sin(at) * far;
      if (room(x, y) < HOLLOW.outer + 66) continue;
      const gate = at + Math.PI + (r(7080 + n) - 0.5) * 2.4, open = gated([{ angle: gate, half: HOLLOW.gap }]), bump = r(7083 + n) * 9;
      out.push({ x, y, reach: HOLLOW.outer + 8, d: (px, py) => { const dx = px - x, dy = py - y, a = Math.atan2(dy, dx); return open(Math.abs(Math.hypot(dx, dy) - (HOLLOW.outer - HOLLOW.wall) * (1 + 0.035 * Math.sin(a * 3 + bump))) - HOLLOW.wall, dx, dy); } });
      break;
    }
    return out;
  }

  // ---------- Where they stand ----------
  // { id, kind, x, y, size, reach, solids, holes, lava(x, y), heart }
  function build(id, kind, x, y, size, cx, cy, salt, great) {
    const dice = (n) => hash(cx * 31 + n, cy * 17 - n, salt), made = MAKERS[kind](dice, size), hollow = hollows(made, dice, size, great ? 2 : dice(7999) < 0.6 ? 1 : 0);
    const angle = hash(cx, cy, salt + 5) * TAU, cos = Math.cos(angle), sin = Math.sin(angle);
    const place = (p) => ({ x: x + p.x * cos - p.y * sin, y: y + p.x * sin + p.y * cos });
    const turned = (fn) => (px, py) => fn((px - x) * cos + (py - y) * sin, -(px - x) * sin + (py - y) * cos);
    const settle = (part) => ({ ...part, ...place(part), d: turned(part.d) });
    const solids = made.solids.map(settle), holes = (made.holes || []).map(settle);
    return {
      id, kind, x, y, size, great, turn: angle, solids, holes, hollows: hollow.map(settle).filter(h => !Landmarks.landmarksNear(h.x, h.y, 0).some(l => landmarkRoom(l, h.x, h.y) > -HOLLOW.outer - 12)), lava: made.lava && turned(made.lava), heart: great && made.heart ? place(made.heart) : null,
      style: KINDS[kind].style, reach: Math.max(...solids.map(p => Math.hypot(p.x - x, p.y - y) + p.reach), ...hollow.map(p => Math.hypot(p.x, p.y) + p.reach)), seed: Math.floor(hash(cx, cy, salt + 6) * 1000)
    };
  }

  // Where one stands is known at once. Building it takes a moment, so that is only done for
  // somebody who is near: { x, y, kind, size, most }, or null
  const greatSites = createMemory(3000), smallSites = createMemory(6000);
  function greatSite(cx, cy) {
    const known = greatSites.get(squareKey(cx, cy));
    if (known !== undefined) return known;
    let site = null;
    if (cx || cy) { // Not where colonies start
      const { x, y, biome } = Biomes.middleOf(cx, cy), kind = BY_BIOME[biome], { size, most } = KINDS[kind];
      site = { x, y, kind, size, most: size * most };
    }
    return greatSites.set(squareKey(cx, cy), site);
  }
  const isNear = (site, x, y, range) => !!site && Math.hypot(site.x - x, site.y - y) < range + site.most;

  const greats = createMemory(node ? 600 : 100), smalls = createMemory(node ? 2000 : 300);
  function greatAt(cx, cy) {
    const known = greats.get(squareKey(cx, cy));
    if (known !== undefined) return known;
    const site = greatSite(cx, cy);
    return greats.set(squareKey(cx, cy), site && build(`g${cx},${cy}`, site.kind, site.x, site.y, site.size, cx, cy, 411, true));
  }
  function greatsNear(x, y, range) {
    const S = Biomes.SITE, reach = range + S * 0.6, out = [];
    for (let cx = Math.floor((x - reach) / S); cx <= Math.ceil((x + reach) / S); cx++) {
      for (let cy = Math.floor((y - reach) / S); cy <= Math.ceil((y + reach) / S); cy++) {
        const g = isNear(greatSite(cx, cy), x, y, range) && greatAt(cx, cy);
        if (g && Math.hypot(g.x - x, g.y - y) < range + g.reach) out.push(g);
      }
    }
    return out;
  }

  // Every new colony has this one within reach of where it starts
  const FIRST_CRATER = { cell: '0,0', x: 1010, y: 760, size: 330 };
  const isFirstCrater = (cx, cy) => cx + ',' + cy === FIRST_CRATER.cell;
  function smallSite(cx, cy) {
    const known = smallSites.get(squareKey(cx, cy));
    if (known !== undefined) return known;
    const r = (n) => hash(cx, cy, 500 + n);
    let site = null;
    if (isFirstCrater(cx, cy)) site = { x: FIRST_CRATER.x, y: FIRST_CRATER.y, kind: 'crater', size: FIRST_CRATER.size, most: FIRST_CRATER.size * KINDS.crater.most };
    else {
      const x = (cx + 0.22 + r(1) * 0.56) * SMALL_CELL, y = (cy + 0.22 + r(2) * 0.56) * SMALL_CELL;
      const kind = BY_BIOME[Biomes.idAt(x, y)], { small: [from, to], chance, most } = KINDS[kind], size = from + r(3) * (to - from);
      if (r(4) < chance && Math.hypot(x, y) > START_CLEAR + size * 1.3) site = { x, y, kind, size, most: size * most };
    }
    return smallSites.set(squareKey(cx, cy), site);
  }
  function smallAt(cx, cy) {
    const known = smalls.get(squareKey(cx, cy));
    if (known !== undefined) return known;
    const site = smallSite(cx, cy), isFirst = isFirstCrater(cx, cy);
    let result = null;
    if (site) {
      const { x, y, kind, size } = site;
      // Not where a great one stands, nor on a landmark
      const isTaken = !isFirst && (greatsNear(x, y, size * 1.4 + 160).length > 0 ||
        Landmarks.landmarksNear(x, y, 0).some(l => l.kind !== 'current' && Math.hypot(l.x - x, l.y - y) < size * 0.8 + 130));
      if (!isTaken) result = build(`s${cx},${cy}`, kind, x, y, size, cx, cy, 523, isFirst);
    }
    return smalls.set(squareKey(cx, cy), result);
  }

  function structuresNear(x, y, range) {
    const out = greatsNear(x, y, range), reach = range + 800;
    for (let cx = Math.floor((x - reach) / SMALL_CELL); cx <= Math.floor((x + reach) / SMALL_CELL); cx++) {
      for (let cy = Math.floor((y - reach) / SMALL_CELL); cy <= Math.floor((y + reach) / SMALL_CELL); cy++) {
        const s = isNear(smallSite(cx, cy), x, y, range) && smallAt(cx, cy);
        if (s && Math.hypot(s.x - x, s.y - y) < range + s.reach) out.push(s);
      }
    }
    return out;
  }

  // ---------- The grid ----------
  // Landmarks keep the water around them clear
  function landmarkRoom(l, x, y) {
    if (l.kind === 'current') {
      const { along, across } = Landmarks.currentLocate(l, x, y);
      return Math.min(l.width + 16 - Math.abs(across), l.length / 2 - Math.abs(along));
    }
    return (l.kind === 'vent' ? 185 : l.kind === 'reef' ? l.radius + 26 : l.radius + 165) - Math.hypot(x - l.x, y - l.y);
  }

  const chunks = createMemory(node ? 2000 : 500); // 25 KB each, where there is rock

  // { d: distances, glow: lava from 0 to 255, style } or null where the water is open
  function chunkAt(cx, cy) {
    const known = chunks.get(squareKey(cx, cy));
    if (known !== undefined) return known;
    const left = cx * CHUNK, top = cy * CHUNK, mx = left + CHUNK / 2, my = top + CHUNK / 2, reach = CHUNK * 0.7072 + FAR;
    let result = null;
    const isIn = (p) => Math.hypot(p.x - mx, p.y - my) < p.reach + reach, near = structuresNear(mx, my, reach);
    // Hollow rocks count as something of their own: their surface is smooth, or it would close the gap here and there
    const parts = [...near.map(s => ({ s, solids: s.solids.filter(isIn), holes: s.holes.filter(isIn) })), ...near.map(s => ({ s: { kind: s.kind, style: s.style, isSmooth: true }, solids: s.hollows.filter(isIn), holes: [] }))].filter(p => p.solids.length || p.s.lava);
    if (parts.length) {
      const d = new Float32Array(N * N), glow = new Uint8Array(N * N), style = new Uint8Array(N * N);
      const rooms = Landmarks.landmarksNear(mx, my, reach + 320);
      d.fill(FAR);
      let solid = false;
      // In blocks of 8 by 8 samples, which only look at the parts close to them
      const half = 3.5 * STEP, near = FAR + half * 1.5;
      for (let bj = 0; bj < N; bj += 8) for (let bi = 0; bi < N; bi += 8) {
        const bx = left + bi * STEP + half, by = top + bj * STEP + half;
        const close = (p) => Math.hypot(p.x - bx, p.y - by) - p.reach < near;
        const here = [];
        for (const { s, solids, holes } of parts) {
          const some = solids.filter(p => close(p) && p.d(bx, by) < near + 25);
          if (some.length || (s.lava && s.lava(bx, by) < 60 + half * 2)) here.push({ s, solids: some, holes: holes.filter(close), rough: s.isSmooth ? 0 : KINDS[s.kind].rough });
        }
        if (!here.length) continue;
        for (let j = bj; j < Math.min(N, bj + 8); j++) for (let i = bi; i < Math.min(N, bi + 8); i++) {
          const x = left + i * STEP, y = top + j * STEP, at = j * N + i;
          let best = FAR;
          for (const { s, solids, holes, rough } of here) {
            let mine = FAR;
            for (const p of solids) {
              const v = p.d(x, y);
              mine = p.soft ? melt(mine, v, 34) : v < mine ? v : mine;
            }
            for (const p of holes) mine = Math.max(mine, -p.d(x, y));
            if (rough && mine < FAR && mine > -40) mine += (noise(x / 37, y / 37, 31) - 0.5) * rough * 1.6 + (noise(x / 15, y / 15, 32) - 0.5) * rough * 0.7;
            if (mine < best) { best = mine; style[at] = s.style; }
            if (s.lava) {
              const hot = s.lava(x, y);
              if (hot < 60) { glow[at] = clamp(170 - hot * 2.8, 0, 255); if (best >= FAR) style[at] = s.style; }
            }
          }
          if (best < FAR) for (const l of rooms) best = Math.max(best, Math.min(FAR, landmarkRoom(l, x, y)));
          d[at] = clamp(best, -FAR, FAR);
          if (best < FAR || glow[at]) solid = true;
        }
      }
      if (solid) result = { d, glow, style };
    }
    return chunks.set(squareKey(cx, cy), result);
  }

  // How far a point is from the closest surface: negative inside, at most FAR
  function distanceAt(x, y) {
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK), chunk = chunkAt(cx, cy);
    if (!chunk) return FAR;
    const gx = (x - cx * CHUNK) / STEP, gy = (y - cy * CHUNK) / STEP, i = Math.min(N - 2, Math.floor(gx)), j = Math.min(N - 2, Math.floor(gy));
    const fx = gx - i, fy = gy - j, at = j * N + i, d = chunk.d;
    return (d[at] * (1 - fx) + d[at + 1] * fx) * (1 - fy) + (d[at + N] * (1 - fx) + d[at + N + 1] * fx) * fy;
  }
  // Lava burns: 0 to 1 at a point
  function heatAt(x, y) {
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK), chunk = chunkAt(cx, cy);
    return chunk ? chunk.glow[Math.round((y - cy * CHUNK) / STEP) * N + Math.round((x - cx * CHUNK) / STEP)] / 255 : 0;
  }
  // The way out of the closest surface
  function normalAt(x, y) {
    const h = 7, nx = distanceAt(x + h, y) - distanceAt(x - h, y), ny = distanceAt(x, y + h) - distanceAt(x, y - h), len = Math.hypot(nx, ny);
    return len > 0.001 ? { x: nx / len, y: ny / len } : null;
  }

  // ---------- Solid objects ----------
  // Standing boulders and the like are solid as well. What is broken is known to whoever asks
  const SOLID = { dome: 0.82, pumice: 0.85, pyrite: 0.85, ice: 0.85, geode: 0.85 }; // Share of their radius. Meteorites and bloom vents lie on the floor
  let isBroken = () => false;
  const setBroken = (fn) => { isBroken = fn; };

  // The solid ones in and around a square of the sea. Every creature needs them at every step
  const SQUARE = 256, WIDEST = 80, WIDEST_OBJECT = 60; // No creature is wider than that, and no object: half of it
  const solidsBySquare = createMemory(node ? 8000 : 1000);
  function solidsAround(x, y) {
    const i = Math.floor(x / SQUARE), j = Math.floor(y / SQUARE);
    return solidsBySquare.get(squareKey(i, j)) || solidsBySquare.set(squareKey(i, j),
      Landmarks.objectsNear((i + 0.5) * SQUARE, (j + 0.5) * SQUARE, SQUARE / 2 + WIDEST + WIDEST_OBJECT).filter(o => SOLID[o.kind]));
  }

  // ---------- Bumping into things ----------
  // Moves a creature out of whatever it swam into and takes away the speed that
  // carried it there, so it slides along. True if it touched something
  // isAbove: it glides over what lies on the floor, and only rock stops it
  function collide(thing, radius = thing.radius, isAbove = false) {
    let touched = false;
    if (!isAbove) for (const o of solidsAround(thing.x, thing.y)) {
      const dx = thing.x - o.x, dy = thing.y - o.y, dist = Math.hypot(dx, dy), least = o.radius * SOLID[o.kind] + radius;
      if (dist >= least || isBroken(o.id)) continue;
      const n = dist > 0.01 ? { x: dx / dist, y: dy / dist } : { x: 1, y: 0 };
      thing.x = o.x + n.x * least;
      thing.y = o.y + n.y * least;
      stopInto(thing, n);
      touched = true;
    }
    for (let turn = 0; turn < 5; turn++) {
      const d = distanceAt(thing.x, thing.y);
      if (d >= radius) break;
      touched = true;
      const n = d > -FAR + 1 && normalAt(thing.x, thing.y);
      if (!n || (turn === 4 && d < radius - 6)) {
        // Too deep to tell the way out, or wedged in: to the closest place it fits
        const free = clearSpot(thing.x, thing.y, radius);
        thing.x = free.x;
        thing.y = free.y;
        thing.vx = thing.vy = 0;
        break;
      }
      const push = Math.min(radius - d + 0.05, 30);
      thing.x += n.x * push;
      thing.y += n.y * push;
      stopInto(thing, n);
    }
    return touched;
  }
  function stopInto(thing, n) {
    const into = (thing.vx || 0) * n.x + (thing.vy || 0) * n.y;
    if (into >= 0) return;
    thing.vx -= into * n.x;
    thing.vy -= into * n.y;
  }

  // One of the free directions closest to the wanted one, for `far` pixels ahead
  function openAngle(x, y, want, far, radius) {
    for (const turn of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3]) {
      if (freeLine(x, y, x + Math.cos(want + turn) * far, y + Math.sin(want + turn) * far, radius)) return want + turn;
    }
    return want;
  }

  // The closest place with room for a creature (or the point itself)
  function clearSpot(x, y, radius) {
    if (distanceAt(x, y) >= radius) return { x, y };
    for (let far = 14; far < 1100; far += far < 200 ? 14 : 40) {
      const steps = Math.ceil(far / 9) + 6;
      for (let i = 0; i < steps; i++) {
        const a = i / steps * TAU, px = x + Math.cos(a) * far, py = y + Math.sin(a) * far;
        if (distanceAt(px, py) >= radius + 1) return { x: px, y: py };
      }
    }
    return { x, y };
  }

  // Can a creature this wide go straight from one point to the other? 0 = can it see it?
  // Distances are only known up to FAR, so nobody can ask for more room than this, however large they are
  const ROOMIEST = FAR - 5;
  function freeLine(ax, ay, bx, by, radius = 0) {
    radius = Math.min(radius, ROOMIEST);
    const far = Math.hypot(bx - ax, by - ay);
    if (far < 1) return true;
    const ux = (bx - ax) / far, uy = (by - ay) / far;
    for (let at = 0; at < far;) {
      const d = distanceAt(ax + ux * at, ay + uy * at);
      // Creatures already touching a wall may leave along it
      if (d < radius - (at < radius ? 6 : 2.5)) return false;
      at += Math.max(d - radius, 5);
    }
    return true;
  }
  const sees = (a, b) => freeLine(a.x, a.y, b.x, b.y, 0);

  // ---------- Finding a way round ----------
  // From one knot of a net to the next, until it is as close as one mesh (A*). look(from, i, j, di, dj): what it is like
  // to go there, { times: how much longer it seems, ... }, or null. Returns the knot it got to, each with the one before in `from`
  function search(ax, ay, bx, by, G, limit, eager, room, look) {
    const key = (i, j) => (i + 32768) * 65536 + j + 32768;
    const si = Math.round(ax / G), sj = Math.round(ay / G), ti = Math.round(bx / G), tj = Math.round(by / G);
    const guess = (i, j) => { const dx = Math.abs(i - ti), dy = Math.abs(j - tj); return (dx + dy - 0.5858 * Math.min(dx, dy)) * G; };
    const nodes = new Map(), heap = [];
    const swap = (p, q) => { const t = heap[p]; heap[p] = heap[q]; heap[q] = t; };
    const push = (n) => {
      heap.push(n);
      for (let k = heap.length - 1, up; k > 0 && heap[up = (k - 1) >> 1].f > heap[k].f; k = up) swap(k, up);
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let k = 0; ;) {
          let least = k;
          for (const c of [2 * k + 1, 2 * k + 2]) if (c < heap.length && heap[c].f < heap[least].f) least = c;
          if (least === k) break;
          swap(k, least);
          k = least;
        }
      }
      return top;
    };
    const first = { i: si, j: sj, g: 0, h: guess(si, sj), from: null, done: false, room };
    first.f = first.h;
    nodes.set(key(si, sj), first);
    push(first);
    let best = first, looked = 0;
    while (heap.length && looked < limit) {
      const n = pop();
      if (n.done) continue;
      n.done = true;
      looked++;
      if (n.h < best.h) best = n;
      if (n.h < G) break;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const i = n.i + di, j = n.j + dj, k = key(i, j), old = nodes.get(k);
        if (old?.done) continue;
        const shortest = n.g + (di && dj ? 1.4142 : 1) * G;
        if (old && old.g <= shortest) continue;
        const there = look(n, i, j, di, dj);
        if (!there) continue;
        const g = n.g + (shortest - n.g) * there.times;
        if (old && old.g <= g) continue;
        const h = guess(i, j), next = { i, j, g, h, f: g + h * eager, from: n, done: false, room: there.room };
        nodes.set(k, next);
        push(next);
      }
    }
    return best;
  }
  // The way from one point to another as a list of places to swim to, straight
  // where possible. If there is none within reach, as close as it gets. Whoever is in a narrow place first
  // goes wherever there is more room
  function wayTo(ax, ay, bx, by, radius, limit = 3500) {
    radius = Math.min(radius, ROOMIEST);
    const small = radius < 20, G = small ? 20 : 32, need = small ? 6 : radius; // Pores are narrow: sliding along the walls does the rest
    // A little extra for hugging walls
    const best = search(ax, ay, bx, by, G, limit, 1.02, Math.min(distanceAt(ax, ay), need), (n, i, j, di, dj) => {
      const clear = distanceAt(i * G, j * G);
      if ((clear < need && clear <= n.room) || distanceAt((i - di / 2) * G, (j - dj / 2) * G) < Math.min(need, n.room) - 3) return null;
      return { times: clear < need + 14 ? 1.25 : 1, room: Math.min(clear, need) };
    });
    const reached = best.h < G, points = [];
    for (let n = best; n.from; n = n.from) points.unshift({ x: n.i * G, y: n.j * G });
    if (reached) points.push({ x: bx, y: by });
    // Leave out what can be cut across
    const way = [];
    let from = { x: ax, y: ay };
    const slim = small ? 7 : radius;
    for (let k = 0; k < points.length;) {
      let far = k;
      while (far + 1 < points.length && far - k < 24 && freeLine(from.x, from.y, points[far + 1].x, points[far + 1].y, slim)) far++;
      way.push(from = points[far]);
      k = far + 1;
    }
    way.reached = reached;
    return way;
  }

  // Right across the sea, in large steps: the corners on the way, without the goal itself. From one to the next wayTo()
  // knows the way. null if it finds none
  const LEAGUE = 128;
  function journeyTo(ax, ay, bx, by, size, limit = 6000) {
    for (const need of [Math.min(size + 10, ROOMIEST), 40, 24]) {
      if (need > size + 10) continue;
      const spot = (n) => (n.from ? { x: n.i * LEAGUE, y: n.j * LEAGUE } : { x: ax, y: ay });
      const best = search(ax, ay, bx, by, LEAGUE, limit, 1.05, 0, (n, i, j) => {
        const p = spot(n), x = i * LEAGUE, y = j * LEAGUE;
        return distanceAt(x, y) >= need && freeLine(p.x, p.y, x, y, need - 4) ? { times: 1, room: 0 } : null;
      });
      if (best.h >= LEAGUE * 1.5) continue;
      const points = [], corners = [];
      for (let n = best; n.from; n = n.from) points.unshift(spot(n));
      for (let from = { x: ax, y: ay }, k = 0; k < points.length;) { // Leave out what can be cut across
        let far = k;
        while (far + 1 < points.length && freeLine(from.x, from.y, points[far + 1].x, points[far + 1].y, need - 4)) far++;
        if (far === points.length - 1 && freeLine(from.x, from.y, bx, by, need - 4)) break;
        corners.push(from = points[far]);
        k = far + 1;
      }
      return corners;
    }
    return null;
  }

  // Where a creature should head right now to get to a goal: the goal itself, or
  // the next corner on the way there
  const ways = new WeakMap(); // creature → { x, y: its goal, at, points: still ahead }
  // narrow: half the width of a long body, which can slip through lengthwise
  function headFor(mover, goal, radius = mover.radius, limit, now = Date.now(), narrow = radius) {
    if (!nearWalls(mover, goal)) return goal;
    const slim = radius < 20 ? 7 : radius;
    if (freeLine(mover.x, mover.y, goal.x, goal.y, slim)) { ways.delete(mover); return goal; }
    let way = ways.get(mover);
    if (!way || Math.hypot(way.x - goal.x, way.y - goal.y) > 45 || now - way.at > (way.points.length ? 4000 : 1200)) {
      if (way && now - way.at < 350) return way.points[0] || goal; // Working one out takes a moment
      way = { x: goal.x, y: goal.y, at: now, points: wayTo(mover.x, mover.y, goal.x, goal.y, radius, limit) };
      if (!way.points.reached && narrow < radius) {
        const slimmer = wayTo(mover.x, mover.y, goal.x, goal.y, narrow, limit);
        if (slimmer.reached) way.points = slimmer;
      }
      // Shut in, for its size: but where it is it does fit, so it can go wherever there is as much room
      const here = distanceAt(mover.x, mover.y);
      if (!way.points.length && !way.points.reached && here < Math.min(radius, ROOMIEST)) {
        const squeezed = wayTo(mover.x, mover.y, goal.x, goal.y, Math.max(22, here - 3), limit);
        if (squeezed.reached) way.points = squeezed;
      }
      ways.set(mover, way);
    }
    const { points } = way;
    while (points.length > 1 && (Math.hypot(points[0].x - mover.x, points[0].y - mover.y) < 16 || freeLine(mover.x, mover.y, points[1].x, points[1].y, slim))) points.shift();
    if (points.length === 1 && Math.hypot(points[0].x - mover.x, points[0].y - mover.y) < 10) points.shift();
    return points[0] || goal;
  }
  // It got as close to its goal as it can, and there is no way in
  const atDeadEnd = (mover) => {
    const way = ways.get(mover);
    return !!way && !way.points.length && !way.points.reached;
  };
  // Quick test: is there any rock around the straight line?
  function nearWalls(a, b) {
    const far = Math.hypot(b.x - a.x, b.y - a.y), steps = Math.ceil(far / (CHUNK / 2));
    for (let i = 0; i <= steps; i++) {
      if (chunkAt(Math.floor((a.x + (b.x - a.x) * i / (steps || 1)) / CHUNK), Math.floor((a.y + (b.y - a.y) * i / (steps || 1)) / CHUNK))) return true;
    }
    return false;
  }

  // ---------- What is hidden inside ----------
  const LOOT = {
    crater: { silica: 0.6, pyrite: 0.6 }, atoll: { lime: 0.8, lipid: 0.5 }, causeway: { sulfur: 1.4 }, glacier: { silica: 1.4 },
    spiral: { pyrite: 0.8, enzyme: 0.8, silica: 0.5 }, labyrinth: { lipid: 0.9, lime: 0.7 }, pillows: { lime: 1.3 }, canyons: { pyrite: 1.4 },
    anemone: { sulfur: 0.8, enzyme: 0.5 }
  };
  // Geodes grow against the walls of a structure
  function geodesOf(s) {
    if (s.geodes) return s.geodes;
    s.geodes = [];
    const count = s.great ? Math.max(2, Math.round(s.size / 220)) : s.seed % 2;
    for (let n = 0; n < count; n++) for (let tries = 0; tries < 30; tries++) {
      const r = (k) => hash(s.seed * 7 + n * 101 + tries, Math.round(s.x) + k, 611);
      const at = r(1) * TAU, far = Math.sqrt(r(2)) * s.size * 0.92, x = s.x + Math.cos(at) * far, y = s.y + Math.sin(at) * far, d = distanceAt(x, y);
      if (d < 24 || d > 44 || (s.heart && Math.hypot(x - s.heart.x, y - s.heart.y) < 90) || s.geodes.some(g => Math.hypot(g.x - x, g.y - y) < 170) || heatAt(x, y) > 0.2) continue;
      s.geodes.push({ id: `t:${s.id}:${n}`, kind: 'geode', style: s.style, x, y, radius: 20 + r(3) * 6, hp: 90, drops: LOOT[s.kind], seed: Math.floor(r(4) * 1000) });
      break;
    }
    return s.geodes;
  }
  // In every hollow rock a few of them, in a nest
  const cavesOf = (s) => s.caves ||= s.hollows.map(({ x, y }, n) => ({ id: `t:${s.id}:p${n}`, kind: 'pearls', x, y, radius: 17, hp: 45, drops: { pearl: 1 }, seed: s.seed + n * 31 }));
  function geodesNear(x, y, range) {
    const out = [];
    for (const s of structuresNear(x, y, range)) for (const g of [...geodesOf(s), ...cavesOf(s)]) if (Math.abs(g.x - x) < range && Math.abs(g.y - y) < range) out.push(g);
    return out;
  }
  const byId = (id) => {
    const m = /^([gs])(-?\d{1,6}),(-?\d{1,6})$/.exec(id);
    return m ? (m[1] === 'g' ? greatAt : smallAt)(+m[2], +m[3]) : null;
  };
  function geodeById(id) {
    const [, structure] = id.split(':'), s = byId(structure || '');
    return (s && [...geodesOf(s), ...cavesOf(s)].find(g => g.id === id)) || null;
  }
  // Hearts: where a strand of ancient genes waits. Always at a spot with some room
  function heartsNear(x, y, range) {
    const out = [];
    for (const s of structuresNear(x, y, range)) {
      if (!s.heart) continue;
      if (!s.heart.id) s.heart = { ...clearSpot(s.heart.x, s.heart.y, 34), id: s.id, kind: s.kind };
      if (Math.hypot(s.heart.x - x, s.heart.y - y) < range) out.push(s.heart);
    }
    return out;
  }

  const api = {
    KINDS, CHUNK, STEP, N, FAR, SOLID, chunkAt, distanceAt, heatAt, normalAt, collide, clearSpot, openAngle, freeLine, sees, wayTo, journeyTo, headFor, atDeadEnd,
    structuresNear, geodesNear, geodeById, heartsNear, byId, setBroken, noise
  };
  Landmarks.useTerrain(api); // Its objects have to stand in free water
  if (node) module.exports = api;
  else root.Terrain = api;
})(typeof window !== 'undefined' ? window : globalThis);

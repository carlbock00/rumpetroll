// Landmarks of the early ocean: hydrothermal vents, stromatolite reefs,
// primordial soup pools and currents. The world has no edges, so landmarks are
// placed by a fixed pattern that the server and every browser compute alike:
// the world is cut into square cells, and a hash of each cell's coordinates
// decides what (if anything) it holds. Loaded by the browser as a script and
// by the server through require().
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const Biomes = node ? require('./biomes') : root.Biomes;
  const { createMemory, squareKey } = node ? require('./memory') : root.Memory;
  const CELL = 1700;         // Size of one world cell
  const MARGIN = 330;        // Keeps landmarks away from cell edges, so they don't touch
  const EMPTY_CHANCE = 0.71; // Share of cells with nothing in them

  const KINDS = {
    vent: {
      name: 'Hydrothermal Vent',
      plume: 58,   // Standing in here hurts
      feed: 250,   // Plankton grows out to here
      color: '255, 140, 60'
    },
    reef: {
      name: 'Stromatolite Reef',
      color: '120, 220, 170'
    },
    soup: {
      name: 'Primordial Soup',
      color: '190, 130, 255',
      formTime: 5 * 60000
    },
    current: {
      name: 'Ocean Current',
      color: '120, 200, 255'
    }
  };

  // What creatures can carry (max = most of one kind per creature)
  // Plankton is one of them, and takes as much room as any other. There is much more of it, so
  // it moves by the stack.
  const ITEMS = {
    plankton: { name: 'Plankton', about: 'Tiny drifting life that everything out here lives on. Shares the room in a creature with its items.', from: 'open water, vents, creatures you kill and farming bacteria', uses: ['every upgrade, ability and job', 'Mitosis', 'Splitting'], stacks: true, color: '150, 255, 225' },
    lipid: { name: 'Lipid', about: "Fatty molecules that close into bubbles: the first cell membranes.", from: 'vesicles by soup pools and in the Abyss, cells and jellies', color: '245, 190, 90' },
    silica: { name: 'Silica', about: "Glassy mineral. Good for hard, sharp skeletons.", from: 'ice crystals in Glacial Waters, floating pumice and harpooners', color: '150, 215, 245' },
    pyrite: { name: 'Pyrite', about: "Fool's gold, a mix of iron and sulfur that drives early chemistry.", from: 'pyrite nodules and meteorites', color: '240, 200, 90' },
    sulfur: { name: 'Sulfur', about: "Volcanic crystals. A key ingredient of toxins.", from: 'crystals round vents and in the Volcanic Rift', color: '255, 235, 70' },
    lime: { name: 'Lime', about: "Rock laid down layer by layer by ancient bacteria. Makes hard armour.", from: 'stromatolite reefs and shelled grazers', color: '215, 210, 175' },
    enzyme: { name: 'Enzyme', about: "A protein that speeds up reactions, taken from other creatures.", from: 'creatures you kill, and meteorites', color: '240, 120, 175' },
    nucleotide: { name: 'Nucleotide', about: 'A building block of DNA and RNA. A creature can only hold one.', from: 'cells you kill', uses: ['Mitosis', 'Hibernation', 'Splitting'], max: 1, color: '90, 190, 255' },
    ribozyme: { name: 'Ribozyme', about: 'RNA that can copy itself: the first spark of life.', from: 'the middle of a primordial soup pool, and its phage nest, once the guards are dead', uses: ['Giving birth to bacteria'], color: '190, 130, 255' },
    tendril: { name: 'Tendril', about: 'A sticky arm that still wriggles. Grown in, it holds on to whatever its new owner strikes.', from: 'grabbers, which wait on the rocks', color: '168, 200, 96' },
    barb: { name: 'Barb', about: 'A hollow spike, still full of venom. Grown in, it turns a cell into a Stinger.', from: 'hunters, which sting and dart away, and harpooners', color: '255, 122, 168' },
    capsid: { name: 'Capsid', about: 'The empty shell of a virus. Whatever lies in it is safe for a very long sleep.', from: 'bursters that you kill before they burst', color: '236, 150, 96' },
    pearl: { name: 'Cave Pearl', about: 'Iron and sulfur, grown layer by layer in still water. The spark in every Powerhouse.', from: 'hollow rocks, through a gap that only a tadpole fits through', color: '214, 226, 255' },
    mitochondrion: { name: 'Mitochondrion', about: 'It once lived alone. Taken in, it burns plankton for its host.', from: 'the phage nest in a primordial soup pool: kill all its guards, then break it', color: '255, 138, 92' },
    flavin: { name: 'Flavin', about: 'A golden molecule that carries energy around a cell. The secret of quick swimmers.', from: 'golden tadpoles, if you are fast enough to catch one', color: '255, 205, 60' }
  };

  // Things to break open. regrow = ms until it is back.
  // Drops are averages: 0.5 means one item half the time.
  const OBJECTS = {
    dome: { name: 'Stromatolite', regrow: 5 * 60000 },
    vesicles: { name: 'Lipid Vesicles', regrow: 6 * 60000 },
    sulfur: { name: 'Sulfur Crystals', regrow: 7 * 60000 },
    ice: { name: 'Ice Crystal', regrow: 8 * 60000 },
    pumice: { name: 'Pumice', regrow: 5 * 60000 },
    pyrite: { name: 'Pyrite Nodule', regrow: 8 * 60000 },
    meteorite: { name: 'Meteorite', regrow: 10 * 60000 },
    geode: { name: 'Geode', regrow: 10 * 60000 }, // Grows on the walls of the great structures (see terrain.js)
    pearls: { name: 'Cave Pearls', regrow: 20 * 60000 }, // In hollow rocks that only tadpoles get into (see terrain.js)
    spawner: { name: 'Phage Nest', regrow: 2 * 3600000 }, // Breeds the guards of a pool. Broken, it takes long to grow again, and they come back with it
    bloomVent: { name: 'Bloom Vent', regrow: 20000 } // Temporary: its rubble is cleared away instead
  };
  const OBJECT_CELL = 640;     // At most one free-standing object per cell this size
  const OBJECT_CHANCE = 0.105;

  // Small, fast, deterministic hash → [0, 1)
  function hash(a, b, salt) {
    let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(salt, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  const cache = createMemory(4000);

  function landmarkInCell(cx, cy) {
    const known = cache.get(squareKey(cx, cy));
    if (known !== undefined) return known;
    const key = cx + ',' + cy;
    let result = null;
    const r = (salt) => hash(cx, cy, salt);
    // The starting area always has a reef close by, as a first safe harbour
    const isStart = cx === 0 && cy === 0;
    if (isStart || r(1) >= EMPTY_CHANCE) {
      const span = CELL - MARGIN * 2;
      const x = isStart ? 420 : cx * CELL + MARGIN + r(3) * span;
      const y = isStart ? -300 : cy * CELL + MARGIN + r(4) * span;
      const kind = isStart ? 'reef' : Biomes.pick(Biomes.at(x, y).landmarks, r(2)); // Each biome has its own
      result = { id: key, kind, x, y, seed: Math.floor(r(5) * 100000) };
      if (kind === 'vent') {
        result.chimneys = [0, 1, 2].slice(0, 1 + Math.floor(r(6) * 3)).map(i => ({
          angle: r(10 + i) * Math.PI * 2, dist: 70 + r(20 + i) * 60, size: 10 + r(30 + i) * 9
        }));
      } else if (kind === 'reef') {
        result.radius = 210 + r(6) * 60;
        const count = 4 + Math.floor(r(7) * 3);
        result.domes = [];
        for (let i = 0; i < count; i++) {
          const angle = (i / count + r(10 + i) * 0.12) * Math.PI * 2;
          // Spread round the centre so domes rarely overlap
          const dist = i === 0 ? 0 : (0.42 + r(20 + i) * 0.33) * result.radius;
          result.domes.push({
            x: Math.cos(angle) * dist, y: Math.sin(angle) * dist,
            size: i === 0 ? 46 + r(30) * 14 : 18 + r(30 + i) * 18
          });
        }
      } else if (kind === 'soup') {
        result.radius = 95 + r(6) * 30;
      } else {
        result.angle = r(6) * Math.PI * 2;
        result.length = 950 + r(7) * 450;
        result.width = 75 + r(8) * 30;     // Half width
        result.strength = 0.8 + r(9) * 0.4; // Pixels per frame at the core
        // A quarter run straight; the rest bend one way, or both ways in an S
        const shape = r(11);
        const turn = 0.8 + r(12) * 1.1;    // Radians turned from end to end
        result.curve = shape < 0.25 ? 0 : (r(13) < 0.5 ? -1 : 1) * turn / result.length;
        result.sBend = shape > 0.65;
      }
    }
    // Guarded pools have no place next to where new colonies start
    if (result?.kind === 'soup' && Math.hypot(result.x, result.y) < 1500) result = null;
    return cache.set(squareKey(cx, cy), result);
  }

  // Landmarks whose cell lies within `range` of (x, y)
  function landmarksNear(x, y, range) {
    const out = [];
    const reach = range + CELL; // A current can stick out of its cell
    const x0 = Math.floor((x - reach) / CELL), x1 = Math.floor((x + reach) / CELL);
    const y0 = Math.floor((y - reach) / CELL), y1 = Math.floor((y + reach) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const l = landmarkInCell(cx, cy);
        if (l && Math.abs(l.x - x) < reach && Math.abs(l.y - y) < reach) out.push(l);
      }
    }
    return out;
  }

  // A current's path passes through (l.x, l.y) heading along l.angle, and is made
  // of circular arcs. In an S-bend the first half curves the opposite way.
  const curveAt = (l, forward) => (l.sBend && !forward ? -l.curve : l.curve);

  // The point `along` the path from its middle and `across` it, and the heading there
  function currentPoint(l, along, across = 0) {
    const k = curveAt(l, along >= 0), phi = along * k;
    const u = k ? (1 / k - across) * Math.sin(phi) : along;
    const v = k ? 1 / k - (1 / k - across) * Math.cos(phi) : across;
    const cos = Math.cos(l.angle), sin = Math.sin(l.angle);
    return { x: l.x + u * cos - v * sin, y: l.y + u * sin + v * cos, angle: l.angle + phi };
  }

  // The reverse: where (x, y) lies relative to the path
  function currentLocate(l, x, y) {
    const cos = Math.cos(l.angle), sin = Math.sin(l.angle);
    const u = (x - l.x) * cos + (y - l.y) * sin, v = -(x - l.x) * sin + (y - l.y) * cos;
    const k = curveAt(l, u >= 0);
    if (!k) return { along: u, across: v, angle: l.angle };
    const R = 1 / k, side = Math.sign(k);
    const phi = Math.atan2(u * side, (R - v) * side);
    return { along: phi * R, across: R - side * Math.hypot(u, R - v), angle: l.angle + phi };
  }

  // How strongly a current carries something: 0 outside, 1 at the core
  function pullAt(l, { along, across }) {
    const half = l.length / 2;
    if (Math.abs(along) > half || Math.abs(across) > l.width) return 0;
    const ends = Math.min(1, (half - Math.abs(along)) / 160); // Fades in and out at the ends
    return ends * (1 - Math.pow(Math.abs(across) / l.width, 2));
  }
  const currentPull = (l, x, y) => pullAt(l, currentLocate(l, x, y));

  // Drift in pixels per frame from all currents at (x, y)
  function currentAt(x, y, near) {
    let vx = 0, vy = 0;
    for (const l of near || landmarksNear(x, y, 0)) {
      if (l.kind !== 'current') continue;
      const spot = currentLocate(l, x, y);
      const pull = pullAt(l, spot) * l.strength;
      vx += Math.cos(spot.angle) * pull;
      vy += Math.sin(spot.angle) * pull;
    }
    return { x: vx, y: vy };
  }

  function reefAt(x, y, near) {
    return (near || landmarksNear(x, y, 0)).find(l => l.kind === 'reef' && Math.hypot(x - l.x, y - l.y) < l.radius) || null;
  }

  function ventPlumeAt(x, y, near) {
    return (near || landmarksNear(x, y, 0)).find(l => l.kind === 'vent' && Math.hypot(x - l.x, y - l.y) < KINDS.vent.plume) || null;
  }

  // Objects that belong to a landmark: a reef's domes, crystals round a vent, vesicles by a pool
  function objectsOf(l) {
    if (l.objects) return l.objects;
    const [cx, cy] = l.id.split(',').map(Number);
    const ring = (kind, letter, count, dist, radius, hp, drops) => Array.from({ length: count }, (_, i) => {
      const angle = (i / count + hash(cx, cy, 40 + i) * 0.2) * Math.PI * 2;
      const d = dist + hash(cx, cy, 50 + i) * 35;
      return { id: `${l.id}:${letter}${i}`, kind, x: l.x + Math.cos(angle) * d, y: l.y + Math.sin(angle) * d, radius, hp, drops, seed: l.seed % 1000 + i * 7 };
    });
    if (l.kind === 'reef') {
      l.objects = l.domes.map((d, i) => ({
        id: `${l.id}:d${i}`, kind: 'dome', x: l.x + d.x, y: l.y + d.y, radius: d.size,
        hp: Math.round(d.size * 2.2), drops: { lime: i === 0 ? 1 : 0.25 }, seed: l.seed + i * 13
      }));
    } else if (l.kind === 'vent') l.objects = ring('sulfur', 's', 2, 165, 19, 45, { sulfur: 1 });
    else if (l.kind === 'soup') {
      const angle = hash(cx, cy, 60) * Math.PI * 2, d = l.radius * 0.6;
      l.objects = [
        ...ring('vesicles', 'v', 2, l.radius + 35, 20, 15, { lipid: 1 }),
        { id: `${l.id}:n0`, kind: 'spawner', x: l.x + Math.cos(angle) * d, y: l.y + Math.sin(angle) * d, radius: 24, hp: 300, drops: { ribozyme: 1, mitochondrion: 1 }, seed: l.seed % 1000 }
      ];
    }
    else l.objects = [];
    return l.objects;
  }

  // Rock is laid out around the landmarks, and what stands free around the rock (see terrain.js)
  let terrain = null;
  const useTerrain = (t) => { terrain = t; };

  // Free-standing objects, on their own finer grid and clear of landmarks
  const objectCache = createMemory(6000);
  function objectInCell(cx, cy) {
    const known = objectCache.get(squareKey(cx, cy));
    if (known !== undefined) return known;
    const key = cx + ',' + cy;
    const r = (salt) => hash(cx, cy, 700 + salt);
    let result = null;
    const x = (cx + 0.15 + r(2) * 0.7) * OBJECT_CELL, y = (cy + 0.15 + r(3) * 0.7) * OBJECT_CELL;
    const blocked = Math.hypot(x, y) < 130 || landmarksNear(x, y, 0).some(l =>
      l.kind === 'current' ? currentPull(l, x, y) > 0 : Math.hypot(x - l.x, y - l.y) < (l.radius || 250) + 70);
    if (r(1) < OBJECT_CHANCE && !blocked) {
      const roll = r(4), size = r(5);
      const base = { id: 'o:' + key, x, y, seed: Math.floor(r(6) * 1000) };
      const kind = Biomes.pick(Biomes.at(x, y).objects, roll);
      if (kind === 'pumice') result = { ...base, kind: 'pumice', radius: 24 + size * 9, hp: 40, drops: { silica: 0.5 } };
      else if (kind === 'ice') result = { ...base, kind, radius: 22 + size * 12, hp: 50, drops: { silica: 1 } };
      else if (kind === 'sulfur') result = { ...base, kind, radius: 19 + size * 5, hp: 45, drops: { sulfur: 1 } };
      else if (kind === 'vesicles') result = { ...base, kind, radius: 20, hp: 15, drops: { lipid: 1 } };
      else if (kind === 'pyrite') result = { ...base, kind: 'pyrite', radius: 23 + size * 7, hp: 70, drops: { pyrite: 1.2 } }; // What is named after something always holds some of it
      else result = { ...base, kind: 'meteorite', radius: 38 + size * 8, hp: 220, drops: { pyrite: 1, enzyme: 1, silica: 0.5 } };
      if (terrain && terrain.distanceAt(x, y) < result.radius + 6) result = null;
    }
    return objectCache.set(squareKey(cx, cy), result);
  }

  // Objects that come and go (bloom vents). The server decides, browsers are told
  const temporary = new Map();
  const addObject = (o) => temporary.set(o.id, o);
  const removeObject = (id) => temporary.delete(id);

  function objectsNear(x, y, range) {
    const out = [...temporary.values()];
    for (let cx = Math.floor((x - range) / OBJECT_CELL); cx <= Math.floor((x + range) / OBJECT_CELL); cx++) {
      for (let cy = Math.floor((y - range) / OBJECT_CELL); cy <= Math.floor((y + range) / OBJECT_CELL); cy++) {
        const o = objectInCell(cx, cy);
        if (o) out.push(o);
      }
    }
    for (const l of landmarksNear(x, y, range)) out.push(...objectsOf(l));
    if (terrain) out.push(...terrain.geodesNear(x, y, range));
    return out.filter(o => Math.abs(o.x - x) < range && Math.abs(o.y - y) < range);
  }

  // Bacteria farm faster in a vent's warm water: twice at a hydrothermal vent, and
  // eight times at a bloom vent, which only lasts two minutes (or until it is broken)
  const BLOOM_FEED = 250;
  function ventFeeding(x, y, isBroken) {
    for (const o of temporary.values()) {
      if (o.kind === 'bloomVent' && Math.hypot(x - o.x, y - o.y) < BLOOM_FEED && !isBroken(o.id)) return 8;
    }
    return landmarksNear(x, y, 0).some(l => l.kind === 'vent' && Math.hypot(x - l.x, y - l.y) < KINDS.vent.feed) ? 2 : 1;
  }

  // A collar cell lives off what a vent stirs up: all of it right above, less and less to the edge of the warm water,
  // and nothing beyond. While a bloom vent is open there is four times as much
  const RIGHT_ABOVE = 140;
  let richness = () => 1; // How much more there is at a vent than at others: see greatvents.js
  const useRichness = (fn) => { richness = fn; };
  function ventFiltering(x, y, isBroken) {
    const share = (vent, wide) => Math.max(0, Math.min(1, (wide - Math.hypot(x - vent.x, y - vent.y)) / (wide - RIGHT_ABOVE)));
    let best = 0;
    for (const o of temporary.values()) if (o.kind === 'bloomVent' && !isBroken(o.id)) best = Math.max(best, 4 * share(o, BLOOM_FEED));
    for (const l of landmarksNear(x, y, 0)) if (l.kind === 'vent') best = Math.max(best, richness(l) * share(l, KINDS.vent.feed));
    return best;
  }

  function objectById(id) {
    if (temporary.has(id)) return temporary.get(id);
    if (id.startsWith('t:')) return terrain?.geodeById(id) || null;
    const free = /^o:(-?\d{1,7}),(-?\d{1,7})$/.exec(id);
    if (free) return objectInCell(+free[1], +free[2]);
    const part = /^(-?\d{1,7}),(-?\d{1,7}):[dnsv]\d+$/.exec(id);
    const l = part && landmarkInCell(+part[1], +part[2]);
    return (l && objectsOf(l).find(o => o.id === id)) || null;
  }

  const api = { useTerrain, useRichness, ITEMS, OBJECTS, ventFeeding, ventFiltering, objectsNear, objectById, addObject, removeObject, temporary, CELL, KINDS, landmarkInCell, landmarksNear, currentPull, currentAt, currentPoint, currentLocate, reefAt, ventPlumeAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Landmarks = api;
})(typeof window !== 'undefined' ? window : globalThis);

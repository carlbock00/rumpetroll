// Biomes: the ocean is divided into regions with their own look, landmarks,
// objects, creatures and one rule each. Like the landmarks they follow a fixed
// pattern that the server and every browser compute alike. Loaded before
// landmarks.js, in the browser as a script and on the server through require().
(function (root) {
  const { createMemory, squareKey } = typeof module !== 'undefined' && module.exports ? require('./memory') : root.Memory;
  const SITE = 5200;       // One region per square this size, its centre shifted at random
  const BLEND = 700;       // Neighbouring biomes mix over about this distance

  // landmarks, objects - shares of what is found there (see landmarks.js)
  // speed, heal, farm  - factors on swimming, healing and bacteria farming
  // food               - how much plankton grows in open water
  // tadpoles, cells    - wild creatures kept around players
  // loot               - factor on what creatures drop (not on nucleotides)
  // danger             - health and damage of wild creatures, and the XP for them
  // dark               - how much of the light is gone
  // sight, atp         - factors on how far hunters see and how fast powerhouses work (1 if missing)
  // marks              - which of these the marker beside the minimap shows, the biome's own rule first
  const BIOMES = {
    open: {
      name: 'Open Ocean', water: [9, 23, 41], map: '45, 65, 105',
      landmarks: { current: 0.34, reef: 0.26, vent: 0.24, soup: 0.16 }, objects: { pumice: 0.47, pyrite: 0.41, meteorite: 0.12 },
      speed: 1, heal: 1, farm: 1, food: 1, tadpoles: 10, cells: 3, loot: 1, danger: 1, dark: 0
    },
    shallows: {
      name: 'Sunlit Shallows', marks: ['farm', 'food', 'danger'], water: [12, 50, 58], map: '40, 150, 145',
      landmarks: { current: 0.3, reef: 0.66, soup: 0.04 }, objects: { pumice: 0.7, pyrite: 0.2, meteorite: 0.1 },
      speed: 1, heal: 1, farm: 2, food: 1.6, tadpoles: 13, cells: 1, loot: 1, danger: 0.85, dark: 0
    },
    rift: {
      name: 'Volcanic Rift', marks: ['speed', 'heal', 'danger'], water: [40, 15, 13], map: '165, 70, 40',
      landmarks: { current: 0.2, vent: 0.7, soup: 0.1 }, objects: { pumice: 0.3, pyrite: 0.35, sulfur: 0.35 },
      speed: 1.15, heal: 0.5, farm: 1, food: 0.7, tadpoles: 8, cells: 3, loot: 1.25, danger: 1.35, dark: 0
    },
    ice: {
      name: 'Glacial Waters', marks: ['speed', 'danger'], water: [30, 48, 68], map: '130, 175, 210',
      landmarks: { current: 0.5, reef: 0.1, vent: 0.2, soup: 0.2 }, objects: { ice: 0.75, pumice: 0.1, meteorite: 0.15 },
      speed: 0.8, heal: 1, farm: 1, food: 0.8, tadpoles: 8, cells: 2, loot: 1, danger: 1.15, dark: 0
    },
    abyss: {
      name: 'The Abyss', marks: ['danger', 'loot', 'food'], water: [13, 7, 34], map: '70, 40, 115',
      landmarks: { current: 0.2, vent: 0.2, soup: 0.6 }, objects: { meteorite: 0.35, pyrite: 0.35, vesicles: 0.3 },
      speed: 1, heal: 1, farm: 1, food: 0.6, tadpoles: 6, cells: 5, loot: 1.6, danger: 1.8, dark: 0.86
    },
    lostcity: {
      name: 'The Lost City', marks: ['atp', 'heal'], water: [17, 45, 58], map: '185, 215, 210',
      landmarks: { current: 0.1, reef: 0.2, vent: 0.45, soup: 0.25 }, objects: { vesicles: 0.6, pumice: 0.4 },
      speed: 1, heal: 1.3, farm: 1, food: 0.9, tadpoles: 8, cells: 2, loot: 1.1, danger: 1.1, dark: 0, atp: 3
    },
    gardens: {
      name: 'Purple Gardens', marks: ['heal', 'farm', 'food'], water: [52, 24, 62], map: '190, 95, 175',
      landmarks: { current: 0.25, reef: 0.65, soup: 0.1 }, objects: { vesicles: 0.4, pumice: 0.6 },
      speed: 1, heal: 2, farm: 1.5, food: 1.3, tadpoles: 11, cells: 2, loot: 1, danger: 0.95, dark: 0
    },
    iron: {
      name: 'The Iron Sea', marks: ['sight', 'danger', 'loot'], water: [30, 42, 20], map: '150, 125, 50',
      landmarks: { current: 0.55, vent: 0.3, soup: 0.15 }, objects: { pyrite: 0.75, meteorite: 0.25 },
      speed: 1, heal: 1, farm: 1, food: 0.8, tadpoles: 8, cells: 4, loot: 1.2, danger: 1.25, dark: 0.18, sight: 0.55
    },
    anemones: {
      name: 'Anemone Forest', marks: ['sight', 'speed', 'food'], water: [20, 34, 70], map: '228, 186, 150',
      landmarks: { current: 0.3, reef: 0.5, soup: 0.2 }, objects: { vesicles: 0.6, pumice: 0.4 },
      speed: 0.9, heal: 1, farm: 1, food: 1.3, tadpoles: 12, cells: 3, loot: 1, danger: 1, dark: 0, sight: 0.35
    }
  };
  // Colonies start in the open, with a different biome on each side
  const FIRST = {
    '0,0': 'open', '1,0': 'shallows', '-1,0': 'rift', '0,1': 'ice', '0,-1': 'abyss',
    '1,1': 'gardens', '1,-1': 'lostcity', '-1,1': 'iron', '-1,-1': 'anemones'
  };
  // Besides, so much of all others is anemone forest too. (Apart from the list, or everything on the map would move)
  const FORESTS = 0.055;
  const SHARES = [['open', 0.12], ['shallows', 0.11], ['rift', 0.11], ['ice', 0.11], ['abyss', 0.11], ['lostcity', 0.11], ['gardens', 0.11], ['iron', 0.11], ['anemones', 0.11]];

  function hash(a, b, salt) {
    let h = Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(salt, 83492791);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  // Which entry of { a: 0.3, b: 0.7 } a roll from 0 to 1 lands on
  function pick(shares, roll) {
    const list = Array.isArray(shares) ? shares : Object.entries(shares);
    for (const [key, share] of list) if ((roll -= share) < 0) return key;
    return list[list.length - 1][0];
  }

  const sites = createMemory(3000);
  // How far the straight borders between regions are bent at a point
  const bendX = (y) => Math.sin(y / 900) * 260 + Math.sin(y / 370 + 2) * 90;
  const bendY = (x) => Math.sin(x / 1000 + 4) * 260 + Math.sin(x / 410) * 90;

  // The middle of a region: { x, y, biome }, before bending
  function siteAt(cx, cy) {
    let site = sites.get(squareKey(cx, cy));
    if (!site) {
      const key = cx + ',' + cy;
      const shift = FIRST[key] === 'open' ? 0 : FIRST[key] ? 0.15 : 0.32;
      site = {
        x: (cx + (hash(cx, cy, 1) * 2 - 1) * shift) * SITE, y: (cy + (hash(cx, cy, 2) * 2 - 1) * shift) * SITE,
        biome: FIRST[key] || (hash(cx, cy, 9) < FORESTS ? 'anemones' : pick(SHARES, hash(cx, cy, 3)))
      };
      sites.set(squareKey(cx, cy), site);
    }
    return site;
  }

  // How much each biome counts at a point, adding up to 1: { open: 0.7, ice: 0.3 }.
  // It changes slowly, so it is worked out once for every small square. Not to be changed
  const SQUARE = 24, mixes = createMemory(20000);
  function mixAt(x, y) {
    const i = Math.round(x / SQUARE), j = Math.round(y / SQUARE), key = squareKey(i, j);
    return mixes.get(key) || mixes.set(key, workOut(i * SQUARE, j * SQUARE));
  }
  function workOut(x, y) {
    const wx = x + bendX(y), wy = y + bendY(x);
    const cx = Math.round(wx / SITE), cy = Math.round(wy / SITE);
    const near = {};
    let least = Infinity;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const s = siteAt(cx + i, cy + j), dist = Math.hypot(s.x - wx, s.y - wy);
      if (dist < (near[s.biome] ?? Infinity)) near[s.biome] = dist;
      if (dist < least) least = dist;
    }
    const mix = {};
    let total = 0;
    for (const [biome, dist] of Object.entries(near)) {
      const w = 1 - (dist - least) / BLEND;
      if (w > 0) total += mix[biome] = w * w;
    }
    for (const biome in mix) mix[biome] /= total;
    return mix;
  }

  // The biome a point belongs to
  function idAt(x, y) {
    const mix = mixAt(x, y);
    return Object.keys(mix).reduce((a, b) => (mix[b] > mix[a] ? b : a));
  }
  // A number from the table, flowing smoothly from one biome into the next
  function valueAt(field, x, y) {
    let sum = 0;
    const mix = mixAt(x, y);
    for (const biome in mix) sum += (BIOMES[biome][field] ?? 1) * mix[biome];
    return sum;
  }

  // Where the middle of a region really lies
  function middleOf(cx, cy) {
    const site = siteAt(cx, cy);
    let x = site.x, y = site.y;
    for (let i = 0; i < 6; i++) [x, y] = [site.x - bendX(y), site.y - bendY(x)];
    return { x, y, biome: site.biome };
  }

  // Centre of the closest region of a biome
  function nearest(biome, x, y) {
    let best = null;
    const cx = Math.round(x / SITE), cy = Math.round(y / SITE);
    for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
      const s = middleOf(cx + i, cy + j);
      if (s.biome === biome && (!best || Math.hypot(s.x - x, s.y - y) < Math.hypot(best.x - x, best.y - y))) best = s;
    }
    return best;
  }

  const api = { BIOMES, SITE, hash, middleOf, mixAt, idAt, at: (x, y) => BIOMES[idAt(x, y)], valueAt, nearest, pick };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Biomes = api;
})(typeof window !== 'undefined' ? window : globalThis);

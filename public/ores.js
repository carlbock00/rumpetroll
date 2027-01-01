// Ore fields. In every stretch of the sea there is one place where iron lies in the floor, in bands of rust and
// black stone. Drill cells that stand above it bring it up, the faster the better the spot. It never runs out, but
// there is only so much room. The Iron Sea is the richest. Beside each there is a bloom vent, so a base can live there.
// Most fields belong to somebody: wild colonies have settled there (wild.js on the server). Where they are and how strong
// those are is worked out from the place alone.
// Shared by server and browsers.
(function (root) {
  const isServer = typeof module !== 'undefined' && module.exports;
  const Landmarks = isServer ? require('./landmarks') : root.Landmarks, Terrain = isServer ? require('./terrain') : root.Terrain, Biomes = isServer ? require('./biomes') : root.Biomes;
  const { floor, hypot, cos, sin, PI, max, min, imul } = Math, TAU = PI * 2;

  const STRETCH = 5200;                  // One in each square of this size
  const FROM_START = 2600;               // None closer than this to where colonies begin
  const WIDE = 250;                      // How far it reaches from its middle
  const ROOM = 360;                      // No rock and no other place this close
  const RICH = { iron: 1.5 };            // How much faster ore comes up in some waters
  const LEAST = 0.12;                    // A spot poorer than this is none
  const MOST_LEVEL = 9, FURTHER = 4000;  // Wild colonies get stronger by a level every so many pixels from the start

  // Always the same numbers for the same stretch
  function dice(sx, sy) {
    let s = imul(sx, 374761393) ^ imul(sy, 668265263) ^ 0x5bd1e995;
    return () => {
      s = s + 0x6D2B79F5 | 0;
      let t = imul(s ^ s >>> 15, 1 | s);
      t = t + imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  // No two that are anywhere near each other are called the same
  const NAMES = [['Rust', 'Ember', 'Grim', 'Cinder', 'Dusk', 'Iron', 'Slag', 'Ochre', 'Ash', 'Copper', 'Thorn', 'Red', 'Hollow', 'Umber', 'Silent', 'Scarlet', 'Murk', 'Smoke', 'Crooked', 'Old', 'Burnt', 'Deep', 'Sable', 'Bitter'],
    ['Brood', 'Choir', 'Maw', 'Court', 'Kin', 'Hive', 'Order', 'Nest', 'Throng', 'Coil', 'Den', 'Host', 'Clan', 'Crown', 'Pack', 'Veil', 'Horde', 'Spire', 'Shoal', 'Tide']];
  const nameOf = (sx, sy) => [sx + 11 * sy, sy + 7 * sx].map((n, i) => NAMES[i][((n % NAMES[i].length) + NAMES[i].length) % NAMES[i].length]).join(' ');
  const isOpen = (x, y) => Terrain.distanceAt(x, y) > 80 && Array.from({ length: 16 }, (_, i) => Terrain.distanceAt(x + cos(i / 8 * PI) * ROOM * (i % 2 ? 0.6 : 1), y + sin(i / 8 * PI) * ROOM * (i % 2 ? 0.6 : 1))).every(d => d > 50);
  const isFree = (x, y) => !Landmarks.landmarksNear(x, y, ROOM + 300).some(l => hypot(l.x - x, l.y - y) < (l.radius || 130) + ROOM) && !Landmarks.bloomsInNet(x, y, ROOM).length && !Landmarks.standingNear(x, y, WIDE + 30).length;
  // Its bloom vent: as close as there is water for it, and never on the ore
  function ventFor({ x, y }, roll) {
    const first = roll() * TAU;
    for (let far = 430; far <= 640; far += 42) for (let i = 0; i < 12; i++) {
      const a = first + i / 12 * TAU, p = { x: Math.round(x + cos(a) * far), y: Math.round(y + sin(a) * far) };
      if (Terrain.distanceAt(p.x, p.y) >= 88 && Terrain.freeLine(x, y, p.x, p.y, 60) && !Landmarks.landmarksNear(p.x, p.y, 400).some(l => l.kind !== 'current' && hypot(l.x - p.x, l.y - p.y) < (l.radius || 120) + 150)) return p;
    }
    return null;
  }

  const known = new Map();               // "column,row" of a stretch → its field, or null
  function inStretch(sx, sy) {
    const key = `${sx},${sy}`;
    if (known.has(key)) return known.get(key);
    const roll = dice(sx, sy), at = () => ({ x: (sx + 0.12 + 0.76 * roll()) * STRETCH, y: (sy + 0.12 + 0.76 * roll()) * STRETCH });
    let field = null, second = null;
    for (let i = 0; i < 60 && !field; i++) {  // In the Iron Sea, if it reaches into this stretch
      const p = at();
      if (hypot(p.x, p.y) < FROM_START || !isOpen(p.x, p.y) || !isFree(p.x, p.y)) continue;
      if (Biomes.idAt(p.x, p.y) === 'iron') field = p;
      else second ||= p;
      if (i > 34 && second) break;
    }
    field ||= second;
    if (field) {
      const { x, y } = field, biome = Biomes.idAt(x, y), spots = [{ x, y, r: 92 + 22 * roll() }], n = 6 + floor(roll() * 4);
      for (let i = 0; i < n; i++) { const a = i / n * TAU + roll() * 0.7, far = 88 + 74 * roll(); spots.push({ x: x + cos(a) * far, y: y + sin(a) * far, r: 50 + 34 * roll() }); }
      const level = max(1, min(MOST_LEVEL, 1 + floor(max(0, hypot(x, y) - 4200) / FURTHER) + floor(roll() * 2.4) - 1)), name = nameOf(sx, sy);
      const vent = ventFor(field, roll);
      field = { id: `ore:${key}`, kind: 'iron', x, y, seed: roll(), vent: vent && { id: `f:ore:${key}`, kind: 'bloomVent', ...vent, radius: 28, seed: floor(roll() * 1000), isLasting: true }, spots, biome, rich: RICH[biome] || 1, level, name };
    }
    if (known.size > 600) known.clear();
    known.set(key, field);
    return field;
  }
  function near(x, y, range) {
    const found = [];
    for (let i = floor((x - range) / STRETCH); i <= floor((x + range) / STRETCH); i++) for (let j = floor((y - range) / STRETCH); j <= floor((y + range) / STRETCH); j++) {
      const f = inStretch(i, j);
      if (f && hypot(f.x - x, f.y - y) <= range) found.push(f);
    }
    return found.sort((a, b) => hypot(a.x - x, a.y - y) - hypot(b.x - x, b.y - y));
  }
  function byId(id) {
    const [sx, sy] = String(id).replace(/^ore:/, '').split(',').map(Number);
    return Number.isInteger(sx) && Number.isInteger(sy) ? inStretch(sx, sy) : null;
  }
  // How good a spot is, from 0 (no ore there) to 1, and the field it belongs to
  function spotAt(x, y) {
    for (const field of near(x, y, WIDE + 20)) {
      let best = 0;
      for (const s of field.spots) best = max(best, min(1, (1 - hypot(x - s.x, y - s.y) / s.r) * 2.2));
      if (best >= LEAST) return { field, good: best };
    }
    return null;
  }
  // How fast a drill works there. 0: there is nothing to dig for
  function paceAt(x, y) { const s = spotAt(x, y); return s ? (0.5 + 0.5 * s.good) * s.field.rich : 0; }

  Landmarks.useBlooms({ near: (x, y, range) => near(x, y, range + 700).map(f => f.vent).filter(Boolean), byId: (id) => byId(id)?.vent || null });
  const api = { STRETCH, WIDE, LEAST, MOST_LEVEL, near, byId, spotAt, paceAt };
  if (isServer) module.exports = api;
  else root.Ores = api;
})(typeof window !== 'undefined' ? window : globalThis);

// The great vents. In every wide stretch of the sea one vent is the greatest, and only one colony at a time can
// hold it: the one whose Protector has settled beside it. It gives rare things to whoever holds it, and it draws
// raiders. To take it over one has to break that Protector. Which ones they are is worked out from the place
// alone. Who holds them is up to the server (vents.js). Shared by server and browsers.
(function (root) {
  const isServer = typeof module !== 'undefined' && module.exports;
  const Landmarks = isServer ? require('./landmarks') : root.Landmarks, Terrain = isServer ? require('./terrain') : root.Terrain;
  const { floor, hypot, cos, sin, PI } = Math;

  const STRETCH = 8500;                  // At most one in each square of this size
  const FROM_START = 2400;               // None closer than this to where colonies begin
  const REACH = 360;                     // A Protector this close to it, with an open bubble, holds it
  const TAKES = 60;                      // So many seconds after it has settled there
  const GIVES_EVERY = 20 * 60;           // Seconds from one gift to the next
  const KEEPS = 6;                       // So many it goes on giving while its holder is away
  const GIFTS = { pearl: 3, capsid: 3, flavin: 3, ribozyme: 2, mitochondrion: 2 }; // How often each of them comes
  const RICH = 2;                        // Times the plankton that other vents have for collar cells

  // Somewhere beside it there has to be room for a Protector
  const roomAt = (l) => Array.from({ length: 12 }, (_, i) => Terrain.distanceAt(l.x + cos(i / 6 * PI) * 250, l.y + sin(i / 6 * PI) * 250)).filter(d => d > 80).length;
  const known = new Map();               // "column,row" of a stretch → its great vent, or null
  function inStretch(sx, sy) {
    const key = `${sx},${sy}`;
    if (known.has(key)) return known.get(key);
    const all = Landmarks.landmarksNear((sx + 0.5) * STRETCH, (sy + 0.5) * STRETCH, STRETCH / 2)
      .filter(l => l.kind === 'vent' && floor(l.x / STRETCH) === sx && floor(l.y / STRETCH) === sy && hypot(l.x, l.y) > FROM_START && roomAt(l) >= 4);
    const great = all.sort((a, b) => b.seed - a.seed)[0] || null;
    if (known.size > 400) known.clear();
    known.set(key, great);
    return great;
  }
  const isGreat = (l) => l.kind === 'vent' && inStretch(floor(l.x / STRETCH), floor(l.y / STRETCH))?.id === l.id;
  function near(x, y, range) {
    const found = [];
    for (let i = floor((x - range) / STRETCH); i <= floor((x + range) / STRETCH); i++) for (let j = floor((y - range) / STRETCH); j <= floor((y + range) / STRETCH); j++) {
      const l = inStretch(i, j);
      if (l && hypot(l.x - x, l.y - y) <= range) found.push(l);
    }
    return found.sort((a, b) => hypot(a.x - x, a.y - y) - hypot(b.x - x, b.y - y));
  }
  function byId(id) {
    const [cx, cy] = String(id).split(',').map(Number), l = Number.isInteger(cx) && Number.isInteger(cy) ? Landmarks.landmarkInCell(cx, cy) : null;
    return l && isGreat(l) ? l : null;
  }
  const isIn = (l, c) => hypot(c.x - l.x, c.y - l.y) <= REACH;
  const isHolding = (l, c) => !!c.hasProtector && c.circle > 40 && !(c.health <= 0) && isIn(l, c);

  Landmarks.useRichness((l) => (isGreat(l) ? RICH : 1));
  const api = { STRETCH, REACH, TAKES, GIVES_EVERY, KEEPS, GIFTS, isGreat, near, byId, isIn, isHolding };
  if (isServer) module.exports = api;
  else root.GreatVents = api;
})(typeof window !== 'undefined' ? window : globalThis);

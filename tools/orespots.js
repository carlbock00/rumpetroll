// Looks for the ore fields of all stretches where players are, and writes them down in public/orespots.js, so that
// neither the server nor a browser has to. To be run again when rocks, biomes or great structures have moved
// (test/ores.test.js says so):   node tools/orespots.js
const fs = require('node:fs');
const path = require('node:path');
const Ores = require('../public/ores');

const SIDE = 16, rows = []; // So many stretches to each side of the start: 83,000 pixels
for (let sy = -SIDE; sy <= SIDE; sy++) rows.push(Array.from({ length: 2 * SIDE + 1 }, (_, i) => Ores.lookFor(i - SIDE, sy).join()).join(' '));
fs.writeFileSync(path.join(__dirname, '..', 'public', 'orespots.js'), `// Where the ore fields lie, for the middle of the sea. Made by tools/orespots.js: don't change it by hand. What the
// numbers mean: see lookFor() in ores.js. A line for each row of stretches, from ${-SIDE} to ${SIDE}. Shared by server and browsers.
(function (root) {
  const SIDE = ${SIDE}, ROWS = [
${rows.map(row => `    '${row}'`).join(',\n')}
  ].map(row => row.split(' '));
  const api = { SIDE, of: (sx, sy) => ROWS[sy + SIDE]?.[sx + SIDE]?.split(',').map(Number) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OreSpots = api;
})(typeof window !== 'undefined' ? window : globalThis);
`);
console.log(`${rows.length ** 2} stretches, ${rows.join(' ').split(' ').filter(s => !s.endsWith(',-1') || s.split(',').length > 2).length} with ore`);

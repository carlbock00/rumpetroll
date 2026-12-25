// Paints the creatures of the loading screen (public/pictures), with the brushes of the game itself.
// To be run again when cells look different, or when others are to be shown there:
//   node tools/pictures.js
// It needs Playwright with its Chromium, which the game doesn't: npm install --no-save playwright
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('../test/helpers');

const SIZE = 380, ROOM = 350, QUALITY = 0.66; // Pixels: of the picture, and what the creature may fill of it
const TAIL = { hasCellTail: true }, STING = { hasSword: true }, SHIELD = { hasProtector: true }, job = (name) => ({ job: name });
// What one can build, from simple to grand. aim: where it looks. part: how much of the room it gets, or its corners
// would reach out of the egg. cells: [col, row, what it is, turn], see structures.js
const CREATURES = {
  darter: { aim: -0.6, cells: [[0, 0, TAIL], [0, 1, TAIL], [1, 0, STING], [1, 1]] },
  lancer: { aim: 0.35, cells: [[0, 0, TAIL], [0, 1, TAIL], [1, 0, SHIELD], [1, 1, SHIELD], [2, 0, STING], [2, 1, STING]] },
  star: { aim: -0.35, cells: [[0, 1, TAIL], [1, 1, job('power')], [2, 1, STING], [1, 0, STING, 3], [1, 2, STING, 1]] },
  serpent: { aim: 0.3, cells: [[0, 1, TAIL], [1, 1, job('storage')], [2, 1, job('power')], [2, 0, job('ribo')], [3, 0, SHIELD], [4, 0, STING]] },
  fortress: { aim: -0.2, part: 0.8, cells: [[1, 1, job('storage')], [1, 0, job('wall')], [0, 1, job('wall')], [2, 1, job('wall')], [1, 2, job('wall')], [0, 0, job('spikes')], [2, 0, job('gland')], [0, 2, job('gland')], [2, 2, job('spikes')]] },
  ark: { aim: -0.4, cells: [[0, 0, TAIL], [1, 0, job('ribo')], [2, 0, job('gland')], [3, 0, STING], [0, 1, TAIL], [1, 1, job('storage')], [2, 1, job('power')], [3, 1, SHIELD], [0, 2, TAIL], [1, 2, job('storage')], [2, 2, job('spikes')], [3, 2, STING]] }
};

(async () => {
  const server = await startServer({ env: { CHEATS: 'off' } }), browser = await chromium.launch();
  const page = await (await browser.newContext({ bypassCSP: true, viewport: { width: 900, height: 700 } })).newPage();
  await page.goto(server.url);
  await page.waitForFunction('Loading.isOver && myTadpoles.length > 0', undefined, { timeout: 60000 });
  for (const [name, { aim, part = 1, cells }] of Object.entries(CREATURES)) {
    const creatures = cells.map(([col, row, what = {}, turn = 0]) => ({ type: 'cell', radius: 30, atp: 40, food: 20, ...what, body: { id: name, col, row, turn } }));
    const picture = await page.evaluate(async ({ name, aim, creatures, SIZE, room, QUALITY }) => {
      const stage = Portraits.createStage('', () => true), { canvas } = stage;
      Object.assign(canvas.style, { position: 'fixed', left: 0, top: 0, width: `${SIZE}px`, height: `${SIZE}px`, zIndex: 9999 });
      document.body.append(canvas);
      stage.fit();
      stage.add({ name, creatures }, { x: SIZE / 2, y: SIZE / 2, wide: room, high: room, aim, ratio: 1 });
      await new Promise(done => setTimeout(done, 1500)); // Until its tails hang as they should
      // How much one sees through it takes most of the room. Nobody misses the finest shades of that
      const brush = canvas.getContext('2d'), pixels = brush.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 3; i < pixels.data.length; i += 4) pixels.data[i] = pixels.data[i] < 10 ? 0 : pixels.data[i] > 244 ? 255 : Math.round(pixels.data[i] / 20) * 20;
      brush.putImageData(pixels, 0, 0);
      const data = canvas.toDataURL('image/webp', QUALITY);
      stage.clear();
      canvas.remove();
      return data;
    }, { name, aim, creatures, SIZE, room: ROOM * part, QUALITY });
    const file = path.join(__dirname, '..', 'public', 'pictures', `${name}.webp`), bytes = Buffer.from(picture.split(',')[1], 'base64');
    fs.writeFileSync(file, bytes);
    console.log(`${name}: ${(bytes.length / 1024).toFixed(1)} KB`);
  }
  await browser.close();
  await server.stop();
  process.exit();
})().catch((error) => { console.error(error); process.exit(1); });

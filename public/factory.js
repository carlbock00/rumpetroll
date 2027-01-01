// The factory in the browser: it keeps what is in the nanotubes moving, in every picture, and counts what is made and
// used up, so that one sees what there is and how fast it comes. What turns into what, and how the tubes work, is in
// structures.js; how it looks in workshops.js and works.js. While nobody is here the server goes on with all of it
// (colonies.js). Loaded before game.js, sharing its scope.
const Factory = (() => {
  const { min, max, floor, round } = Math;
  const GOODS = Object.keys(Landmarks.ITEMS).filter(kind => Landmarks.ITEMS[kind].goods);
  const SPAN = 180, SLOT = 10;             // Rates go by the last three minutes, counted in tens of seconds

  // ---------- Moving ----------
  let tubes = [], lookedAt = -1e9, lastAt = 0;
  const roomIn = (c) => roomFor(c, 'plankton');
  // Every step of the game
  function step() {
    const now = performance.now(), passed = min(1, (now - lastAt) / 1000);
    if (passed < 1 / 40) return;           // Thirty times a second will do
    lastAt = now;
    if (!isPlaying()) return;
    if (now - lookedAt > 250) {
      lookedAt = now;
      tubes = Structures.tubesOf(myTadpoles);
      for (const c of myTadpoles) if (c.cargo?.length) Structures.emptyBelts(c, tubes);
    }
    Structures.convey(tubes.filter(t => myTadpoles.includes(t.from) && myTadpoles.includes(t.to)), passed, roomIn, heard);
  }

  // ---------- Counting ----------
  // slots: [{ at, made: { kind: n }, used: { kind: n } }], the latest last. through: tube → when something last came out of it
  const slots = [], made = {};
  function note(what, kind, n) {
    const at = floor(Date.now() / 1000 / SLOT);
    if (slots.at(-1)?.at !== at) slots.push({ at, made: {}, used: {} });
    while (slots.length && slots[0].at <= at - SPAN / SLOT) slots.shift();
    const slot = slots.at(-1);
    slot[what][kind] = (slot[what][kind] || 0) + n;
  }
  // Hears of everything that is made, used or arrives: see workStep() and convey()
  function heard(from, to, kind, n) {
    if (from && to) return;
    note(from ? 'made' : 'used', kind, n);
    if (from && kind === 'atp') Home.passed(from, null, kind, n);
  }
  let startedAt = Date.now();
  // An hour, as it went lately: { made, used }
  function rateOf(kind) {
    const at = floor(Date.now() / 1000 / SLOT), seconds = max(20, min(SPAN, (Date.now() - startedAt) / 1000)), sum = (what) => slots.reduce((n, s) => n + (s.at > at - SPAN / SLOT ? s[what][kind] || 0 : 0), 0);
    return { made: sum('made') / seconds * 3600, used: sum('used') / seconds * 3600 };
  }

  // ---------- What there is ----------
  // Goods in a base are there for everybody in its bubble. tad: who asks. Without one: all the colony has
  const isGoods = (kind) => !!Landmarks.ITEMS[kind]?.goods;
  const holders = (tad) => (tad ? [tad, ...(Home.isInBase(tad) ? Home.poolOf(tad).filter(c => c !== tad) : [])] : myTadpoles);
  const stock = (kind, tad) => holders(tad).reduce((n, c) => n + heldOf(c, kind), 0);
  // Out of the Vacuoles first, where most of it is
  function take(kind, n, tad) {
    for (const c of holders(tad).sort((a, b) => Number(b.job === 'storage') - Number(a.job === 'storage') || heldOf(b, kind) - heldOf(a, kind))) {
      const some = min(n, heldOf(c, kind));
      if (some > 0) changeItem(c, kind, -some);
      if ((n -= some) <= 0) return;
    }
  }

  // ---------- At a glance ----------
  // Below the goal, a line for each thing the factory is about: how much there is, and what comes or goes in an hour
  const LINES = ['ore', 'iron', 'lipid', 'scale'], panel = document.getElementById('stores'), number = (n) => round(n).toLocaleString('en');
  let shownKey = '';
  function show() {
    const isThere = isPlaying() && (myTadpoles.some(t => Structures.FACTORY.includes(t.job)) || GOODS.some(kind => stock(kind) > 0));
    const rows = !isThere ? [] : LINES.map(kind => ({ kind, n: stock(kind), ...rateOf(kind) })).filter(({ n, made, used }) => n >= 1 || made >= 1 || used >= 1);
    const key = rows.map(({ kind, n, made, used }) => [kind, floor(n), round(made), round(used)].join()).join(' ');
    panel.classList.toggle('hidden', !rows.length);
    if (key === shownKey) return;
    shownKey = key;
    panel.replaceChildren(...rows.map(({ kind, n, made, used }) => {
      const flow = made - used, { name } = Landmarks.ITEMS[kind], isMoving = made >= 1 || used >= 1;
      const words = Math.abs(flow) < 0.03 * max(made, used) ? 'all used' : `${flow < 0 ? '−' : '+'}${number(Math.abs(flow))}/h`;
      const row = Object.assign(document.createElement('div'), { innerHTML: `<img class="cost-icon" src="${itemIcon(kind)}" alt="${name}"><b>${number(n)}</b>${isMoving ? `<small class="${words === 'all used' ? 'even' : flow < 0 ? 'less' : ''}">${words}</small>` : ''}` });
      row.title = `${name}: ${number(n)} in all${isMoving ? `. In an hour ${number(made)} made, ${number(used)} used up` : ''}`;
      return row;
    }));
  }
  const init = () => setInterval(show, 500);
  return { GOODS, made, step, heard, rateOf, isGoods, stock, take, init };
})();

// Covers the game from the first moment on, until the sea is there and your creature in it:
// an egg in which it swims, then creatures one can build later, and beads that fill up as things
// get ready. All of it moves by itself, also while the browser is too busy for any script. Whoever logs
// in sees it once more, until the sea around the other colony is there. Loaded first of all.
const Loading = (() => {
  const byId = (id) => document.getElementById(id);
  const box = byId('loading'), text = byId('loadingText'), beads = [...box.querySelectorAll('.beads i')];
  // What has to be there, in this order, and what is said until it is. The page itself is there already
  const STEPS = [['half', 'Filling the sea'], ['scripts', 'Filling the sea'], ['graphics', 'Growing rocks and reefs'], ['creature', 'Waking your creature'], ['pictures', 'Here it comes']];
  const IN_TIME = 60, CALM = 4;      // So many pictures in a row have to come within so many ms,
  const PATIENCE = 2500;             // but nobody waits longer than this for a slow computer,
  const LONGEST = 12000;             // nor longer than this for the graphics card
  const there = new Set();
  let isOver = false, last = 0, calm = 0, readyAt = 0, startedAt = 0;

  // Who plays is asked at once, while the scripts are still on their way (see login.js)
  const session = fetch('/api/auth/session').then(answer => answer.json());
  session.catch(() => {}); // Then it is asked again

  function reach(step) {
    if (there.has(step)) return;
    there.add(step);
    beads.forEach((bead, i) => bead.classList.toggle('full', i <= there.size));
    text.textContent = STEPS.find(([name]) => !there.has(name))?.[1] || text.textContent;
  }

  // ---------- What one can build later ----------
  // Creatures come and go in turns, from simple to grand, and the tadpole comes round as well. A visitor
  // who returns sees the next ones first. They were painted beforehand (tools/pictures.js). All turns are
  // laid down far ahead, and anew whenever another picture has arrived. Each creature has a single animation
  // with all its turns in it: only then browsers go on with it by themselves while they are busy
  const LATER = ['darter', 'lancer', 'star', 'serpent', 'fortress', 'ark'], KEPT = 'loadingPicture';
  const TURN = 1500, FADE = 350, LONG = TURN + FADE, AHEAD = 28, ALL = (AHEAD + 8) * TURN; // ms, but AHEAD: turns
  const files = new URL('pictures/', document.currentScript.src), { search } = new URL(document.currentScript.src); // Kept by browsers as long as the scripts are
  const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches, tadpole = box.querySelector('.swim'), pictures = [];
  const began = performance.now(), moves = new Map(); // creature → its animations
  let from = 0, turns = [{ who: tadpole, at: -600 }]; // at: since it began. The tadpole has the first turn, a short one
  try { from = Number(localStorage.getItem(KEPT)) || 0; } catch { /* Then they always start with the same one */ }

  function animate(who) {
    const mine = turns.filter(t => t.who === who), inTime = (list) => list.filter(({ offset }) => offset >= 0 && offset <= 1), at = (ms) => ms / ALL;
    const seen = inTime(mine.flatMap(t => [[0, 0], [FADE, 1], [TURN, 1], [LONG, 0]].map(([ms, opacity]) => ({ offset: at(t.at + ms), opacity }))));
    const all = [seen];
    if (who !== tadpole && !isStill) all.push(inTime(mine.flatMap(t => [[0, 'rotate(-7deg) scale(0.88)'], [LONG, 'rotate(6deg) scale(1.03)']].map(([ms, transform]) => ({ offset: at(t.at + ms), transform })))));
    const old = moves.get(who) || [];
    moves.set(who, all.map(frames => {
      const [property] = Object.keys(frames[0]).filter(key => key !== 'offset');
      const whole = [{ ...frames[0], offset: 0 }, ...frames, { ...frames.at(-1), offset: 1 }];
      if (property === 'opacity') Object.assign(whole[0], { opacity: who === tadpole ? 1 : 0 });
      return Object.assign(who.animate(whole, { duration: ALL, fill: 'both' }), { startTime: began });
    }));
    for (const move of old) move.cancel();
  }
  function planTurns() {
    const now = performance.now() - began, begun = turns.filter(t => t.at < now + 60), last = begun.at(-1), unseen = pictures.filter(p => !begun.some(t => t.who === p));
    const first = Math.max(now + 60, last.at + TURN), next = [...unseen];
    while (next.length < AHEAD) next.push(...[tadpole, ...pictures].filter((who, i) => i || (next.at(-1) || last.who) !== who));
    turns = [...begun, ...next.map((who, i) => ({ who, at: first + i * TURN }))];
    [tadpole, ...pictures].forEach(animate);
  }
  async function fetchPicture(i) {
    const picture = Object.assign(new Image(), { alt: '', fetchPriority: i < 2 ? 'high' : 'low', src: new URL(`${LATER[(from + i) % LATER.length]}.webp${search}`, files) });
    try { await picture.decode(); } catch { return; } // It isn't worth any trouble
    return picture;
  }
  function comeIn(...arrived) {
    if (isOver || !arrived.some(Boolean)) return;
    for (const picture of arrived.filter(Boolean)) {
      box.querySelector('.later').append(picture);
      pictures.push(picture);
    }
    planTurns();
  }
  (async () => {
    comeIn(...await Promise.all([fetchPicture(0), fetchPicture(1)]));
    for (let i = 2; i < LATER.length && !isOver; i++) comeIn(await fetchPicture(i));
  })();
  function keepPlace() {
    const now = performance.now() - began, seen = new Set(turns.filter(t => t.at < now && t.who !== tadpole).map(t => t.who)).size;
    try { localStorage.setItem(KEPT, (from + seen) % LATER.length); } catch { /* As above */ }
  }

  const scripts = 41; // About as many
  let loaded = 0;
  document.addEventListener('load', (e) => { if (e.target.tagName === 'SCRIPT' && ++loaded > scripts / 2) reach('half'); }, true);
  addEventListener('load', () => setTimeout(() => {
    if (!startedAt) text.textContent = 'Something is missing. Please reload the page.';
  }, 3000));

  // With every picture of the game, until it is over
  function look() {
    if (isOver) return;
    const now = performance.now(), took = now - last;
    last = now;
    startedAt ||= now;
    reach('half');
    reach('scripts');
    if (Sea.isReady || now - startedAt > LONGEST) reach('graphics');
    if (isOnline && !isSwitching && (isDead || myTadpoles.length)) reach('creature');
    if (there.has('creature') && !readyAt) Scenery.foresee(); // What is around it comes first
    if (!there.has('graphics') || !there.has('creature')) return;
    if (!readyAt) {
      readyAt = now;
      const { x, y } = shownCreature() || camera; // The egg opens where it is
      Object.assign(camera, { x, y, targetX: x, targetY: y });
    }
    calm = took < IN_TIME && !Sea.lacks ? calm + 1 : 0; // Not as long as something is still missing in the picture
    if (calm >= CALM || (now - readyAt > PATIENCE && !Sea.lacks) || now - startedAt > LONGEST) end();
  }
  function end() {
    isOver = true;
    if (!box.classList.contains('again')) keepPlace();
    reach('pictures');
    box.classList.add('gone');
    goes = setTimeout(() => { box.hidden = true; }, 1200);
  }
  // Somebody else's colony is on its way, somewhere else in the sea
  let goes = 0;
  function again() {
    if (!isOver) return;
    clearTimeout(goes);
    for (const all of moves.values()) for (const move of all) move.cancel(); // Just the tadpole this time
    moves.clear();
    there.clear();
    isOver = false;
    readyAt = calm = 0;
    startedAt = last = performance.now();
    box.classList.remove('gone');
    box.classList.add('again');
    box.hidden = false;
    for (const step of ['half', 'scripts', 'graphics']) reach(step);
  }

  return {
    look, again, session,
    get isOver() { return isOver; },
    get isBlind() { return !readyAt && !isOver; } // Nobody sees the sea yet, so it needn't be drawn
  };
})();

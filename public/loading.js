// Covers the game from the first moment on, until the sea is there and your creature in it:
// an egg in which it swims, and beads that fill up as things get ready. All of it moves by
// itself (style.css), also while the browser is too busy for any script. Loaded first of all.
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
    if (isOnline && (isDead || myTadpoles.length)) reach('creature');
    if (!there.has('graphics') || !there.has('creature')) return;
    if (!readyAt) {
      readyAt = now;
      const { x, y } = shownCreature() || camera; // The egg opens where it is
      Object.assign(camera, { x, y, targetX: x, targetY: y });
    }
    calm = took < IN_TIME ? calm + 1 : 0;
    if (calm >= CALM || now - readyAt > PATIENCE) end();
  }
  function end() {
    isOver = true;
    reach('pictures');
    box.classList.add('gone');
    setTimeout(() => box.remove(), 1200);
  }

  return {
    look, session,
    get isOver() { return isOver; },
    get isBlind() { return !readyAt && !isOver; } // Nobody sees the sea yet, so it needn't be drawn
  };
})();

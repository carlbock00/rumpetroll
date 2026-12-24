// Is anybody at the keyboard? Once nothing has been touched for a while, our creatures swim about
// a little by themselves (idling.js), until somebody is back. Loaded before game.js, sharing its scope.
const Away = (() => {
  const AFTER = 40000;           // So long nobody has to touch anything, in ms
  const IDLE_SPEED = 1;          // Pixels per step at most
  let touchedAt = Date.now(), pointer = '';
  const homes = new Map();       // Creature → where it was when its player left (see idling.js)

  const touch = () => { touchedAt = Date.now(); homes.clear(); };
  for (const kind of ['keydown', 'pointerdown', 'wheel', 'touchstart']) addEventListener(kind, touch, { capture: true, passive: true });
  addEventListener('pointermove', ({ clientX, clientY }) => { // Browsers also say so when only the page has moved
    if (pointer !== (pointer = `${clientX},${clientY}`)) touch();
  }, { capture: true, passive: true });
  const time = () => Date.now() - touchedAt; // Since somebody was there
  const isAway = () => time() > AFTER && !isSecondaryWindow;

  // One step of a creature that has nothing to do: if nobody is there, it swims about. Returns false if it doesn't
  function idle(tad) {
    if (!isAway() || !canAct(tad) || tad.isTransforming || wasJustHit(tad, Date.now()) || tad.dash) return false;
    const at = centreOf(tad), mates = bodyOf(tad)?.mates || [tad];
    if (!homes.has(tad)) homes.set(tad, Idling.settle({ ...tad, ...at }, mates, Structures.speedOf));
    const home = homes.get(tad);
    if (!home.room || Idling.isFar(at, home)) return !homes.delete(tad); // It was led or carried away: that's its place now
    Object.assign(tad, Idling.drift({ ...at, vx: tad.vx, vy: tad.vy }, Idling.goalOf(home, clock.now()), IDLE_SPEED, 0.5));
    return true;
  }
  const isIdle = (tad) => homes.has(tad);

  return { time, isAway, idle, isIdle };
})();

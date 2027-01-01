// Is anybody at the keyboard? Once nothing has been touched for a while, our creatures swim about
// a little by themselves (idling.js), until somebody is back. And if some of them die meanwhile,
// their player is told about it later (farewell.js). Loaded before game.js, sharing its scope.
const Away = (() => {
  const AFTER = 40000;           // So long nobody has to touch anything, in ms
  const LEFT = 60000;            // After so long, whoever dies died while nobody was there
  const IDLE_SPEED = 1;          // Pixels per step at most
  let touchedAt = Date.now(), pointer = '', hasPlayed = false; // By hand: so the server knows it isn't a program that looks at every page
  const homes = new Map();       // Creature → where it was when its player left (see idling.js)

  let story = [], fallen = [];   // What happened since the last touch, as in absence.js on the server

  function touch() {
    const report = myTadpoles.length && reportOf(); // Some are still alive
    touchedAt = Date.now();
    homes.clear();
    if (fallen.length) forget();
    if (report) Farewell.show({ ...report, left: myTadpoles.length });
  }
  const forget = () => { story = []; fallen = []; };
  for (const kind of ['keydown', 'pointerdown', 'wheel', 'touchstart']) addEventListener(kind, touch, { capture: true, passive: true });
  addEventListener('pointermove', ({ clientX, clientY }) => { // Browsers also say so when only the page has moved
    if (pointer !== (pointer = `${clientX},${clientY}`)) touch();
  }, { capture: true, passive: true });
  const sayPlayed = () => { if (hasPlayed) socket.emit('touched'); };
  for (const kind of ['keydown', 'pointerdown']) addEventListener(kind, () => {
    if (hasPlayed) return;
    hasPlayed = true;
    sayPlayed();
  }, { capture: true, passive: true });
  const time = () => Date.now() - touchedAt; // Since somebody was there
  const isAway = () => time() > AFTER && !isSecondaryWindow;

  // One step of a creature that has nothing to do: if nobody is there, it swims about. Returns false if it doesn't
  function idle(tad) {
    if (!isAway() || !canAct(tad) || tad.isTransforming || wasJustHit(tad, Date.now()) || tad.dash) return false;
    const at = centreOf(tad), mates = bodyOf(tad)?.mates || [tad];
    if (!homes.has(tad)) homes.set(tad, Idling.settle({ ...tad, ...at }, mates, Structures.speedOf, (t) => t.hasProtector || Base.isOnDuty(t), Base.bubbleOf(tad, myTadpoles)));
    const home = homes.get(tad);
    if (!home.room || Idling.isFar(at, home)) return !homes.delete(tad); // It was led or carried away: that's its place now
    Object.assign(tad, Idling.drift({ ...at, vx: tad.vx, vy: tad.vy }, Idling.goalOf(home, clock.now()), IDLE_SPEED, 0.5));
    return true;
  }
  const isIdle = (tad) => homes.has(tad);

  // Who has hurt one of ours: another player, or what kind of wild creature
  function foeOf({ id, by }) {
    const other = strangers[id] || strangers[by], wild = npcs[id];
    return other ? { who: other.name } : { who: '', wild: wild?.variant || wild?.type || 'boss' };
  }
  // One of ours has died
  function lost(tad) {
    const at = Date.now(), foe = tad.hurtBy || { who: '', wild: '' }, last = story.at(-1);
    const chapter = last?.who === foe.who && last.wild === foe.wild ? last : { at, ...foe, fallen: [], times: 1 };
    if (chapter !== last) story.push(chapter);
    chapter.until = at;
    chapter.fallen.push(Structures.kindOf(tad));
    const { type, job, radius, healthLevel, strengthLevel, hasSword, hasCellTail, hasProtector, perks, body } = tad;
    fallen.push({ type, job, radius, healthLevel, strengthLevel, hasSword, hasCellTail, hasProtector, perks, body });
  }
  // What there is to tell about it, or null if somebody was there
  function reportOf() {
    if (!fallen.length || isSecondaryWindow || Date.now() - touchedAt < LEFT) return null;
    return { isHere: true, since: touchedAt, at: Date.now(), story, lost: fallen.length, fallen: fallen.slice(0, 30), had: { level: colony.level, tech: colony.tech.length } };
  }

  return { idle, isIdle, foeOf, lost, reportOf, forget };
})();

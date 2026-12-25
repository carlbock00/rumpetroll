// Who is safe, and for how long: the clock that runs down while other players can't attack a new
// colony yet, how long the shield will last while its owner is away, one word of warning for those
// who leave too early, and how a shield looks. The rules are in shield.js and night.js; what is
// still missing for a good night is the first of the badges (badges.js). Loaded before game.js,
// sharing its scope.
const Safety = (() => {
  const byId = (id) => document.getElementById(id);
  const warning = byId('nightWarning');
  const clockBox = byId('safeClock'), clockNote = byId('safeNote');
  const LONGEST = 48; // Hours. Then a colony leaves the sea until its owner is back

  const HURRY = 5 * 60000, SAY_FOR = 15000; // The clock changes its colour this long before the end, and says so this long after it, in ms

  let safeUntil = 0; // No other player can attack the colony before
  let hasWarned = false;
  // isAnew: the last colony has died. The next one has its own hour, and is told so
  function setSafeFor(ms, isAnew) {
    safeUntil = Date.now() + (ms || 0);
    if (!isAnew || !ms) return;
    showClock();
    announce(`Your new colony is safe from other players for ${Shield.BEGINNER_HOURS === 1 ? 'an hour' : `${Shield.BEGINNER_HOURS} hours`}`, 'base');
    clockBox.animate({ scale: [1, 1.16, 1], filter: ['brightness(1)', 'brightness(1.8)', 'brightness(1)'] }, { duration: 1300, easing: 'ease-out' });
  }

  // We have attacked another player: now we can be attacked as well
  function forfeit(whom) {
    safeUntil = Date.now();
    wasSafe = false;
    showClock();
    announce(`You attacked ${whom}: others can attack you now`, 'swarm');
    clockBox.animate({ scale: [1, 1.16, 1] }, { duration: 700, easing: 'ease-out' });
  }

  const shieldHours = () => (myTadpoles.some(t => t.hasProtector) ? Shield.hoursFor(Shield.holds(myTadpoles)) : 0);
  const inWords = (hours) => (hours >= LONGEST ? `${LONGEST}+ h` : hours >= 1 ? `${Math.floor(hours)} h` : `${Math.max(1, Math.round(hours * 60))} min`);

  // The moon next to the colony level: the colony has a shield for so long
  const moon = byId('moon');
  function showMoon() {
    const hours = isDead || isSecondaryWindow ? 0 : shieldHours(), text = hours ? `🌕 ${inWords(hours)}` : '';
    if (moon.textContent !== text) moon.textContent = text;
  }

  // ---------- The clock of those who are new here ----------
  let shownTime = '', wasSafe = false;
  function showClock() {
    const now = Date.now(), left = isDead || isSecondaryWindow ? 0 : safeUntil - now, isOver = left <= 0;
    if (isOver && wasSafe && !isDead) announce('Other players can attack you now', 'swarm');
    wasSafe = !isOver;
    const isShown = left > 0 || (left > -SAY_FOR && safeUntil > 0 && !isDead && !isSecondaryWindow);
    const seconds = Math.ceil(Math.max(0, left) / 1000), time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (shownTime === (shownTime = `${isShown} ${time}`)) return;
    clockBox.classList.toggle('hidden', !isShown);
    if (!isShown) return clockNote.classList.add('hidden');
    byId('safeTime').textContent = time;
    byId('safeText').textContent = isOver ? 'others can attack' : 'safe from players';
    clockBox.style.setProperty('--left', Math.min(1, left / (Shield.BEGINNER_HOURS * 3600000)));
    clockBox.classList.toggle('hurry', left < HURRY);
    clockBox.classList.toggle('over', isOver);
    if (isOver) clockNote.classList.add('hidden');
  }

  // ---------- One warning ----------
  // The pointer leaves through the top, where the tab is closed
  function warn() {
    if (hasWarned || !isPlaying() || !myTadpoles.length || Badges.isReady()) return;
    hasWarned = true;
    warning.classList.remove('hidden');
    const button = byId('goalBtn');
    button.classList.add('hinted');
    setTimeout(() => { warning.classList.add('hidden'); button.classList.remove('hinted'); }, 9000);
  }

  // ---------- Shields in the sea ----------
  const hits = new Map(); // sleeper → { at, isBroken }
  let toldAt = 0;
  // left: what it still holds, in percent
  function takeShieldHit({ id, isBroken, left }) {
    const now = Date.now(), c = npcs[id];
    hits.set(id, { at: now, isBroken });
    if (!c || (now - toldAt < 450 && !isBroken)) return;
    toldAt = now;
    spawnDamageText(c.easedX ?? c.x, (c.easedY ?? c.y) - (c.radius || 9) - 14, 0, isBroken ? 'Shield broken' : `Shield ${left}%`);
  }
  function draw() {
    const now = Date.now();
    for (const [id, hit] of hits) if (now - hit.at > 700) hits.delete(id);
    const breath = 1 + Math.sin(now / 1100) * 0.02;
    const guarded = Object.values(npcs).filter(n => n.shield || hits.has(n.id));
    ctx.save();
    for (const n of guarded) {
      const x = n.easedX ?? n.x, y = n.easedY ?? n.y, hit = hits.get(n.id), flash = hit ? 1 - (now - hit.at) / 700 : 0;
      const r = ((n.radius || 9) + 20) * (breath + (hit?.isBroken ? (1 - flash) * 0.8 : 0)), alpha = n.shield ? 0.12 + 0.28 * n.shield : 0;
      const skin = ctx.createRadialGradient(x, y, r * 0.55, x, y, r);
      skin.addColorStop(0, 'rgba(120, 215, 255, 0)');
      skin.addColorStop(1, `rgba(120, 215, 255, ${Math.min(0.7, alpha * 0.6 + flash * 0.4)})`);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = skin;
      ctx.fill();
      ctx.strokeStyle = `rgba(190, 240, 255, ${Math.min(0.9, alpha + flash * 0.6)})`;
      ctx.lineWidth = 1.5 + flash * 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  function init() {
    clockBox.addEventListener('click', () => {
      clockBox.setAttribute('aria-expanded', !clockNote.classList.toggle('hidden'));
      clockBox.blur();
    });
    document.documentElement.addEventListener('mouseleave', (e) => { if (e.clientY <= 0) warn(); });
    Farewell.listen();
    socket.on('shieldHit', takeShieldHit);
    socket.on('safetyOver', ({ whom }) => forfeit(whom));
    setInterval(showMoon, 500);
    setInterval(showClock, 200);
  }
  return { init, draw, shieldHours, inWords, setSafeFor };
})();

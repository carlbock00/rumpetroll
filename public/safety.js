// Safe to sleep: how ready the colony is for its owner to leave (the moon below the colony tree),
// the clock that runs down while other players can't attack a new colony yet,
// one word of warning for those who leave too early, and how a shield looks. The rules are in shield.js and night.js. Loaded before game.js, sharing its scope.
const Safety = (() => {
  const byId = (id) => document.getElementById(id);
  const button = byId('nightBtn'), panel = byId('nightPanel'), warning = byId('nightWarning');
  const clockBox = byId('safeClock'), clockNote = byId('safeNote');
  const MOONS = ['🌑', '🌒', '🌓', '🌕'];
  const LONGEST = 48; // Hours. Then a colony leaves the sea until its owner is back

  const HURRY = 5 * 60000, SAY_FOR = 15000; // The clock changes its colour this long before the end, and says so this long after it, in ms

  let safeUntil = 0; // No other player can attack the colony before
  let hasWarned = false, shownKey = '';
  const setSafeFor = (ms) => { safeUntil = Date.now() + (ms || 0); };

  function goals() {
    const { NIGHT, EATS_AN_HOUR, DEFENDERS } = Shield, stored = Math.floor(Shield.holds(myTadpoles)), wanted = NIGHT * EATS_AN_HOUR;
    const fighters = myTadpoles.filter(Shield.canFight).length;
    const how = !hasTech('nucleus') ? 'Research Nucleus in the colony tree' : !myTadpoles.some(t => t.type === 'cell') ? 'First a tadpole has to become a cell'
      : !hasTech('differentiation') ? 'Research Differentiation in the colony tree' : 'Choose it for a cell under Upgrades';
    return [
      { text: 'Grow a Protector', isDone: myTadpoles.some(t => t.hasProtector), more: how },
      { text: `${DEFENDERS} creatures that can fight`, isDone: fighters >= DEFENDERS, more: `You have ${fighters}` },
      { text: `Store ${wanted} plankton`, isDone: stored >= wanted, more: `You have ${stored}. That feeds the shield for a night` }
    ];
  }
  const isReady = () => goals().every(g => g.isDone);
  const shieldHours = () => (myTadpoles.some(t => t.hasProtector) ? Shield.hoursFor(Shield.holds(myTadpoles)) : 0);
  const inWords = (hours) => (hours >= LONGEST ? `${LONGEST}+ h` : hours >= 1 ? `${Math.floor(hours)} h` : `${Math.max(1, Math.round(hours * 60))} min`);

  // ---------- The moon and what is still missing ----------
  function render() {
    const isThere = myTadpoles.length > 0 && !isSecondaryWindow && !isDead;
    button.classList.toggle('hidden', !isThere);
    if (!isThere) return toggle(false);
    const list = goals(), done = list.filter(g => g.isDone).length, hours = shieldHours();
    const label = done === 3 ? `Safe for ${inWords(hours)}` : `Safe to sleep ${done}/3`;
    const isShown = !panel.classList.contains('hidden');
    const note = [hours ? `While you are away your shield lasts ${inWords(hours)}. Then it fades.` : 'While you are away others can attack your colony. A Protector shields all of it.'];
    const key = JSON.stringify([label, isShown && [list, note]]);
    if (key === shownKey) return;
    shownKey = key;
    button.textContent = `${MOONS[done]} ${label}`;
    button.classList.toggle('safe', done === 3);
    if (!isShown) return;
    panel.replaceChildren(...list.map(g => {
      const row = Object.assign(document.createElement('p'), { className: g.isDone ? 'done' : '', textContent: `${g.isDone ? '✓' : '○'} ${g.text}` });
      if (!g.isDone) row.append(Object.assign(document.createElement('small'), { textContent: g.more }));
      return row;
    }), ...note.map(textContent => Object.assign(document.createElement('p'), { className: 'note', textContent })));
  }
  function toggle(isOpen = panel.classList.contains('hidden')) {
    panel.classList.toggle('hidden', !isOpen);
    button.setAttribute('aria-expanded', isOpen);
  }
  const isOpen = () => !panel.classList.contains('hidden');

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
    if (hasWarned || !isPlaying() || !myTadpoles.length || isReady()) return;
    hasWarned = true;
    warning.classList.remove('hidden');
    button.classList.add('hinted');
    setTimeout(() => { warning.classList.add('hidden'); button.classList.remove('hinted'); }, 9000);
  }

  // ---------- Shields in the sea ----------
  const hits = new Map(); // sleeper → { at, isBroken }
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
    button.addEventListener('click', () => { toggle(); button.blur(); render(); });
    clockBox.addEventListener('click', () => {
      clockBox.setAttribute('aria-expanded', !clockNote.classList.toggle('hidden'));
      clockBox.blur();
    });
    document.documentElement.addEventListener('mouseleave', (e) => { if (e.clientY <= 0) warn(); });
    Farewell.listen();
    socket.on('shieldHit', ({ id, isBroken }) => hits.set(id, { at: Date.now(), isBroken }));
    setInterval(render, 500);
    setInterval(showClock, 200);
  }
  return { init, draw, isReady, isOpen, setSafeFor };
})();

// Safe to sleep: how ready the colony is for its owner to leave (the moon below the colony tree),
// one word of warning for those who leave too early, the report about raids afterwards, and how a
// shield looks. The rules are in shield.js and night.js. Loaded before game.js, sharing its scope.
const Safety = (() => {
  const byId = (id) => document.getElementById(id);
  const button = byId('nightBtn'), panel = byId('nightPanel'), warning = byId('nightWarning'), reportBox = byId('raidReport');
  const MOONS = ['🌑', '🌒', '🌓', '🌕'];
  const LONGEST = 48; // Hours. Then a colony leaves the sea until its owner is back

  let safeUntil = 0; // Nobody can attack the colony before
  let hasWarned = false, shownKey = '';
  const setSafeFor = (ms) => { safeUntil = Date.now() + (ms || 0); };
  const beginnerLeft = () => Math.max(0, safeUntil - Date.now());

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
    const list = goals(), done = list.filter(g => g.isDone).length, hours = shieldHours(), beginner = beginnerLeft();
    const label = done === 3 ? `Safe for ${inWords(hours)}` : `Safe to sleep ${done}/3`;
    const isShown = !panel.classList.contains('hidden');
    const note = [beginner && `New here: nobody can attack you for ${inWords(beginner / 3600000)} more, online or not.`,
      hours ? `While you are away your shield lasts ${inWords(hours)}. Then it fades.` : 'While you are away others can attack your colony. A Protector shields all of it.'].filter(Boolean);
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

  // ---------- One warning ----------
  // The pointer leaves through the top, where the tab is closed
  function warn() {
    if (hasWarned || !isPlaying() || !myTadpoles.length || isReady()) return;
    hasWarned = true;
    warning.classList.remove('hidden');
    button.classList.add('hinted');
    setTimeout(() => { warning.classList.add('hidden'); button.classList.remove('hinted'); }, 9000);
  }

  // ---------- What happened meanwhile ----------
  const SHIELDS = { held: 'Your shield held.', broken: 'Your shield was broken.' };
  function show({ raids, by, shield, lost, made, isDestroyed }) {
    const lines = [
      raids && `${raids} raid${raids > 1 ? 's' : ''} by wild raiders`,
      by.length && `Attacked by ${by.join(', ')}`,
      SHIELDS[shield],
      lost.length ? `Lost: ${lost.join(', ')}` : !isDestroyed && 'Nobody was lost',
      made.length && `Made: ${made.join(', ')}`,
      isDestroyed && 'The colony was destroyed, and its research with it.'
    ].filter(Boolean);
    if (isDead) return byId('deathText').replaceChildren(...lines.flatMap(line => [line, document.createElement('br')]));
    byId('raidLines').replaceChildren(...lines.map(textContent => Object.assign(document.createElement('p'), { textContent })));
    reportBox.classList.remove('hidden');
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
    byId('raidClose').addEventListener('click', () => reportBox.classList.add('hidden'));
    document.documentElement.addEventListener('mouseleave', (e) => { if (e.clientY <= 0) warn(); });
    socket.on('raidReport', show);
    socket.on('shieldHit', ({ id, isBroken }) => hits.set(id, { at: Date.now(), isBroken }));
    setInterval(render, 500);
  }
  return { init, draw, isReady, isOpen, setSafeFor };
})();

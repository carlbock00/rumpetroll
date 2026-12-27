// Who is safe, and for how long: the clock that runs down while other players can't attack a new
// colony yet, how long the Protector has ATP while its owner is away, and one word of warning for
// those who leave too early. The rules are in base.js and night.js; what is still missing for a good
// night is the first of the badges (badges.js). Loaded before game.js, sharing its scope.
const Safety = (() => {
  const byId = (id) => document.getElementById(id);
  const warning = byId('nightWarning');
  const clockBox = byId('safeClock'), clockNote = byId('safeNote');
  const LONGEST = 48; // Hours. Then a colony leaves the sea until its owner is back

  const HURRY = 5 * 60000, SAY_FOR = 15000; // The clock changes its colour this long before the end, and says so this long after it, in ms

  let safeUntil = 0; // No other player can attack the colony before,
  let foes = [];     // but for those it has attacked: their names
  let hasWarned = false;
  // isAnew: the last colony has died. The next one has its own hour, and is told so
  function setSafeFor(ms, isAnew, theirs = []) {
    safeUntil = Date.now() + (ms || 0);
    foes = theirs;
    if (!isAnew || !ms) return;
    showClock();
    announce(`Your new colony is safe from other players for ${Base.BEGINNER_HOURS === 1 ? 'an hour' : `${Base.BEGINNER_HOURS} hours`}`, 'base');
    clockBox.animate({ scale: [1, 1.16, 1], filter: ['brightness(1)', 'brightness(1.8)', 'brightness(1)'] }, { duration: 1300, easing: 'ease-out' });
  }

  // We have attacked another player: that one can attack us back now, and nobody else
  function provoked(whom, all) {
    foes = all;
    showClock();
    announce(`${whom} can attack you back now`, 'swarm');
    clockBox.animate({ scale: [1, 1.16, 1] }, { duration: 700, easing: 'ease-out' });
  }
  const inList = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

  const inWords = (hours) => (hours >= LONGEST ? `${LONGEST}+ h` : hours >= 1 ? `${Math.floor(hours)} h` : `${Math.max(1, Math.round(hours * 60))} min`);

  // The moon next to the colony level: its Protector goes on for so long
  const moon = byId('moon');
  function showMoon() {
    const hours = isDead || isSecondaryWindow ? 0 : Home.hours(), text = hours ? `🌕 ${inWords(hours)}` : '';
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
    if (shownTime === (shownTime = `${isShown} ${time} ${foes}`)) return;
    clockBox.classList.toggle('hidden', !isShown);
    if (!isShown) return clockNote.classList.add('hidden');
    byId('safeTime').textContent = time;
    byId('safeText').textContent = isOver ? 'others can attack' : 'safe from players';
    byId('safeFoes').textContent = isOver || !foes.length ? '' : `except ${foes.length > 1 ? `${foes.length} players` : foes[0]}`;
    byId('safeFoesNote').textContent = foes.length ? `${inList(foes)} can.` : '';
    clockBox.style.setProperty('--left', Math.min(1, left / (Base.BEGINNER_HOURS * 3600000)));
    clockBox.classList.toggle('hurry', left < HURRY);
    clockBox.classList.toggle('over', isOver);
    if (isOver) clockNote.classList.add('hidden');
  }

  // ---------- One warning ----------
  // The pointer leaves through the top, where the tab is closed
  function warn() {
    if (hasWarned || !isPlaying() || !myTadpoles.length || Badges.isReady()) return;
    hasWarned = true;
    const { p, hours, outside } = Home.state(), n = outside.length;
    warning.textContent = !p ? 'Your colony stays in the sea while you are away, and could be destroyed.' : !hours ? 'Your Protector has no ATP. While you are away your colony could be destroyed.'
      : n ? `${n === 1 ? 'One of your creatures is' : `${n} of your creatures are`} outside the bubble. Nobody protects ${n === 1 ? 'it' : 'them'} while you are away.` : `Your Protector has ATP for ${inWords(hours)}. After that your colony could be destroyed.`;
    warning.classList.remove('hidden');
    const button = byId('goalBtn');
    button.classList.add('hinted');
    setTimeout(() => { warning.classList.add('hidden'); button.classList.remove('hinted'); }, 9000);
  }

  function init() {
    clockBox.addEventListener('click', () => {
      clockBox.setAttribute('aria-expanded', !clockNote.classList.toggle('hidden'));
      clockBox.blur();
    });
    document.documentElement.addEventListener('mouseleave', (e) => { if (e.clientY <= 0) warn(); });
    Farewell.listen();
    socket.on('foes', ({ whom, foes: all }) => provoked(whom, all));
    setInterval(showMoon, 500);
    setInterval(showClock, 200);
  }
  return { init, inWords, setSafeFor, isSafe: () => safeUntil > Date.now() };
})();

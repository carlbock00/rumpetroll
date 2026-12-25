// Some of the creatures died while their player was away: a page about it instead of a plain
// "You Died". Who they were, what happened and when (from absence.js on the server, or away.js if
// the game was open), what would have helped, and the way on. If nobody was lost, a few lines do.
// Loaded before game.js, sharing its scope.
const Farewell = (() => {
  const byId = (id) => document.getElementById(id);
  const page = byId('farewell'), go = byId('farewellGo'), nest = byId('farewellEgg'), box = byId('raidReport');
  const HOUR = 3600000, MINUTE = 60000;
  const QUIET = 3500;               // Not while somebody is at our creatures, in ms

  const newEgg = () => document.querySelector('.egg').cloneNode(true); // The one of the loading screen, see loading.js
  nest.append(newEgg());
  const isOpen = () => !page.classList.contains('hidden');
  const pictures = Portraits.createStage('', isOpen, 'rgba(178, 214, 246, 0.5)');
  byId('fallen').append(pictures.canvas);
  let shown = null, waiting = null, openedAt = 0; // Reports: the one on the page, and one that comes up once it is quiet

  // ---------- Words ----------
  function make(tag, className, ...content) {
    const e = Object.assign(document.createElement(tag), { className });
    e.append(...content.filter(c => c || c === 0));
    return e;
  }
  const bold = (text) => make('b', '', text);
  const hourOf = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s/, '\u00a0'); // Not "5:06" here and "PM" there
  const dayOf = (at) => new Date(at).setHours(0, 0, 0, 0);
  const weekday = (at) => new Date(at).toLocaleDateString('en', { weekday: 'long' });
  function moment(at) {
    const days = Math.round((dayOf(Date.now()) - dayOf(at)) / (24 * HOUR));
    return `${days === 0 ? '' : days === 1 ? 'yesterday ' : `on ${weekday(at)} `}at ${hourOf(at)}`;
  }
  const some = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
  function span(ms) {
    if (ms < 1.5 * MINUTE) return 'a minute';
    return ms < 1.5 * HOUR ? `${Math.round(ms / MINUTE)} minutes` : ms < 48 * HOUR ? some(Math.round(ms / HOUR), 'hour') : some(Math.round(ms / 24 / HOUR), 'day');
  }

  const KINDS = { tadpole: ['tadpole'], cell: ['cell'], bacteria: ['bacterium', 'bacteria'], protector: ['Protector'], sword: ['Stinger'], tail: ['Swimmer'] };
  function listOf(kinds) { // "2 cells and a Stinger"
    const counts = new Map();
    for (const kind of kinds) counts.set(kind, (counts.get(kind) || 0) + 1);
    const words = [...counts].map(([kind, n]) => {
      const [one, more = `${one}s`] = KINDS[kind] || [Structures.JOBS[kind]?.name.toLowerCase() || 'creature'];
      return n === 1 ? `a ${one}` : `${n} ${more}`;
    });
    return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0];
  }
  const WILD = {
    boss: 'A Leviathan', swarm: 'A swarm', phage: 'Phages', sentinel: 'A sentinel', dickinsonia: 'A Dickinsonia', hunter: 'A hunter', amoeba: 'An amoeba', amoebaHalf: 'An amoeba',
    amoebaQuarter: 'An amoeba', harpooner: 'A harpooner', snare: 'A grabber', burster: 'A burster', cell: 'A wild cell', tadpole: 'A wild tadpole', raider: 'Wild raiders'
  };
  // What happened in one chapter of the story
  function tell({ who, wild = 'raider', faded, held, broke, fallen, times }) {
    if (faded) return ['Your Protector ran out of ATP'];
    const name = bold(who || WILD[wild] || 'Something'), others = broke ? fallen.filter((kind, i) => kind !== 'protector' || i !== fallen.indexOf('protector')) : fallen, killed = others?.length && ` killed ${listOf(others)}`;
    if (broke) return [name, ` destroyed your Protector${killed ? ` and${killed}` : ''}`];
    const came = times > 1 ? ` came ${times} times` : who ? ' attacked' : ' came';
    if (killed) return times > 1 ? [name, `${came} and${killed}`] : [name, killed];
    return [name, `${came}. ${held ? 'Your Protector held' : 'Nobody was lost'}`];
  }
  const moodOf = (c) => (c.faded ? 'faded' : c.broke ? 'broke' : c.fallen ? 'lost' : 'held');

  function storyOf({ since, at, hours, story, isDestroyed, isHere }) {
    const rows = [];
    let day = since && dayOf(since);
    const row = (when, mood, ...words) => {
      if (day && dayOf(when) !== day) rows.push(make('li', 'day', weekday(when)));
      day = dayOf(when);
      rows.push(make('li', mood, make('time', '', hourOf(when)), make('span', '', ...words)));
    };
    if (since) row(since, 'left', isHere ? 'Your last move' : hours >= 48 ? 'You left, with a Protector that never runs out' : hours ? `You left, with ATP for ${span(hours * HOUR)}` : 'You left, without a Protector that has ATP');
    for (const c of story) row(c.at, moodOf(c), ...tell(c));
    if (isDestroyed && at) row(at, 'end', 'Nobody was left');
    return rows;
  }

  // What would have made the difference
  function adviceOf({ story, hours, isHere }) {
    if (isHere) return ['Leave everybody in the circle of a ', bold('Protector'), ' before you go. There a blow does only a tenth of the damage.'];
    if (!hours) return ['Grow a ', bold('Protector'), ' and give it ATP. Whoever sleeps in its circle takes only a tenth of the damage.'];
    if (story.some(c => c.faded) && !story.some(c => c.broke)) return ['Give your Protector more ', bold('ATP'), `, or a Powerhouse that makes it. Yours had enough for ${span(hours * HOUR)}.`];
    if (story.some(c => c.broke)) return ['Nothing protects the Protector itself. Put ', bold('walls'), ' around it, and let ', bold('guards'), ' swim there.'];
    return ['Leave everybody in the ', bold('circle'), ' of your Protector. There a blow does only a tenth of the damage.'];
  }

  // ---------- The page ----------
  // report: see absence.js. More of it: isDestroyed, at, had (what the colony had reached), left (who lives), isHere (the game was open)
  function open(report) {
    const { isDestroyed, lost = 0, since, at, had, left, isHere } = report = { story: [], ...report };
    shown = report;
    openedAt = Date.now();
    page.classList.remove('hidden', 'gone');
    page.classList.toggle('some', !isDestroyed);
    page.scrollTop = 0;
    byId('farewellTitle').textContent = isDestroyed ? 'Your colony is gone' : lost === 1 ? 'One of your creatures died' : `${lost} of your creatures died`;
    byId('farewellWhen').textContent = !isDestroyed ? `while you were away. ${left === 1 ? 'One is' : `${left} are`} still alive.`
      : !at ? 'It was destroyed while you were away.' : `The last one died ${moment(at)}${since ? `, ${span(at - since)} after ${isHere ? 'your last move' : 'you left'}` : ''}.`;
    byId('farewellFacts').replaceChildren(...(isDestroyed && had ? [
      lost && some(lost, 'creature'), `Level ${had.level}`, had.tech && `${had.tech} researched`, had.born && at - had.born > HOUR && `Lived for ${span(at - had.born)}`
    ] : []).filter(Boolean).map(fact => make('span', '', fact)));
    const kept = isDestroyed ? Badges.rowOfMine() : [];
    byId('farewellBadges').replaceChildren(...(kept.length ? [kept.length === 1 ? 'Your badge stays' : `Your ${kept.length} badges stay`, ...kept.slice(0, 8)] : []));
    const rows = storyOf(report);
    byId('farewellStory').replaceChildren(...rows);
    byId('farewellStory').parentElement.classList.toggle('hidden', !rows.length);
    byId('farewellAdvice').replaceChildren(...adviceOf(report));
    go.textContent = isDestroyed ? 'Start again' : 'Back to your colony';
    go.disabled = false;
    byId('farewellNote').textContent = isDestroyed ? `For the first ${Base.BEGINNER_HOURS === 1 ? 'hour' : `${Base.BEGINNER_HOURS} hours`}, other players can't attack you.` : '';
    paint();
    page.focus({ preventScroll: true });
  }
  function paint() {
    if (!isOpen()) return;
    pictures.fit();
    pictures.clear();
    const { clientWidth: wide, clientHeight: high } = pictures.canvas, { fallen = [] } = shown;
    if (fallen.length) pictures.add({ name: 'farewell', creatures: fallen }, { x: wide / 2, y: high / 2, wide: wide - 40, high: high - 24, aim: -Math.PI / 2, ratio: wide > 600 ? 2.2 : 1.3 });
  }
  addEventListener('resize', () => requestAnimationFrame(paint));

  // On to a new life, or back to those who are left
  function goOn() {
    if (!isOpen() || go.disabled) return;
    if (!shown.isDestroyed) return close();
    go.disabled = true;
    startAgain();
  }
  // A new creature is there: the egg opens around it
  function close() {
    if (!isOpen() || page.classList.contains('gone')) return;
    if (shown.isDestroyed) {
      const from = nest.getBoundingClientRect(), egg = page.parentElement.appendChild(make('div', 'hatching', newEgg()));
      const at = `translate(${from.left + from.width / 2 - innerWidth / 2}px, ${from.top + from.height / 2 - innerHeight / 2}px) scale(${from.width / 132})`;
      egg.animate([{ transform: at }, { transform: 'translate(0, 0) scale(1.1)', offset: 0.45, easing: 'ease-in' }, { transform: 'translate(0, 0) scale(9)', opacity: 0 }], { duration: 1500, easing: 'ease-in-out' }).onfinish = () => egg.remove();
    }
    if (shown.isDestroyed) Sound.play('hatch');
    page.classList.add('gone');
    setTimeout(() => { if (page.classList.contains('gone')) page.classList.add('hidden'); }, 1000);
    go.blur();
  }
  // It hides all of the sea, so that needn't be drawn
  const isCovering = () => isOpen() && !!shown.isDestroyed && !page.classList.contains('gone');

  // ---------- When it comes up ----------
  const isQuiet = () => !myTadpoles.some(t => Date.now() - t.lastHit < QUIET);
  function show(report) {
    if (report.isDestroyed) return open(report);
    if (report.lost) waiting = report;
    else showLines(report);
  }
  // Nobody was lost
  function showLines({ story, made }) {
    byId('raidLines').replaceChildren(...story.map(c => make('p', '', make('time', '', hourOf(c.at)), ' ', ...tell(c))),
      ...(made?.length ? [make('p', '', `Made meanwhile: ${made.map(([what, n]) => (what === 'atp' ? `${n} ATP` : countText(what, n))).join(', ')}`)] : []));
    box.classList.remove('hidden');
  }
  setInterval(() => {
    if (waiting && Loading.isOver && myTadpoles.length && isQuiet()) {
      open(waiting);
      waiting = null;
    } else if (isOpen() && !shown.isDestroyed && !isQuiet()) { // Somebody is at them again: that comes first
      if (Date.now() - openedAt < 5000) waiting = shown;
      close();
    }
  }, 300);

  go.addEventListener('click', goOn);
  byId('raidClose').addEventListener('click', () => box.classList.add('hidden'));
  addEventListener('keydown', (e) => {
    if (!isOpen() || !['Enter', 'Escape', ' '].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat && Date.now() - openedAt > 700) goOn(); // Not a key that was meant for the game
  }, true);

  const listen = () => socket.on('raidReport', show);
  return { show, close, isOpen, isCovering, listen };
})();

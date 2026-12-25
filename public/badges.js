// Badges in the game: the goal that comes next (the button below the colony tree), all of them on
// a page (B), and the moment one is earned. What there is to earn is in goals.js; who has earned
// what, the server says. Loaded before game.js, sharing its scope.
const Badges = (() => {
  const { BADGES, metalOf, tiers } = Goals;
  const byId = (id) => document.getElementById(id);
  const button = byId('goalBtn'), panel = byId('goalPanel'), page = byId('pageBadges'), award = byId('award');
  const MOONS = ['🌑', '🌒', '🌓', '🌕'];
  const SHOWN_FOR = 5200, TOO_MANY = 3; // A new one is shown so long, in ms. More than so many at once are shown as one

  let mine = { earned: {}, n: {}, kinds: [] };          // As the server says
  let pinned = localStorage.getItem('goal'), next = ''; // The goal the player has chosen, and the one that was suggested last
  let shownKey = '';

  function make(tag, className, ...content) {
    const e = Object.assign(document.createElement(tag), { className });
    e.append(...content.filter(c => c || c === 0));
    return e;
  }
  const measure = () => Goals.measure({ creatures: myTadpoles, colony, ...mine });
  const tierOf = (id) => mine.earned[id]?.tier || 0;
  const isDone = (id) => tierOf(id) >= tiers(BADGES[id]);
  const earned = () => Object.keys(BADGES).filter(tierOf);
  const number = (n) => n.toLocaleString('en');
  const medal = (id, tier = tierOf(id)) => make('span', `medal ${metalOf(BADGES[id], tier)}`, make('i', '', BADGES[id].icon));
  const bar = (share) => { const b = make('span', 'goal-bar', make('i', '')); b.firstChild.style.width = `${share * 100}%`; return b; };

  // ---------- What comes next ----------
  // As long as this colony isn't safe, that is the goal, also for those who have the badge already.
  // Then what the player has chosen, or else whatever is closest to being done
  const isSafe = (m) => Goals.reached(BADGES.sleep, m) > 0;
  function goalOf(m) {
    if (!isSafe(m)) return 'sleep';
    if (BADGES[pinned] && !isDone(pinned)) return pinned;
    if (next && !isDone(next)) return next;
    const open = Object.keys(BADGES).filter(id => !isDone(id));
    return next = open.sort((a, b) => Goals.progress(BADGES[b], m, tierOf(b)).share - Goals.progress(BADGES[a], m, tierOf(a)).share)[0] || '';
  }
  // How to get to what is still missing for a good night
  function helpFor({ of, want }, m) {
    if (of === 'fighters') return `You have ${m.fighters}`;
    if (of === 'stored') return `You have ${m.stored}. That feeds the shield for a night`;
    return !hasTech('nucleus') ? 'Research Nucleus in the colony tree' : !m.cells ? 'First a tadpole has to become a cell'
      : !hasTech('differentiation') ? 'Research Differentiation in the colony tree' : 'Choose it for a cell under Upgrades';
  }

  function render() {
    const isThere = myTadpoles.length > 0 && !isSecondaryWindow && !isDead;
    button.classList.toggle('hidden', !isThere);
    if (!isThere) return toggle(false);
    const m = measure(), id = goalOf(m), badge = BADGES[id], isShown = isOpen(), hours = Safety.shieldHours();
    const { have, want, share, text } = badge ? Goals.progress(badge, m, id === 'sleep' ? 0 : tierOf(id)) : { have: 1, want: 1, share: 1 };
    const steps = id === 'sleep' && badge.steps.map(s => [s.text, m[s.of] >= s.want, helpFor(s, m)]);
    const key = JSON.stringify([id, have, want, earned().length, isShown && [steps, share, hours]]);
    if (key === shownKey) return;
    shownKey = key;
    button.replaceChildren(make('span', '', make('i', '', id === 'sleep' ? MOONS[have] : badge?.icon || '🏅'), ` ${badge ? badge.name : 'All badges'} `), badge ? make('span', 'count', `${number(have)}/${number(want)}`) : '');
    button.style.setProperty('--share', `${share * 100}%`);
    if (!isShown) return;
    const all = Object.assign(make('button', 'all-badges', make('span', '', 'All badges', make('span', 'key', ' (B)')), make('span', 'count', `${earned().length}/${Object.keys(BADGES).length}`)), { onclick: () => { toggle(false); showMenuPage('badges'); } });
    panel.replaceChildren(...(steps ? steps.map(([what, done, more]) => make('p', done ? 'done' : '', `${done ? '✓' : '○'} ${what}`, !done && make('small', '', more))) : badge ? [make('p', '', text), bar(share)] : []),
      make('p', 'note', hours ? `While you are away your shield lasts ${Safety.inWords(hours)}. Then it fades.` : 'While you are away others can attack your colony. A Protector shields all of it.'), all);
  }
  function toggle(open = panel.classList.contains('hidden')) {
    panel.classList.toggle('hidden', !open);
    button.setAttribute('aria-expanded', open);
  }
  const isOpen = () => !panel.classList.contains('hidden');
  const isReady = () => isSafe(measure());

  // ---------- All of them ----------
  const dayOf = (at) => new Date(at).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
  function card(badge, m) {
    const { id, name } = badge, tier = tierOf(id), all = tiers(badge), { have, want, share, text } = Goals.progress(badge, m, tier), done = tier >= all;
    const metals = all > 1 && make('span', 'metals', ...Array.from({ length: all }, (_, i) => make('i', i < tier ? metalOf(badge, i + 1) : '')));
    const e = make('button', `badge-card${tier ? ' earned' : ''}${id === pinned && !done ? ' pinned' : ''}`, medal(id),
      make('span', 'badge-words', make('b', '', name, metals), make('small', '', text), done ? make('em', '', `Earned on ${dayOf(mine.earned[id].at)}`) : make('span', 'badge-way', bar(share), make('em', '', `${number(have)}/${number(want)}`))));
    if (tier && !done) e.title = `Last earned on ${dayOf(mine.earned[id].at)}`;
    e.onclick = () => { // Another click lets go of it
      if (done) return;
      pinned = pinned === id ? '' : id;
      localStorage.setItem('goal', pinned);
      shownPage = '';
      renderPage();
    };
    return e;
  }
  let shownPage = '';
  function renderPage() {
    if (openMenuPage() !== 'badges') return void (shownPage = '');
    const m = measure(), key = JSON.stringify([mine, pinned, Object.values(BADGES).map(b => Goals.progress(b, m, tierOf(b.id)).share.toFixed(3))]);
    if (key === shownPage) return; // Rebuilding would swallow a click in progress
    shownPage = key;
    const groups = Object.groupBy ? Object.groupBy(Object.values(BADGES), b => b.group) : Object.values(BADGES).reduce((all, b) => { (all[b.group] ||= []).push(b); return all; }, {});
    page.replaceChildren(make('p', 'badges-about', make('b', '', `${earned().length} of ${Object.keys(BADGES).length}`), ' earned. They stay yours, even if your colony dies. Click one to make it your goal.'),
      ...Object.entries(groups).map(([name, list]) => make('section', '', make('h2', '', name), make('div', 'badge-cards', ...list.map(b => card(b, m))))));
  }

  // ---------- The moment ----------
  const waiting = []; // Ids of new ones, or a number of them
  let until = 0;
  function hear({ news = [], ...now }) {
    mine = now;
    shownKey = '';
    if (news.length > TOO_MANY) waiting.push(news.length);
    else waiting.push(...news);
  }
  function showNews() {
    const now = Date.now();
    if (now < until) return;
    if (!waiting.length || !Loading.isOver || Farewell.isOpen() || document.hidden) return void award.classList.remove('shown');
    const what = waiting.shift(), badge = BADGES[what], metal = badge && metalOf(badge, tierOf(what));
    award.replaceChildren(medal(badge ? what : earned().at(-1)), make('span', '', make('b', '', badge ? badge.name : `${what} badges`), make('small', '', badge && tiers(badge) > 1 ? `${metal[0].toUpperCase()}${metal.slice(1)} badge earned` : badge ? 'Badge earned' : 'earned')));
    award.classList.remove('shown');
    void award.offsetWidth; // Its animation begins anew
    award.classList.add('shown');
    Sound.play('badge');
    until = now + SHOWN_FOR;
  }

  function init() {
    button.addEventListener('click', () => { toggle(); button.blur(); render(); });
    award.addEventListener('click', () => { award.classList.remove('shown'); showMenuPage('badges'); });
    socket.on('badges', hear);
    setInterval(() => { render(); renderPage(); showNews(); }, 400);
  }
  // Those of somebody, as others see them: [{ id, tier }]
  const row = (list) => list.map(({ id, tier }) => Object.assign(medal(id, tier), { title: `${BADGES[id].name}${tiers(BADGES[id]) > 1 ? `, ${metalOf(BADGES[id], tier)}` : ''}` }));
  const rowOfMine = () => row(earned().map(id => ({ id, tier: tierOf(id) })));
  return { init, hear, isReady, isOpen, renderPage, row, rowOfMine };
})();

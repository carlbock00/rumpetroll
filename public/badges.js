// Badges in the game: the goal that comes next (the button below the colony tree), all of them on
// a page (B), and the moment one is earned. What there is to earn is in goals.js; who has earned
// what, the server says. Loaded before game.js, sharing its scope.
const Badges = (() => {
  const { BADGES, metalOf, tiers } = Goals;
  const byId = (id) => document.getElementById(id);
  const button = byId('goalBtn'), panel = byId('goalPanel'), page = byId('pageBadges'), award = byId('award');
  const MOONS = ['🌑', '🌒', '🌓', '🌔', '🌕'];
  const SHOWN_FOR = 5200, TOO_MANY = 3; // A new one is shown so long, in ms. More than so many at once are shown as one

  let mine = { earned: {}, n: {}, kinds: [] };          // As the server says
  let pinned = localStorage.getItem('goal'), next = ''; // The goal the player has chosen, and the one that was suggested last
  let shownKey = '';

  function make(tag, className, ...content) {
    const e = Object.assign(document.createElement(tag), { className });
    e.append(...content.filter(c => c || c === 0));
    return e;
  }
  const measure = () => Goals.measure({ creatures: myTadpoles, colony, isEndless: Home.state().hours === Infinity, ...mine });
  const tierOf = (id) => mine.earned[id]?.tier || 0;
  const isDone = (id) => tierOf(id) >= tiers(BADGES[id]);
  const earned = () => Object.keys(BADGES).filter(tierOf);
  const number = (n) => n.toLocaleString('en');
  const medal = (id, tier = tierOf(id)) => make('span', `medal ${metalOf(BADGES[id], tier)}`, make('i', '', BADGES[id].icon));
  const bar = (share) => { const b = make('span', 'goal-bar', make('i', '')); b.firstChild.style.width = `${share * 100}%`; return b; };

  // ---------- What comes next ----------
  // Every colony has to get safe once, and then a power supply, also of those who have these badges
  // already. Should its Protector be gone, or almost out of ATP, that comes first again. Then what the
  // player has chosen, or else whatever is closest to being done
  const LOW = 3, FIRST = ['sleep', 'power', 'iron'];
  const hasDone = (id) => !!colony.found?.includes(`goal:${id}`);
  function noteDone(m) {
    if (colonyLoadedFor !== me.name || isSecondaryWindow) return;
    for (const id of FIRST) if (!hasDone(id) && Goals.reached(BADGES[id], m)) {
      colony.found = [...(colony.found || []), `goal:${id}`];
      colonyDirty = true;
    }
  }
  function goalOf(m) {
    if (!hasDone('sleep') || !m.protectors || m.fuel < LOW) return 'sleep';
    if (!hasDone('power')) return 'power';
    if (BADGES[pinned] && !isDone(pinned)) return pinned;
    if (hasTech('ribosome') && !hasDone('iron')) return 'iron'; // Here the factory begins
    if (!tierOf('keeper')) return 'keeper'; // The first thing out there that others want as well
    if (next && !isDone(next)) return next;
    const open = Object.keys(BADGES).filter(id => !isDone(id));
    return next = open.sort((a, b) => Goals.progress(BADGES[b], m, tierOf(b)).share - Goals.progress(BADGES[a], m, tierOf(a)).share)[0] || '';
  }
  // How to get to what is still missing: words, and a button if there is something to click
  const needs = (id) => !hasTech(id) && [`Research ${COLONY_TREE[id].name}`, () => { toggle(false); showTreeNode(id); }];
  // Rare things: where the closest one is
  const isCarried = (kind) => myTadpoles.some(t => heldOf(t, kind));
  function leadTo(name, places) {
    const from = activeCreature() || myTadpoles[0], [place] = places.filter(o => !isBroken(o.id)).sort((a, b) => distanceBetween(a, from) - distanceBetween(b, from));
    if (!place) return announce('There is none anywhere near. Try again somewhere else', 'found');
    toggle(false);
    SeaMap.seek({ x: place.x, y: place.y, name, isOver: () => isBroken(place.id) });
  }
  const FAR = 9000;
  const toPearls = () => leadTo('Cave pearls', Terrain.geodesNear(camera.x, camera.y, FAR).filter(o => o.kind === 'pearls'));
  const toBloom = () => leadTo('Bloom vent', Landmarks.bloomsNear(camera.x, camera.y, FAR));
  const toNest = () => leadTo('Phage nest', Landmarks.objectsNear(camera.x, camera.y, FAR).filter(o => o.kind === 'spawner'));
  function helpForPowerhouse() {
    if (!isCarried('pearl')) return myTadpoles.some(t => t.type === 'tadpole') ? ['It takes a cave pearl. They lie in hollow rocks, and only a tadpole fits through the gap', 'Show the way', toPearls]
      : needs('hibernate') ? ['It takes a cave pearl out of a hollow rock, where only tadpoles get in. Brood cells bear them:', ...needs('hibernate')] : ['It takes a cave pearl out of a hollow rock, where only tadpoles get in. A brood cell bears one'];
    if (!isCarried('mitochondrion')) return ['It takes a mitochondrion: defeat all guards of a phage nest, then break it', 'Show the way', toNest];
    return ['Choose it for a cell under Upgrades. It makes 1 ATP of 2 plankton, by hand it takes 10'];
  }
  const toOre = () => { toggle(false); if (!Wild.lead()) announce('There is none anywhere near', 'found'); };
  const hasJob = (job) => myTadpoles.some(t => t.job === job);
  function helpFor({ of }, m) {
    if (of === 'minerals') return needs('minerals') || [''];
    if (of === 'fields') return ['Beat the fighters that come out, and then break its Protector', 'Show the way', toOre];
    if (of === 'smelts') return !hasJob('drill') ? ['Choose Drill for a cell under Upgrades, and bring it right above the ore'] : !hasJob('smelter') ? ['Choose Smelter for a cell close by, in the bubble of a Protector'] : ['Select the drill, click “Nanotube”, then the smelter'];
    if (of === 'forges') return isCarried('heart') ? ['You have one. Choose Forge for a cell under Upgrades'] : ['As long as you need one, a Leviathan comes by every few minutes'];
    if (of === 'scales') return [!hasJob('forge') ? 'A forge makes them' : !hasJob('press') ? 'The forge needs lipid, too: choose Lipid press for a cell' : 'Link the smelter and the lipid press to the forge'];
    const { outside } = Home.state(), n = outside.length;
    if (of === 'fighters') return [`You have ${m.fighters}`];
    if (of === 'fuel') return [m.protectors ? `It has ${m.fuel}. Select it and click “Make ATP”: ${Base.BY_HAND} plankton for each` : `${Base.BY_HAND} plankton make one, by hand`];
    if (of === 'home') return !m.protectors ? ['There a blow does only a tenth of the damage'] : n ? [`${n === 1 ? 'One is' : `${n} are`} outside`, `Call ${n === 1 ? 'it' : 'them'} home`, () => Home.callAll()] : ['It opens where the Protector stands still, once it has ATP'];
    if (of === 'farmers') return needs('filter') || (myTadpoles.some(t => t.type === 'bacteria') ? ['Select your bacterium and click “Farm”'] : !isCarried('tendril') && !myTadpoles.some(t => t.job === 'collector') ? ['A collar cell takes a tendril. Grabbers leave one when they die'] : ['Choose Collar cell for a cell under Upgrades, and bring it right above a bloom vent', 'Show the way', toBloom]);
    if (of === 'powerhouses') return needs('powerhouse') || helpForPowerhouse();
    if (of === 'supplied') return needs('nanotubes') || ['Select the collar cell, click “Nanotube”, then the Powerhouse. In the bubble its ATP is there for everybody, without a tube'];
    const fats = myTadpoles.reduce((n, t) => n + heldOf(t, 'lipid'), 0);
    return needs('nucleus') || (!m.cells ? ['First a tadpole has to become a cell'] : needs('differentiation') || (fats < 2 ? [`It takes 2 lipids${fats ? ', you have one' : ''}. Wild cells and Bells, the jellyfish, leave them`] : ['Choose it for a cell under Upgrades']));
  }
  function helpOf(step, m) {
    const [text, ...more] = helpFor(step, m), run = more.at(-1), label = more.length > 1 ? more[0] : text;
    const link = run && Object.assign(make('button', 'help-link', `${label}\u00a0→`), { onclick: (e) => { e.stopPropagation(); run(); } });
    return make('small', '', more.length === 1 ? '' : text, link && more.length > 1 ? ' ' : '', link);
  }

  // The first great vent: what one gets for it, and the way there
  function ventHelp() {
    const way = Object.assign(make('button', 'help-link', 'Show the way\u00a0→'), { onclick: (e) => { e.stopPropagation(); toggle(false); if (!Vents.lead()) announce('There is none anywhere near', 'found'); } });
    return make('p', '', 'It gives something rare every 20 minutes', ...(Vents.isKeeper(me.name) ? [] : [' ', way]));
  }

  function render() {
    const isThere = myTadpoles.length > 0 && !isSecondaryWindow && !isDead;
    button.classList.toggle('hidden', !isThere);
    if (!isThere) return toggle(false);
    const m = measure(), isShown = isOpen(), { p, hours, outside } = Home.state();
    noteDone(m);
    const id = goalOf(m), badge = BADGES[id], { have, want, share, text } = badge ? Goals.progress(badge, m, FIRST.includes(id) ? 0 : tierOf(id)) : { have: 1, want: 1, share: 1 };
    const steps = badge?.steps?.map(s => [s, m[s.of] >= s.want]), open = steps?.find(([, done]) => !done)?.[0];
    const key = JSON.stringify([id, have, want, earned().length, isShown && [steps?.map(([s, done]) => [done, done || helpFor(s, m)[0]]), id === 'keeper' && Vents.isKeeper(me.name), share, Safety.inWords(hours), outside.length]]);
    if (key === shownKey) return;
    shownKey = key;
    button.replaceChildren(make('span', '', make('i', '', id === 'sleep' ? MOONS[have] : badge?.icon || '🏅'), ` ${badge ? badge.name : 'All badges'} `), badge ? make('span', 'count', `${number(have)}/${number(want)}`) : '');
    button.style.setProperty('--share', `${share * 100}%`);
    if (!isShown) return;
    const all = Object.assign(make('button', 'all-badges', make('span', '', 'All badges', make('span', 'key', ' (B)')), make('span', 'count', `${earned().length}/${Object.keys(BADGES).length}`)), { onclick: () => { toggle(false); showMenuPage('badges'); } });
    panel.replaceChildren(...(steps ? steps.map(([s, done]) => make('p', done ? 'done' : '', `${done ? '✓' : '○'} ${s.text}`, !done && (!badge.inOrder || s === open) && helpOf(s, m))) : badge ? [make('p', '', text), ...(id === 'keeper' ? [ventHelp()] : []), bar(share)] : []),
      make('p', 'note', !p ? 'While you are away others can attack your colony. In the bubble of a Protector that does little harm.' : !hours ? 'Your Protector has no ATP, so it protects nobody.'
        : `Your Protector goes on for ${Safety.inWords(hours)}.${outside.length ? ` ${outside.length === 1 ? 'One of yours is' : `${outside.length} of yours are`} outside its bubble.` : ' Everybody is in its bubble.'}`), all);
  }
  function toggle(open = panel.classList.contains('hidden')) {
    panel.classList.toggle('hidden', !open);
    button.setAttribute('aria-expanded', open);
  }
  const isOpen = () => !panel.classList.contains('hidden');
  const isReady = () => Goals.reached(BADGES.sleep, measure()) > 0;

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
  return { init, hear, isReady, hasDone, isOpen, renderPage, row, rowOfMine };
})();

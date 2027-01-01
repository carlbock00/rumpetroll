// First steps: a few words at the spot to click, one at a time, and only once there is
// something to do there. Right at the start: how to swim, what to eat, and what to swim away
// from. Whoever finds the spot alone never sees its tip. The small × closes just this one, and the
// next comes when it is due. "Skip tips" ends them for good.
// For a new colony only. Loaded before game.js, sharing its scope.
const Tips = (() => {
  const byId = (id) => document.getElementById(id);
  const box = byId('tip'), label = byId('tipText');
  const PAUSE = 3000; // Time to find it alone, before the tip comes up
  const REST = 8000;  // After a tip that has done its work
  const WARNING = 8500; // So long one is told about wild cells
  const NUDGE = 15000;  // And about registering
  const { hypot, atan2, cos, sin, PI } = Math;
  const press = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
  const way = box.appendChild(Object.assign(document.createElement('i'), { className: 'tip-way' })); // Dots that lead to where the tip points
  const closer = Object.assign(document.createElement('button'), { className: 'close-tip', type: 'button', tabIndex: -1, title: 'Close this tip', textContent: '×' });
  closer.setAttribute('aria-label', 'Close this tip');
  const picture = Portraits.createStage('tip-picture', () => shown?.id === 'flee');
  box.firstElementChild.prepend(picture.canvas);

  const isLit = (button) => button.classList.contains('ready');
  const registerButton = () => document.querySelector('#userStatus .auth-btn');
  const isOpen = (page) => openMenuPage() === page;
  const hasResearched = () => Object.values(COLONY_TREE).some(isResearched);
  const hasCell = () => myTadpoles.some(t => t.type === 'cell' || t.isTransforming);
  const hasEaten = () => myTadpoles.some(t => t.food > 0) || colony.level > 1;

  // What comes up later in the game goes first. With a button the tip unfolds below it, otherwise it floats in the sea.
  // more: in smaller letters. pause, rest: instead of those above. isUrgent: also in the middle of a fight. node: what it is
  // about in the colony tree, shown there once that is open
  const TIPS = [
    {
      id: 'danger', text: 'It attacks you. Swim away!', at: () => menace, isUrgent: true, pause: 0,
      isDue: () => !!findMenace(), isDone: () => isExperienced() || (shown?.id === 'danger' && (performance.now() - shownAt > WARNING || (performance.now() - shownAt > 2500 && !findMenace())))
    },
    {
      id: 'flee', text: 'Wild cells attack. Swim away!', at: () => myTadpoles[0], pause: 1000,
      isDue: () => seen.includes('eat') && seen.includes('swim'), isDone: () => isExperienced() || seen.includes('danger') || (shown?.id === 'flee' && performance.now() - shownAt > WARNING)
    },
    // A guest's colony is gone with the browser. Said once there is something to lose: the first cell, or as much without
    // one. And once more when there is a lot
    {
      id: 'register', text: 'Register now to save your game', get button() { return registerButton(); }, pause: 8000,
      isDue: () => isGuest() && (hasCell() || myTadpoles.some(t => t.type === 'bacteria') || colony.level >= 8), isDone: () => hasRegistered('register')
    },
    {
      id: 'keep', text: 'Register, or you could lose all of this', get button() { return registerButton(); }, pause: 6000,
      isDue: () => isGuest() && seen.includes('register') && (Badges.hasDone('sleep') || colony.level >= 12), isDone: () => hasRegistered('keep')
    },
    {
      id: 'protector', text: 'Make this cell a Protector', button: byId('upgradeBtn'),
      isDue: () => { const c = activeCreature(); return seen.includes('sleep') && !!c && canBecomeProtector(c); },
      isDone: () => myTadpoles.some(t => t.hasProtector)
    },
    {
      id: 'feed', text: 'Its bubble lives on ATP. Make some of plankton', button: Home.button,
      isDue: () => Home.isLit() && !!shownCreature()?.hasProtector, isDone: () => myTadpoles.some(t => t.hasProtector && t.atp >= 1)
    },
    {
      id: 'home', text: 'Call everybody into the bubble', button: byId('goalBtn'),
      isDue: () => { const { hours, outside } = Home.state(); return hours > 0 && outside.length > 0; }, isDone: () => Badges.hasDone('sleep')
    },
    {
      id: 'tube', text: 'Connect it with a nanotube', button: byId('lineBtn'),
      isDue: () => Badges.hasDone('sleep') && hasTech('nanotubes') && isPartOfSupply(activeCreature()), isDone: () => Badges.hasDone('power') || myTadpoles.some(t => t.lines?.length)
    },
    {
      id: 'power', text: 'Next: let it make its own ATP', button: byId('goalBtn'),
      isDue: () => Badges.hasDone('sleep'), isDone: () => Badges.hasDone('power') || (Badges.hasDone('sleep') && Badges.isOpen())
    },
    {
      id: 'sleep', text: 'Make your colony safe to sleep', button: byId('goalBtn'),
      isDue: () => myTadpoles.some(t => t.type === 'cell'), isDone: () => Badges.isOpen() || Badges.isReady()
    },
    // Joining: it has to be researched, as soon as there are two cells or could be. Then the button, and then the clicks
    {
      id: 'sides', text: `${press} a side of one cell, then a side of the other`, button: byId('joinBtn'), pause: 300,
      isDue: () => !!joining, isDone: () => myTadpoles.some(t => t.body)
    },
    {
      id: 'join', text: 'Join your cells into one body', button: byId('joinBtn'),
      isDue: () => !joining && !byId('joinBtn').classList.contains('hidden'), isDone: () => myTadpoles.some(t => t.body)
    },
    {
      id: 'adhesion', text: 'Research Cell Adhesion, and your cells can join', button: byId('openTreeBtn'), node: 'adhesion',
      isDue: () => nodeState(COLONY_TREE.adhesion) === 'ready' && myTadpoles.filter(t => t.type === 'cell').length > (hasTech('fission') ? 0 : 1),
      isDone: () => hasTech('adhesion')
    },
    // How one becomes a cell: first what it takes, then what is still missing, and in the end the moment itself
    {
      id: 'evolve', text: 'A nucleotide! See what it makes of you', button: byId('evolveBtn'), pause: 900,
      isDue: () => { const t = activeCreature(); return t?.type === 'tadpole' && heldOf(t, 'nucleotide') > 0 && !isLit(byId('evolveBtn')); },
      isDone: () => hasCell() || (isOpen('evolution') && myTadpoles.some(t => heldOf(t, 'nucleotide')))
    },
    {
      id: 'cell', text: 'Now you can become a cell!', button: byId('evolveBtn'), pause: 800,
      isDue: () => activeCreature()?.type === 'tadpole' && isLit(byId('evolveBtn')), isDone: hasCell
    },
    {
      id: 'evolution', text: 'See how to become a cell', button: byId('evolveBtn'),
      isDue: () => activeCreature()?.type === 'tadpole' && (hasResearched() || colony.level > 1 || activeCreature().food >= 4),
      isDone: () => isOpen('evolution') || hasCell()
    },
    {
      id: 'room', get text() { return `A cell takes ${MITOSIS_COST} plankton: grow your storage`; }, button: byId('upgradeBtn'),
      isDue: () => { const t = activeCreature(); return seen.includes('evolution') && t?.type === 'tadpole' && isLit(byId('upgradeBtn')) && storageOf(t) < MITOSIS_COST && storedIn(t) >= storageOf(t) * 0.6; },
      isDone: () => hasCell() || myTadpoles.every(t => storageOf(t) >= MITOSIS_COST)
    },
    {
      id: 'nucleotide', text: 'Wild cells drop nucleotides', at: () => myTadpoles[0],
      isDue: () => seen.includes('evolution') && hasTech('nucleus') && canPickUp('nucleotide') && !myTadpoles.some(t => heldOf(t, 'nucleotide')),
      isDone: () => hasCell() || myTadpoles.some(t => heldOf(t, 'nucleotide')) || (shown?.id === 'nucleotide' && performance.now() - shownAt > WARNING)
    },
    { id: 'colony', text: 'Spend your DNA here', button: byId('openTreeBtn'), isDue: () => isLit(byId('openTreeBtn')), isDone: () => isOpen('colony') },
    { id: 'upgrades', text: 'Spend your plankton here', button: byId('upgradeBtn'), isDue: () => isLit(byId('upgradeBtn')), isDone: () => isOpen('upgrades') },
    { id: 'box', text: 'Drag a box around several to select them', at: () => myTadpoles[0], isDue: () => unitsOf(myTadpoles).length > 1, isDone: () => Lasso.wasUsed },
    { id: 'eat', text: `${press} plankton to eat it`, at: () => snack, pause: 600, rest: 1500, isDue: () => seen.includes('swim') && !moveTarget?.isFoodTarget && !!findSnack(), isDone: hasEaten },
    { id: 'swim', text: `${press} where you want to swim`, more: press === 'Click' && 'or use the arrow keys', at: () => goal, pause: 1500, rest: 1500, isDue: () => !!findGoal(), isDone: () => myTadpoles.some(hasOrders) || hasEaten() }
  ];
  const isGuest = () => !currentUser && !!registerButton();
  const hasRegistered = (id) => !!currentUser || (shown?.id === id && (!loginModal.classList.contains('hidden') || performance.now() - shownAt > NUDGE)); // Or knows about it now
  const isExperienced = () => colony.level > 2 || !myTadpoles.some(isPrey);
  const isPrey = (t) => t.type !== 'cell'; // Wild cells leave other cells alone
  const armour = allAbilities().find(a => a.id === 'protector');
  const canBecomeProtector = (c) => c.type === 'cell' && !missingStep(c, armour) && !closedBy(c, armour) && hasItems(c, armour.cost);
  const isPartOfSupply = (t) => !!t && (t.job === 'power' || Structures.isFarmer(t));
  const ALL = TIPS.map(tip => tip.id);

  // What this browser is done with, and whose colony that was
  let { seen = [], owner = null, version = 1 } = JSON.parse(localStorage.getItem('tips')) || {};
  const NEW = ['register', 'keep']; // Everybody gets to see these
  if (seen.length >= [5, 7, 8][version - 1] && !(version < 2 && seen.includes('sleep'))) seen = ALL.filter(id => !NEW.includes(id)); // Was done with them before there were tips about sleeping, about the box, or about wild cells
  if (version === 5 && seen.length >= 14) seen = ALL; // Or before there were more on how to become a cell
  if ((version === 6 || version === 7) && seen.length >= 18) seen = ALL; // Or on how to join
  let known = null; // The colony as of the last frame
  let shown = null, shownAt = 0, coming = null, comingSince = 0, restUntil = 0;

  function save(ids) {
    seen = ids;
    localStorage.setItem('tips', JSON.stringify({ seen, owner, version: 8 }));
  }

  // The plankton to start with: near, in open water, and no hunter around it
  const onScreen = (thing) => { const { x, y } = pageAt(thing); return [x, y]; };
  const isInView = (f) => {
    const [x, y] = onScreen(f);
    const { left, right, top, bottom } = Phone.clearing(); // Of the minimap and the buttons, with room for the text
    return x > left && x < view.screenWidth - right && y > top && y < view.screenHeight - bottom;
  };
  const isUncovered = ([x, y]) => document.elementFromPoint(x, y + 30) === canvas;
  // Somewhere close by to swim to, in open water, and rather below or above it: the words need room
  let goal = null;
  function findGoal() {
    if (goal && isInView(goal)) return goal;
    const me = myTadpoles[0], far = Phone.isSmall ? 100 : 130;
    return goal = [0.95, 2.2, -0.95, -2.2, 0.4, 2.75, 1.6].map(a => ({ x: me.x + cos(a) * far, y: me.y + sin(a) * far }))
      .find(p => isInView(p) && Terrain.freeLine(me.x, me.y, p.x, p.y, 14) && isUncovered(onScreen(p)) && !Object.values(food).some(f => hypot(f.x - p.x, f.y - p.y) < 45)) || null;
  }
  // A wild cell that has noticed one of ours, or is about to
  const NOTICED = 390, SHAKEN_OFF = 460;
  let menace = null;
  function findMenace() {
    const prey = myTadpoles.filter(isPrey), near = (n) => Math.min(...prey.map(t => distanceBetween(n, t)));
    const isAfterUs = (n, within) => n && npcs[n.id] === n && near(n) < within;
    if (isAfterUs(menace, SHAKEN_OFF)) return menace;
    return menace = Object.values(npcs).filter(n => n.type === 'cell' && !n.calm && !n.isIdlePlayer && !(n.health <= 0) && isAfterUs(n, NOTICED) && prey.some(t => Terrain.sees(n, t))).sort((a, b) => near(a) - near(b))[0] || null;
  }
  let snack = null;
  function findSnack() {
    snack = snack && food[snack.id];
    if (snack && isInView(snack)) return snack;
    const me = myTadpoles[0], away = (f, from = me) => hypot(f.x - from.x, f.y - from.y);
    const coversUs = (f) => (f.y < me.y && f.y > me.y - 110 && Math.abs(f.x - me.x) < 90 ? 300 : 0); // The words stand below it
    const hunters = Object.values(npcs).filter(npc => npc.type === 'cell' && !npc.calm);
    return snack = Object.values(food)
      .filter(f => isInView(f) && away(f) > 45 && !hunters.some(h => away(f, h) < 300) && isUncovered(onScreen(f)))
      .sort((a, b) => away(a) + coversUs(a) - away(b) - coversUs(b))[0] || null;
  }

  function show(tip) {
    shown?.button?.classList.remove('hinted');
    box.classList.remove('shown');
    shown = tip;
    if (!tip) return;
    const { id, text, more, button } = tip;
    shownAt = performance.now();
    label.textContent = text;
    if (more) label.append(Object.assign(document.createElement('small'), { textContent: more }));
    label.append(closer);
    box.dataset.tip = id;
    box.classList.toggle('afloat', !button);
    const hangs = button?.closest('#userStatus') && !Phone.isSmall; // In the row at the top there is no room to unfold: it hangs below that
    box.classList.toggle('hanging', !!hangs);
    box.style.transform = box.style.left = box.style.top = '';
    if (hangs) {
      const { left, width, bottom } = button.getBoundingClientRect(), at = left + width / 2, card = byId('statsDisplay').getBoundingClientRect();
      const middle = Math.min(at, (card.width ? card.left : innerWidth) - 108); // Not under the card beside it. The arrow still points at the button
      Object.assign(box.style, { left: `${middle}px`, top: `${bottom + 2}px` });
      box.style.setProperty('--tilt', `${Math.min(80, at - middle)}px`);
      document.body.append(box);
    } else if (button) {
      if (Phone.isSmall && !button.closest('.creature-card')) byId('actions').before(box); // The other buttons are down there
      else (button.closest('.selection-menu, .atp-more') || button).after(box);
      box.style.setProperty('--at', `${button.offsetLeft + button.offsetWidth / 2}px`); // Where it points on a phone
    }
    else document.body.append(box);
    box.getBoundingClientRect(); // So that it unfolds from here
    box.classList.add('shown');
    button?.classList.add('hinted');
    if (id !== 'flee') return;
    picture.fit(); // What it looks like, when it is angry
    picture.clear();
    picture.add({ name: 'wild', creatures: [{ type: 'cell', radius: 40, isWild: true, isSprinting: true }] }, { x: 40, y: 40, wide: 58, high: 58, aim: PI * 0.85, ratio: 1 });
  }
  // Follows what the tip is about, with dots from our creature to there, or away from there
  function follow() {
    const at = shown.at();
    if (!at) return;
    const [x, y] = onScreen(at), [mx, my] = onScreen(myTadpoles[0]), away = shown.id === 'danger';
    // It comes from outside the picture: the words are beside ours then, and the ring peeks in where it is
    const isOutside = away && !(x > 30 && x < view.screenWidth - 30 && y > 60 && y < view.screenHeight - 30), [ax, ay] = isOutside ? [mx, my] : [x, y];
    box.style.transform = `translate(${ax}px, ${ay}px)`;
    const isOverUs = !away && at !== myTadpoles[0] && Math.abs(mx - x) < 100 && my > y + 10 && my < y + 110;
    box.classList.toggle('low', isOverUs || (!isOutside && y > view.screenHeight - 150)); // No room for words below it
    box.classList.toggle('outside', isOutside);
    if (away) for (const [name, value] of [['--ring', menace.radius * 2 * view.zoom + 26], ['--x', Math.max(0, Math.min(view.screenWidth, x)) - ax], ['--y', Math.max(0, Math.min(view.screenHeight, y)) - ay]]) box.style.setProperty(name, `${isOutside || name === '--ring' ? value : 0}px`);
    const a = away ? atan2(my - y, mx - x) : atan2(y - my, x - mx), long = away ? 95 : hypot(x - mx, y - my) - 42;
    way.style.cssText = `width: ${Math.max(0, long)}px; transform: translate(${mx - ax + cos(a) * 24}px, ${my - ay + sin(a) * 24}px) rotate(${a}rad)`;
  }

  // Every frame
  function update() {
    if (seen.length >= ALL.length) return;
    if (!colonyLoadedFor || isSecondaryWindow || !myTadpoles.length) return shown && show(null);
    if (owner !== colonyLoadedFor) {
      owner = colonyLoadedFor;
      const isNew = colony.level === 1 && !hasResearched();
      save(isNew || colony === known ? seen : [...new Set([...seen, ...ALL.filter(id => !NEW.includes(id))])]); // Whoever brings a colony along has played before. Signing up keeps the same one
    }
    known = colony;
    if (shown?.node && isOpen('colony')) showTreeNode(shown.node);

    // The last of the first steps. From here on it is up to the player
    if (Badges.hasDone('power')) {
      skip();
      Vents.lead();
      return announce('Your base makes its own ATP. Now hold a great vent: the arrow shows the way', 'level');
    }

    const now = performance.now();
    for (const { id, isDone, rest = REST } of TIPS) {
      if (seen.includes(id) || !isDone()) continue;
      save([...seen, id]);
      if (shown?.id === id) restUntil = now + rest;
    }
    const isFree = !isDead && !Farewell.isOpen() && !openMenuPage(), isCalm = isFree && !myTadpoles.some(t => Date.now() - t.lastHit < 4000);
    const next = TIPS.find(tip => (tip.isUrgent ? isFree : isCalm) && !seen.includes(tip.id) && tip.isDue()) || null;
    const key = next && (next.id === 'eat' ? snack.id : next.id);
    if (key !== coming) {
      coming = key;
      comingSince = now;
      if (shown) show(null);
    }
    if (next && !shown && (next.isUrgent || now > restUntil) && now - comingSince >= (next.pause ?? PAUSE)) show(next);
    if (shown?.at) follow();
  }

  // Just this one. The others still come
  function close() {
    if (!shown) return;
    save([...seen, shown.id]);
    restUntil = performance.now() + REST;
    show(null);
  }
  function skip() {
    save(ALL);
    show(null);
  }
  const restart = () => save([]);
  const know = (ids) => save([...new Set([...seen, ...ids])]); // As if it had seen these

  byId('skipTips').addEventListener('click', (e) => {
    e.currentTarget.blur(); // Or the next Enter would press it again
    skip();
  });
  closer.addEventListener('click', (e) => {
    e.stopPropagation(); // The words lead to what they are about
    closer.blur();
    close();
  });
  label.addEventListener('click', () => shown?.button?.click());

  return { update, close, skip, restart, know };
})();

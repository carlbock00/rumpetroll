// First steps: a few words at the spot to click, one at a time, and only once there is
// something to do there. Whoever finds the spot alone never sees its tip, and "Skip tips"
// ends them for good. For a new colony only. Loaded before game.js, sharing its scope.
const Tips = (() => {
  const byId = (id) => document.getElementById(id);
  const box = byId('tip'), label = byId('tipText');
  const PAUSE = 3000; // Time to find it alone, before the tip comes up
  const REST = 8000;  // After a tip that has done its work
  const { hypot } = Math;

  const isLit = (button) => button.classList.contains('ready');
  const isOpen = (page) => openMenuPage() === page;
  const hasResearched = () => Object.values(COLONY_TREE).some(isResearched);
  const hasEaten = () => myTadpoles.some(t => t.food > 0) || colony.level > 1;

  // What comes up later in the game goes first. With a button the tip unfolds below it, otherwise it floats in the sea
  const TIPS = [
    {
      id: 'protector', text: 'Make this cell a Protector', button: byId('upgradeBtn'),
      isDue: () => { const c = selectedCreature(); return seen.includes('sleep') && !!c && canBecomeProtector(c); },
      isDone: () => myTadpoles.some(t => t.hasProtector)
    },
    {
      id: 'sleep', text: 'Make your colony safe to sleep', button: byId('goalBtn'),
      isDue: () => myTadpoles.some(t => t.type === 'cell'), isDone: () => Badges.isOpen() || Badges.isReady()
    },
    {
      id: 'evolution', text: 'See how to become a cell', button: byId('evolveBtn'),
      isDue: () => selectedCreature()?.type === 'tadpole' && hasResearched(),
      isDone: () => isOpen('evolution')
    },
    { id: 'colony', text: 'Spend your DNA here', button: byId('openTreeBtn'), isDue: () => isLit(byId('openTreeBtn')), isDone: () => isOpen('colony') },
    { id: 'upgrades', text: 'Spend your plankton here', button: byId('upgradeBtn'), isDue: () => isLit(byId('upgradeBtn')), isDone: () => isOpen('upgrades') },
    { id: 'box', text: 'Drag a box around several to select them', at: () => myTadpoles[0], isDue: () => unitsOf(myTadpoles).length > 1, isDone: () => Lasso.wasUsed },
    { id: 'eat', text: 'Click to eat', at: () => snack, isDue: () => !!findSnack(), isDone: hasEaten },
    { id: 'swim', text: 'Click to swim', at: () => myTadpoles[0], isDue: () => true, isDone: () => hypot(myTadpoles[0].vx, myTadpoles[0].vy) > 0.5 || hasEaten() }
  ];
  const armour = allAbilities().find(a => a.id === 'protector');
  const canBecomeProtector = (c) => c.type === 'cell' && !missingStep(c, armour) && !closedBy(c, armour) && hasItems(c, armour.cost);
  const ALL = TIPS.map(tip => tip.id);

  // What this browser is done with, and whose colony that was
  let { seen = [], owner = null, version = 1 } = JSON.parse(localStorage.getItem('tips')) || {};
  if (seen.length >= [5, 8][version - 1] && !(version < 2 && seen.includes('sleep'))) seen = ALL; // Was done with them before there were tips about sleeping, or about the box
  let known = null; // The colony as of the last frame
  let shown = null, coming = null, comingSince = 0, restUntil = 0;

  function save(ids) {
    seen = ids;
    localStorage.setItem('tips', JSON.stringify({ seen, owner, version: 3 }));
  }

  // The plankton to start with: near, in open water, and no hunter around it
  const onScreen = ({ x, y }) => [x - camera.x + view.width / 2, y - camera.y + view.height / 2];
  const isInView = (f) => {
    const [x, y] = onScreen(f);
    const { left, right, top, bottom } = Phone.clearing(); // Of the minimap and the buttons, with room for the text
    return x > left && x < view.width - right && y > top && y < view.height - bottom;
  };
  let snack = null;
  function findSnack() {
    snack = snack && food[snack.id];
    if (snack && isInView(snack)) return snack;
    const me = myTadpoles[0], away = (f, from = me) => hypot(f.x - from.x, f.y - from.y);
    const hunters = Object.values(npcs).filter(npc => npc.type === 'cell' && !npc.calm);
    const isUncovered = ([x, y]) => document.elementFromPoint(x, y + 30) === canvas;
    return snack = Object.values(food)
      .filter(f => isInView(f) && away(f) > 45 && !hunters.some(h => away(f, h) < 300) && isUncovered(onScreen(f)))
      .sort((a, b) => away(a) - away(b))[0] || null;
  }

  function show(tip) {
    shown?.button?.classList.remove('hinted');
    box.classList.remove('shown');
    shown = tip;
    if (!tip) return;
    const { id, text, button } = tip;
    label.textContent = text;
    box.dataset.tip = id;
    box.classList.toggle('afloat', !button);
    box.style.transform = '';
    if (button) {
      if (Phone.isSmall) byId('actions').before(box);
      else (button.closest('.selection-menu') || button).after(box);
      box.style.setProperty('--at', `${button.offsetLeft + button.offsetWidth / 2}px`); // Where it points on a phone
    }
    else document.body.append(box);
    box.getBoundingClientRect(); // So that it unfolds from here
    box.classList.add('shown');
    button?.classList.add('hinted');
  }

  // Every frame
  function update() {
    if (seen.length >= ALL.length) return;
    if (!colonyLoadedFor || isSecondaryWindow || !myTadpoles.length) return shown && show(null);
    if (owner !== colonyLoadedFor) {
      owner = colonyLoadedFor;
      const isNew = colony.level === 1 && !hasResearched();
      save(isNew || colony === known ? seen : ALL); // Whoever brings a colony along has played before. Signing up keeps the same one
    }
    known = colony;

    // The last of the first steps. From here on it is up to the player
    if (Badges.isReady()) {
      skip();
      return announce('Safe to sleep. The sea is yours', 'level');
    }

    const now = performance.now();
    for (const { id, isDone } of TIPS) {
      if (seen.includes(id) || !isDone()) continue;
      save([...seen, id]);
      if (shown?.id === id) restUntil = now + REST;
    }
    const isCalm = !isDead && !Farewell.isOpen() && !openMenuPage() && !myTadpoles.some(t => Date.now() - t.lastHit < 4000);
    const next = (isCalm && TIPS.find(tip => !seen.includes(tip.id) && tip.isDue())) || null;
    const key = next && (next.id === 'eat' ? snack.id : next.id);
    if (key !== coming) {
      coming = key;
      comingSince = now;
      if (shown) show(null);
    }
    if (next && !shown && now > restUntil && now - comingSince > PAUSE) show(next);
    if (shown?.at) box.style.transform = `translate(${onScreen(shown.at()).map(v => `${v}px`).join()})`;
  }

  function skip() {
    save(ALL);
    show(null);
  }
  const restart = () => save([]);

  byId('skipTips').addEventListener('click', (e) => {
    e.currentTarget.blur(); // Or the next Enter would press it again
    skip();
  });
  label.addEventListener('click', () => shown?.button?.click());

  return { update, skip, restart };
})();

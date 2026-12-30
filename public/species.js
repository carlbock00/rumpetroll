// The kinds of wild creatures, and the first time a colony comes across one: "... discovered"
// above its level, and a little XP. Loaded before game.js, sharing its scope.
const Species = (() => {
  // What they are called, and what finding one is worth. Little, or the first levels would come by
  // themselves: the second takes 10 XP, and in the first minutes one meets five or six of them
  const KINDS = {
    tadpole: ['Wild tadpole', 1], cell: ['Wild cell', 2], glimmer: ['Glimmer', 1], grazer: ['Grazer', 1], bell: ['Bell', 1], cleaner: ['Cleaner', 1],
    burster: ['Burster', 2], snare: ['Grabber', 2], amoeba: ['Amoeba', 2], harpooner: ['Harpooner', 2], hunter: ['Hunter', 2], swarm: ['Swarmer', 2], raider: ['Raider', 2], phage: ['Phage', 2],
    golden: ['Golden tadpole', 3], sentinel: ['Sentinel', 3], dickinsonia: ['Dickinsonia', 4], boss: ['Leviathan', 5], outrider: ['Outrider', 2], behemoth: ['Behemoth', 5]
  };
  const NEAR = 520, HIDING = 170; // It has to be this close, and in sight. Those that lie in wait closer still, in pixels
  const LOOK_EVERY = 400, SHOWN_FOR = 4200;
  const kindOf = ({ variant, type }) => (variant?.startsWith('amoeba') ? 'amoeba' : variant || type);
  const nameOf = (kind) => KINDS[kind]?.[0] || 'Creature';

  const box = document.getElementById('discovery'), waiting = [];
  let lookedAt = 0, until = 0;

  function update(now) {
    if (now > until && waiting.length) show(waiting.shift(), now);
    else if (now > until && box.classList.contains('shown')) box.classList.remove('shown');
    if (now - lookedAt < LOOK_EVERY || isSecondaryWindow || colonyLoadedFor !== me.name || !Loading.isOver) return;
    lookedAt = now;
    const tad = activeCreature() || myTadpoles[0];
    if (!tad) return;
    for (const npc of Object.values(npcs)) {
      const kind = kindOf(npc), id = `creature:${kind}`;
      if (npc.isIdlePlayer || !KINDS[kind] || hasFound(id) || npc.health <= 0) continue;
      if (distanceBetween(npc, tad) > (Wildlife.isLurking(npc) ? HIDING : NEAR) || !isOnScreen(npc) || !Terrain.sees(tad, npc)) continue;
      find(id, KINDS[kind][1]);
      waiting.push(kind);
    }
  }
  const isOnScreen = ({ x, y }) => Math.abs(x - camera.x) < view.width / 2 - 20 && Math.abs(y - camera.y) < view.height / 2 - 20;

  function show(kind, now) {
    const part = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
    box.replaceChildren(part('b', nameOf(kind)), ' discovered ', part('i', `+${KINDS[kind][1]} XP`));
    box.classList.remove('shown');
    void box.offsetWidth; // It unfolds anew
    box.classList.add('shown');
    until = now + SHOWN_FOR;
    Sound.play('found');
  }
  return { KINDS, update, nameOf, kindOf };
})();

// One of ours is attacked where nobody is looking: it calls, with its name, what is left of its health
// and an arrow that shows the way. Calmer ones only say something, as when they have arrived. A click leads there. On the maps and at the edge of the screen it is
// marked as well. Loaded before game.js, sharing its scope.
const Alerts = (() => {
  const CALLS_FOR = 7000;       // After the last blow, or its death, in ms
  const MOST = 3;               // So many at once, the newest ones
  const box = document.getElementById('alerts');
  const calls = new Map();      // Who fights together (alarmKey) → { tad, name, foe, at, isDead, row }

  // On the screen, and nothing lies over it
  const isSeen = ({ x, y }) => Math.abs(x - camera.x) < view.width / 2 + 15 && Math.abs(y - camera.y) < view.height / 2 + 15 &&
    upgradeMenu.classList.contains('hidden') && !SeaMap.isOpen;
  // Only what the colony has come across has a name
  function nameOf(foe) {
    if (!npcs[foe.id] || foe.isIdlePlayer) return foe.ownerName || foe.name || '';
    const kind = Species.kindOf(foe);
    return hasFound(`creature:${kind}`) ? Species.nameOf(kind) : '';
  }

  function raise(tad, foe) {
    if (isSecondaryWindow || isDead || isSeen(tad)) return;
    const key = alarmKey(headOf(tad)), now = Date.now();
    if (!calls.has(key)) {
      calls.set(key, { row: makeRow(key) });
      Sound.play('warn');
    }
    Object.assign(calls.get(key), { tad, name: titleOf(tad), foe: nameOf(foe), at: now, isDead: false });
  }
  // Something good. Nobody needs to hear what they see
  function tell(tad, words) {
    if (isSecondaryWindow || isDead || isSeen(tad)) return;
    const key = `says ${tad.id}`;
    if (!calls.has(key)) calls.set(key, { row: makeRow(key) });
    Object.assign(calls.get(key), { tad, name: titleOf(tad), at: Date.now(), isDead: false, words });
    Sound.play('found');
  }
  // It died of it
  function lost(tad) {
    for (const call of calls.values()) if (call.tad === tad) Object.assign(call, { isDead: true, at: Date.now() });
  }
  const isCalling = (tad) => [...calls.values()].some(call => !call.isDead && !call.words && (call.tad === tad || sameBody(call.tad, tad)));

  function goTo(key) {
    const call = calls.get(key);
    if (!call || !myTadpoles.includes(call.tad)) return;
    upgradeMenu.classList.add('hidden');
    SeaMap.close();
    window.Ranks?.toggle(false);
    moveTarget = attackTarget = null; // The others go on with what they were told
    selectGroup(call.tad);
    updateSelectionCount();
  }

  // ---------- What one sees ----------
  function makeRow(key) {
    const make = (tag, className, ...content) => { const e = Object.assign(document.createElement(tag), { className }); e.append(...content); return e; };
    const row = make('button', 'alert', make('i', 'alert-way'), make('span', '', make('b', ''), ' ', make('small', '')), make('i', 'alert-health', make('u', '')));
    row.type = 'button';
    row.onclick = () => { goTo(key); row.blur(); };
    return row;
  }
  function update() {
    const now = Date.now();
    for (const [key, call] of calls) {
      if (isDead || now - call.at > CALLS_FOR || (!call.isDead && (!myTadpoles.includes(call.tad) || isSeen(call.tad)))) calls.delete(key);
    }
    const shown = [...calls.values()].sort((a, b) => b.at - a.at).slice(0, MOST), rows = shown.map(call => call.row);
    if ([...box.children].some((row, i) => row !== rows[i]) || box.children.length !== rows.length) box.replaceChildren(...rows);
    for (const { row, tad, name, foe, isDead: died, words: said } of shown) {
      const [way, words, health] = row.children, [who, what] = words.children; // Its name, and what happens to it
      row.classList.toggle('died', died);
      row.classList.toggle('calm', !!said);
      way.style.rotate = `${Math.atan2(tad.y - camera.y, tad.x - camera.x).toFixed(2)}rad`;
      who.textContent = name;
      what.textContent = said || (died ? 'has died' : `is under attack${foe ? ` · ${foe}` : ''}`);
      health.firstChild.style.width = `${Math.round(Math.max(0, Math.min(1, tad.health / maxHealthOf(tad))) * 100)}%`;
    }
  }

  return { raise, tell, lost, isCalling, update };
})();

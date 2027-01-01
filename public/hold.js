// What the selected creature holds, as if one could look into it: every item in a place of its
// own, then the plankton as little beads, and a dot for each place that is still free. From here
// things can be dragged to others or into the water, as from the list (items.js). It is in the
// card above the buttons, or in the creature's own row where there is a list. Loaded before
// game.js, sharing its scope.
const Hold = (() => {
  const FEW = 36; // Up to so many places an item is shown as often as it is there. In larger creatures once, with a number
  const sizeOf = (room) => (room <= 14 ? 23 : room <= 24 ? 18.4 : room <= FEW ? 15.4 : room <= 80 ? 10.3 : 8.5); // Of one place, in pixels
  let inside = null, number = null, box = null, card = null;
  let shownKey = '', shownFor = null;

  // What is where: { is, kind, n }. `is` says whether a place looks as it did before
  function placesOf(tad, room) {
    const places = [], add = (kind, n, mark = '') => {
      if (room <= FEW) for (let i = 0; i < n; i++) places.push({ is: `${mark}${kind}`, kind, mark });
      else if (n) places.push({ is: `${mark}${kind}*${n}`, kind, n, mark });
    };
    const items = Object.keys(Landmarks.ITEMS).filter(kind => kind !== 'plankton');
    for (const kind of items) add(kind, heldOf(tad, kind));
    const arriving = comingTo(tad).filter(p => p.kind !== 'plankton');
    for (const { kind, n } of arriving) add(kind, n, 'coming ');
    const used = items.reduce((sum, kind) => sum + heldOf(tad, kind), 0), plankton = heldOf(tad, 'plankton');
    for (let i = 0; i < plankton; i++) places.push({ is: `bead${(i * 7 + 3) % 5}`, kind: 'plankton' });
    for (let left = room - used - plankton; left > 0; left--) places.push({ is: 'free' });
    return places;
  }
  function draw({ is, kind, n, mark }) {
    const e = document.createElement('i');
    e.dataset.is = is;
    if (!kind) return Object.assign(e, { className: 'free' });
    if (!mark) Object.assign(e.dataset, { item: kind, hint: dragHint(kind, inStacks(kind) ? Infinity : n) }, (n || inStacks(kind)) && { all: '' });
    if (kind === 'plankton') {
      e.className = 'bead';
      e.style.setProperty('--tone', PLANKTON_COLORS[Number(is.at(-1)) % PLANKTON_COLORS.length]);
      return e;
    }
    e.className = `thing ${mark || ''}${n ? 'many' : ''}`;
    e.append(Object.assign(new Image(), { src: itemIcon(kind), alt: Landmarks.ITEMS[kind].name, draggable: false }));
    if (n) {
      e.append(Object.assign(document.createElement('b'), { textContent: n }));
      e.style.setProperty('--wide', String(n).length + 3);
    }
    if (!mark) e.append(Object.assign(document.createElement('button'), { className: 'inv-drop', textContent: '×', tabIndex: -1, ariaLabel: `Drop one ${Landmarks.ITEMS[kind].name}` }));
    return e;
  }

  // Looked at every frame, so the page is only touched where something has changed
  function show(tad) {
    if ((pressedSlot || draggedItem)?.slot.closest('.hold')) return; // What is in hand must not be replaced
    const room = tad ? storageOf(tad) : 0, giving = handovers.find(h => h.from === tad && h.startedAt);
    const key = JSON.stringify([tad?.id, room, tad && carriedBy(tad), tad && comingTo(tad).map(p => [p.kind, p.n]), giving && [giving.kind, giving.startedAt], myTadpoles.length > 1]);
    if (key === shownKey) return;
    shownKey = key;
    const isSame = shownFor === tad?.id, n = tad ? storedIn(tad) : 0;
    shownFor = tad?.id;
    number.firstChild.textContent = n;
    number.lastChild.textContent = `/${room}`;
    number.title = tad ? Object.entries(carriedBy(tad)).filter(([, some]) => some > 0).map(([kind, some]) => countText(kind, some)).join(', ') || 'Empty' : '';
    box.classList.toggle('full', n >= room);
    box.style.setProperty('--place', `${sizeOf(room)}px`);
    const places = tad ? placesOf(tad, room) : [];
    places.forEach((place, i) => {
      const old = inside.children[i];
      if (old?.dataset.is === place.is) return;
      const now = draw(place);
      if (isSame && place.kind && !place.mark) now.classList.add('new'); // It pops up
      old ? old.replaceWith(now) : inside.append(now);
    });
    while (inside.children.length > places.length) inside.lastChild.remove();
    inside.querySelector('.giving')?.remove();
    if (!giving) return;
    const bar = Object.assign(document.createElement('u'), { className: 'giving' });
    bar.style.animation = `giving ${GIVE_TIME}ms linear ${giving.startedAt - Date.now()}ms both`;
    inside.querySelector(`[data-item="${giving.kind}"]`)?.append(bar);
  }

  function build(into) {
    box = into;
    card = box.parentElement;
    box.innerHTML = `<div class="hold-head"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2c5 0 8.8 3.6 8.8 8.7 0 5.3-3.8 8.9-8.8 8.9s-8.8-3.6-8.8-8.9c0-5.1 3.8-8.7 8.8-8.7Z"/><circle cx="9.200" cy="10" r="2.500"/><circle cx="14.700" cy="9.400" r="1.700"/><circle cx="12.800" cy="14.700" r="2.900"/></svg><span>Storage</span><b><span></span><small></small></b></div><div class="inside"></div>`;
    inside = box.lastChild;
    number = box.querySelector('b');
    handleSlots(inside, shownCreature);
    inside.addEventListener('animationend', (e) => e.target.classList.remove('new')); // Or it would pop up again wherever this goes
  }
  // Into the selected creature's row (items.js), or back into the card
  function moveTo(row) {
    (row || card).append(box);
    shownKey = ''; // What is running in it starts over there
  }
  return { build, show, moveTo };
})();

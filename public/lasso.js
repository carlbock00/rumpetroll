// Dragging across the water draws a box, and lets go of it around everyone who is meant: all own
// creatures inside are selected, and of a joined one the cells inside are picked (groups.js). Only
// once there is more than one. With shift they come on top of those selected already. A click, or a tap, remains what it was. Loaded before game.js, sharing its scope.
const Lasso = (() => {
  const FROM = 9, FINGER = 16; // So far the pointer has to go before it is no click any more, in pixels
  const sea = document.getElementById('gameCanvas');
  const box = Object.assign(document.createElement('div'), { className: 'lasso hidden' });
  document.body.append(box);
  let wasUsed = false; // Then nobody has to be told about it any more
  let start = null, isOut = false, wasOut = false; // start: { x, y, pointer, was, before }: pressed there, with these selected, and these to be kept. Both { picked, all }: ids

  const isAllowed = () => myTadpoles.length > 1 && !isDead && !isSecondaryWindow && !fullMapVisible && !waitingForSupportTarget && !joining && !lining && !draggedItem;
  function begin(e) {
    wasOut = false;
    if (e.button !== 0 || !e.isPrimary || !isAllowed()) return void (start = null);
    const { map } = Phone;
    if (e.clientX < map.x + map.side && e.clientY < map.y + map.side) return; // That is the small map
    const was = { picked: [...pickedIds], all: [...selectedTadpoles] };
    start = { x: e.clientX, y: e.clientY, pointer: e.pointerId, was, before: e.shiftKey ? was : { picked: [], all: [] } };
  }
  function drag(e) {
    if (!start || e.pointerId !== start.pointer) return;
    if (!isAllowed()) return cancel();
    if (!isOut && Math.hypot(e.clientX - start.x, e.clientY - start.y) < (e.pointerType === 'touch' ? FINGER : FROM)) return;
    if (!isOut) sea.setPointerCapture(e.pointerId); // Also over the buttons, and outside the window
    isOut = true;
    const area = { left: Math.min(start.x, e.clientX), top: Math.min(start.y, e.clientY), right: Math.max(start.x, e.clientX), bottom: Math.max(start.y, e.clientY) };
    Object.assign(box.style, { transform: `translate(${area.left}px, ${area.top}px)`, width: `${area.right - area.left}px`, height: `${area.bottom - area.top}px` });
    box.classList.remove('hidden');
    choose(area);
  }
  // Whoever is touched by the box. They light up while it is still being drawn
  function choose({ left, top, right, bottom }) {
    const x = camera.x - view.width / 2, y = camera.y - view.height / 2, { picked, all } = start.before;
    const inside = myTadpoles.filter(tad => {
      const cx = (tad.renderX ?? tad.x) - x, cy = (tad.renderY ?? tad.y) - y, r = tad.radius * 0.6;
      return cx + r > left && cx - r < right && cy + r > top && cy - r < bottom;
    }).map(tad => tad.id);
    select({ picked: [...picked, ...inside], all });
  }
  function select({ picked, all }) {
    const now = [...new Set(picked)];
    if (now.join() === [...pickedIds].join() && all.every(id => selectedTadpoles.has(id))) return;
    const creatures = creaturesOf(now);
    selectThose(creatures, [...creaturesOf(all), ...creatures.flatMap(matesOf)]);
    updateSelectionCount();
  }
  function finish(e) {
    if (!start || e.pointerId !== start.pointer) return;
    if (!isOut) return void (start = null);
    if (!selectedTadpoles.size) return cancel(); // Nobody in it: all stays as it was
    wasUsed = true;
    moveTarget = attackTarget = null; // Each goes on with what it was told before
    close();
  }
  function cancel() {
    if (isOut) select(start.was);
    close();
  }
  function close() {
    wasOut = isOut;
    start = null;
    isOut = false;
    box.classList.add('hidden');
  }
  sea.addEventListener('pointerdown', begin);
  sea.addEventListener('pointermove', drag);
  sea.addEventListener('pointerup', finish);
  for (const event of ['pointercancel', 'blur']) addEventListener(event, cancel);
  sea.addEventListener('click', (e) => { if (wasOut) e.stopImmediatePropagation(); }, true); // Letting go is no order to swim there
  return { get wasUsed() { return wasUsed; } };
})();

// Things in the sea that explain themselves: whoever points at one, or taps it, reads a few words about it. Some of them
// can be clicked as well. Whatever is painted says where it is and what there is to say about it, anew in every
// picture. Loaded before game.js, sharing its scope.
const Hover = (() => {
  const box = Object.assign(document.createElement('div'), { id: 'hover', className: 'hover hidden' });
  document.body.append(box);
  let spots = [], last = [];      // { x, y, r, text, click }: of this picture, in the sea, and of the one before
  let pointer = null;             // Where one points, in pixels of the page. Taps stay for a moment
  let shown = null, until = 0;

  const add = (x, y, r, text, click = null) => spots.push({ x, y, r, text, click });
  const find = (x, y, more = 0) => last.filter(s => Math.hypot(s.x - x, s.y - y) < s.r + more).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0] || null;
  // Once everything is painted
  function update() {
    last = spots;
    spots = [];
    const isTap = until > 0;
    if (isTap && performance.now() > until) { until = 0; pointer = null; }
    const at = pointer && { x: (pointer.x - view.width / 2) + camera.x, y: (pointer.y - view.height / 2) + camera.y };
    const spot = at && !openMenuPage() && find(at.x, at.y, isTap ? 8 : 2);
    canvas.classList.toggle('on-spot', !!spot?.click);
    if (!spot?.text) { if (shown !== null) { shown = null; box.classList.add('hidden'); } return; }
    if (shown !== spot.text) { shown = spot.text; box.textContent = spot.text; box.classList.remove('hidden'); }
    const x = spot.x - camera.x + view.width / 2, y = spot.y - camera.y + view.height / 2, half = box.offsetWidth / 2, high = box.offsetHeight, isLow = y - spot.r - high - 14 < 0;
    box.style.transform = `translate(${Math.round(Math.max(6, Math.min(view.width - half * 2 - 6, x - half)))}px, ${Math.round(isLow ? y + spot.r + 10 : y - spot.r - high - 10)}px)`;
  }
  // Returns true if something was there to be clicked. Otherwise a tap at least shows what it is
  function press(x, y, isTouch) {
    const spot = find(x, y, isTouch ? 10 : 3);
    if (!spot) return false;
    if (spot.click) { spot.click(); return true; }
    if (isTouch && spot.text) { pointer = { x: spot.x - camera.x + view.width / 2, y: spot.y - camera.y + view.height / 2 }; until = performance.now() + 4000; return true; }
    return false;
  }
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') { until = 0; pointer = e.target === canvas ? { x: e.clientX, y: e.clientY } : null; } });
  document.addEventListener('pointerleave', () => { pointer = null; });
  return { add, update, press };
})();

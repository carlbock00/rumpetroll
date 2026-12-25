// On a small screen things are in other places: what one looks at is at the top, what one taps at
// the bottom, where the thumb is, and the sea in between is free. All that is at the bottom
// stands in one stack (#foot), so nothing can lie over anything else. The rest is in style.css,
// under body.small. Loaded before game.js, sharing its scope.
const Phone = (() => {
  const byId = (id) => document.getElementById(id);
  const small = matchMedia('(max-width: 600px), (max-height: 500px)');
  const foot = byId('foot'), actions = byId('actions');
  // From top to bottom, and where each of them is at home
  const guests = [
    [byId('alerts'), foot], [byId('chatDisplay'), foot], [document.querySelector('.bottom-stack'), foot], [byId('creatureList'), foot], [byId('goalPanel'), foot], [actions, foot], [document.querySelector('.overlay-top'), foot],
    [byId('openTreeBtn'), actions], [byId('upgradeBtn'), actions], [byId('evolveBtn'), actions], [byId('goalBtn'), actions]
  ].map(([guest, host]) => {
    const home = document.createComment(guest.id || guest.className);
    guest.before(home);
    return { guest, host, home };
  });

  function arrange() {
    document.body.classList.toggle('small', small.matches);
    for (const { guest, host, home } of guests) small.matches ? host.append(guest) : home.after(guest);
    measure();
  }
  // The small map is painted on the canvas, so it has to know as well: clear of a notch
  const map = { x: 20, y: 20, side: 150 };
  function measure() {
    const edge = getComputedStyle(foot);
    if (small.matches) Object.assign(map, { x: parseFloat(edge.paddingLeft), y: parseFloat(edge.paddingTop), side: innerHeight <= 500 ? 92 : 104 });
    else Object.assign(map, { x: 20, y: 20, side: Math.min(150, innerWidth - 248) });
    document.body.style.setProperty('--map', `${map.side}px`);
  }
  // The colony's level stands below the map and the card, whichever reaches further down
  const above = [document.querySelector('.creature-card'), byId('biomeMark')];
  const settle = new ResizeObserver(() => document.body.style.setProperty('--under', `${Math.max(...above.map(e => e.getBoundingClientRect().bottom)) + 8}px`));
  above.forEach(e => settle.observe(e));
  small.addEventListener('change', arrange);
  addEventListener('resize', measure);
  arrange();

  // Room for something in the open sea, in pixels from the edges
  const clearing = () => (small.matches ? { left: 60, right: 60, top: Math.min(230, innerHeight * 0.4), bottom: Math.min(180, innerHeight * 0.35) } : { left: 190, right: 60, top: 60, bottom: 80 });
  return { map, clearing, get isSmall() { return small.matches; } };
})();

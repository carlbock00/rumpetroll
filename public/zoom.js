// How close one looks. The picture draws back a little when there is more to see: a large creature, a
// base, somebody dangerous, several of ours at once. When it is calm again it comes closer. All of that so
// slowly that one hardly notices. Loaded before game.js, sharing its scope.
const Zoom = (() => {
  const { abs, max, min } = Math;
  const CALM = 1.05, ALONE = 1.15;      // Nothing special around, and a tadpole all by itself
  const LEAST = 0.74;                   // Further back everything would be too small
  const FURTHEST = 1120;                // Pixels of the sea from the middle to the side: further out wild creatures come and go, and nobody should see that
  const OUT = 0.85, IN = 0.42;          // How quickly it draws back, and how slowly it comes closer
  const FASTEST = 0.045;                // Of its size the picture never changes more than this in a second
  const STAYS = 2500;                   // Before it comes closer it waits, in ms: most of what goes comes back soon
  const isSteady = matchMedia('(prefers-reduced-motion: reduce)');
  const smooth = (from, to, v) => { const k = max(0, min(1, (v - from) / (to - from))); return k * k * (3 - 2 * k); };
  let aim = 1, speed = 0, lookedAt = -1e9, roomierSince = 0, last = null; // aim: where it is going

  const isFoe = (c) => c.health > 0 && !c.calm && (!c.isIdlePlayer || c.isWild) && (c.provoked || c.type === 'cell' || c.variant === 'boss');
  // How close one may look for all that matters to fit in
  function wanted() {
    const lead = activeCreature() || myTadpoles[0], W = view.screenWidth / 2, H = view.screenHeight / 2, least = min(1, max(LEAST, W / FURTHEST));
    if (!lead) return CALM;
    const mates = matesOf(lead), most = max(least, mates.length === 1 && lead.type === 'tadpole' && myTadpoles.length < 4 ? ALONE : CALM);
    let want = most;
    // x, y: how far it reaches from the middle. weight: how much it matters
    const fit = (x, y, weight = 1) => { want = min(want, most + (max(least, min(most, W / x, H / y)) - most) * weight); };
    const show = (c, room, weight) => { const r = (c.radius || 20) + room; fit(abs(c.x - camera.x) + r, abs(c.y - camera.y) + r, weight); };
    for (const c of mates) if (mates.length > 1) show(c, min(W, H) * 0.62); // A large creature with water around it
    for (const c of myTadpoles) if (selectedTadpoles.has(c.id) && distanceBetween(c, camera) < 1000) show(c, 60);
    for (const c of Object.values(npcs)) {
      if (c.variant === 'behemoth') show(c, 130, smooth(1050, 720, distanceBetween(c, camera)) * (c.calm ? 0.8 : 1)); // One wants to see all of it, at peace or not
      if (!isFoe(c) || c.variant === 'behemoth') continue;
      const far = distanceBetween(c, camera);
      if (c.variant === 'boss') show(c, 110, smooth(1300, 900, far));
      else if (far < 760) show(c, 50, smooth(760, 430, far) * (c.provoked ? 1 : 0.55));
    }
    for (const c of Object.values(strangers)) { const far = distanceBetween(c, camera); if (far < 900) show(c, 50, smooth(900, 600, far)); }
    // The bubble one is in
    const open = myTadpoles.filter(t => t.circle > 0 && distanceBetween(t, camera) < 1200);
    if (open.length) for (const part of Base.partsOf(Base.shapeOf(open))) {
      const gap = min(...part.discs.map(d => Math.hypot(d.x - camera.x, d.y - camera.y) - d.r)), weight = smooth(220, 20, gap);
      if (weight) for (const d of part.discs) fit(abs(d.x - camera.x) + d.r + 40, abs(d.y - camera.y) + d.r + 60, weight);
    }
    return want;
  }

  // Before every picture. passed: seconds since the last one
  function update(passed) {
    if (isSteady.matches || !myTadpoles.length) return set(isSteady.matches ? 1 : view.zoom);
    const now = performance.now(), hasJumped = !last || Math.hypot(camera.x - last.x, camera.y - last.y) > 1200;
    last = { x: camera.x, y: camera.y };
    if (hasJumped || now - lookedAt > 250) {
      lookedAt = now;
      const want = wanted();
      if (want < aim * 1.05) roomierSince = now; // Not every little thing is worth moving for
      if (want < aim * 0.97 || hasJumped || now - roomierSince > STAYS) aim = want;
      if (hasJumped) { speed = 0; return set(aim); }
    }
    const step = min(0.05, passed), haste = aim < view.zoom ? OUT : IN;
    speed = max(-FASTEST, min(FASTEST, speed + ((aim - view.zoom) * haste * haste - 2 * haste * speed) * step));
    set(view.zoom + speed * step);
  }
  function set(zoom) {
    view.zoom = zoom;
    view.width = view.screenWidth / zoom;
    view.height = view.screenHeight / zoom;
  }
  return { update, set, get aim() { return aim; } };
})();

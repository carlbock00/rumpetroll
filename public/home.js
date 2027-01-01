// The base in the browser: the circle a Protector opens where it stands still, the ATP it lives on
// and how one makes some by hand, what flows through nanotubes, the call that brings everybody home,
// the guards, and those who gather. The rules are in base.js. While nobody is here the server goes on with all of it
// (night.js). Loaded before game.js, sharing its scope.
const Home = (() => {
  const { hypot, atan2, sin, cos, min, max, floor, exp, PI } = Math, TAU = 2 * PI;
  const byId = (id) => document.getElementById(id);
  const SETTLES = 700, OPENS_IN = 2200, SHUTS_IN = 350; // It stands still for so long, then the circle opens. In ms
  const STILL = 0.9;             // Pixels per step: a push doesn't shut it, swimming does
  const { OUTLAW, BY_HAND, HAND_RANGE } = Base;

  // ---------- The circle ----------
  const protectors = () => myTadpoles.filter(t => t.hasProtector);
  // It stands where it was put, and has something to live on: then only an order makes it leave, no foe and no find
  function isRooted(tad) {
    const lead = unitOf(tad);
    return matesOf(lead).some(t => t.hasProtector && t.atp > 0) && !hasOrders(lead) && !hasOrders(headOf(lead)) && !dockOf(lead);
  }
  let lastAt = 0;
  // Every step
  function update() {
    const now = performance.now(), passed = min(100, now - lastAt);
    lastAt = now;
    if (isSecondaryWindow) return;
    for (const p of myTadpoles) {
      if ((p.guards || p.gathers || p.route) && (p.type !== 'tadpole' || bodyOf(p))) p.guards = p.gathers = p.route = null; // Part of a larger creature now
      if (Base.isOnDuty(p) && hasOrders(p)) orderedAt.set(p, Date.now()); // Then it goes back to its post by itself
      p.bare = Date.now() < (p.outlawUntil || 0); // For others to see
      if (!p.hasProtector) { p.circle = p.span = 0; continue; }
      const lead = anchorOf(p);
      if (hasOrders(lead) || dockOf(lead) || hypot(lead.vx, lead.vy) > STILL) p.wentAt = now;
      const isStill = now - (p.wentAt ?? -1e9) > SETTLES;
      p.open = isStill ? min(1, (p.open ?? 1) + passed / OPENS_IN) : max(0, (p.open ?? 1) - passed / SHUTS_IN);
      Structures.setCircle(p, Base.reachOf(p));
      const span = Base.spanFor(p, Vents.heldBy(p)), has = p.span || 0; // It spreads over the vent, and back again
      p.span = span > has ? min(span, has + passed * 0.24) : max(span, has - passed * 0.5);
    }
    for (const tad of returning) if (!myTadpoles.includes(tad) || !isOnTheWay(tad)) { returning.delete(tad); if (tad.type === 'bacteria') tad.isFarming = true; }
  }
  // ---------- Its wall ----------
  // It holds back whoever drifts against it, from either side. One gets through with some speed, or by
  // swimming on against it: then it stretches, tugs for a moment, and closes behind them
  const GRIP = 0.55, SLACK = 0.9; // Share of its own top speed that takes a creature through at once: one that wants to, and any
  const TUG = 300;               // Or so long it has to swim on, in ms
  const GIVES = 9;               // Pixels it stretches meanwhile
  const sides = new WeakMap();   // Who steers a creature → Map of Protector's id → { is: 1 in, -1 out, 0 in the wall, r, since }
  const presses = new Map();     // Where somebody stretches a wall: who steers it → { x, y: on the skin, depth, wide, at, shown }
  // Where it is bound for by an order, after a foe, or to fetch something. Not if it only makes room, or falls in
  function boundFor(lead) {
    if (isSteered(lead)) {
      const to = (one, other) => (keys[one] || keys[other] ? 400 : 0);
      return { x: lead.x + to('arrowright', 'd') - to('arrowleft', 'a'), y: lead.y + to('arrowdown', 's') - to('arrowup', 'w') };
    }
    const task = tasks.get(lead), dock = dockOf(lead);
    return (isOnTheWay(lead) && goalOf(lead)) || sentAt(lead) || task?.foe || task?.find?.at || (dock && (anchorOf(dock.guest) === lead ? dock.host : dock.guest)) || posts.get(lead) || null;
  }
  const press = (lead, { x, y }, depth, wide) => presses.set(lead.id, { shown: 0, ...presses.get(lead.id), x, y, depth, wide, at: performance.now() });
  const ownerOf = (p) => p.ownerName || p.playerId || '';
  // All bubbles there are, each as one shape with those it has grown together with: { key, shape, homes, nums, form }.
  // form: counts up when it moves or changes. Then nobody is held for a moment
  let walls = new Map();
  function lookAtWalls() {
    const colonies = new Map(), seen = new Map();
    for (const p of [...myTadpoles, ...Object.values(strangers), ...Object.values(npcs)]) if (p.hasProtector && p.circle > 40) colonies.set(ownerOf(p), [...(colonies.get(ownerOf(p)) || []), p]);
    for (const protectors of colonies.values()) {
      const spots = protectors.map(p => (npcs[p.id] || strangers[p.id] ? { ...placeOf(p), id: p.id, circle: p.circle, span: p.span, hasProtector: true } : p));
      for (const shape of Base.partsOf(Base.shapeOf(spots))) {
        const homes = shape.discs.map(d => d.p), key = homes.map(p => p.id).sort().join(' '), nums = homes.flatMap(p => [p.x, p.y, p.circle, p.span || 0]), old = walls.get(key);
        const hasMoved = !old || nums.some((n, i) => abs(n - old.nums[i]) > 0.75);
        seen.set(key, { key, shape, homes, nums: hasMoved ? nums : old.nums, form: hasMoved ? (old?.form || 0) + 1 : old.form });
      }
    }
    return walls = seen;
  }
  // While its bubble is up a Protector stands like a rock, and with it all that is joined to it: only its owner moves it. What else
  // has pushed, pulled or carried it in this step is taken back
  const stands = new WeakMap();  // Who steers it → { with: who is joined, x, y: the middle of them }
  const isFirm = (tad) => matesOf(tad).some(t => t.hasProtector && t.circle > 0) && isRooted(tad);
  function standFast() {
    for (const lead of unitsOf(myTadpoles)) {
      if (!isFirm(lead)) { stands.delete(lead); continue; }
      const mates = matesOf(lead), joined = mates.map(t => t.id).sort().join(' '), was = stands.get(lead);
      const x = mates.reduce((sum, t) => sum + t.x, 0) / mates.length, y = mates.reduce((sum, t) => sum + t.y, 0) / mates.length;
      lead.vx *= 0.8; lead.vy *= 0.8;      // It glides to a halt
      if (was?.with !== joined) { stands.set(lead, { with: joined, x, y }); continue; }
      was.x += lead.vx; was.y += lead.vy;
      const dx = was.x - x, dy = was.y - y;
      if (dx || dy) for (const t of mates) { t.x += dx; t.y += dy; t.renderX += dx; t.renderY += dy; }
    }
  }
  // The last thing in every step, when everybody has moved, been carried and been pushed
  function hold() {
    if (isSecondaryWindow || isDead) return;
    standFast();
    const now = performance.now();
    if (!lookAtWalls().size) return;
    const rim = (t) => min(t.radius, 30) * 0.92;
    for (const lead of unitsOf(myTadpoles)) {
      const mates = matesOf(lead), speed = topSpeedOf(lead);
      if (lead.bornFrom || Base.isOnDuty(lead) || stands.has(lead)) continue; // Guards and gatherers go in and out as they please
      let known = sides.get(lead);
      if (!known) sides.set(lead, known = new Map());
      for (const { key, shape, homes, form } of walls.values()) {
        if (homes.some(p => mates.some(t => t.id === p.id))) continue;
        let outer = null, inner = null, most = -Infinity, least = Infinity;
        for (const t of mates) {
          const gap = Base.gapIn(shape, t.x, t.y);
          if (gap + rim(t) > most) { most = gap + rim(t); outer = t; }
          if (gap - rim(t) < least) { least = gap - rim(t); inner = t; }
        }
        if (least > 60) { known.delete(key); continue; }
        const side = most <= 0 ? 1 : least >= 0 ? -1 : 0;
        let s = known.get(key);
        if (!s) known.set(key, s = { is: side, form, since: 0 });
        if (s.form !== form) { Object.assign(s, { is: side, form, since: 0 }); continue; } // The wall itself is on the move
        const move = (dx, dy) => { for (const t of mates) { t.x += dx; t.y += dy; t.renderX += dx; t.renderY += dy; } };
        if (!s.is) {
          if (side) { s.is = side; waveAt(homes, lead, 0.8); continue; }
          if (most - least > homes[0].circle || boundFor(lead) || hypot(lead.vx, lead.vy) > speed * 0.4) continue; // On its way, or too large for it
          const at = centreOf(lead), out = Base.outOf(shape, at.x, at.y), to = Base.gapIn(shape, at.x, at.y) < 0 ? -0.35 : 0.35; // Nobody rests in the wall: it closes, and slides off to the nearer side
          move(out.x * to, out.y * to);
          continue;
        }
        const over = s.is > 0 ? most : -least, t = s.is > 0 ? outer : inner;
        if (over <= 0) { if (over < -3) s.since = 0; continue; }
        // nx, ny: the way through
        const out = Base.outOf(shape, t.x, t.y), nx = out.x * s.is, ny = out.y * s.is, v = lead.vx * nx + lead.vy * ny;
        const to = boundFor(lead), wants = !!to && (Base.gapIn(shape, to.x, to.y) > 0) === (s.is > 0), gap = Base.gapIn(shape, t.x, t.y), skin = { x: t.x - out.x * gap, y: t.y - out.y * gap };
        s.since ||= now;
        if (lead.dash || lead.slip || v > speed * (wants ? GRIP : SLACK) || (wants && now - s.since > TUG)) {
          press(lead, skin, 15 * s.is, rim(t) + 16);
          s.is = s.since = 0;
          lead.vx *= 0.6;
          lead.vy *= 0.6;
          move(nx * 2, ny * 2);
          continue;
        }
        const give = min(over, GIVES) * 0.88;
        move(-nx * (over - give), -ny * (over - give));
        if (v > 0) { const lost = v * (wants ? 0.3 : 0.92); lead.vx -= nx * lost; lead.vy -= ny * lost; }
        press(lead, skin, give * s.is, rim(t) + 16);
      }
    }
  }
  // Nobody shoves about whoever is in it, nor what they are joined to
  const isKept = (tad) => matesOf(tad).some(t => (t.hasProtector && t.circle > 0) || coverOf(t));
  // Is there a wall between the two?
  const isAcross = (tad, spot) => !!Base.coverOf(tad, myTadpoles) && !Base.coverOf({ x: spot.x, y: spot.y }, myTadpoles);

  // Every second
  const QUIET = 5 * 60000;       // Nothing more is said about ATP that runs out before there has been enough for so long
  const driedAt = new Map();     // Protector's id → when it last had none. A drop may come now and then, and is used up at once
  function live() {
    const now = Date.now(), dry = [];
    for (const p of protectors()) {
      const had = p.atp || 0;
      if (had && !p.open) continue; // On its way it needs none
      Base.live(p, Base.guardsOf(p, myTadpoles).length, 1);
      if (p.atp) continue;
      if (had && now - (driedAt.get(p.id) || 0) > QUIET) dry.push(p);
      driedAt.set(p.id, now);
    }
    if (dry.length) announce(`Your ${dry.length > 1 ? 'Protectors have' : 'Protector has'} no ATP left`, 'swarm');
  }

  // Who protects it right now. Nobody who attacks others: a circle is there to defend a home
  const bareFor = (tad) => max(0, (tad.outlawUntil || 0) - Date.now()); // For so long it isn't protected, wherever it is. In ms
  const coverOf = (tad) => (bareFor(tad) ? null : Base.coverOf(tad, myTadpoles));
  const softness = (tad) => Structures.mailOf(tad) * (tad.hasProtector && !Structures.isFrail(tad) ? Structures.ARMOUR : coverOf(tad) ? Base.SOFTENS : 1);
  // One of ours strikes at another player's creature. Whoever has hurt one of ours before that has it coming
  function strikesAt(tad, foe) {
    const isTheirs = (npcs[foe.id]?.isIdlePlayer && !npcs[foe.id].isWild) || (strangers[foe.id] && !strangersAtUs().includes(strangers[foe.id]));
    if (!isTheirs) return;
    if (coverOf(tad)) spawnDamageText(tad.x, tad.y - tad.radius - 26, 0, `Unprotected for ${OUTLAW / 1000} s`);
    for (const t of matesOf(tad)) t.outlawUntil = Date.now() + OUTLAW; // All that is joined to it
  }

  // ---------- What it looks like ----------
  const rings = new Map();       // Protector's id → { r, waves, … }: as wide as it is drawn by now, and what has struck or crossed it lately
  const pointed = new Map();     // The same → until when it is pointed out: whoever wants to get at the others has to break it first
  let drawnAt = 0;
  const placeOf = (c) => ({ x: c.easedX ?? c.renderX ?? c.x, y: c.easedY ?? c.renderY ?? c.y });
  function wave(p, from, power = 1) {
    const ring = rings.get(p.id);
    if (ring && ring.waves.length < 12) ring.waves.push({ a: atan2(from.y - p.y, from.x - p.x), at: performance.now(), power });
  }
  const waveAt = (homes, from, power) => wave(homes.reduce((a, b) => (hypot(b.x - from.x, b.y - from.y) < hypot(a.x - from.x, a.y - from.y) ? b : a)), from, power);
  // A blow at somebody who sleeps in one: whoever struck it sees why that did so little
  let toldAt = 0;
  function sleeperHit(npc, { by, angle = 0 }) {
    const now = Date.now(), p = Base.coverOf(npc, Object.values(npcs).filter(o => o.ownerName === npc.ownerName && o.hasProtector));
    if (!p) return;
    wave(p, { x: npc.x - cos(angle) * 60, y: npc.y - sin(angle) * 60 });
    Bubbles.hit(npc);
    if (by !== myId) return;
    pointed.set(p.id, now + 4000);
    spawnDamageText(npc.easedX ?? npc.x, (npc.easedY ?? npc.y) - npc.radius - 14, 0, 'Protected');
    if (now - toldAt > 20000) announce('Its bubble takes nine tenths of every blow. Break the Protector first', 'base');
    toldAt = now;
  }
  // Two that come close don't become one at a stroke: the skin between them grows, and springs a little
  const ties = new Map();        // Pair of Protectors → { v: how far, by now, speed, seen }
  function tieOf(p, q) {
    const key = p.id < q.id ? `${p.id} ${q.id}` : `${q.id} ${p.id}`;
    let tie = ties.get(key);
    if (!tie) ties.set(key, tie = { v: drawnAt - openedAt < 3000 ? 1 : 0, speed: 0 }); // They were together when the page opened
    tie.seen = true;
    return max(0, tie.v);
  }
  let openedAt = 0, skins = new Map(); // The skin of those that are more than one: key → { nums, points }
  // Under the creatures: the far side of every bubble. Each is worked out here for this picture, see drawFront()
  let inSight = [];
  function draw() {
    const now = performance.now(), passed = min(0.1, (now - drawnAt) / 1000), ease = 1 - exp(-passed * 7);
    openedAt ||= now;
    drawnAt = now;
    const seen = new Set(), colonies = new Map(), known = skins;
    inSight = [];
    skins = new Map();
    for (const [key, w] of presses) {
      w.shown += ((now - w.at < 90 ? w.depth : 0) - w.shown) * (1 - exp(-passed * 16));
      if (now - w.at > 90 && abs(w.shown) < 0.2) presses.delete(key);
    }
    for (const [key, tie] of ties) {
      if (!tie.seen) { ties.delete(key); continue; }
      tie.speed += ((1 - tie.v) * 46 - tie.speed * 6.5) * passed;
      tie.v = min(1.25, tie.v + tie.speed * passed);
      tie.seen = false;
    }
    for (const p of [...myTadpoles, ...Object.values(strangers), ...Object.values(npcs)]) {
      if (!p.hasProtector) continue;
      const isMine = !p.ownerName && !p.playerId, { x, y } = placeOf(p), full = Structures.protects(p, 'radius');
      seen.add(p.id);
      let ring = rings.get(p.id);
      if (!ring) rings.set(p.id, ring = { r: p.circle || 0, span: p.span || 0, waves: [], seed: ((x * 0.013 + y * 0.007) % TAU + TAU) % TAU }); // Never below 0, wherever it is
      ring.r += ((p.circle || 0) - ring.r) * ease;
      ring.span += ((p.span || 0) - ring.span) * ease;
      ring.waves = ring.waves.filter(w => now - w.at < 1500);
      Object.assign(ring, { x, y, isMine });
      if (ring.r > 3) colonies.set(ownerOf(p), [...(colonies.get(ownerOf(p)) || []), { id: p.id, x, y, r: ring.r, span: ring.span > 2 ? ring.span : 0, hasProtector: true, p, ring }]);
      if (isMine && !p.circle && selectedTadpoles.has(p.id)) drawPlan(x, y, full, now);
      if (pointed.get(p.id) > Date.now()) drawTargetRing(x, y, p.radius + 12 + 3 * sin(now / 130), '255, 190, 90');
    }
    for (const [owner, spots] of colonies) for (const part of Base.partsOf(Base.shapeOf(spots, s => s.r, tieOf))) {
      const form = Soap.formOf(part.discs), homes = [...new Set(part.discs.map(d => d.p))], isMine = homes[0].ring.isMine;
      if (abs(form.x - camera.x) > view.width / 2 + form.long + 60 || abs(form.y - camera.y) > view.height / 2 + form.long + 60) continue;
      const lit = homes.map(({ p, ring }) => { // Its heart beats: every beat runs out to the skin, and its colours light up
        const isFading = isMine && !p.atp, beat = (now / 2700 + ring.seed) % 1, out = isFading ? 1 : min(1, beat / 0.62), flicker = isFading ? 0.62 + 0.2 * sin(now / 210) * sin(now / 590) : 1, alpha = flicker * min(1, ring.r / 40);
        return { p, ring, isFading, out, alpha, glow: max(isFading || beat < 0.62 ? 0 : (1 - (beat - 0.62) / 0.38) ** 1.6 * 0.55, ...ring.waves.map(w => 0.9 * exp(-(now - w.at) / 260))) };
      });
      let points;
      if (part.discs.length === 1) points = Soap.ring(part.discs[0].x, part.discs[0].y, part.discs[0].r);
      else { // Working it out takes a moment, so only when something has changed
        const key = homes.map(s => s.id).join(' '), nums = [...part.discs.flatMap(d => [d.x, d.y, d.r]), ...part.necks.map(n => n.bend)], old = known.get(key);
        points = old && old.nums.length === nums.length && old.nums.every((n, i) => abs(n - nums[i]) < 0.15) ? old.points : Base.skinOf(part);
        skins.set(key, { nums: points === old?.points ? old.nums : nums, points });
      }
      const waves = lit.flatMap(({ ring }) => ring.waves.map(w => ({ x: ring.x + cos(w.a) * ring.r, y: ring.y + sin(w.a) * ring.r, at: w.at, power: w.power })));
      const near = [...presses.values()].filter(w => abs(Base.gapIn(part, w.x, w.y)) < 30), wide = part.discs.reduce((n, d) => n + d.r, 0) / part.discs.length;
      inSight.push({
        part, form, owner, isMine, path: Soap.outline(points, wide, waves, now, homes[0].ring.seed, near), tone: lit.every(l => l.isFading) ? '255, 190, 104' : isMine ? '122, 240, 222' : homes[0].p.isWild ? '255, 96, 64' : '190, 176, 255', wash: homes[0].p.isWild ? 0.16 : 0, now, seed: homes[0].ring.seed,
        alpha: max(...lit.map(l => l.alpha)), glow: max(...lit.map(l => l.glow)), name: isMine ? me.name : homes[0].p.isWild ? '' : homes[0].p.ownerName || players[homes[0].p.playerId]?.name || '',
        panes: part.discs.filter(d => Base.gapIn(part, d.x - 0.62 * d.r, d.y - 0.62 * d.r) > -0.3 * d.r)
      });
      const shown = inSight.at(-1);
      Soap.drawBack(shown.path, form, shown.tone, shown.alpha);
      for (const { ring, out, alpha } of lit) if (out < 1 && ring.r > 60) pulse(ring.x, ring.y, 34 + (ring.r - 34) * (1 - (1 - out) ** 1.6), (1 - out) * alpha);
    }
    for (const [id, ring] of rings) if (!seen.has(id)) { rings.delete(id); if (ring.r > 30) Bubbles.pop(ring, now); } // It has died: its bubble bursts
    drawFlights(now);
  }
  const abs = Math.abs;
  function pulse(x, y, r, alpha) {
    const wide = 16, g = ctx.createRadialGradient(x, y, max(0, r - wide), x, y, r + wide);
    g.addColorStop(0, 'rgba(255, 232, 160, 0)');
    g.addColorStop(0.5, `rgba(255, 232, 160, ${0.2 * alpha})`);
    g.addColorStop(1, 'rgba(255, 232, 160, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r + wide, 0, TAU); ctx.fill();
  }
  // Over everybody: the near side, with its colours and what it mirrors. All that is inside looks a little faded behind it.
  // inFront: how those are shaped who have lost its protection. It opens around them, so they stand out
  const FADED = 0.25, HAZE = [0.06, '196, 226, 236'];
  function drawFront(inFront = []) {
    if (!inSight.length) return;
    ctx.save();
    for (const { path, l } of inFront) {
      const around = new Path2D();
      around.rect(camera.x - view.width, camera.y - view.height, view.width * 2, view.height * 2);
      around.addPath(path, new DOMMatrix([l.a, l.b, l.c, l.d, l.e, l.f]));
      ctx.clip(around, 'evenodd');
    }
    for (const { path, alpha } of inSight) {
      if (Sea.on) { // The sea lies on a canvas below this one, and shines through
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = `rgba(0, 0, 0, ${FADED * alpha})`;
        ctx.fill(path);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.fillStyle = `rgba(${HAZE[1]}, ${(Sea.on ? HAZE[0] : 0.2) * alpha})`;
      ctx.fill(path);
    }
    for (const { path, form, ...how } of inSight) Soap.drawFront(path, form, how);
    ctx.restore();
  }
  const isBehindFilm = (x, y) => inSight.some(({ part }) => Base.gapIn(part, x, y + 24) < 12);
  // Both in the same bubble? Then things drift over from one to the other
  function shareBubble(a, b) {
    const isIn = (c) => c.circle > 0 || !!Base.coverOf(c, myTadpoles);
    if (!isIn(a) || !isIn(b)) return false;
    return [...walls.values()].some(({ shape, homes }) => homes.some(p => myTadpoles.includes(p)) && [a, b].every(c => Base.gapIn(shape, c.x, c.y) <= 1));
  }
  // Whose bubble it is stands once above each, instead of above everybody in it: { x, y: its top, name, isMine }
  const labels = () => inSight.map(({ part, name, isMine }) => { const top = part.discs.reduce((a, b) => (b.y - b.r < a.y - a.r ? b : a)); return { x: top.x, y: top.y - top.r, name, isMine }; });
  // Where the circle of a selected one would be
  function drawPlan(x, y, r, now) {
    ctx.save();
    ctx.setLineDash([7, 11]);
    ctx.lineDashOffset = -now / 90;
    ctx.strokeStyle = 'rgba(128, 236, 222, 0.3)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  // ---------- ATP: the purse of the base ----------
  // Whoever is in a base shares its ATP. Looked up a few times a second
  let pools = { at: 0, list: [] };
  function poolOf(tad) {
    const now = performance.now();
    if (now - pools.at > 150 || !pools.list.some(pool => pool.includes(tad))) pools = { at: now, list: Base.poolsOf(myTadpoles) };
    return pools.list.find(pool => pool.includes(tad)) || [tad];
  }
  const isInBase = (tad) => Base.isBase(poolOf(tad));
  // What there is for this one, or in the whole colony
  const atp = (tad) => floor(Structures.atpOf(tad ? poolOf(tad) : myTadpoles) + 1e-6);
  const spend = (n, tad) => Structures.takeAtp(poolOf(tad), n);

  // By hand: those around give their plankton for it. What a Powerhouse has is worth more there
  const givers = (tad) => {
    const net = poolOf(tad);
    return myTadpoles.filter(t => t.job !== 'power' && heldOf(t, 'plankton') > 0 && (net.includes(t) || distanceBetween(t, tad) < HAND_RANGE))
      .sort((a, b) => (b === tad) - (a === tad) || (a.job === 'storage') - (b.job === 'storage') || heldOf(b, 'plankton') - heldOf(a, 'plankton'));
  };
  const planktonAround = (tad) => givers(tad).reduce((sum, t) => sum + heldOf(t, 'plankton'), 0);
  const takesAtp = (tad) => Structures.atpHeld(tad) > 0 && tad.job !== 'power';
  const roomIn = (pool) => Structures.holdOf(pool) - Structures.atpOf(pool);
  const whyNot = (tad) => (roomIn(poolOf(tad)) < 0.5 ? 'Full' : planktonAround(tad) < BY_HAND ? `Needs ${BY_HAND} plankton close by` : '');
  function ferment(tad) {
    if (isDead || isSecondaryWindow || !tad || !takesAtp(tad) || whyNot(tad)) return false;
    let left = BY_HAND;
    for (const giver of givers(tad)) {
      const n = min(left, heldOf(giver, 'plankton'));
      changeItem(giver, 'plankton', -n);
      for (let i = 0; i < min(n, 5); i++) fly('plankton', giver, tad, i * 45);
      if (!(left -= n)) break;
    }
    tad.atp = (tad.atp || 0) + 1;
    Structures.level(poolOf(tad)); // It is there for all of them
    spawnDamageText(tad.x, tad.y - tad.radius - 14, 0, '+1 ATP');
    Sound.play('take');
    shownKey = '';
    syncCreaturesToServer();
    return true;
  }

  // Other things burn as well. How many of each there are around: [{ kind, n, atp }], the best fuel first
  function fuelAround(tad) {
    const net = poolOf(tad), near = myTadpoles.filter(t => net.includes(t) || distanceBetween(t, tad) < HAND_RANGE), all = {};
    for (const t of near) for (const [kind, n] of Object.entries(t.items || {})) if (Base.FUEL[kind] && n > 0) all[kind] = (all[kind] || 0) + n;
    return Object.entries(all).map(([kind, n]) => ({ kind, n, atp: Base.FUEL[kind] })).sort((a, b) => b.atp - a.atp);
  }
  // One of them, of whoever has it. from: that of this one
  function burn(tad, kind, from = null) {
    const net = poolOf(tad), giver = from || [tad, ...net, ...myTadpoles.filter(t => distanceBetween(t, tad) < HAND_RANGE)].find(t => t.items?.[kind] > 0), atp = Base.FUEL[kind];
    if (isDead || isSecondaryWindow || !takesAtp(tad) || !giver || !atp) return false;
    if (roomIn(net) < 0.5) { spawnDamageText(tad.x, tad.y - tad.radius - 14, 0, 'Full'); return false; }
    changeItem(giver, kind, -1);
    fly('atp', giver, tad);
    tad.atp = (tad.atp || 0) + min(atp, roomIn(net));
    Structures.level(net);
    spawnDamageText(tad.x, tad.y - tad.radius - 14, 0, `+${atp} ATP`);
    Sound.play('take');
    shownKey = '';
    syncCreaturesToServer();
    return true;
  }

  // ---------- What goes from one to another ----------
  const COLORS = { plankton: '150, 255, 200', atp: '255, 214, 92', nucleotide: '110, 200, 255', enzyme: '240, 130, 180' };
  let flights = [];              // Beads on their way: { kind, a, b, isLine, at, takes }
  const fly = (kind, a, b, late = 0, isLine = false) => { if (flights.length < 160) flights.push({ kind, a, b, isLine, at: performance.now() + late, takes: isLine ? 500 + distanceBetween(a, b) * 6 : 480 }); };
  // The way from one to another through the tubes: [creature, creature] for each of them
  function wayThrough(from, to) {
    const came = new Map([[from, null]]);
    for (const t of came.keys()) {
      if (t === to) break;
      for (const o of myTadpoles) if (!came.has(o) && lineBetween(t, o)) came.set(o, t);
    }
    const way = [];
    for (let t = to; came.get(t); t = came.get(t)) if (lineBetween(t, came.get(t))) way.unshift([came.get(t), t]);
    return way;
  }
  const trickles = new Map();    // 'from>to kind' → what has gone that way and hasn't been shown yet
  function passed(from, to, kind, n) {
    if (!to) { // ATP is for the whole base: from the Powerhouse it goes to where that has its heart
      const p = poolOf(from).filter(t => t.hasProtector && t.circle > 0).sort((a, b) => distanceBetween(a, from) - distanceBetween(b, from))[0];
      if (p) for (let i = 0; i < 3; i++) fly('atp', from, p, i * 110);
      return;
    }
    const key = `${from.id}>${to.id} ${kind}`, sum = (trickles.get(key) || 0) + n;
    if (trickles.size > 300) trickles.clear();
    trickles.set(key, sum < 0.25 ? sum : 0);
    if (sum < 0.25) return;
    let late = 0;
    for (const [a, b] of wayThrough(from, to)) { fly(kind, a, b, late, true); late += 300 + distanceBetween(a, b) * 6; }
  }
  function drawFlights(now) {
    flights = flights.filter(f => now < f.at + f.takes && (myTadpoles.includes(f.a) || myTadpoles.includes(f.b)));
    for (const { kind, a, b, isLine, at, takes } of flights) {
      const q = (now - at) / takes;
      if (q < 0) continue;
      const p = placeOf(a), to = placeOf(b), s = isLine ? q : q * q * (3 - 2 * q), { x, y } = isLine ? tubePoint(p.x, p.y, to.x, to.y, s) : { x: p.x + (to.x - p.x) * s, y: p.y + (to.y - p.y) * s };
      drawGlow(x, y, 13, COLORS[kind] || Landmarks.ITEMS[kind]?.color || '214, 230, 240', 0.75 * sin(PI * min(1, q * 1.02)) + 0.2);
      if (!COLORS[kind]) { Works.picture(kind, x, y, 14); continue; } // Of what comes one by one, what it looks like
      ctx.fillStyle = `rgb(${COLORS[kind]})`;
      ctx.beginPath(); ctx.arc(x, y, 3.4, 0, TAU); ctx.fill();
    }
  }

  // ---------- How long it lasts ----------
  const farmsOf = (tad) => farmsAnHour(tad), paceAt = (tad) => Biomes.valueAt('atp', tad.x, tad.y), richAt = (tad) => Biomes.valueAt('food', tad.x, tad.y);
  let known = { at: 0 };         // Looked up once a second: { p, hours, outside }
  function state() {
    if (Date.now() - known.at < 1000 && myTadpoles.includes(known.p)) return known;
    const p = Base.homeOf(myTadpoles);
    const { hours = 0, makes = 0, burns = 0 } = p ? Base.accountOf(p, myTadpoles, farmsOf, paceAt, richAt) : {};
    return known = { at: Date.now(), p, hours, makes, burns, outside: strays() };
  }
  const hours = () => state().hours;
  // Those who would sleep outside of any circle
  const strays = () => myTadpoles.filter(t => !t.hasProtector && !Base.coverOf(t, myTadpoles) && !Base.isOnDuty(t));

  // ---------- Everybody home ----------
  const returning = new Set();   // Bacteria that farm again once they are there
  // Finds each unit a free place in the circle, the largest first, close to the middle. Returns how many had none
  function callAll() {
    const p = Base.homeOf(myTadpoles);
    if (!p || isDead || isSecondaryWindow) return 0;
    const reach = Structures.protects(p, 'radius') * (1 - (p.atp > 0 ? 0 : p.ebb || 0)), away = unitsOf(strays()).filter(t => t !== unitOf(p) && !t.isHibernating && !t.isSplitting);
    const taken = unitsOf(myTadpoles).filter(t => !away.includes(t)).map(t => ({ ...centreOf(t), r: girthOf(t) }));
    let without = 0;
    for (const t of away.sort((a, b) => girthOf(b) - girthOf(a))) {
      const r = girthOf(t), spot = placeFor(p, r, reach, taken);
      if (!spot) { without++; continue; }
      taken.push({ ...spot, r });
      if (t.isFarming) { t.isFarming = false; returning.add(t); }
      t.group && matesOf(t).forEach(o => { o.group = null; });
      Object.assign(t, { attackTarget: null, collectFoodAt: null, reachedTarget: null, moveTarget: { ...spot } });
    }
    moveTarget = attackTarget = null;
    if (without) announce(`There is no room in the bubble for ${without} more. The next step of the Protector makes it wider`, 'base');
    syncCreaturesToServer();
    updateSelectionCount();
    return without;
  }
  function placeFor(p, r, reach, taken) {
    const { x, y } = centreOf(p);
    for (let far = girthOf(p) + r + 8; far <= max(reach - r * 0.6, girthOf(p) + r + 8); far += 14) {
      const n = Math.ceil(TAU * far / 22);
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU + far, at = { x: x + cos(a) * far, y: y + sin(a) * far };
        if (hypot(at.x - p.x, at.y - p.y) > reach - 6 || taken.some(o => hypot(o.x - at.x, o.y - at.y) < o.r + r + 6)) continue;
        if (Terrain.distanceAt(at.x, at.y) > min(r, 60) + 4) return at;
      }
    }
    return null;
  }

  // ---------- On duty ----------
  // What a tadpole can do for a base by itself, once it has learnt how. field: holds the id of the Protector it does it for.
  // most: so many each Protector can have
  const DUTIES = {
    guard: { field: 'guards', most: Base.GUARDS, start: 'Start guarding', stop: 'Stand down' },
    gather: { field: 'gathers', most: Base.GATHERERS, start: 'Start gathering', stop: 'Stand down' },
    carry: { field: 'route', most: Infinity, start: 'Set its route', stop: 'End its route' } // From one base to another, see convoys.js
  };
  const canDo = (tad, duty) => tad?.type === 'tadpole' && hasPerk(tad, duty) && !bodyOf(tad);
  // The closest Protector that has a place left for it
  function postFor(tad, duty) {
    const { field, most } = DUTIES[duty], isFree = (p) => myTadpoles.filter(t => t !== tad && t.type === 'tadpole' && t[field] === p.id).length < most;
    return protectors().filter(isFree).sort((a, b) => distanceBetween(tad, a) - distanceBetween(tad, b))[0] || null;
  }
  // It takes up its duty, or leaves it. Returns false if there is no Protector for it
  function toggleDuty(tad, duty) {
    const { field } = DUTIES[duty];
    if (duty === 'carry' && !tad.route) { Convoys.choose(tad); return true; }
    const p = tad[field] ? null : postFor(tad, duty);
    if (!tad[field] && !p) return false;
    Object.assign(tad, { guards: null, gathers: null, route: null, group: null, moveTarget: null, attackTarget: null, reachedTarget: null, [field]: p ? p.id : null });
    if (p) moveTarget = attackTarget = null;
    orderedAt.delete(tad);
    syncCreaturesToServer();
    updateSelectionCount();
    return true;
  }
  // Where it belongs is gone: to the next one, if there is any
  function isPosted(tad, duty) {
    const { field } = DUTIES[duty];
    if (myTadpoles.find(t => t.id === tad[field])?.hasProtector) return true;
    tad[field] = postFor(tad, duty)?.id || null;
    return false;
  }
  const isWaiting = (tad) => Date.now() - (orderedAt.get(tad) || 0) < RETURNS && !wasJustHit(tad, Date.now()); // For another order
  const isSteeredByHand = (tad) => {
    if (Base.isOnDuty(tad)) return hasOrders(tad) || isSteered(tad) || isWaiting(tad);
    const lead = headOf(unitOf(tad)); // Of a joined creature all go along
    return !!(tad.job || tad.hasProtector || tad.isFarming) && (hasOrders(lead) || isSteered(lead));
  };

  let plan = { at: -1e9, of: new Map() }; // guard → { foe } or { to }, looked at a few times a second
  const orderedAt = new Map();   // guard → when it last had an order of yours
  const RETURNS = 5000;          // So long it waits for the next one before it goes back to its post, in ms
  function planGuards() {
    const before = plan.of, foes = [...Object.values(npcs).filter(isFoe), ...strangersAtUs()];
    plan = { at: performance.now(), of: new Map() };
    for (const pool of Base.poolsOf(myTadpoles)) {
      const homes = pool.filter(t => t.hasProtector), guards = homes.flatMap(p => Base.guardsOf(p, myTadpoles)).filter(t => !hasOrders(t));
      if (!guards.length) continue;
      const found = Base.planGuards(homes, guards, foes, clock.now(), {
        others: myTadpoles.filter(t => !Base.isOnDuty(t) && hypot(t.vx, t.vy) < 0.4), isFree: ({ x, y }) => Terrain.distanceAt(x, y) > 14,
        isFit: (t) => t.health > maxHealthOf(t) * (before.get(t)?.isHurt ? 0.7 : 0.3), onto: (t) => before.get(t)?.foe
      });
      for (const [t, task] of found) plan.of.set(t, { ...task, isHurt: t.health <= maxHealthOf(t) * (before.get(t)?.isHurt ? 0.7 : 0.3) });
    }
  }
  const carryDuty = (tad) => (isWaiting(tad) ? { rest: true } : Convoys.duty(tad));
  // What it does by itself, as groupDuty() says for the others. It is asked for that once it has no orders
  function guardDuty(tad) {
    if (!isPosted(tad, 'guard')) return null;
    if (isWaiting(tad)) return { rest: true };
    if (performance.now() - plan.at > 180) planGuards();
    const task = plan.of.get(tad);
    if (task?.foe && isAlive(task.foe)) return { attack: task.foe };
    if (!task?.to) return { rest: true };
    const far = distanceBetween(tad, task.to);
    return { swim: { to: Base.pastOthers(tad, task.to, myTadpoles.filter(t => t !== tad && !Base.isOnGuard(t))), pace: far > 160 ? 1 : 0.55, through: far > 60 ? 1 : 0 } };
  }

  // ---------- Gatherers ----------
  let round = { at: -1e9, of: new Map() }; // gatherer → what it does now, see planGatherers() in base.js
  const roomAt = (c) => (c.job === 'storage' ? Structures.storageRoom(c, 'plankton') : roomFor(c, 'plankton'));
  function planGatherers() {
    const before = round.of, foes = [...Object.values(npcs).filter(n => !n.isIdlePlayer || (n.isWild && Base.canFight(n))).map(n => ({ x: n.x, y: n.y, scare: Base.scareOf(n), npc: n })).filter(f => f.scare), ...strangersAtUs().map(({ x, y }) => ({ x, y, scare: 330 }))];
    round = { at: performance.now(), of: new Map() };
    const gatherers = myTadpoles.filter(t => Base.isGatherer(t) && !hasOrders(t));
    if (!gatherers.length) return;
    // Single plankton, and piles of it. Not what one has just thrown away
    const piles = Object.values(looseItems).filter(i => i.kind === 'plankton' && !i.sealed && !i.asked && !i.pass && i.owner !== socket.id && !i.isUnwanted), meals = [...Object.values(food).map(({ id, x, y }) => ({ id, x, y, n: 1 })), ...piles.map(({ id, x, y, n }) => ({ id, x, y, n }))];
    for (const pool of Base.poolsOf(myTadpoles)) {
      const homes = pool.filter(t => t.hasProtector), team = gatherers.filter(t => homes.some(p => p.id === t.gathers));
      if (!team.length) continue;
      const plan = Base.planGatherers(homes, team, {
        meals, foes, pool, now: clock.now(), held: (t) => heldOf(t, 'plankton'), room: (t) => roomFor(t, 'plankton'), roomIn: roomAt, was: (t) => before.get(t), sees: canGetTo, isSafe: isSafeFor(team, homes[0]),
        isFit: (t) => t.health > maxHealthOf(t) * (before.get(t)?.why === 'hide' ? 0.8 : 0.4), isFree: ({ x, y }) => Terrain.distanceAt(x, y) > 14,
        might: (t) => ({ health: t.health, damage: attackDamageOf(t) })
      });
      for (const [t, task] of plan) round.of.set(t, task);
    }
  }
  // It hands over what it has. Beads fly across, so one sees where the plankton comes from
  function unload(tad, taker) {
    const n = min(heldOf(tad, 'plankton'), floor(roomAt(taker)));
    if (n < 1) return;
    changeItem(tad, 'plankton', -n);
    changeItem(taker, 'plankton', n);
    for (let i = 0; i < min(n, 8); i++) fly('plankton', tad, taker, i * 55);
    spawnDamageText(taker.x, taker.y - taker.radius - 14, 0, `+${n}`);
  }
  function gatherDuty(tad) {
    if (!isPosted(tad, 'gather')) return null;
    if (isWaiting(tad)) return { rest: true };
    if (performance.now() - round.at > 220) planGatherers();
    const task = round.of.get(tad);
    if (!task) return { rest: true };
    if (task.why === 'fight') return isAlive(task.foe) ? { attack: task.foe } : { rest: true };
    if (task.why === 'fetch') return { swim: { to: task.meal, through: 1 } }; // Through it, on to the next
    const to = task.taker || task.to, far = distanceBetween(tad, to);
    if (task.taker && far < task.taker.radius + 30) {
      unload(tad, task.taker);
      round.at = -1e9; // What next?
      return { rest: true };
    }
    if (!task.taker && far < 12) return { rest: true };
    return { swim: { to: Base.pastOthers(tad, to, myTadpoles.filter(t => t !== tad && t !== to && !Base.isOnDuty(t))), pace: task.taker || task.why === 'hide' ? 1 : task.why === 'look' && far < 220 ? 0.4 : 0.7, through: far > 60 ? 1 : 0 } };
  }
  const taskOf = (tad) => round.of.get(tad) || null;

  // ---------- On the creature's card ----------
  const CHARGES = 12;
  const bar = Object.assign(document.createElement('div'), {
    id: 'atpBar', className: 'atp hidden', innerHTML: `<div class="vital" data-item="atp">
      <svg viewBox="0 0 24 24"><path d="M13.6 2.6 5.9 12.900a.6.6 0 0 0 .48.96h4.400l-1.100 6.900c-.1.6.66.94 1.030.46l7.900-10.500a.6.6 0 0 0-.48-.96h-4.300l1-6.700c.08-.6-.68-.930-1.030-.460Z"/></svg>
      <div class="charge">${Array.from({ length: CHARGES }, (_, i) => `<i style="--i: ${i}"></i>`).join('')}</div>
      <b></b>
    </div>
    <div class="atp-more"><span></span><div class="atp-make"><button tabindex="-1"></button><button tabindex="-1" class="burn-more" title="Other things burn as well: click for a list, or drag them here" aria-label="Burn other things">🔥</button></div></div>
    <div class="fuel hidden"></div>`
  });
  const number = bar.querySelector('b'), note = bar.querySelector('span'), button = bar.querySelector('button'), more = bar.querySelector('.burn-more'), fuel = bar.querySelector('.fuel');
  // The list of what else could be burnt for this one
  let fuelKey = '';
  function showFuel(tad) {
    const list = tad ? fuelAround(tad) : [], key = `${tad?.id} ${JSON.stringify(list)}`;
    if (key === fuelKey) return;
    fuelKey = key;
    fuel.replaceChildren(...(list.length ? list.map(({ kind, n, atp }) => {
      const row = Object.assign(document.createElement('button'), { innerHTML: `<img class="cost-icon" src="${itemIcon(kind)}" alt="">${Landmarks.ITEMS[kind].name} <small>×${n}</small><b>+${atp} ATP</b>` });
      row.addEventListener('click', () => burn(shownCreature(), kind));
      return row;
    }) : [Object.assign(document.createElement('p'), { textContent: 'Nobody close by carries anything else that burns' })]));
  }
  button.innerHTML = `Make ATP <small>${BY_HAND} <img class="cost-icon" alt="plankton"> → 1</small>`;
  button.title = `${BY_HAND} plankton of creatures close by for 1 ATP. A Powerhouse needs only 2. Hold it down for more`;
  let shownKey = '', shownAt = 0;
  // Looked at every frame, so the page is only touched where something has changed
  function show(tad) {
    // What there is in its base. Out there, what it has itself
    const pool = tad ? poolOf(tad) : [], holds = tad && Structures.atpHeld(tad) ? Structures.holdOf(pool) : 0;
    const status = tad && Works.statusFor(tad);
    bar.classList.toggle('hidden', !holds && !status);
    bar.firstElementChild.classList.toggle('hidden', !holds);
    const left = tad ? bareFor(tad) : 0, isInside = !!tad && !!Base.coverOf(tad, myTadpoles);
    const isFrail = !!tad && Structures.isFrail(tad) && !isInside;
    typeStat.classList.toggle('frail', isFrail);
    typeStat.title = isFrail ? 'Frail: without its bubble it has no armour and little health' : '';
    typeStat.classList.toggle('covered', isInside && !left);
    typeStat.classList.toggle('bare', isInside && left > 0);
    const seconds = isInside && left ? `${Math.ceil(left / 1000)} s` : '';
    if ((typeStat.dataset.left || '') !== seconds) typeStat.dataset.left = seconds;
    if (!holds && !status) return;
    const has = Structures.atpOf(pool), says = status?.text || '', key = [tad.id, holds, floor(has * 10), says, status?.is].join();
    if (key === shownKey && Date.now() - shownAt < 1000) return;
    shownKey = key;
    shownAt = Date.now();
    const why = takesAtp(tad) ? whyNot(tad) : '', text = `${has > 0 && has < 1 ? '<1' : floor(has + 1e-6)}`;
    bar.style.setProperty('--share', min(1, has / holds).toFixed(3));
    bar.classList.toggle('low', !!tad.hasProtector && status?.is === 'lacks');
    if (number.textContent !== `${text}/${holds}`) number.innerHTML = `${text}<small>/${holds}</small>`;
    if (note.textContent !== says) note.textContent = says;
    note.className = status?.is || '';
    button.classList.toggle('hidden', !takesAtp(tad) || isSecondaryWindow);
    button.classList.toggle('lack', !!why);
    more.classList.toggle('hidden', !takesAtp(tad) || isSecondaryWindow);
    if (more.classList.contains('hidden')) fuel.classList.add('hidden');
    if (!fuel.classList.contains('hidden')) showFuel(tad);
  }

  function init() {
    byId('storageBar').before(bar);
    button.querySelector('img').src = itemIcon('plankton');
    // One for each press, and more for as long as it is held down
    let again = 0;
    const stop = () => clearInterval(again), make = () => {
      const tad = shownCreature();
      if (ferment(tad)) return true;
      if (tad) spawnDamageText(tad.x, tad.y - tad.radius - 14, 0, whyNot(tad));
      return false;
    };
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      stop();
      const from = Date.now();
      if (make()) again = setInterval(() => { if (Date.now() - from > 420 && !make()) stop(); }, 140);
    });
    for (const event of ['pointerup', 'pointercancel', 'blur']) addEventListener(event, stop);
    more.addEventListener('click', () => { fuel.classList.toggle('hidden'); fuelKey = ''; showFuel(shownCreature()); });
    for (const [duty, { most }] of Object.entries(DUTIES)) byId(`${duty}Btn`).addEventListener('click', () => {
      const tad = selectedCreature();
      if (canDo(tad, duty) && !toggleDuty(tad, duty)) spawnDamageText(tad.x, tad.y - 20, 0, protectors().length ? `Each Protector has ${most} already` : 'Needs a Protector');
    });
    setInterval(() => { if (isPlaying()) live(); }, 1000);
  }
  function updateButtons() {
    const tad = selectedCreature();
    for (const [duty, { field, start, stop }] of Object.entries(DUTIES)) {
      const button = byId(`${duty}Btn`), isOn = !!tad?.[field];
      button.classList.toggle('hidden', !canDo(tad, duty));
      button.classList.toggle('posted', isOn);
      button.classList.toggle('begin', !isOn); // It hasn't got anything to do yet: this one wants to be pressed
      button.textContent = isOn ? stop : start;
    }
  }

  return {
    init, update, hold, fly, isKept, isAcross, draw, drawFront, labels, isBehindFilm, shareBubble, show, isRooted, isFirm, coverOf, softness, strikesAt, wave, sleeperHit, poolOf, isInBase, roomIn, atp, spend, takesAtp, ferment, whyNot, passed, state, hours, strays, callAll,
    DUTIES, canDo, toggleDuty, postFor, guardDuty, gatherDuty, carryDuty, taskOf, isSteeredByHand, burn, fuelAround, updateButtons, isLit: () => !button.classList.contains('hidden') && !button.classList.contains('lack'), get button() { return button; }
  };
})();

// Fights in the browser: every strike under way, own and others', and how it moves the
// bodies; getting out of the way; and what a blow does to whoever it hits. The rules are in
// strikes.js, and what wild creatures do comes from the server (combat.js there). A strike at
// one of your creatures is decided here, at the moment it lands. Loaded before game.js.
const Combat = (() => {
  const { PI, sin, cos, min, max, abs, exp, hypot, atan2, random, sqrt, sign } = Math, TAU = PI * 2;
  const STEP = 1000 / 60;            // One physics step, in ms
  const AT_OBJECTS = 170;            // Pause between blows at something that doesn't move
  const LEEWAY = 1.15;               // Prey may get this much further away before a strike falls short
  const SWEEP_FADE = 0.6;            // What is left of a sweeping strike after each one it hits
  const SLIP = { steps: 9, far: 62, cell: 46, bacteria: 28, aside: 1.35, drag: 0.6 }; // A dodge, in pixels
  const DENT_TIME = 420, FLINCH_TIME = 300, BURST_TIME = 260, JOLT_TIME = 220;
  const FRESH = 4000;                // So long after a strike someone counts as fighting

  const strikes = new Map();         // Who strikes → its strike
  const fighters = new Map();        // Creature id → what its fight has done to it
  let bursts = [];                   // Blows that just landed
  let jolt = null;                   // The picture shakes: { at, power, angle }
  let sweptAt = 0;

  const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  function fighterOf(id) {
    let f = fighters.get(id);
    if (!f) fighters.set(id, f = { readyAt: 0, openFrom: 0, openUntil: 0, foughtAt: 0, slip: null, flinch: null, dents: [], health: null });
    f.at = Date.now();
    return f;
  }

  // ---------- Who is who ----------
  const own = (id) => myTadpoles.find(t => t.id === id);
  function find(id) {
    if (own(id)) return own(id);
    if (npcs[id]) return npcs[id];
    return strangers[id];
  }
  // The cells it is joined with, and itself. They strike as one
  function crewOf(c) {
    if (own(c.id)) return matesOf(c);
    return c.body ? Object.values(strangers[c.id] ? strangers : npcs).filter(t => t.body?.id === c.body.id) : [c];
  }
  function spotOf(c) { // Where its middle is
    const crew = crewOf(c), mean = (of) => crew.reduce((sum, t) => sum + of(t), 0) / crew.length;
    return crew.length < 2 ? c : { x: mean(t => t.x), y: mean(t => t.y) };
  }
  const gapTo = (c, prey) => min(...crewOf(c).map(t => distanceBetween(t, prey))); // From the nearest of its cells
  const motionNow = (c) => (own(c.id) ? anchorOf(c) : motionOf(c)); // Pixels per step
  const styleOf = (c) => Strikes.styleOf(c, npcs[c.id] === c);

  // ---------- Strikes ----------
  function start(s) {
    const coil = s.style.coil * (s.isSwift ? 0.6 : 1), now = Date.now();
    strikes.set(s.id, Object.assign(s, { at: s.startsAt ?? now, coil, impact: coil + s.style.dart, angle: 0, gap: 0, slips: [], isLocked: false, isOver: false }));
    fighterOf(s.id).foughtAt = fighterOf(s.to).foughtAt = now;
    return s;
  }

  // An own creature strikes at what it has in reach, as soon as it is ready. Called every
  // step. Joined cells strike together
  function strike(tad, foe) {
    const lead = anchorOf(tad), now = Date.now(), going = strikes.get(lead.id), f = fighterOf(lead.id);
    if (going) {
      if (going.to === foe.id || lead.body) going.wantedAt = now;
      return;
    }
    if (now < f.readyAt || now < f.openUntil || lead.slip) return;
    start({ id: lead.id, to: foe.id, foe, style: styleOf(lead), isOwn: true, wantedAt: now, isSwift: isOpen(foe) });
    if (npcs[foe.id] || strangers[foe.id]) socket.emit('strike', { id: lead.id, to: foe.id });
  }

  // Someone else strikes
  function hear(data) {
    const who = find(data.id);
    if (!who || (own(data.id) && !isSecondaryWindow)) return;
    const target = own(data.to), style = styleOf(who), reach = (data.reach || 0) * LEEWAY + 60;
    // A sweeping one is dangerous for everyone near, whoever it is aimed at
    const isSwift = !npcs[who.id] && isOpen({ id: data.to }); // As in strike()
    // A wild one's strike begins when the server says so, or the creature would be gone before it lands
    const startsAt = data.at === undefined ? undefined : Date.now() + Math.max(-250, Math.min(250, data.at - clock.now()));
    const s = start({ ...data, startsAt, style, isSwift, isAtUs: !!target || (!!style.sweep && who.variant !== 'behemoth' && myTadpoles.some(c => distanceBetween(c, who) < reach)) });
    if (!s.isAtUs || isSecondaryWindow) return;
    if (target && npcs[who.id]) raiseAlarm(target, who);
    s.timer = setTimeout(() => advance(s), s.at + s.impact + 40 - Date.now()); // The game stands still in a hidden tab
  }

  function step() {
    const now = Date.now();
    for (const s of strikes.values()) advance(s);
    for (const c of [...myTadpoles, ...Object.values(npcs)]) bleed(c);
    bursts = bursts.filter(b => now - b.at < BURST_TIME);
    if (now - sweptAt < 5000) return;
    sweptAt = now;
    for (const [id, f] of fighters) if (now - f.at > 10000) fighters.delete(id);
  }

  function advance(s) {
    if (strikes.get(s.id) !== s) return;
    const now = Date.now(), t = now - s.at, who = find(s.id), prey = npcs[s.to] || find(s.to) || s.foe;
    if (!who || who.health <= 0) return strikes.delete(s.id);
    if (!s.isLocked) {
      if (s.isOwn && now - s.wantedAt > 150) return stop(s); // Called off, or its prey got away
      if (prey) aim(s, who, prey, now);
      if (t >= s.coil * Strikes.LOCK) lock(s, now);
    }
    for (const d of s.slips.filter(d => now >= d.at)) {
      s.slips.splice(s.slips.indexOf(d), 1);
      if (own(d.id)) slip(own(d.id), wayFor(own(d.id)));
    }
    if (!s.isOver) {
      if (prey) s.gap = gapTo(who, prey);
      if (t < s.impact) return;
      s.isOver = true;
      land(s, who, prey, now);
    }
    if (now > s.at + s.impact + Strikes.HOLD + s.style.back) strikes.delete(s.id);
  }
  function stop(s) {
    strikes.delete(s.id);
    fighterOf(s.id).readyAt = Date.now() + 150;
  }

  // Ahead of prey that is on the move
  function aim(s, who, prey, now) {
    const from = spotOf(who), a = motionNow(prey), b = motionNow(who), ahead = max(0, s.at + s.impact - now) / STEP * s.style.lead;
    s.angle = atan2(prey.y - from.y + (a.vy - b.vy) * ahead, prey.x - from.x + (a.vx - b.vx) * ahead);
  }

  // From here on its way is fixed. Some of yours get out of it by themselves
  function lock(s, now) {
    s.isLocked = true;
    s.lockedAt = now;
    if (!s.isAtUs || isSecondaryWindow) return;
    for (const lead of unitsOf(myTadpoles.filter(c => isMeant(s, c)))) {
      const going = strikes.get(lead.id);
      if (isSteered(lead) || !canSlip(lead) || (going?.isLocked && !going.isOver)) continue; // In its own dart it can't
      if (random() < styleOf(lead).dodge * (going || isOnTheWay(lead) ? 0.4 : 1)) s.slips.push({ id: lead.id, at: now + 20 + random() * 60 });
    }
  }

  function land(s, who, prey, now) {
    if (s.isOwn) return landOurs(s, who, now);
    const target = own(s.to), reach = (s.reach || reachTo(prey || {})) * LEEWAY + 6;
    const isHit = (c) => c.health > 0 && crewOf(who).some(t => Strikes.isInWay(t, s.angle, reach, s.style, c, isSlipping(c)) && Terrain.sees(t, c));
    if (!s.isAtUs || isSecondaryWindow || s.damage === undefined) { // Between others, or from another player: see hitByPlayer
      const isDodged = s.isDodged || (!!target && (fighters.get(anchorOf(target).id)?.slip?.at || 0) >= s.at);
      s.isHit = !!prey && !isDodged && isHit(prey);
      if (target && !isSecondaryWindow) fighterOf(s.id).seen = { isHit: s.isHit, at: now };
      else if (s.isHit) show(prey, s.angle, 0.3);
      if (isDodged && !npcs[s.id]) open(s.id, s.style.open); // Its own browser does the same. Of wild ones the server says so
      return;
    }
    const soft = (c) => (c?.type === 'cell' ? CELL_DAMAGE_RESISTANCE : 1);
    // A sweeping one hits everyone on its way, creatures of other players too, and loses force with each
    const hit = (s.style.sweep ? [...myTadpoles, ...Object.values(strangers)] : target ? [target] : []).filter(isHit).sort((a, b) => distanceBetween(a, who) - distanceBetween(b, who));
    s.isHit = hit.length > 0;
    hit.forEach((c, i) => { if (own(c.id)) takeHit(c, who, s.damage * SWEEP_FADE ** i * soft(c) / soft(prey), { pierce: s.pierce, crit: s.crit, angle: s.angle }); });
    if (!target) return; // What becomes of it is up to the browser of whoever it was aimed at
    const isOutrun = distanceBetween(target, who) > reach && !isSlipping(target); // That is no reason to reel
    if (s.isHit || isOutrun) return;
    socket.emit('missed', { id: s.id });
    open(s.id, s.style.open);
  }

  function landOurs(s, lead, now) {
    const crew = matesOf(lead).filter(t => t.health > 0), style = s.style, f = fighterOf(lead.id);
    f.readyAt = now + Strikes.HOLD + style.back + (s.foe.isObject ? AT_OBJECTS : Strikes.between(style.rest));
    for (const tad of crew) {
      const main = npcs[s.to] || strangers[s.to] || s.foe, foe = lead.body ? foeInReach(tad) || main : main;
      if (!isAlive(foe) || (s.isDodged && foe.id === s.to)) continue;
      if (distanceBetween(tad, foe) > reachTo(foe) * LEEWAY + 6 || !Terrain.sees(tad, foe)) continue;
      s.isHit = true;
      blow(tad, foe, lead);
    }
    if (!s.isHit && s.isDodged) open(lead.id, style.open);
  }

  // One of ours hits. What becomes of a wild creature is up to the server
  function blow(tad, foe, lead) {
    const now = Date.now(), angle = atan2(foe.y - tad.y, foe.x - tad.x), { crit, times: luck } = foe.isObject ? { times: 1 } : Strikes.luck();
    const drive = 1 + 0.2 * clamp((lead.vx * cos(angle) + lead.vy * sin(angle)) / TOP_SPEED); // At full speed it hits harder
    const times = luck * drive * (packHit(tad, foe) ? 1.25 : 1);
    // With the stinger first it counts double
    const isStung = tad.type === 'cell' && tad.hasSword && abs(wrapAngle(angle - (tad.angle || 0))) < PI / 4;
    const damage = attackDamageOf(tad) * times * (isStung ? 2 : 1);
    if (foe.isObject) return hitObject(tad, foe, damage);
    show(foe, angle, clamp(damage / (foe.maxHealth || 100) * 1.6), crit);
    if (npcs[foe.id] || strangers[foe.id]) tad.lastFoe = { id: foe.id, time: now };
    Home.strikesAt(tad, foe);
    if (npcs[foe.id]) {
      socket.emit('attackNPC', { npcId: foe.id, damage, crit, times, venom: hasPerk(tad, 'venom'), attackerId: tad.id, attackerX: tad.x, attackerY: tad.y });
    } else if (strangers[foe.id]) {
      socket.emit('attackPlayer', { targetId: foe.playerId, creatureId: foe.id, attackerId: tad.id, strike: lead.id, damage, crit, x: tad.x, y: tad.y });
    } else { // One of your own
      takeHit(foe, tad, damage, { crit, angle });
      if (foe.health > 0) return;
      const { x, y } = foe;
      handleDeath(foe);
      tad.collectFoodAt = { x, y, time: now };
      if (attackTarget === foe) attackTarget = null;
    }
  }

  // Another player's creature hit one of ours, or so its browser says. Ours may have got away
  function hitByPlayer(data) {
    const target = own(data.creatureId), s = strikes.get(data.strike);
    if (!target) return;
    if (s && !s.isOver) advance(Object.assign(s, { at: min(s.at, Date.now() - s.impact) }));
    const seen = fighters.get(data.strike)?.seen, isHit = seen && Date.now() - seen.at < 900 ? seen.isHit : !isSlipping(target);
    if (!isHit) return socket.emit('missed', { id: data.strike });
    raiseAlarm(takeHit(target, data, data.damage, { crit: data.crit }), strangers[data.by] || npcs[data.by]);
  }

  // ---------- Open after a miss ----------
  const isOpen = (c) => Date.now() < (fighters.get(c.id)?.openUntil || 0);
  const weakness = (c) => (isOpen(own(c.id) ? anchorOf(c) : c) ? Strikes.OPEN_TIMES : 1);
  function open(id, time) {
    const f = fighterOf(id), now = Date.now();
    if (now > f.openUntil) f.openFrom = now;
    f.openUntil = now + time;
    // Whoever fights it takes the chance
    for (const tad of myTadpoles) if (tad.strikeTarget?.id === id) fighterOf(tad.id).readyAt = min(fighterOf(tad.id).readyAt, now + 60);
  }

  // ---------- Getting out of the way ----------
  function slipFar(tad) {
    const pace = paceOf(tad);
    if (tad.type === 'bacteria' && !tad.body) return SLIP.bacteria;
    return pace < 0.15 ? 0 : min(SLIP.far, SLIP.cell * sqrt(pace / 0.4)); // Walls stay where they are
  }
  const isBound = (tad) => tad.isHibernating || tad.isSplitting || tad.isTransforming || !!tad.bornFrom;
  // Out of a grip even a large one can tear itself, and it needn't rest as long
  function canSlip(tad) {
    const lead = anchorOf(tad), isHeld = !!Wildlife.holdsOf(lead);
    return !isOpen(lead) && !lead.slip && Date.now() >= (lead.slipReadyAt || 0) - (isHeld ? Strikes.SPACE_REST - Strikes.DODGE_REST : 0) && !isBound(lead) && slipFar(lead) > 0 && (isHeld || (isNimble(lead) && !Home.isRooted(lead)));
  }
  function isSlipping(c) {
    const lead = own(c.id) ? anchorOf(c) : c, now = Date.now(), slipAt = fighters.get(lead.id)?.slip?.at || 0;
    return now - slipAt < Strikes.DODGE_TIME || (!!lead.dash && now < lead.dash.until);
  }

  function slip(tad, angle) {
    const lead = anchorOf(tad), now = Date.now(), going = strikes.get(lead.id);
    if (!canSlip(lead)) return;
    if (going && !going.isOver) stop(going); // It breaks off its own strike for this
    lead.slip = { angle, left: SLIP.steps, far: slipFar(lead) };
    lead.slipReadyAt = now + Strikes.SPACE_REST;
    // It costs the speed it had, so nobody gets away faster by dodging
    lead.vx *= SLIP.drag;
    lead.vy *= SLIP.drag;
    slips(lead.id, angle, spotOf(lead));
    socket.emit('dodge', { id: lead.id, angle });
    Wildlife.slipped(lead);
  }
  const slips = (id, angle, { x, y }) => Object.assign(fighterOf(id), { slip: { at: Date.now(), angle, x, y }, foughtAt: Date.now() });

  // Every step, right after a creature has moved
  function slide(tad) {
    if (isOpen(tad)) {
      tad.vx *= 0.97;
      tad.vy *= 0.97;
    }
    const s = tad.slip;
    if (!s) return;
    const part = s.far * 2 * s.left / (SLIP.steps * (SLIP.steps + 1)); // Fast at first
    tad.x += cos(s.angle) * part;
    tad.y += sin(s.angle) * part;
    if (!--s.left) tad.slip = null;
  }

  // Will this strike hit it, if it stays? A sweeping one hits everyone on its way
  function isMeant(s, c) {
    if (c.id === s.to) return true;
    const who = s.style.sweep && s.isLocked && find(s.id);
    return !!who && Strikes.isInWay(who, s.angle, s.reach * LEEWAY + 6, s.style, c);
  }
  // The strike that is about to hit it, if there is one
  function threatTo(tad) {
    const crew = matesOf(anchorOf(tad));
    return [...strikes.values()].filter(s => s.isAtUs && !s.isOver && crew.some(c => isMeant(s, c))).sort((a, b) => a.at + a.impact - b.at - b.impact)[0];
  }

  // Which way: where the player steers, else to the side of what is coming, else around the foe
  function wayFor(tad) {
    const lead = anchorOf(tad), at = spotOf(lead), s = threatTo(lead), far = slipFar(lead) || SLIP.cell, holder = Wildlife.holdsOf(lead);
    if (holder) return atan2(at.y - holder.y, at.x - holder.x);
    const kx = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0);
    const ky = (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0);
    const steered = (kx || ky) && isSteered(lead) ? atan2(ky, kx) : null, who = s && find(s.id);
    if (who) {
      if (steered !== null && abs(sin(steered - s.angle)) > 0.7) return steered;
      const aside = steered !== null ? sin(steered - s.angle) : (at.y - who.y) * cos(s.angle) - (at.x - who.x) * sin(s.angle);
      const side = sign(aside) || (random() < 0.5 ? -1 : 1), ways = [side, -side].map(k => s.angle + k * SLIP.aside);
      return ways.find(a => isOpenWay(at, a, far, girthOf(lead))) ?? ways[0];
    }
    if (steered !== null) return steered;
    const goal = isOnTheWay(lead) && goalOf(lead), foe = lead.strikeTarget;
    if (goal) return atan2(goal.y - at.y, goal.x - at.x);
    if (foe) return atan2(foe.y - at.y, foe.x - at.x) + spinOf(foe) * PI / 2;
    return hypot(lead.vx, lead.vy) > 0.2 ? atan2(lead.vy, lead.vx) : lead.angle || 0;
  }
  const isOpenWay = (at, a, far, girth) => Terrain.freeLine(at.x, at.y, at.x + cos(a) * far, at.y + sin(a) * far, min(girth, 30));

  // Whom SPACE is for, of those able to: the selected ones that something is about to hit, or else all of them
  function whoDodges(able) {
    const picked = unitsOf(myTadpoles.filter(t => selectedTadpoles.has(t.id))).filter(able), threatened = picked.filter(t => threatTo(t) || Wildlife.holdsOf(t));
    return threatened.length ? threatened : picked;
  }
  const isFighting = (tad) => Date.now() - max(fighters.get(tad.id)?.foughtAt || 0, fighters.get(anchorOf(tad).id)?.foughtAt || 0) < FRESH;

  // Whoever circles a foe goes the same way round, and now and then the other way
  function spinOf(foe) {
    const f = fighterOf(foe.id), now = Date.now();
    if (now > (f.spinUntil || 0)) {
      f.spin = f.spin ? -f.spin : random() < 0.5 ? -1 : 1;
      f.spinUntil = now + 2000 + random() * 3000;
    }
    return f.spin;
  }

  // ---------- What a blow does ----------
  const toneOf = (c) => Cells.toneOf(c, !!own(c.id), !!npcs[c.id]);
  const isInView = (c, room = 80) => abs(c.x - camera.x) < view.width / 2 + room && abs(c.y - camera.y) < view.height / 2 + room;

  // power: 0 for a scratch, 1 for a deadly one
  function show(c, angle, power, crit = false) {
    if (!isInView(c)) return;
    Sound.play(own(c.id) ? 'hurt' : 'hit', { power, x: c.x });
    const f = fighterOf(c.id), now = Date.now(), R = c.radius || 9, x = (c.renderX ?? c.x) - cos(angle) * R * 0.85, y = (c.renderY ?? c.y) - sin(angle) * R * 0.85;
    f.flinch = { at: now, angle, k: 0.4 + 0.6 * power };
    f.dents = [...f.dents.filter(d => now - d.at < DENT_TIME), { at: now, a: angle + PI, k: 0.4 + 0.6 * power }].slice(-4);
    bursts.push({ x, y, at: now, angle, power, crit });
    Dust.splash(x, y, angle, power * (crit ? 1.4 : 1), toneOf(c));
    if (crit) shake(2.2, angle);
  }
  // One of ours is hit: how much it feels
  function feel(tad, from, damage, crit, angle = atan2(tad.y - from.y, tad.x - from.x)) {
    const power = clamp(damage / maxHealthOf(tad) * 2.2), lead = anchorOf(tad), push = Home.isKept(tad) ? 0 : 0.22 * topSpeedOf(lead) / sqrt(matesOf(tad).length); // Slow ones are heavy, and in a bubble nobody is shoved
    show(tad, angle, power, crit);
    lead.vx *= 0.4;
    lead.vy *= 0.4;
    const more = max(0, push - lead.vx * cos(angle) - lead.vy * sin(angle)); // Nobody gets away faster by being hit
    lead.vx += cos(angle) * more;
    lead.vy += sin(angle) * more;
    if (selectedTadpoles.has(tad.id)) shake(1.2 + 3.3 * power, angle);
  }
  function shake(power, angle) {
    if (!jolt || Date.now() - jolt.at > JOLT_TIME || power > jolt.power) jolt = { at: Date.now(), power, angle };
  }
  // How far the picture is off just now
  function jolted() {
    const q = jolt ? (Date.now() - jolt.at) / JOLT_TIME : 1;
    if (q >= 1) return { x: 0, y: 0 };
    const off = jolt.power * (1 - q) ** 2, along = cos(q * 16) * off, aside = sin(q * 23) * off * 0.4;
    return { x: cos(jolt.angle) * along - sin(jolt.angle) * aside, y: sin(jolt.angle) * along + cos(jolt.angle) * aside };
  }

  // Badly hurt ones leave a trail
  const blowOn = (c) => fighters.get(c.id)?.flinch; // The last one that hit it, if that was lately
  const shareOf = (c) => clamp((c.health || 0) / (c.maxHealth || (npcs[c.id] ? NPC_MAX_HEALTH : MAX_HEALTH)));
  const woundsOf = (c) => { const share = shareOf(c); return share > 0.6 ? 0 : Math.ceil((0.6 - share) / 0.17); }; // Up to four
  const woundAt = (c, i) => { const n = [...String(c.id)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 9973, 7); return (c.angle || 0) + 0.7 + i * 2.2 + (n % 100) / 100; };
  function woundSpot(c, i, far) { // Off its middle. A bacterium is only half as wide as long
    const a = woundAt(c, i) + (c.pose?.turn || 0), lies = c.angle || 0, flat = c.type === 'bacteria' ? 0.5 : 1;
    const along = cos(a - lies) * far, aside = sin(a - lies) * far * flat;
    return { x: cos(lies) * along - sin(lies) * aside, y: sin(lies) * along + cos(lies) * aside, a };
  }
  function bleed(c) {
    const n = woundsOf(c);
    if (!n || random() > 0.018 * n || !isInView(c, 0)) return;
    const { x, y, a } = woundSpot(c, Math.floor(random() * n), (c.radius || 9) * 0.9);
    Dust.leak((c.renderX ?? c.x) + x, (c.renderY ?? c.y) + y, a, toneOf(c), c.radius || 9);
  }

  // The health it had before the last blow, sinking to what is left: { share, before }
  function healthShown(c) {
    const share = shareOf(c), f = fighterOf(c.id), now = Date.now(), h = f.health ||= { share, before: share, at: now, hitAt: 0 };
    if (share < h.share - 0.001) h.hitAt = now;
    if (now - h.hitAt > 280) h.before = max(share, h.before - (now - h.at) / 1000 * 1.1);
    Object.assign(h, { share, before: max(h.before, share), at: now });
    return h;
  }

  // ---------- How a fight moves a body ----------
  // x, y: how far it is from where it swims. long, wide: stretched along `axis` and across it.
  // turn: reeling. tips: where its skin bulges (see cells.js). thrust: how far its stinger is out.
  // heat: how close it is to striking one of yours
  const CALM = { x: 0, y: 0, axis: 0, long: 1, wide: 1, turn: 0, thrust: 0, heat: 0, tips: [] };

  // Where a strike is at: how far out the striker is (-1 drawn back, 0 at home, 1 at its prey)
  function phaseOf(s, now) {
    const t = max(0, now - s.at), { style } = s;
    if (t < s.coil) return { name: 'coil', p: t / s.coil, out: -(1 - (1 - t / s.coil) ** 2) };
    if (t < s.impact) { const q = (t - s.coil) / style.dart; return { name: 'dart', p: q, out: -1 + 2 * q ** 1.7 }; }
    const stay = s.isHit ? Strikes.HOLD : 0, v = clamp((t - s.impact - stay) / (style.back + Strikes.HOLD - stay));
    return { name: 'back', p: v, out: 1 - smooth(v) };
  }

  function poseOf(c) {
    const s = strikes.get(c.id), f = fighters.get(c.id);
    if (!s && !f && !woundsOf(c)) return CALM;
    const now = Date.now(), R = c.radius || 9, pose = { ...CALM, tips: [] };
    if (s) strikePose(pose, s, c, R, now);
    if (!f) return woundPose(pose, c);

    const flinch = f.flinch ? (now - f.flinch.at) / FLINCH_TIME : 1;
    if (flinch < 1) {
      const { angle, k } = f.flinch, throb = exp(-4 * flinch) * cos(flinch * 9), off = k * min(9, 4 + R * 0.12) * sin(PI * min(1, flinch * 1.4)) * (1 - flinch);
      pose.x += cos(angle) * off;
      pose.y += sin(angle) * off;
      if (!s || s.isOver) Object.assign(pose, { axis: angle, long: 1 - 0.3 * k * throb, wide: 1 + 0.2 * k * throb });
    }
    for (const d of f.dents) {
      const q = (now - d.at) / DENT_TIME;
      if (q < 1) pose.tips.push({ a: d.a, k: -0.34 * d.k * exp(-3.6 * q) * cos(q * 11), wide: 0.4 });
    }
    const slipped = f.slip ? (now - f.slip.at) / Strikes.DODGE_TIME : 1;
    if (slipped < 1) Object.assign(pose, { axis: f.slip.angle, long: 1 + 0.34 * (1 - slipped), wide: 1 - 0.2 * (1 - slipped) });
    if (now < f.openUntil) {
      const q = (now - f.openFrom) / (f.openUntil - f.openFrom);
      pose.turn = 0.6 * sin(q * TAU * 1.6) * (1 - q);
      pose.dizzy = 1 - q;
    }
    return woundPose(pose, c);
  }
  function woundPose(pose, c) {
    if (c.type === 'cell') for (let i = woundsOf(c); i--;) pose.tips.push({ a: woundAt(c, i), k: -0.1, wide: 0.13 });
    return pose;
  }

  function strikePose(pose, s, c, R, now) {
    const { name, p, out } = phaseOf(s, now), isCell = c.type === 'cell' && c.variant !== 'dickinsonia', big = min(12, 4 + R * 0.16);
    const preyR = (find(s.to) || s.foe)?.radius || 9, free = max(0, s.gap - R * 0.9 - preyR * 0.75) + (s.isOver && !s.isHit ? 12 : 0);
    // A tadpole flings itself at its prey. A cell comes half the way, and reaches out for the rest
    const far = isCell ? min(free * 0.45, 22) : min(free, 90), go = out < 0 && name !== 'back' ? out * big : out * far;
    pose.x += cos(s.angle) * go;
    pose.y += sin(s.angle) * go;
    pose.axis = s.angle;
    const squeeze = isCell ? 0.55 : 1;
    if (name === 'coil') Object.assign(pose, { long: 1 + 0.24 * squeeze * out, wide: 1 - 0.18 * squeeze * out });
    else if (name === 'dart') { const l = 0.36 * squeeze * sin(PI * min(1, p * 0.9 + 0.1)); Object.assign(pose, { long: 1 + l, wide: 1 - l * 0.55 }); }
    else if (s.isHit) { const throb = exp(-5 * p) * cos(p * 9); Object.assign(pose, { long: 1 - 0.3 * squeeze * throb, wide: 1 + 0.22 * squeeze * throb }); }
    pose.thrust = name === 'coil' ? out * 0.5 : out;
    if (s.isAtUs) pose.heat = name === 'coil' ? p * p : name === 'dart' ? 1 : (1 - p) * 0.5;
    if (!isCell || c.hasSword || c.variant === 'boss') return; // The Leviathan has its arm: see whipOf
    const need = clamp((free - far + preyR * 0.9) / R + 0.12, 0.2, 0.95), armed = max(0, out);
    if (npcs[c.id] && !c.isIdlePlayer) { // Two arms close around the prey
      const spread = name === 'coil' ? 0.95 : lerp(0.95, 0.34, name === 'dart' ? p : 1), k = name === 'coil' ? 0.16 * p : lerp(0.16, need, armed);
      for (const side of [-1, 1]) pose.tips.push({ a: s.angle + side * spread, k: k * (name === 'back' ? armed : 1), wide: 0.3 });
      pose.tips.push({ a: s.angle, k: -0.16 * (name === 'coil' ? p : armed), wide: 0.3 });
    } else pose.tips.push({ a: s.angle, k: name === 'coil' ? 0.12 * out : need * armed, wide: name === 'coil' ? 0.7 : 0.36 });
  }

  // Puts a creature where its fight has it. Joined ones move with their body: see lungeOf
  function place(c) {
    c.pose = poseOf(c);
    if (c.body) return;
    c.renderX += c.pose.x;
    c.renderY += c.pose.y;
  }
  // Joined cells never leave each other: the whole body goes as far as its strike takes it
  function lungeOf(mates) {
    const now = Date.now(), s = mates.map(c => strikes.get(c.id)).find(Boolean);
    let x = 0, y = 0, thrust = 0;
    if (s) {
      const { name, out } = phaseOf(s, now), free = s.gap - BODY_CELL * 0.9 - ((find(s.to) || s.foe)?.radius || 9) * 0.8;
      const go = out < 0 && name !== 'back' ? out * 10 : out * clamp(free, 9, 34);
      x = cos(s.angle) * go;
      y = sin(s.angle) * go;
      thrust = max(0, out);
    }
    for (const c of mates) {
      c.pose = { ...poseOf(c), thrust, long: 1, wide: 1, turn: 0 };
      if (strikes.get(c.id) === s) continue;
      x += c.pose.x / mates.length;
      y += c.pose.y / mates.length;
    }
    return { x, y };
  }

  // Its big arm, which the Leviathan strikes with: { angle, out, far }
  function whipOf(c) {
    const s = strikes.get(c.id);
    if (!s) return null;
    const { name, p, out } = phaseOf(s, Date.now());
    return { angle: s.angle, side: s.at % 2 ? 1 : -1, coil: name === 'coil' ? p : 0, flung: name === 'coil' ? 0 : name === 'dart' ? p : 1, isBack: name === 'back', out, far: (s.reach || 120) * LEEWAY };
  }
  const aimOf = (c) => { const s = strikes.get(c.id); return s ? s.angle : null; };

  // ---------- Drawing, over all creatures ----------
  function draw() {
    const now = Date.now();
    for (const [id, f] of fighters) { // The water a dodge leaves behind
      const q = f.slip ? (now - f.slip.at) / 320 : 1, c = q < 1 && find(id);
      if (!c) continue;
      const x = c.renderX ?? c.x, y = c.renderY ?? c.y, a = atan2(y - f.slip.y, x - f.slip.x), r = (c.radius || 9) * 0.75, w = (1 - q) * r;
      if (hypot(x - f.slip.x, y - f.slip.y) < 6) continue;
      const wake = ctx.createLinearGradient(f.slip.x, f.slip.y, x, y);
      wake.addColorStop(0, 'rgba(190, 232, 255, 0)');
      wake.addColorStop(1, `rgba(190, 232, 255, ${0.5 * (1 - q)})`);
      ctx.fillStyle = wake;
      ctx.beginPath();
      ctx.moveTo(f.slip.x, f.slip.y);
      ctx.lineTo(x - sin(a) * w, y + cos(a) * w);
      ctx.lineTo(x + sin(a) * w, y - cos(a) * w);
      ctx.fill();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of strikes.values()) { // The moment it can't change its way any more
      const q = s.isAtUs && s.isLocked ? (now - s.lockedAt) / 170 : 1, c = q < 1 && find(s.id);
      if (!c) continue;
      const r = (c.radius || 9) * 1.05, x = (c.renderX ?? c.x) + cos(s.angle) * r, y = (c.renderY ?? c.y) + sin(s.angle) * r;
      drawGlint(x, y, (9 + r * 0.3) * (0.6 + 0.4 * sin(PI * q)), 0.95 * (1 - q));
    }
    for (const b of bursts) {
      const q = (now - b.at) / BURST_TIME, out = 1 - (1 - q) ** 3, size = 12 + 20 * b.power, rgb = b.crit ? '255, 214, 120' : '255, 240, 232';
      if (q >= 1) continue; // A picture that took long comes too late for it, and it would only grow and grow
      drawGlow(b.x, b.y, size * (0.8 + 0.7 * out), rgb, (b.crit ? 0.85 : 0.45 + 0.3 * b.power) * (1 - q) ** 2);
      drawGlint(b.x, b.y, size * (0.55 + 0.5 * out), (1 - q) ** 1.5);
      ctx.strokeStyle = `rgba(${rgb}, ${0.6 * (1 - q) ** 1.5})`; // A ripple, open to the side the blow came from
      ctx.lineWidth = 2.4 * (1 - q) + 0.4;
      ctx.beginPath();
      ctx.arc(b.x, b.y, size * (0.3 + 1.1 * out), b.angle - 1.15, b.angle + 1.15);
      ctx.stroke();
    }
    ctx.restore();
  }

  // The wounds themselves, over a creature's skin
  function drawWounds(c, x, y, R) {
    const n = woundsOf(c);
    if (!n) return;
    const { light } = toneOf(c), beat = 0.75 + 0.25 * sin(performance.now() / 190);
    for (let i = 0; i < n; i++) {
      const off = woundSpot(c, i, R * (c.type === 'cell' ? 0.8 : 0.68)), { a } = off, wx = x + off.x, wy = y + off.y, long = max(2.4, R * 0.17);
      drawGlow(wx, wy, long * 2.4, light.map(Math.round).join(', '), 0.5 * beat);
      ctx.fillStyle = 'rgba(58, 8, 26, 0.72)';
      ctx.beginPath();
      ctx.ellipse(wx, wy, long, long * 0.42, a + 0.5 * (i % 2 ? 1 : -1), 0, TAU);
      ctx.fill();
    }
  }

  // ---------- News from the server ----------
  function listen() {
    socket.on('strike', hear);
    socket.on('opened', ({ id, time }) => open(id, time || styleOf(find(id) || { id }).open));
    socket.on('dodge', ({ id, angle }) => {
      const c = find(id);
      if (!c || (own(id) && !isSecondaryWindow)) return;
      slips(id, angle, c);
      for (const s of strikes.values()) if (!s.isOver && crewOf(c).some(t => t.id === s.to)) Object.assign(s, { isDodged: true, isLocked: true, lockedAt: Date.now() });
    });
    socket.on('playerAttacked', hitByPlayer);
  }

  return {
    strike, step, slide, slip, crewOf, wayFor, whoDodges, threatTo, isFighting, isOpen, isSlipping, slipFar, spinOf, weakness, feel, show, blowOn,
    place, lungeOf, whipOf, aimOf, shake, jolted, healthShown, draw, drawWounds, listen, CALM
  };
})();

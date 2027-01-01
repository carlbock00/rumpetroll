// What a base is doing, so that one can see it at a glance: a ring around each worker that fills up
// while it works, charges around a Protector that go out one by one, streams in the tubes, and a sign at whoever has stopped for want of something. How the work itself goes is in
// structures.js and base.js, and what keeps it going in home.js. Loaded before game.js, sharing its scope.
const Works = (() => {
  const { min, max, floor, round, sin, cos, atan2, hypot, exp, PI } = Math, TAU = 2 * PI;
  const LOOK_EVERY = 350;        // ms
  const COLORS = { plankton: '132, 255, 190', atp: '255, 212, 84', enzyme: '240, 130, 180', ore: '226, 120, 76', iron: '206, 220, 240', lipid: '250, 200, 110', scale: '140, 180, 255' };
  const CHARGES = 12;
  const clamp = (v, lo = 0, hi = 1) => max(lo, min(hi, v));
  const placeOf = (c) => ({ x: c.renderX ?? c.x, y: c.renderY ?? c.y });
  const { isFarmer } = Structures;
  const richAt = (c) => Biomes.valueAt('food', c.x, c.y);
  const an = (n) => (n >= 10 ? round(n) : round(n * 10) / 10); // An hour
  const usesPlankton = (c) => c.job === 'power' || c.job === 'press' || c.job === 'storage';

  // ---------- Who does what, and what is in the way ----------
  // is: 'runs', 'waits' (it will go on by itself), 'lacks' (it won't) or 'rests'. sign: what it needs, as an item, or
  // 'link', 'farm', 'home', 'vent'. text: the same in words, for its card and for whoever points at the sign
  let tubesNow = [], flow = new Map(); // All nanotubes, and how much plankton an hour goes through each
  const comesTo = (c) => tubesNow.filter(t => t.to === c).reduce((n, t) => n + (flow.get(t) || 0), 0);
  // Is there anybody up the tubes who has some, or makes some?
  function hasSupply(c) {
    const up = new Set([c]);
    for (const at of up) for (const t of tubesNow) if (t.to === at) up.add(t.from);
    return [...up].some(o => o !== c && (isFarmer(o) || o.food >= 1));
  }
  // Those who see to themselves: guards and gatherers
  const DOES = { fight: ['runs', 'Drives it off'], fetch: ['runs', 'Gathers plankton'], bring: ['runs', 'Brings it home'], hide: ['waits', 'Hides from danger'], look: ['runs', 'Looks for plankton'], full: ['lacks', 'Full, and nobody at home has room', 'plankton'] };
  function statusOf(c) {
    if (Home.isSteeredByHand(c)) return { is: 'manual', text: 'You steer it' };
    if (Base.isOnGuard(c)) return { is: 'runs', text: 'Guards the base' };
    if (Base.isCarrier(c)) return Convoys.statusOf(c);
    if (Base.isGatherer(c)) { const [is, text, sign] = DOES[Home.taskOf(c)?.why] || ['waits', 'Off duty for a moment']; return { is, text, sign }; }
    const pool = Home.poolOf(c), atp = Structures.atpOf(pool), isFull = !Structures.hasRoomFor(pool, 1), isHome = Base.isBase(pool), status = (is, text, sign) => ({ is, text, sign });
    const lacksAtp = () => (isHome || !myTadpoles.some(Base.isSettled) ? status('lacks', 'Needs ATP: a Powerhouse makes it, or “Make ATP”', 'atp') : status('lacks', 'Needs ATP: bring it into the bubble, or link it there with a nanotube', 'home'));
    const leads = tubesNow.some(t => t.from === c); // Somewhere, by a tube
    if (c.type === 'bacteria') {
      if (!c.isFarming) return leads ? status('lacks', 'Not farming: click “Farm”', 'farm') : status('rests', 'Not farming');
      if (heldOf(c, 'plankton') < getFoodCapacity(c)) return status('runs', `Farms ${an(farmsAnHour(c))} plankton an hour`);
      if (leads) return status('waits', 'Full: nobody needs more');
      return myTadpoles.some(usesPlankton) ? status('lacks', 'Full: a nanotube from here to a Powerhouse or Vacuole would empty it', 'link') : status('waits', 'Full: drag its plankton to others');
    }
    if (c.job === 'collector') {
      if (farmsAnHour(c) < 0.5) return status('lacks', 'Needs a vent: bring it right above one, best a bloom vent', 'vent');
      if (heldOf(c, 'plankton') < getFoodCapacity(c)) return status('runs', `Filters ${an(farmsAnHour(c))} plankton an hour`);
      return leads ? status('waits', 'Full: nobody needs more') : status('lacks', 'Full: a nanotube from here to a Powerhouse would empty it', 'link');
    }
    if (c.job === 'brood') {
      if (c.isHibernating) return status('runs', 'Hibernates');
      return heldOf(c, 'nucleotide') || freeItems ? status('waits', 'Ready to hibernate (V)') : status('waits', 'A nucleotide lets it give birth');
    }
    if (c.hasProtector) {
      if (atp && Structures.isFrail(c)) return status('frail', c.open ? 'Settling' : 'Moving');
      if (!atp) return status('lacks', c.circle ? 'No ATP: its bubble is fading' : 'Needs ATP', 'atp');
      const hours = Base.hoursOf(c, myTadpoles, farmsAnHour, paceAt, richAt);
      return hours < 1 ? status('lacks', `${Safety.inWords(hours)} left`, 'atp') : status('runs', hours === Infinity ? 'Never runs out' : `${Safety.inWords(hours)} left`);
    }
    if (c.job === 'power') {
      if (!c.jobBusy && isFull) return isHome || !myTadpoles.some(Base.isSettled) ? status('waits', 'Full of ATP') : status('lacks', 'Full: bring it into the bubble', 'home');
      if (c.jobBusy || heldOf(c, 'plankton') >= 2) {
        const can = 3600000 / Structures.grown(c, 'time') * paceAt(c), comes = comesTo(c), isStocked = tubesNow.some(t => t.to === c && t.from.job === 'storage' && t.from.food > 4);
        return status('runs', `Makes ${an(comes && !isStocked ? min(can, comes / 2) : can)} ATP an hour`);
      }
      return hasSupply(c) || pool.some(p => p.hasProtector && Base.gatherersOf(p, myTadpoles).length) ? status('waits', 'Waits for plankton') : status('lacks', 'Needs plankton: a nanotube from a collar cell, a bacterium that farms or a Vacuole', 'plankton');
    }
    if (c.job === 'gland') return atp >= 1 ? status('runs', `${floor(atp + 1e-6)} shots`) : lacksAtp();
    if (c.job === 'ribo') {
      if (c.jobBusy) return status('runs', 'Makes 2 enzymes');
      if ((c.items?.enzyme || 0) >= 6) return status('waits', 'Full of enzymes');
      return atp < 3 ? lacksAtp() : status('lacks', 'Needs a nucleotide', 'nucleotide');
    }
    if (Structures.isWorkshop(c)) return workshopStatus(c, atp, leads, status, lacksAtp);
    return null;
  }
  // A drill or a workshop: what it makes an hour, or what it waits for
  function workshopStatus(c, atp, leads, status, lacksAtp) {
    const job = Structures.jobOf(c), [[product, n]] = Object.entries(job.makes), name = Landmarks.ITEMS[product].name.toLowerCase(), pace = c.job === 'drill' ? paceAt(c) : 1;
    if (c.job === 'drill' && !pace) return status('lacks', 'No ore here: bring it above an ore field', 'ore');
    if (heldOf(c, product) >= Structures.MADE) return leads ? status('waits', `Full of ${name}: what comes next takes no more`) : status('lacks', `Full of ${name}: a nanotube from here would take it on`, 'link');
    if (c.jobBusy) return status('runs', `Makes ${an(n * 3600000 / Structures.grown(c, 'time') * pace)} ${name} an hour`);
    const missing = Object.entries(job.takes).find(([kind, some]) => kind !== 'atp' && heldOf(c, kind) < some)?.[0];
    if (missing) {
      const what = Landmarks.ITEMS[missing].name.toLowerCase(), comes = tubesNow.some(t => t.to === c && Structures.canUse(c, missing) && (t.from.job === 'storage' || Structures.jobOf(t.from)?.makes?.[missing] || (missing === 'plankton' && !Structures.isMaker(t.from))));
      return comes ? status('waits', `Waits for ${what}`) : status('lacks', `Needs ${what}: a nanotube has to bring it`, missing);
    }
    return atp < (job.takes.atp || 0) ? lacksAtp() : status('waits', 'Begins');
  }

  // ---------- What flows where ----------
  // As workStep() would have it, for as long as it goes on. In the bubble ATP needs no tube: it is there for everybody. A tube
  // that leads out of it carries some as well. { a, b, kind, rate } for each
  const isStuck = (p) => p.job === 'power' && !p.jobBusy && !Structures.hasRoomFor(Home.poolOf(p), 1);
  function streamsNow() {
    tubesNow = Structures.tubesOf(myTadpoles);
    flow = Structures.currentsOf(tubesNow, c => (isFarmer(c) ? farmsAnHour(c) : 0), c => (isStuck(c) ? 0 : Structures.anHour(c, 'plankton', c.job === 'power' ? paceAt(c) : 1)));
    lines = new Map(tubesNow.map(t => [pairOf(t.from, t.to), t]));
    return tubesNow.flatMap(t => {
      const { from, to } = t, out = [];
      const isOut = (c) => !c.circle && !Home.coverOf(c), makers = [from, to].filter(c => c.job === 'power');
      if ((isOut(from) || isOut(to)) && Structures.atpHeld(from) && Structures.atpHeld(to) && Home.atp(from) >= 1) { const a = makers.length === 1 ? makers[0] : from; out.push({ a, b: a === from ? to : from, kind: 'atp', rate: 120 }); }
      return out;
    });
  }

  let looked = -1e9, statuses = new Map(), streams = [], tubes = new Map(), lines = new Map(); // lines: two that a tube connects → that tube
  const pairOf = (a, b) => (a.id < b.id ? `${a.id} ${b.id}` : `${b.id} ${a.id}`);
  function look() {
    const now = performance.now();
    if (now - looked < LOOK_EVERY) return;
    looked = now;
    statuses = new Map();
    streams = streamsNow();
    for (const c of myTadpoles) { const s = statusOf(c); if (s) statuses.set(c, s); }
    tubes = new Map();
    for (const s of streams) tubes.set(pairOf(s.a, s.b), [...(tubes.get(pairOf(s.a, s.b)) || []), s]);
  }
  const statusFor = (c) => statuses.get(c) || null;

  // ---------- Streams ----------
  // Beads on their way, the closer together the more flows. at(s): the point after that share of it
  function beads(kind, rate, long, at, from = 0, to = 1, most = 40) {
    const gap = clamp(44 - rate / 9, 15, most), now = performance.now() / 1000 * (kind === 'atp' ? 40 : 32), rgb = COLORS[kind];
    for (let d = now % gap; d < long; d += gap) {
      const s = d / long, seen = clamp((s - from) / 0.12) * clamp((to - s) / 0.12);
      if (seen <= 0) continue;
      const { x, y } = at(s), tail = at(max(from, s - 11 / long)), half = at(max(from, s - 5.5 / long));
      drawGlow(x, y, 7.5, rgb, 0.6 * seen);
      ctx.fillStyle = ctx.strokeStyle = `rgb(${rgb})`;
      ctx.globalAlpha = seen * 0.32; // What it draws behind it shows which way it goes
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(x, y); ctx.stroke();
      ctx.globalAlpha = seen * 0.5;
      ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.moveTo(half.x, half.y); ctx.lineTo(x, y); ctx.stroke();
      ctx.globalAlpha = seen;
      ctx.beginPath(); ctx.arc(x, y, 2.5, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
  // What is in a tube, one behind the other, as large as it fits
  function thing(kind, x, y, size = 13) {
    if (kind === 'plankton') {
      drawGlow(x, y, 8, COLORS.plankton, 0.55);
      ctx.fillStyle = `rgb(${COLORS.plankton})`;
      ctx.beginPath(); ctx.arc(x, y, 2.9, 0, TAU); ctx.fill();
      return;
    }
    const image = imageOf(kind);
    drawGlow(x, y, size * 0.8, COLORS[kind] || '220, 235, 255', 0.35);
    if (image.complete && image.naturalWidth) ctx.drawImage(image, x - size / 2, y - size / 2, size, size);
  }
  const picture = (kind, x, y, size, g = ctx) => { const image = imageOf(kind); if (image.complete && image.naturalWidth) g.drawImage(image, x - size / 2, y - size / 2, size, size); };
  // What stands in front there is in the way: whoever is at the end has enough of it, and waits for something else
  const waitsSince = new Map();  // Tube's id → since when its first thing has not moved on
  function isJammed(t, belt) {
    const first = belt[0], need = Structures.isWorkshop(t.to) && Object.entries(Structures.jobOf(t.to).takes).find(([kind, n]) => kind !== 'atp' && heldOf(t.to, kind) < n)?.[0];
    if (!first || !need || first.kind === need || t.to.jobBusy || first.at < Structures.longOf(t) - 1) { waitsSince.delete(t.id); return null; }
    if (!waitsSince.has(t.id)) waitsSince.set(t.id, performance.now());
    return performance.now() - waitsSince.get(t.id) > 4000 ? need : null;
  }
  // p, q: its two ends, of which p is where it starts
  function drawBelt(t, p, q) {
    const belt = Structures.beltOf(t), long = hypot(q.x - p.x, q.y - p.y) || 1, isShort = t.from.body && t.from.body.id === t.to.body?.id, start = isShort ? 0 : Structures.rimOf(t, t.from), room = isShort ? Structures.longOf(t) : long;
    for (const { kind, at } of belt) {
      const s = clamp((start + at) / room), { x, y } = isShort ? { x: p.x + (q.x - p.x) * s, y: p.y + (q.y - p.y) * s } : tubePoint(p.x, p.y, q.x, q.y, s);
      thing(kind, x, y, isShort ? 12 : 16);
      const need = belt[0].at === at && isJammed(t, belt);
      if (!need) continue;
      const beat = 0.6 + 0.4 * sin(performance.now() / 200);
      ctx.strokeStyle = `rgba(255, 110, 90, ${beat})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, TAU); ctx.stroke();
      Hover.add(x, y, 12, `In the way: ${titleOf(t.to)} waits for ${Landmarks.ITEMS[need].name.toLowerCase()}`);
    }
    return belt.length > 0;
  }
  // The same in the tubes of others. Their browsers say what is in there, and not where
  function drawCargo({ id, from, to }, p, q) {
    const [, ...kinds] = from.cargo?.find(line => line.startsWith(`${id} `))?.split(' ') || [], long = hypot(q.x - p.x, q.y - p.y) || 1, { speed, gap } = Structures.BELT, room = max(long - 50, kinds.length * gap);
    kinds.forEach((kind, i) => { const s = (25 + (performance.now() / 1000 * speed + i * gap) % room) / long; if (s < 1) { const { x, y } = tubePoint(p.x, p.y, q.x, q.y, s); thing(kind, x, y, 13); } });
    return kinds.length > 0;
  }
  // Inside of a tube between two of ours (bodies.js). Returns false if nothing flows there
  function drawTube(a, b, p = placeOf(a), q = placeOf(b)) {
    const flows = tubes.get(pairOf(a, b)), t = lines.get(pairOf(a, b)), isFull = !!t && Structures.beltOf(t).length > 0;
    if (!flows) { if (isFull) t.from === a ? drawBelt(t, p, q) : drawBelt(t, q, p); return isFull; }
    const m = bendOf(p.x, p.y, q.x, q.y), long = hypot(q.x - p.x, q.y - p.y);
    ctx.lineCap = 'round';
    for (const [i, { a: from, kind, rate }] of flows.entries()) {
      const lane = flows.length > 1 ? (i - (flows.length - 1) / 2) * 5 : 0, way = atan2(q.y - p.y, q.x - p.x) + PI / 2, ox = cos(way) * lane, oy = sin(way) * lane, isBack = from !== a;
      ctx.strokeStyle = `rgba(${COLORS[kind]}, 0.3)`;
      ctx.lineWidth = flows.length > 1 ? 3.5 : 5;
      ctx.beginPath(); ctx.moveTo(p.x + ox, p.y + oy); ctx.quadraticCurveTo(m.x + ox, m.y + oy, q.x + ox, q.y + oy); ctx.stroke();
      beads(kind, rate, long, (s) => { const { x, y } = tubePoint(p.x, p.y, q.x, q.y, isBack ? 1 - s : s); return { x: x + ox, y: y + oy }; });
    }
    if (isFull) t.from === a ? drawBelt(t, p, q) : drawBelt(t, q, p);
    return true;
  }

  // ---------- Rings ----------
  const rings = new Map();       // creature → { share, doneAt }: how much of its ring is shown by now
  function ringOf(c, share, passed) {
    let r = rings.get(c);
    if (!r) rings.set(c, r = { share, doneAt: -1e9 });
    if (share < r.share - 0.3) { r.doneAt = performance.now(); r.share = share; } // One is ready, and the next begins
    r.share += (share - r.share) * (1 - exp(-passed * 3));
    return r;
  }
  function arc(x, y, R, from, to, style, wide) {
    ctx.strokeStyle = style;
    ctx.lineWidth = wide;
    ctx.beginPath(); ctx.arc(x, y, R, from, to); ctx.stroke();
  }
  // Around a creature, but in a joined one inside of its own cell
  const ringAround = (c, out) => (c.body ? 21 : c.radius * cellSizeOf(c) + out);
  // How far the next one is that it makes
  function progress(c, rgb, share, passed, isRunning) {
    const { x, y } = placeOf(c), R = ringAround(c, 5), r = ringOf(c, share, passed), flash = clamp(1 - (performance.now() - r.doneAt) / 700);
    ctx.lineCap = 'round';
    arc(x, y, R, 0, TAU, `rgba(${rgb}, ${isRunning ? 0.2 : 0.1})`, 2.6);
    if (isRunning && r.share > 0.01) arc(x, y, R, -PI / 2, -PI / 2 + TAU * clamp(r.share), `rgba(${rgb}, 0.95)`, 2.8);
    if (flash) arc(x, y, R + 9 * (1 - flash), 0, TAU, `rgba(${rgb}, ${0.8 * flash})`, 3 * flash + 0.5);
  }
  // What a Protector has left, as so many charges around it
  function charges(c, now) {
    ctx.globalAlpha = Structures.isFrail(c) ? 0.4 : 1;
    const { x, y } = placeOf(c), R = ringAround(c, 8), pool = Home.poolOf(c), has = Structures.atpOf(pool) / Structures.holdOf(pool) * CHARGES, isLow = statuses.get(c)?.is === 'lacks', beat = 0.6 + 0.4 * sin(now / 190);
    ctx.lineCap = 'butt';
    for (let i = 0; i < CHARGES; i++) {
      const from = -PI / 2 + (i + 0.13) / CHARGES * TAU, wide = 0.74 / CHARGES * TAU, share = clamp(has - i);
      arc(x, y, R, from, from + wide, isLow ? `rgba(255, 110, 90, ${0.2 + 0.25 * beat})` : 'rgba(255, 212, 84, 0.2)', 4);
      if (share > 0.02) arc(x, y, R, from, from + wide * share, isLow ? `rgba(255, 170, 84, ${0.75 + 0.25 * beat})` : 'rgb(255, 214, 92)', 4);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- Signs ----------
  const images = {};
  const imageOf = (kind) => { if (!images[kind]) { images[kind] = new Image(); images[kind].src = itemIcon(kind); } return images[kind]; };
  // What it needs, in a small round window at its upper right. It beats, so that one looks there
  function drawSign(c, { sign: kind, text }, now) {
    const { x: cx, y: cy } = placeOf(c), r = (c.radius || 20) * cellSizeOf(c), beat = 1 + 0.09 * sin(now / 230), x = cx + r * 0.8 + 6, y = cy - r * 0.8 - 6;
    Hover.add(x, y, 15, `${titleOf(c)}: ${text}`);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(beat, beat);
    drawGlow(0, 0, 24, '255, 96, 78', 0.4 + 0.2 * sin(now / 230));
    ctx.beginPath(); ctx.arc(0, 0, 11.5, 0, TAU);
    ctx.fillStyle = 'rgba(28, 12, 22, 0.94)'; ctx.fill();
    ctx.strokeStyle = 'rgb(255, 122, 98)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.lineCap = 'round';
    ctx.strokeStyle = ctx.fillStyle = '#ffe3d8';
    if (kind === 'link') { // Two ends that don't meet
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(-7, 3.5); ctx.lineTo(-2.6, 1.3); ctx.moveTo(7, -3.5); ctx.lineTo(2.6, -1.3); ctx.stroke();
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(-s * 7, s * 3.5, 2.2, 0, TAU); ctx.fill(); }
    } else if (kind === 'home') { // Into a bubble
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(1.5, 0, 6.2, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(1.6, 0); ctx.moveTo(-1.2, -2.8); ctx.lineTo(1.8, 0); ctx.lineTo(-1.2, 2.8); ctx.stroke();
    } else if (kind === 'vent') { // Warm water that rises
      ctx.lineWidth = 1.8;
      for (const dx of [-4.5, 0, 4.5]) { ctx.beginPath(); ctx.moveTo(dx, 6); ctx.bezierCurveTo(dx - 3, 2, dx + 3, -2, dx, -6); ctx.stroke(); }
    } else if (kind === 'farm') { // Light to live on
      ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.arc(0, 0, 3, 0, TAU); ctx.fill();
      ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; ctx.moveTo(cos(a) * 5.2, sin(a) * 5.2); ctx.lineTo(cos(a) * 7.4, sin(a) * 7.4); } ctx.stroke();
    } else if (imageOf(kind).complete) ctx.drawImage(imageOf(kind), -8, -8, 16, 16);
    ctx.beginPath(); ctx.arc(8.5, 7.5, 5, 0, TAU);
    ctx.fillStyle = 'rgb(255, 96, 78)'; ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(7.6, 4.6, 1.8, 3.6);
    ctx.fillRect(7.6, 9.1, 1.8, 1.8);
    ctx.restore();
  }
  // How long a Protector goes on, right below it
  function drawHours(c, status) {
    const { x, y } = placeOf(c), hours = Base.hoursOf(c, myTadpoles, farmsAnHour, paceAt, richAt), text = !Home.atp(c) && !c.atp ? 'No ATP' : !c.open ? 'Moving' : hours === Infinity ? '∞' : Safety.inWords(hours);
    ctx.save();
    ctx.font = '700 12px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const icon = 13, wide = ctx.measureText(text).width + icon + 4, left = x - wide / 2, low = y + c.radius * cellSizeOf(c) + 24, isBad = status.is === 'lacks' || status.is === 'frail';
    ctx.fillStyle = 'rgba(5, 16, 28, 0.72)';
    ctx.beginPath(); ctx.roundRect(left - 7, low - 9.5, wide + 14, 19, 9.5); ctx.fill();
    if (imageOf('atp').complete) ctx.drawImage(imageOf('atp'), left, low - icon / 2, icon, icon);
    ctx.fillStyle = isBad ? 'rgb(255, 150, 124)' : 'rgb(255, 224, 140)';
    ctx.fillText(text, left + icon + 4, low + 0.5);
    ctx.restore();
  }
  // A shield in two halves, for a Protector without its bubble: ours, and those of others, too
  function drawBrokenShield(c, now) {
    const { x: cx, y: cy } = placeOf(c), R = (c.radius || 30) * cellSizeOf(c), x = cx - R * 0.8 - 6, y = cy - R * 0.8 - 6;
    Hover.add(x, y, 14, `${myTadpoles.includes(c) ? titleOf(c) : 'Protector'}: frail without its bubble`);
    ctx.save();
    ctx.translate(x, y);
    drawGlow(0, 0, 22, '255, 108, 118', 0.34 + 0.12 * sin(now / 300));
    ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU);
    ctx.fillStyle = 'rgba(28, 12, 22, 0.92)'; ctx.fill();
    ctx.strokeStyle = 'rgb(255, 140, 146)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#ffdfe0';
    const crack = [[0.6, -6.4], [-1, -2.6], [1.2, 0], [-0.8, 3], [0.2, 6.6]];
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(s * 1.1, s * 0.5);
      ctx.rotate(s * 0.1);
      ctx.beginPath();
      for (const [px, py] of crack) ctx.lineTo(px, py);
      ctx.quadraticCurveTo(s * 5.4, 3.4, s * 5.4, -1);
      ctx.lineTo(s * 5.4, -4.6);
      ctx.quadraticCurveTo(s * 2.6, -4.8, crack[0][0], crack[0][1]);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // ---------- Every frame ----------
  let drawnAt = 0;
  const isInView = (c, room = 70) => { const { x, y } = placeOf(c); return Math.abs(x - camera.x) < view.width / 2 + room && Math.abs(y - camera.y) < view.height / 2 + room; };
  // Over the creatures: rings and charges
  function draw() {
    look();
    const now = performance.now(), passed = min(0.1, (now - drawnAt) / 1000);
    drawnAt = now;
    if (isSecondaryWindow) return;
    ctx.save();
    // Tubes between joined cells run over them, from one organ to the other
    for (const [i, a] of myTadpoles.entries()) if (a.seams && a.lines?.length && isInView(a)) for (const b of myTadpoles.slice(i + 1)) {
      if (!b.seams || !sameBody(a, b) || !lineBetween(a, b)) continue;
      const p = placeOf(a), q = placeOf(b), long = hypot(q.x - p.x, q.y - p.y) || 1, k = min(0.3, 13 / long), at = (s) => ({ x: p.x + (q.x - p.x) * s, y: p.y + (q.y - p.y) * s }), from = at(k), to = at(1 - k);
      drawTubeSkin(from.x, from.y, to.x, to.y, 1.5, 0.85);
      drawTube(a, b, from, to);
      for (const { x, y } of [from, to]) { ctx.fillStyle = 'rgba(190, 226, 240, 0.9)'; ctx.beginPath(); ctx.arc(x, y, 3.4, 0, TAU); ctx.fill(); ctx.fillStyle = 'rgba(12, 36, 54, 0.95)'; ctx.beginPath(); ctx.arc(x, y, 1.8, 0, TAU); ctx.fill(); } // Its mouths
    }
    for (const c of myTadpoles) {
      const status = statuses.get(c);
      if (!status || !isInView(c)) continue;
      const isRunning = status.is === 'runs';
      if (Structures.isMaker(c)) progress(c, COLORS[Object.keys(Structures.jobOf(c).makes)[0]], c.jobBusy ? (c.jobWork || 0) / Structures.grown(c, 'time') : 0, passed, isRunning || c.jobBusy);
      else if (c.type === 'bacteria') { if (c.isFarming) progress(c, COLORS.plankton, isRunning ? c.farmingAccumulator || 0 : 1, passed, isRunning); }
      else if (c.job === 'collector') progress(c, COLORS.plankton, isRunning ? c.farmingAccumulator || 0 : 1, passed, isRunning);
      else if (c.hasProtector) charges(c, now);
    }
    for (const c of rings.keys()) if (!myTadpoles.includes(c)) rings.delete(c);
    ctx.restore();
  }
  // And over everything else: what is missing
  function drawSigns() {
    if (isSecondaryWindow) return;
    const now = performance.now();
    for (const c of [...myTadpoles, ...Object.values(npcs), ...Object.values(strangers)]) if (Structures.isFrail(c) && isInView(c)) drawBrokenShield(c, now);
    for (const c of myTadpoles) {
      const status = statuses.get(c);
      if (!status || !isInView(c)) continue;
      if (c.hasProtector) drawHours(c, status);
      if (status.sign) drawSign(c, status, now);
    }
    drawKnobs();
    if (lining) markPartners(now);
  }
  // While one chooses the other end of a tube: who would make sense there
  function markPartners(now) {
    const isGood = (c) => {
      const is = (t, what) => (what === 'farmer' ? t.type === 'bacteria' || t.job === 'collector' : t.job === what);
      return [['farmer', 'power', 'plankton'], ['farmer', 'storage', 'plankton'], ['storage', 'power', 'plankton'], ['storage', 'ribo', 'enzyme'], ['storage', 'brood', 'enzyme'], ['ribo', 'storage', 'enzyme']].find(([one, other]) => is(lining, one) && is(c, other))?.[2];
    };
    for (const c of myTadpoles) {
      if (c === lining || lineBetween(lining, c) || !isInView(c) || hypot(c.x - lining.x, c.y - lining.y) > TUBE_REACH) continue;
      const kind = isGood(c), { x, y } = placeOf(c), R = c.radius * cellSizeOf(c) + 13 + 2.5 * sin(now / 200);
      if (kind) drawTargetRing(x, y, R, COLORS[kind]);
    }
  }

  return { draw, drawSigns, drawTube, drawCargo, picture, statusFor, look, statusOf };
})();

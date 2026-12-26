// What a base is doing, so that one can see it at a glance: a ring around each worker that fills up
// while it works, charges around a Protector that go out one by one, streams in the tubes, and a sign at whoever has stopped for want of something. How the work itself goes is in
// structures.js and base.js, and what keeps it going in home.js. Loaded before game.js, sharing its scope.
const Works = (() => {
  const { min, max, floor, round, sin, cos, atan2, hypot, exp, PI } = Math, TAU = 2 * PI;
  const LOOK_EVERY = 350;        // ms
  const COLORS = { plankton: '132, 255, 190', atp: '255, 212, 84', enzyme: '240, 130, 180' };
  const CHARGES = 12;
  const clamp = (v, lo = 0, hi = 1) => max(lo, min(hi, v));
  const placeOf = (c) => ({ x: c.renderX ?? c.x, y: c.renderY ?? c.y });
  const isFarmer = (c) => c.type === 'bacteria' && !!c.isFarming;
  const paceAt = (c) => Biomes.valueAt('atp', c.x, c.y), richAt = (c) => Biomes.valueAt('food', c.x, c.y);
  const an = (n) => (n >= 10 ? round(n) : round(n * 10) / 10); // An hour
  const usesPlankton = (c) => c.job === 'power' || c.job === 'storage';

  // ---------- Who does what, and what is in the way ----------
  // is: 'runs', 'waits' (it will go on by itself), 'lacks' (it won't) or 'rests'. sign: what it needs, as an item, or
  // 'link', 'farm', 'home'. text: the same in words, for its card
  const hasStock = (net, me) => net.some(c => c !== me && (isFarmer(c) || (c.job === 'storage' && c.food >= 1)));
  // Those who see to themselves: guards and gatherers
  const DOES = { fetch: ['runs', 'Gathers plankton'], bring: ['runs', 'Brings it home'], hide: ['waits', 'Hides from danger'], rest: ['waits', 'Finds nothing just now'], full: ['lacks', 'Full, and nobody at home has room', 'plankton'] };
  function statusOf(c, net) { // net: those it is linked with by nanotubes
    if (Base.isGatherer(c)) { const [is, text, sign] = DOES[Home.taskOf(c)?.why] || ['waits', 'Off duty for a moment']; return { is, text, sign }; }
    const pool = Home.poolOf(c), atp = Structures.atpOf(pool), isFull = !Structures.hasRoomFor(pool, 1), isHome = Base.isBase(pool), status = (is, text, sign) => ({ is, text, sign });
    const lacksAtp = () => (isHome || !myTadpoles.some(Base.isSettled) ? status('lacks', 'Needs ATP', 'atp') : status('lacks', 'Needs ATP: bring it into the bubble', 'home'));
    if (c.type === 'bacteria') {
      const isWanted = net.some(usesPlankton);
      if (!c.isFarming) return isWanted ? status('lacks', 'Not farming: click “Farm”', 'farm') : status('rests', 'Not farming');
      if (heldOf(c, 'plankton') < getFoodCapacity(c)) return status('runs', `Farms ${an(farmsAnHour(c))} plankton an hour`);
      if (isWanted) return status('waits', 'Full: nobody needs more');
      return myTadpoles.some(usesPlankton) ? status('lacks', 'Full: link it to a Powerhouse with a nanotube', 'link') : status('waits', 'Full: drag its plankton to others');
    }
    if (c.hasProtector) {
      if (atp && !c.open) return status('waits', 'On the move');
      if (!atp) return status('lacks', c.circle ? 'Fading away' : 'Needs ATP', 'atp');
      const hours = Base.hoursOf(c, myTadpoles, farmsAnHour, paceAt, richAt);
      return hours < 1 ? status('lacks', `${Safety.inWords(hours)} left`, 'atp') : status('runs', hours === Infinity ? 'Never runs out' : `Runs for ${Safety.inWords(hours)}`);
    }
    if (c.job === 'power') {
      if (!c.jobBusy && isFull) return isHome || !myTadpoles.some(Base.isSettled) ? status('waits', 'Full of ATP') : status('lacks', 'Full: bring it into the bubble', 'home');
      if (c.jobBusy || heldOf(c, 'plankton') >= 2) {
        const powers = net.filter(o => o.job === 'power'), can = 3600000 / Structures.grown(c, 'time') * paceAt(c), farmed = net.filter(isFarmer).reduce((sum, o) => sum + farmsAnHour(o), 0);
        return status('runs', `Makes ${an(net.some(o => o.job === 'storage' && o.food > 4) ? can : farmed ? min(can, farmed / 2 / powers.length) : can)} ATP an hour`);
      }
      return hasStock(net, c) || pool.some(p => p.hasProtector && Base.gatherersOf(p, myTadpoles).length) ? status('waits', 'Waits for plankton') : status('lacks', 'Needs plankton: link a bacterium that farms with a nanotube', 'plankton');
    }
    if (c.job === 'gland') return atp >= 1 ? status('runs', `${floor(atp + 1e-6)} shots`) : lacksAtp();
    if (c.job === 'ribo') {
      if (c.jobBusy) return status('runs', 'Makes 2 enzymes');
      if ((c.items?.enzyme || 0) >= 6) return status('waits', 'Full of enzymes');
      return atp < 3 ? lacksAtp() : status('lacks', 'Needs a nucleotide', 'nucleotide');
    }
    return null;
  }

  // ---------- What flows where ----------
  // As workStep() would have it, for as long as it goes on: plankton through the nanotubes, from those who farm to the Powerhouses,
  // and what is left into a Vacuole. ATP needs no tube: it is there for everybody in the base. { a, b, kind, rate } for every tube on the way
  function streamsOf(net) {
    const pieces = new Map(), next = new Map(net.map(t => [t, net.filter(o => o !== t && lineBetween(t, o))]));
    function wayTo(from, isGoal) {
      const came = new Map([[from, null]]);
      for (const t of came.keys()) {
        if (t !== from && isGoal(t)) { const way = [t]; while (came.get(way[0])) way.unshift(came.get(way[0])); return way; }
        for (const o of next.get(t)) if (!came.has(o)) came.set(o, t);
      }
      return null;
    }
    function run(way, kind, rate) {
      if (!way) return false;
      for (let i = 1; i < way.length; i++) {
        const [a, b] = [way[i - 1], way[i]], key = `${a.id}>${b.id} ${kind}`, piece = pieces.get(key);
        if (piece) piece.rate += rate;
        else pieces.set(key, { a, b, kind, rate });
      }
      return true;
    }
    const isStuck = (p) => !p.jobBusy && !Structures.hasRoomFor(Home.poolOf(p), 1), powers = net.filter(c => c.job === 'power' && !isStuck(c)), stores = net.filter(c => c.job === 'storage'), fed = new Set();
    for (const f of net.filter(isFarmer)) {
      const way = wayTo(f, t => powers.includes(t)) || wayTo(f, t => stores.includes(t) && storageOf(t) - storedIn(t) > 10);
      if (run(way, 'plankton', farmsAnHour(f))) fed.add(way.at(-1));
    }
    for (const p of powers) if (!fed.has(p)) run(wayTo(p, t => stores.includes(t) && t.food >= 1)?.reverse(), 'plankton', 200);
    return [...pieces.values()];
  }

  let looked = -1e9, statuses = new Map(), streams = [], tubes = new Map();
  const pairOf = (a, b) => (a.id < b.id ? `${a.id} ${b.id}` : `${b.id} ${a.id}`);
  function look() {
    const now = performance.now();
    if (now - looked < LOOK_EVERY) return;
    looked = now;
    statuses = new Map();
    streams = [];
    for (const net of Structures.networks(myTadpoles)) {
      for (const c of net) { const s = statusOf(c, net); if (s) statuses.set(c, s); }
      if (net.length > 1) streams.push(...streamsOf(net));
    }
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
  // Inside of a tube between two of ours (bodies.js). Returns false if nothing flows there
  function drawTube(a, b, p = placeOf(a), q = placeOf(b)) {
    const flows = tubes.get(pairOf(a, b));
    if (!flows) return false;
    const m = bendOf(p.x, p.y, q.x, q.y), long = hypot(q.x - p.x, q.y - p.y);
    ctx.lineCap = 'round';
    for (const [i, { a: from, kind, rate }] of flows.entries()) {
      const lane = flows.length > 1 ? (i - (flows.length - 1) / 2) * 5 : 0, way = atan2(q.y - p.y, q.x - p.x) + PI / 2, ox = cos(way) * lane, oy = sin(way) * lane, isBack = from !== a;
      ctx.strokeStyle = `rgba(${COLORS[kind]}, 0.3)`;
      ctx.lineWidth = flows.length > 1 ? 3.5 : 5;
      ctx.beginPath(); ctx.moveTo(p.x + ox, p.y + oy); ctx.quadraticCurveTo(m.x + ox, m.y + oy, q.x + ox, q.y + oy); ctx.stroke();
      beads(kind, rate, long, (s) => { const { x, y } = tubePoint(p.x, p.y, q.x, q.y, isBack ? 1 - s : s); return { x: x + ox, y: y + oy }; });
    }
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
    const { x, y } = placeOf(c), R = ringAround(c, 8), pool = Home.poolOf(c), has = Structures.atpOf(pool) / Structures.holdOf(pool) * CHARGES, isLow = statuses.get(c)?.is === 'lacks', beat = 0.6 + 0.4 * sin(now / 190);
    ctx.lineCap = 'butt';
    for (let i = 0; i < CHARGES; i++) {
      const from = -PI / 2 + (i + 0.13) / CHARGES * TAU, wide = 0.74 / CHARGES * TAU, share = clamp(has - i);
      arc(x, y, R, from, from + wide, isLow ? `rgba(255, 110, 90, ${0.2 + 0.25 * beat})` : 'rgba(255, 212, 84, 0.2)', 4);
      if (share > 0.02) arc(x, y, R, from, from + wide * share, isLow ? `rgba(255, 170, 84, ${0.75 + 0.25 * beat})` : 'rgb(255, 214, 92)', 4);
    }
  }

  // ---------- Signs ----------
  const images = {};
  const imageOf = (kind) => { if (!images[kind]) { images[kind] = new Image(); images[kind].src = itemIcon(kind); } return images[kind]; };
  // What it needs, in a small round window at its upper right. It beats, so that one looks there
  function drawSign(c, kind, now) {
    const { x: cx, y: cy } = placeOf(c), r = (c.radius || 20) * cellSizeOf(c), beat = 1 + 0.09 * sin(now / 230), x = cx + r * 0.8 + 6, y = cy - r * 0.8 - 6;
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
    const icon = 13, wide = ctx.measureText(text).width + icon + 4, left = x - wide / 2, low = y + c.radius * cellSizeOf(c) + 24, isBad = status.is === 'lacks';
    ctx.fillStyle = 'rgba(5, 16, 28, 0.72)';
    ctx.beginPath(); ctx.roundRect(left - 7, low - 9.5, wide + 14, 19, 9.5); ctx.fill();
    if (imageOf('atp').complete) ctx.drawImage(imageOf('atp'), left, low - icon / 2, icon, icon);
    ctx.fillStyle = isBad ? 'rgb(255, 150, 124)' : 'rgb(255, 224, 140)';
    ctx.fillText(text, left + icon + 4, low + 0.5);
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
      if (c.job === 'power' || c.job === 'ribo') progress(c, c.job === 'power' ? COLORS.atp : COLORS.enzyme, c.jobBusy ? (c.jobWork || 0) / Structures.grown(c, 'time') : 0, passed, isRunning || c.jobBusy);
      else if (c.type === 'bacteria') { if (c.isFarming) progress(c, COLORS.plankton, isRunning ? c.farmingAccumulator || 0 : 1, passed, isRunning); }
      else if (c.hasProtector) charges(c, now);
    }
    for (const c of rings.keys()) if (!myTadpoles.includes(c)) rings.delete(c);
    ctx.restore();
  }
  // And over everything else: what is missing
  function drawSigns() {
    if (isSecondaryWindow) return;
    const now = performance.now();
    for (const c of myTadpoles) {
      const status = statuses.get(c);
      if (!status || !isInView(c)) continue;
      if (c.hasProtector) drawHours(c, status);
      if (status.sign) drawSign(c, status.sign, now);
    }
    if (lining) markPartners(now);
  }
  // While one chooses the other end of a tube: who would make sense there
  function markPartners(now) {
    const isGood = (c) => {
      const [a, b] = [lining, c], is = (t, what) => (what === 'farmer' ? t.type === 'bacteria' : what === 'protector' ? t.hasProtector : t.job === what);
      return [['farmer', 'power', 'plankton'], ['farmer', 'storage', 'plankton'], ['storage', 'power', 'plankton'], ['storage', 'ribo', 'plankton']]
        .find(([one, other]) => (is(a, one) && is(b, other)) || (is(b, one) && is(a, other)))?.[2];
    };
    for (const c of myTadpoles) {
      if (c === lining || lineBetween(lining, c) || !isInView(c)) continue;
      const kind = isGood(c), { x, y } = placeOf(c), R = c.radius * cellSizeOf(c) + 13 + 2.5 * sin(now / 200);
      if (kind) drawTargetRing(x, y, R, COLORS[kind]);
    }
  }

  return { draw, drawSigns, drawTube, statusFor, look, streamsOf, statusOf };
})();

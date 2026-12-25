// The base in the browser: the circle a Protector opens where it stands still, the ATP it lives on
// and how one makes some by hand, what flows through nanotubes, the call that brings everybody home,
// and the guards. The rules are in base.js. While nobody is here the server goes on with all of it
// (night.js). Loaded before game.js, sharing its scope.
const Home = (() => {
  const { hypot, atan2, sin, cos, min, max, floor, exp, PI } = Math, TAU = 2 * PI;
  const byId = (id) => document.getElementById(id);
  const SETTLES = 700, OPENS_IN = 2200, SHUTS_IN = 350; // It stands still for so long, then the circle opens. In ms
  const STILL = 0.9;             // Pixels per step: a push doesn't shut it, swimming does
  const { OUTLAW, BY_HAND, HAND_RANGE, GUARDS } = Base;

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
      if (p.guards && p.type !== 'tadpole') p.guards = null;
      p.bare = Date.now() < (p.outlawUntil || 0); // For others to see
      if (!p.hasProtector) { p.circle = 0; continue; }
      const lead = anchorOf(p);
      if (hasOrders(lead) || dockOf(lead) || hypot(lead.vx, lead.vy) > STILL) p.wentAt = now;
      const isStill = now - (p.wentAt ?? -1e9) > SETTLES;
      p.open = isStill ? min(1, (p.open ?? 1) + passed / OPENS_IN) : max(0, (p.open ?? 1) - passed / SHUTS_IN);
      p.circle = Base.reachOf(p);
    }
    for (const tad of returning) if (!myTadpoles.includes(tad) || !isOnTheWay(tad)) { returning.delete(tad); if (tad.type === 'bacteria') tad.isFarming = true; }
  }
  // Every second
  function live() {
    for (const p of protectors()) {
      const had = p.atp || 0;
      if (had && !p.open) continue; // On its way it needs none
      Base.live(p, Base.guardsOf(p, myTadpoles).length, 1);
      if (had && !p.atp) announce('Your Protector has no ATP left. Its circle is fading', 'swarm');
    }
  }

  // Who protects it right now. Nobody who attacks others: a circle is there to defend a home
  const bareFor = (tad) => max(0, (tad.outlawUntil || 0) - Date.now()); // For so long it isn't protected, wherever it is. In ms
  const coverOf = (tad) => (bareFor(tad) ? null : Base.coverOf(tad, myTadpoles));
  const softness = (tad) => (tad.hasProtector ? Structures.ARMOUR : coverOf(tad) ? Base.SOFTENS : 1);
  // One of ours strikes at another player's creature. Whoever has hurt one of ours before that has it coming
  function strikesAt(tad, foe) {
    const isTheirs = npcs[foe.id]?.isIdlePlayer || (strangers[foe.id] && !strangersAtUs().includes(strangers[foe.id]));
    if (!isTheirs) return;
    if (coverOf(tad)) spawnDamageText(tad.x, tad.y - tad.radius - 26, 0, `Unprotected for ${OUTLAW / 1000} s`);
    for (const t of matesOf(tad)) t.outlawUntil = Date.now() + OUTLAW; // All that is joined to it
  }

  // ---------- What it looks like ----------
  const rings = new Map();       // Protector's id → { r, waves }: as wide as it is drawn by now, and the blows it has taken
  const pointed = new Map();     // The same → until when it is pointed out: whoever wants to get at the others has to break it first
  let drawnAt = 0;
  const placeOf = (c) => ({ x: c.easedX ?? c.renderX ?? c.x, y: c.easedY ?? c.renderY ?? c.y });
  function wave(p, from) {
    const ring = rings.get(p.id);
    if (ring && ring.waves.length < 12) ring.waves.push({ a: atan2(from.y - p.y, from.x - p.x), at: performance.now() });
  }
  // A blow at somebody who sleeps in one: whoever struck it sees why that did so little
  let toldAt = 0;
  function sleeperHit(npc, { by, angle = 0 }) {
    const now = Date.now(), p = Object.values(npcs).find(o => o.ownerName === npc.ownerName && Base.covers(o, npc));
    if (!p) return;
    wave(p, { x: npc.x - cos(angle) * 60, y: npc.y - sin(angle) * 60 });
    Bubbles.hit(npc, angle);
    if (by !== myId) return;
    pointed.set(p.id, now + 4000);
    spawnDamageText(npc.easedX ?? npc.x, (npc.easedY ?? npc.y) - npc.radius - 14, 0, 'Protected');
    if (now - toldAt > 20000) announce('Its circle takes nine tenths of every blow. Break the Protector first', 'base');
    toldAt = now;
  }
  function draw() {
    const now = performance.now(), passed = min(0.1, (now - drawnAt) / 1000), ease = 1 - exp(-passed * 7);
    drawnAt = now;
    const all = [...myTadpoles.map(c => [c, true]), ...[...Object.values(strangers), ...Object.values(npcs)].map(c => [c, false])].filter(([c]) => c.hasProtector);
    const seen = new Set();
    for (const [p, isMine] of all) {
      const { x, y } = placeOf(p), full = Structures.protects(p, 'radius');
      if (abs(x - camera.x) > view.width / 2 + full + 20 || abs(y - camera.y) > view.height / 2 + full + 20) continue;
      let ring = rings.get(p.id);
      if (!ring) rings.set(p.id, ring = { r: p.circle || 0, waves: [] });
      seen.add(p.id);
      ring.r += ((p.circle || 0) - ring.r) * ease;
      ring.waves = ring.waves.filter(w => now - w.at < 700);
      if (ring.r > 3) drawCircle(x, y, ring, isMine, isMine && !p.atp, now);
      if (isMine && !p.circle && selectedTadpoles.has(p.id)) drawPlan(x, y, full, now);
      if (pointed.get(p.id) > Date.now()) drawTargetRing(x, y, p.radius + 12 + 3 * sin(now / 130), '255, 190, 90');
    }
    for (const id of rings.keys()) if (!seen.has(id)) rings.delete(id);
    drawFlights(now);
  }
  const abs = Math.abs;
  // A skin of pearls, like that of a cell: two rows of them, which drift past each other
  function drawCircle(x, y, { r, waves }, isMine, isFading, now) {
    const tone = isFading ? '255, 196, 110' : isMine ? '128, 236, 222' : '176, 196, 255', t = now / 1000, k = isFading ? 0.65 + 0.35 * sin(t * 5) * sin(t * 1.7) : 1;
    ctx.save();
    const light = ctx.createRadialGradient(x, y, r * 0.55, x, y, r);
    light.addColorStop(0, `rgba(${tone}, 0.015)`);
    light.addColorStop(0.8, `rgba(${tone}, ${0.045 * k})`);
    light.addColorStop(1, `rgba(${tone}, ${0.15 * k})`);
    ctx.fillStyle = light;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(${tone}, ${0.12 * k})`;
    ctx.lineWidth = 9;
    ctx.stroke();
    const n = max(12, Math.round(r / 2.1)), gap = TAU * r / n;
    for (const [far, size, alpha, speed] of [[0, 4.6, 0.62, 5], ...(r > 25 ? [[-7, 3.2, 0.36, -5]] : [])]) {
      ctx.setLineDash([0.01, gap * (r + far) / r - 0.01]);
      ctx.lineDashOffset = -t * speed;
      ctx.strokeStyle = `rgba(${tone}, ${alpha * k})`;
      ctx.lineWidth = size;
      ctx.beginPath(); ctx.arc(x, y, r + far, 0, TAU); ctx.stroke();
    }
    ctx.setLineDash([]);
    if (!isFading) { // Its heart beats: every beat runs out to the skin, and that lights up
      const beat = (t / 2.7 + (x * 0.013 + y * 0.007) % 1 + 1) % 1, out = min(1, beat / 0.62), at = 34 + (r - 34) * (1 - (1 - out) ** 1.6), glow = beat < 0.62 ? 0 : 1 - (beat - 0.62) / 0.38;
      if (out < 1 && r > 60) {
        ctx.strokeStyle = `rgba(${isMine ? '255, 226, 130' : tone}, ${0.42 * (1 - out) + 0.06})`;
        ctx.lineWidth = 5 - 3 * out;
        ctx.beginPath(); ctx.arc(x, y, at, 0, TAU); ctx.stroke();
      }
      if (glow) {
        ctx.strokeStyle = `rgba(${tone}, ${0.34 * glow ** 1.5})`;
        ctx.lineWidth = 5 + 7 * (1 - glow);
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
      }
    }
    for (const { a, at } of waves) { // Where a blow came from it lights up, and that runs along the skin
      const q = (now - at) / 700, wide = 0.12 + 0.75 * q;
      ctx.strokeStyle = `rgba(235, 255, 252, ${0.8 * (1 - q) ** 2})`;
      ctx.lineWidth = 7 * (1 - q) + 1;
      ctx.beginPath(); ctx.arc(x, y, r, a - wide, a + wide); ctx.stroke();
    }
    ctx.restore();
  }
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
  const RANKS = ['storage', 'power', 'ribo', 'gland']; // Whose ATP pays first. A Protector's comes last
  const rankOf = (t) => (RANKS.includes(t.job) ? RANKS.indexOf(t.job) : RANKS.length);
  const atp = () => floor(myTadpoles.reduce((sum, t) => sum + (t.atp || 0), 0) + 1e-6);
  function spend(n) {
    for (const t of myTadpoles.filter(t => t.atp > 0).sort((a, b) => rankOf(a) - rankOf(b) || b.atp - a.atp)) {
      const part = min(n, t.atp);
      t.atp -= part;
      if ((n -= part) < 1e-9) return;
    }
  }

  // By hand: those around give their plankton for it. What a Powerhouse has is worth more there
  const givers = (tad) => {
    const net = Structures.networks(myTadpoles).find(n => n.includes(tad)) || [tad];
    return myTadpoles.filter(t => t.job !== 'power' && heldOf(t, 'plankton') > 0 && (net.includes(t) || distanceBetween(t, tad) < HAND_RANGE))
      .sort((a, b) => (b === tad) - (a === tad) || (a.job === 'storage') - (b.job === 'storage') || heldOf(b, 'plankton') - heldOf(a, 'plankton'));
  };
  const planktonAround = (tad) => givers(tad).reduce((sum, t) => sum + heldOf(t, 'plankton'), 0);
  const takesAtp = (tad) => Structures.atpHeld(tad) > 0 && tad.job !== 'power';
  const whyNot = (tad) => (Structures.atpRoom(tad) < 0.5 ? 'Full' : planktonAround(tad) < BY_HAND ? `Needs ${BY_HAND} plankton close by` : '');
  function ferment(tad) {
    if (isDead || isSecondaryWindow || !tad || !takesAtp(tad) || whyNot(tad)) return false;
    let left = BY_HAND;
    for (const giver of givers(tad)) {
      const n = min(left, heldOf(giver, 'plankton'));
      changeItem(giver, 'plankton', -n);
      for (let i = 0; i < min(n, 5); i++) fly('plankton', giver, tad, i * 45);
      if (!(left -= n)) break;
    }
    tad.atp = min(Structures.atpHeld(tad), (tad.atp || 0) + 1);
    spawnDamageText(tad.x, tad.y - tad.radius - 14, 0, '+1 ATP');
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
      for (const o of myTadpoles) if (!came.has(o) && (sameBody(t, o) || lineBetween(t, o))) came.set(o, t);
    }
    const way = [];
    for (let t = to; came.get(t); t = came.get(t)) if (lineBetween(t, came.get(t))) way.unshift([came.get(t), t]);
    return way;
  }
  const trickles = new Map();    // 'from>to kind' → what has gone that way and hasn't been shown yet
  function passed(from, to, kind, n) {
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
      drawGlow(x, y, 13, COLORS[kind], 0.75 * sin(PI * min(1, q * 1.02)) + 0.2);
      ctx.fillStyle = `rgb(${COLORS[kind]})`;
      ctx.beginPath(); ctx.arc(x, y, 3.4, 0, TAU); ctx.fill();
    }
  }

  // ---------- How long it lasts ----------
  const farmsOf = (tad) => farmsAnHour(tad), paceAt = (tad) => Biomes.valueAt('atp', tad.x, tad.y);
  let known = { at: 0 };         // Looked up once a second: { p, hours, outside }
  function state() {
    if (Date.now() - known.at < 1000 && myTadpoles.includes(known.p)) return known;
    const p = Base.homeOf(myTadpoles);
    return known = { at: Date.now(), p, hours: p ? Base.hoursOf(p, myTadpoles, farmsOf, paceAt) : 0, outside: strays() };
  }
  const hours = () => state().hours;
  // Those who would sleep outside of any circle
  const strays = () => myTadpoles.filter(t => !t.hasProtector && !Base.coverOf(t, myTadpoles) && !Base.isOnGuard(t));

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
    if (without) announce(`There is no room in the circle for ${without} more. The next step of the Protector makes it wider`, 'base');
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

  // ---------- Guards ----------
  const canGuard = (tad) => tad?.type === 'tadpole' && hasPerk(tad, 'guard');
  const placesAt = (p) => GUARDS - Base.guardsOf(p, myTadpoles).length;
  const postFor = (tad) => protectors().filter(p => placesAt(p) > 0).sort((a, b) => distanceBetween(tad, a) - distanceBetween(tad, b))[0] || null;
  // It takes up its post, or leaves it. Returns false if there is none
  function toggleGuard(tad) {
    const p = tad.guards ? null : postFor(tad);
    if (!tad.guards && !p) return false;
    Object.assign(tad, { guards: p ? p.id : null, group: null, moveTarget: null, attackTarget: null, reachedTarget: null });
    if (p) moveTarget = attackTarget = null;
    watched.delete(tad);
    syncCreaturesToServer();
    updateSelectionCount();
    return true;
  }
  const watched = new Map();     // guard → { foe, until }
  function foeFor(tad, p, others) {
    const now = Date.now(), had = watched.get(tad), isThere = (foe) => isAlive(foe) && Base.isTooClose(p, foe);
    if (had && now < had.until && (!had.foe || isThere(had.foe))) return had.foe;
    const taken = others.map(o => o !== tad && watched.get(o)?.foe?.id), cost = (n) => distanceBetween(n, tad) + (taken.includes(n.id) ? 130 : 0) - (had?.foe?.id === n.id ? 60 : 0);
    const foe = [...Object.values(npcs).filter(isFoe), ...strangersAtUs()].filter(isThere).sort((a, b) => cost(a) - cost(b))[0] || null;
    watched.set(tad, { foe, until: now + 250 });
    return foe;
  }
  // What it does by itself, as groupDuty() says for the others
  function guardDuty(tad) {
    const p = myTadpoles.find(t => t.id === tad.guards);
    if (!p?.hasProtector) { // It is gone: to the next one, if there is any
      tad.guards = postFor(tad)?.id || null;
      return null;
    }
    const all = Base.guardsOf(p, myTadpoles), foe = p.atp > 0 && foeFor(tad, p, all); // Without ATP it only looks after itself
    if (foe) return { attack: foe };
    const at = Base.patrolAt(p, all.indexOf(tad), all.length, clock.now(), ({ x, y }) => Terrain.distanceAt(x, y) > tad.radius + 4);
    return { swim: { to: at, pace: distanceBetween(tad, at) > 120 ? 1 : 0.5 } };
  }

  // ---------- On the creature's card ----------
  const CHARGES = 12;
  const bar = Object.assign(document.createElement('div'), {
    id: 'atpBar', className: 'atp hidden', innerHTML: `<div class="vital" data-item="atp">
      <svg viewBox="0 0 24 24"><path d="M13.6 2.6 5.9 12.900a.6.6 0 0 0 .48.96h4.400l-1.100 6.900c-.1.6.66.94 1.030.46l7.900-10.500a.6.6 0 0 0-.48-.96h-4.300l1-6.700c.08-.6-.68-.930-1.030-.460Z"/></svg>
      <div class="charge">${Array.from({ length: CHARGES }, (_, i) => `<i style="--i: ${i}"></i>`).join('')}</div>
      <b></b>
    </div>
    <div class="atp-more"><span></span><button tabindex="-1"></button></div>`
  });
  const number = bar.querySelector('b'), note = bar.querySelector('span'), button = bar.querySelector('button');
  button.innerHTML = `Make ATP <small>${BY_HAND} <img class="cost-icon" alt="plankton"> → 1</small>`;
  button.title = `${BY_HAND} plankton of creatures close by for 1 ATP. A Powerhouse needs only 2. Hold it down for more`;
  let shownKey = '', shownAt = 0;
  // Looked at every frame, so the page is only touched where something has changed
  function show(tad) {
    const holds = tad ? Structures.atpHeld(tad) : 0;
    const status = tad && Works.statusFor(tad);
    bar.classList.toggle('hidden', !holds && !status);
    bar.firstElementChild.classList.toggle('hidden', !holds);
    const left = tad ? bareFor(tad) : 0, isInside = !!tad && !!Base.coverOf(tad, myTadpoles);
    typeStat.classList.toggle('covered', isInside && !left);
    typeStat.classList.toggle('bare', isInside && left > 0);
    const seconds = isInside && left ? `${Math.ceil(left / 1000)} s` : '';
    if ((typeStat.dataset.left || '') !== seconds) typeStat.dataset.left = seconds;
    if (!holds && !status) return;
    const has = tad.atp || 0, says = status?.text || '', key = [tad.id, holds, floor(has * 10), says, status?.is].join();
    if (key === shownKey && Date.now() - shownAt < 1000) return;
    shownKey = key;
    shownAt = Date.now();
    const why = takesAtp(tad) ? whyNot(tad) : '', text = `${has > 0 && has < 1 ? '<1' : floor(has + 1e-6)}`;
    bar.style.setProperty('--share', min(1, has / holds).toFixed(3));
    bar.classList.toggle('low', !!tad.hasProtector && has < 0.25 * holds && !why.startsWith('Full'));
    if (number.textContent !== `${text}/${holds}`) number.innerHTML = `${text}<small>/${holds}</small>`;
    if (note.textContent !== says) note.textContent = says;
    note.className = status?.is || '';
    button.classList.toggle('hidden', !takesAtp(tad) || isSecondaryWindow);
    button.classList.toggle('lack', !!why);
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
    byId('guardBtn').addEventListener('click', () => {
      const tad = selectedCreature();
      if (canGuard(tad) && !toggleGuard(tad)) spawnDamageText(tad.x, tad.y - 20, 0, protectors().length ? `Each Protector has ${GUARDS} already` : 'Needs a Protector');
    });
    setInterval(() => { if (isPlaying()) live(); }, 1000);
  }
  function updateButtons() {
    const tad = selectedCreature(), guard = byId('guardBtn');
    guard.classList.toggle('hidden', !canGuard(tad));
    guard.classList.toggle('on', !!tad?.guards);
    guard.textContent = tad?.guards ? 'Stand down' : 'Guard';
  }

  return {
    init, update, draw, show, isRooted, coverOf, softness, strikesAt, wave, sleeperHit, atp, spend, takesAtp, ferment, whyNot, passed, state, hours, strays, callAll,
    canGuard, toggleGuard, postFor, guardDuty, updateButtons, isLit: () => !button.classList.contains('hidden') && !button.classList.contains('lack'), get button() { return button; }
  };
})();

// Convoys: tadpoles that carry goods from one base to another, however far apart those are. One shows them both on the
// large map, and from then on they swim to and fro by themselves, past all rock (journeys.js). What has come furthest in
// the factory they take first: scales before iron, and iron before ore. Nothing wild goes for them. While nobody is here the
// server goes on with it (colonies.js). Loaded before game.js, sharing its scope.
const Convoys = (() => {
  const { min, max, floor, hypot, round, sin, cos, atan2, PI } = Math, TAU = PI * 2;
  const { CARGO } = Structures, NEAR = 34;
  const GOES_ANYWAY = 9000;      // With only some of what it could carry it waits for more that long, in ms
  const trips = new WeakMap();   // carrier → { why: 'load' or 'bring', since }

  const isStore = (c) => c.job === 'storage' && c.health > 0;
  // Where a route starts and ends: a creature there, mostly the Protector, stands for its base. All Vacuoles around it, or null
  const storesAt = (id) => { const c = myTadpoles.find(t => t.id === id), all = c ? Home.poolOf(c).filter(isStore) : []; return all.length ? all : null; };
  const ends = (tad) => (tad.route || '').split(' ').map(storesAt);
  const load = (tad) => CARGO.filter(kind => heldOf(tad, kind) >= 1);
  const closest = (tad, list) => list.reduce((a, b) => (!a || distanceBetween(b, tad) < distanceBetween(a, tad) ? b : a), null);
  const roomIn = (c, kind) => Structures.storageRoom(c, kind);

  // Every step of a carrier that has no orders, as guardDuty() and the others say it (home.js)
  function duty(tad) {
    const [from, to] = ends(tad), now = Date.now();
    if (!from || !to) {
      tad.route = null;
      announce('One of your carriers has lost a base to go to', 'base');
      syncCreaturesToServer();
      return null;
    }
    const has = load(tad), trip = trips.get(tad) || { why: has.length ? 'bring' : 'load', since: now }, turn = (why) => Object.assign(trip, { why, since: now });
    trips.set(tad, trip);
    if (trip.why === 'bring' && !has.length) turn('load');
    const goTo = (c, work) => {
      const far = distanceBetween(tad, c) - c.radius - NEAR;
      if (far > 0) return { swim: { to: c, pace: 1, through: far > 160 ? 1 : 0 } };
      work?.(c);
      return { rest: true };
    };
    if (trip.why === 'load') {
      const kind = CARGO.find(k => from.some(c => heldOf(c, k) >= 1)), store = kind && closest(tad, from.filter(c => heldOf(c, kind) >= 1));
      const isFull = !CARGO.some(k => roomFor(tad, k) >= 1);
      if (has.length && (isFull || (!kind && now - trip.since > GOES_ANYWAY))) { turn('bring'); return { rest: true }; }
      return goTo(store || closest(tad, from), store && ((c) => hand(c, tad, kind, min(heldOf(c, kind), roomFor(tad, kind)))));
    }
    const kind = has.find(k => to.some(c => roomIn(c, k) >= 1)), store = kind && closest(tad, to.filter(c => roomIn(c, kind) >= 1));
    return goTo(store || closest(tad, to), store && ((c) => hand(tad, c, kind, min(heldOf(tad, kind), roomIn(c, kind)))));
  }
  function hand(from, to, kind, n) {
    n = floor(n);
    if (n < 1) return;
    changeItem(from, kind, -n);
    changeItem(to, kind, n);
    for (let i = 0; i < min(n, 6); i++) Home.fly(kind, from, to, i * 60);
    spawnDamageText(to.x, to.y - to.radius - 14, 0, `+${n}`);
    Sound.play('take', { x: to.x });
  }
  // What it is doing, for its card and for whoever points at it
  function statusOf(tad) {
    const [from, to] = ends(tad), why = trips.get(tad)?.why, has = load(tad), what = has.map(kind => `${heldOf(tad, kind)} ${Landmarks.ITEMS[kind].name.toLowerCase()}`).join(', ');
    if (!from || !to) return { is: 'lacks', text: 'Its base is gone' };
    if (why === 'bring') return to.some(c => has.some(k => roomIn(c, k) >= 1)) ? { is: 'runs', text: `Brings ${what}` } : { is: 'lacks', text: 'No Vacuole there has room', sign: 'storage' };
    return from.some(c => CARGO.some(k => heldOf(c, k) >= 1)) ? { is: 'runs', text: has.length ? `Loads, has ${what}` : 'Fetches goods' } : { is: 'waits', text: 'Waits for goods' };
  }

  // ---------- Setting one up ----------
  // Every base with a Vacuole: { id, x, y, title, about }
  function bases() {
    const seen = new Set();
    return myTadpoles.filter(isStore).flatMap(v => {
      if (seen.has(v)) return [];
      const pool = Home.poolOf(v), stores = pool.filter(isStore), home = pool.find(c => c.hasProtector) || v;
      stores.forEach(s => seen.add(s));
      const goods = CARGO.map(kind => [kind, stores.reduce((n, s) => n + heldOf(s, kind), 0)]).filter(([, n]) => n >= 1).slice(0, 3);
      return [{ id: home.id, x: home.x, y: home.y, title: home.hasProtector ? 'Base' : 'Vacuole', about: goods.length ? goods.map(([kind, n]) => `${n} ${Landmarks.ITEMS[kind].name.toLowerCase()}`).join(', ') : 'No goods yet' }];
    });
  }
  // On the large map: first where it loads, then where it brings that. Returns false if there aren't two bases
  function choose(tad) {
    const all = bases();
    if (all.length < 2) { spawnDamageText(tad.x, tad.y - 20, 0, 'Needs two bases with a Vacuole each'); return false; }
    SeaMap.ask({ spots: all, words: 'Click the base where it loads', does: 'load here', pick: (from) => {
      SeaMap.ask({ spots: all.filter(b => b !== from), words: 'And now the base it brings that to', does: 'bring it here', from, pick: (to) => {
        Object.assign(tad, { route: `${from.id} ${to.id}`, guards: null, gathers: null, group: null, moveTarget: null, attackTarget: null, reachedTarget: null });
        trips.delete(tad);
        Sound.play('take');
        syncCreaturesToServer();
        updateSelectionCount();
        SeaMap.say('It is on its way, and goes on by itself');
      } });
    } });
    return true;
  }

  // ---------- What one sees ----------
  // Every route once: { a, b: its ends, n: how many go there }. For the maps
  function routes() {
    const all = new Map();
    for (const t of myTadpoles) {
      if (!Base.isCarrier(t)) continue;
      const [a, b] = t.route.split(' ').map(id => myTadpoles.find(o => o.id === id));
      if (a && b) all.set(t.route, { a, b, n: (all.get(t.route)?.n || 0) + 1 });
    }
    return [...all.values()];
  }
  // What it has on its back, in a little net
  function drawLoads() {
    const ofOthers = [...Object.values(strangers), ...Object.values(npcs)].filter(c => c.route);
    for (const t of [...myTadpoles.filter(Base.isCarrier), ...ofOthers]) {
      const kind = CARGO.find(k => (t.items?.[k] || 0) >= 1), x0 = t.renderX ?? t.x, y0 = t.renderY ?? t.y;
      if (!kind || Math.abs(x0 - camera.x) > view.width / 2 + 40 || Math.abs(y0 - camera.y) > view.height / 2 + 40) continue;
      const back = (t.angle || 0) + PI, sway = 0.12 * sin(performance.now() / 260 + x0 * 0.02), x = x0 + cos(back + sway) * 17, y = y0 + sin(back + sway) * 17, n = min(3, Math.ceil((t.items[kind] || 0) / 6));
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 240, 250, 0.7)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x, y); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 8.5, 0, TAU); ctx.fillStyle = 'rgba(160, 210, 235, 0.22)'; ctx.fill(); ctx.stroke();
      for (let i = 0; i < n; i++) Works.picture(kind, x + (n > 1 ? cos(i / n * TAU) * 3.6 : 0), y + (n > 1 ? sin(i / n * TAU) * 3.6 : 0), n > 1 ? 9 : 12);
      ctx.restore();
    }
  }
  return { duty, statusOf, choose, bases, routes, drawLoads };
})();

// Jobs: what a cell can become instead of a fighter. A storage cell or a wall is
// still a cell that moves (slowly), joins others and stays when its owner leaves.
// Nanotubes bring plankton and items from one to another; being joined alone doesn't. Whatever swims
// about pays with plankton. What belongs to a base lives on ATP, and grows on it, too: all in the base
// share one stock of it. Which ones that are, and what Protectors do with it, is in base.js.
// Loaded by the browser as a script and by the server through require().
(function (root) {
  // cost: in items (plankton is one), tech: colony research it needs.
  // speed: share of a plain cell's speed. health: times a plain cell's.
  // takes/makes: per round of `time` ms. solid: wild creatures can't swim through it.
  // A cell gets better at its job in three steps, and at nothing else. grows: what it is worth without
  // any of them, after the first, and so on. steps: what each costs. better: in a word
  const JOBS = {
    storage: {
      name: 'Vacuole', icon: '🫙', effect: 'Stores 150 plankton and items, and 60 ATP, for its body', tech: 'turgor', cost: { plankton: 10, lipid: 1 }, speed: 0.35, towed: 0.6, health: 2,
      better: 'Roomier', grows: { room: [150, 200, 260, 330], atp: [60, 80, 100, 130] }, steps: [{ atp: 10, lipid: 1 }, { atp: 20, lipid: 2 }, { atp: 40, lipid: 3 }]
    },
    wall: {
      name: 'Cell wall', icon: '🧱', effect: '5× health, and nothing wild swims through it. Barely moves', tech: 'turgor', cost: { plankton: 6 }, speed: 0.1, health: 5, solid: true,
      better: 'Thicker', grows: { health: [5, 6, 7.2, 8.5] }, steps: [{ atp: 3 }, { atp: 6, lime: 1 }, { atp: 10, lime: 2 }]
    },
    spikes: {
      name: 'Spine cell', icon: '🌵', effect: 'A wall that hurts whatever touches it', tech: 'spines', cost: { plankton: 10, silica: 1 }, speed: 0.1, health: 4, solid: true,
      better: 'Sharper', grows: { spikes: [8, 12, 17, 24] }, steps: [{ atp: 4 }, { atp: 7, silica: 1 }, { atp: 10, silica: 2 }]
    },
    power: {
      name: 'Powerhouse', icon: '⚡', effect: 'Burns 2 plankton into 1 ATP every 30 s', tech: 'powerhouse', cost: { plankton: 20, mitochondrion: 1, pearl: 1 }, speed: 0.3, towed: 0.6, health: 1.2, takes: { plankton: 2 }, makes: { atp: 1 }, time: 30000,
      better: 'Hotter', grows: { time: [30000, 24000, 19000, 15000] }, steps: [{ atp: 5 }, { atp: 10, pyrite: 2 }, { atp: 18, pearl: 1 }]
    },
    collector: { // The feeding cells of a sponge. filters: plankton an hour over a vent
      name: 'Collar cell', icon: '🧽', effect: 'Filters plankton out of the water over a vent. Link it to a Powerhouse with a nanotube', tech: 'filter', cost: { plankton: 12, tendril: 1 }, speed: 0.25, towed: 0.6, health: 1.3,
      better: 'Finer', grows: { filters: [24, 36, 54, 80] }, steps: [{ atp: 4 }, { atp: 8, lime: 1 }, { atp: 14, tendril: 1 }]
    },
    brood: { // The only one that hibernates. sleep: until it gives birth, in ms
      name: 'Brood cell', icon: '🥚', effect: 'Hibernates to give birth. A nucleotide for each time', tech: 'hibernate', cost: { plankton: 15, lipid: 1, capsid: 1 }, speed: 0.5, towed: 0.7, health: 1.2,
      better: 'Quicker', grows: { sleep: [30000, 24000, 18000, 13000] }, steps: [{ atp: 5 }, { atp: 10, lipid: 2 }, { atp: 16, capsid: 1 }]
    },
    ribo: {
      name: 'Ribosome', icon: '🧶', effect: 'Makes 2 enzymes from 3 ATP and a nucleotide', tech: 'ribosome', cost: { plankton: 15, pyrite: 1, lipid: 1 }, speed: 0.3, towed: 0.6, health: 1.2, takes: { atp: 3, nucleotide: 1 }, makes: { enzyme: 2 }, time: 20000,
      better: 'Quicker', grows: { time: [20000, 16000, 12500, 10000] }, steps: [{ atp: 6 }, { atp: 10, lipid: 1 }, { atp: 15, lipid: 2 }]
    },
    gland: {
      name: 'Toxin gland', icon: '🧪', effect: 'Shoots enemies nearby, 1 ATP a shot', tech: 'toxinGland', cost: { plankton: 15, sulfur: 1 }, speed: 0.3, towed: 0.6, health: 1.4,
      better: 'Further', grows: { range: [330, 370, 410, 460], poison: [15, 19, 24, 30] }, steps: [{ atp: 6, sulfur: 1 }, { atp: 10, sulfur: 1 }, { atp: 15, sulfur: 2 }]
    }
  };
  const JOB_ORDER = ['storage', 'wall', 'spikes', 'collector', 'power', 'brood', 'gland', 'ribo'];
  const STORAGE = { room: 330, atp: 130 }; // The most a vacuole can ever hold. room: for plankton and items alike, as in every creature
  const TOUGHER = 20;                      // Health that every step in what it does gives a cell
  const KEPT_FREE = 10;                   // Room a body's plankton leaves in there for what else it makes
  const ATP_HELD = { power: 3, ribo: 6, gland: 8 };
  // A Protector, without any step and after each: how wide its circle is, what ATP that takes an hour, and how much it holds
  const PROTECTOR = { radius: [150, 200, 250, 300], burns: [1, 4, 12, 30], holds: [12, 30, 60, 100], health: 3.5, frail: 0.4 }; // frail: times a plain cell's health while it has no bubble
  const GLAND_COOLDOWN = 1200;
  const FLOW = 2;                // Of each thing, per second, through a nanotube

  const jobOf = (c) => (c && c.job && Object.prototype.hasOwnProperty.call(JOBS, c.job) ? JOBS[c.job] : null);
  const speedOf = (c) => jobOf(c)?.speed ?? 1;
  // The same where others pull it along. Only walls are as heavy as ever
  const towedSpeedOf = (c) => jobOf(c)?.towed ?? speedOf(c);
  // What it is worth at its job, as far as it has come there. what: a name in `grows`
  function grown(c, what) {
    const steps = jobOf(c)?.grows?.[what];
    return steps && steps[Math.max(0, Math.min(steps.length - 1, c.jobLevel || 0))];
  }
  const healthTimes = (c) => grown(c, 'health') ?? jobOf(c)?.health ?? (c.hasProtector ? (c.circle === 0 ? PROTECTOR.frail : PROTECTOR.health) : 1);
  // How wide the bubble of a Protector is now. It is only tough while it has one: its health goes up and down with that
  function setCircle(p, reach) {
    const before = healthTimes(p);
    p.circle = reach;
    const times = healthTimes(p) / before;
    if (times === 1) return;
    p.health *= times;
    if (p.maxHealth) p.maxHealth = Math.round(p.maxHealth * times);
  }
  // How far a cell has come in what it does: its job, or its way of fighting
  const stepsOf = (c) => Math.max(0, (c.job && c.jobLevel) || 0, (c.hasSword && c.cellStrengthLevel) || 0, (c.hasProtector && c.cellHealthLevel) || 0, (c.hasCellTail && c.cellSpeedLevel) || 0);
  const isSolid = (c) => !!jobOf(c)?.solid;
  const kindOf = (c) => c.job || (c.hasProtector && 'protector') || (c.hasSword && 'sword') || (c.hasCellTail && 'tail') || c.type; // In a word, for the story of who was lost
  const protects = (c, what) => (c.hasProtector ? PROTECTOR[what][Math.max(0, Math.min(3, c.cellHealthLevel || 0))] : 0);
  const atpHeld = (c) => grown(c, 'atp') || ATP_HELD[c.job] || protects(c, 'holds'); // How much ATP it can hold
  const planktonIn = (c) => c.food || 0; // Kept apart from the other items
  const itemsIn = (c) => Object.values(c.items || {}).reduce((n, k) => n + (k > 0 ? k : 0), 0);

  const have = (c, kind) => (kind === 'atp' ? c.atp || 0 : kind === 'plankton' ? planktonIn(c) : c.items?.[kind] || 0);
  // Who brings in plankton by standing still
  const isFarmer = (c) => (c.type === 'bacteria' && !!c.isFarming) || c.job === 'collector';
  // What somebody hands on through a tube that starts at it: all it has. But a cell keeps what it works with
  function gives(c, kind) {
    if (c.job === 'power' || (c.job === 'ribo' && kind !== 'enzyme') || (c.job === 'brood' && kind === 'nucleotide')) return 0;
    return Math.floor(kind === 'plankton' ? planktonIn(c) : c.items?.[kind] || 0);
  }
  // And what it takes in through one that ends there. room: for how much more plankton it has room
  function takes(c, kind, room) {
    if (c.job === 'storage') return storageRoom(c, kind);
    if (kind === 'nucleotide' && (c.job === 'ribo' || c.job === 'brood')) return 1 - (c.items?.nucleotide || 0);
    if (kind !== 'plankton' || c.job === 'ribo') return 0;
    return c.job === 'power' ? 4 - planktonIn(c) : room(c);
  }
  function add(c, kind, n) {
    if (kind === 'atp') c.atp = (c.atp || 0) + n;
    else if (kind === 'plankton') c.food = planktonIn(c) + n;
    else {
      c.items = c.items || {};
      c.items[kind] = (c.items[kind] || 0) + n;
      if (c.items[kind] <= 0) delete c.items[kind];
    }
  }
  function storageRoom(c, kind) {
    return c.job === 'storage' ? Math.max(0, grown(c, 'room') - planktonIn(c) - itemsIn(c) - (kind === 'plankton' ? KEPT_FREE : 0)) : 0;
  }

  // Sorts creatures into groups: those that have a key in common belong together, also through others
  function groupsBy(creatures, keysOf) {
    const groups = new Map(), ends = new Map(); // creature → its group, key → somebody who has it
    const unite = (a, b) => {
      const one = groups.get(a), other = groups.get(b);
      if (one === other) return;
      for (const c of other) { one.push(c); groups.set(c, one); }
    };
    for (const c of creatures) {
      groups.set(c, [c]);
      for (const key of keysOf(c)) {
        if (ends.has(key)) unite(ends.get(key), c);
        else ends.set(key, c);
      }
    }
    return [...new Set(groups.values())];
  }
  // Those that are linked by nanotubes, whichever way these lead
  const networks = (creatures) => groupsBy(creatures, (c) => c.lines || []);

  // ---------- Nanotubes ----------
  // Both ends of a tube carry its id in `lines`, and the one where it starts in `outs` as well. Those from before tubes
  // had a direction lead from whoever makes something to whoever uses it
  const downstream = (c) => (isFarmer(c) || c.type === 'bacteria' ? 0 : c.job === 'ribo' ? 1 : c.job === 'storage' ? 2 : c.job === 'power' ? 3 : 4);
  function startsAt(id, a, b) {
    if (a.outs?.includes(id)) return true;
    if (b.outs?.includes(id)) return false;
    return (downstream(a) - downstream(b) || (a.id < b.id ? -1 : 1)) < 0;
  }
  // { id, from, to } for each
  function tubesOf(creatures) {
    const ends = new Map();
    for (const c of creatures) for (const id of c.lines || []) ends.set(id, [...(ends.get(id) || []), c]);
    return [...ends].filter(([, pair]) => pair.length === 2).map(([id, [a, b]]) => (startsAt(id, a, b) ? { id, from: a, to: b } : { id, from: b, to: a }));
  }
  const bySource = (tubes) => { const all = new Map(); for (const t of tubes) all.set(t.from, [...(all.get(t.from) || []), t]); return all; };
  // Goods go one by one, and each to the tube that has had the least so far: so all that start in one place get the same
  const tallies = new WeakMap(); // Where tubes start → Map of id → how much went through
  function pump(tubes, room, passed) {
    for (const [from, outs] of bySource(tubes)) {
      let tally = tallies.get(from);
      if (!tally || outs.some(t => !tally.has(t.id)) || tally.size > outs.length) tallies.set(from, tally = new Map(outs.map(t => [t.id, 0])));
      for (const kind of ['plankton', ...Object.keys(from.items || {})]) {
        const left = new Map(outs.map(t => [t, FLOW]));
        for (let has = gives(from, kind); has >= 1; has--) {
          const open = outs.filter(t => left.get(t) >= 1 && takes(t.to, kind, room) >= 1);
          if (!open.length) break;
          const t = open.reduce((a, b) => (tally.get(b.id) < tally.get(a.id) ? b : a));
          add(from, kind, -1);
          add(t.to, kind, 1);
          left.set(t, left.get(t) - 1);
          tally.set(t.id, tally.get(t.id) + 1);
          for (const o of outs) if (!open.includes(o) && left.get(o) >= 1) tally.set(o.id, Math.max(tally.get(o.id), tally.get(t.id))); // Nobody who had no room gets it all later
          passed?.(from, t.to, kind, 1);
        }
      }
    }
  }
  // Plankton an hour through each of them, as it goes on and on: tube → so much. makes: what somebody brings in, uses: what it burns
  function currentsOf(tubes, makes, uses) {
    const flow = new Map(tubes.map(t => [t, 0])), sources = bySource(tubes), into = new Map();
    for (const t of tubes) into.set(t.to, [...(into.get(t.to) || []), t]);
    const comes = (c, but) => (into.get(c) || []).reduce((n, t) => (t === but ? n : n + flow.get(t)), 0);
    const could = (t) => (t.to.job === 'power' ? Math.max(0, uses(t.to) - comes(t.to, t)) : t.to.job === 'storage' || sources.has(t.to) ? Infinity : 0);
    for (let i = 0; i < 12; i++) for (const [from, outs] of sources) {
      let left = from.job === 'power' ? 0 : makes(from) + comes(from), open = outs;
      for (const t of outs) flow.set(t, 0);
      while (left > 1e-6 && open.length) { // The same for all, but nobody gets more than it can use
        const share = left / open.length, small = open.filter(t => could(t) < share);
        if (!small.length) { for (const t of open) flow.set(t, share); break; }
        for (const t of small) { const n = could(t); flow.set(t, n); left -= n; }
        open = open.filter(t => !small.includes(t));
      }
    }
    return flow;
  }

  // ---------- ATP ----------
  // A pool: creatures whose ATP belongs to all of them (poolsOf in base.js). Each keeps a share of it, and all are as full as the others
  const total = (list, of) => list.reduce((n, c) => n + of(c), 0);
  const atpOf = (pool) => total(pool, c => c.atp || 0);
  const holdOf = (pool) => total(pool, c => atpHeld(c) || 0);
  function level(pool) {
    const hold = holdOf(pool), part = hold ? Math.min(1, atpOf(pool) / hold) : 0;
    for (const c of pool) if (c.atp || atpHeld(c)) c.atp = (atpHeld(c) || 0) * part;
  }
  // For as much as one round makes. Nobody works for what would be lost
  const hasRoomFor = (pool, n) => holdOf(pool) - atpOf(pool) > n - 1e-6;
  // Somebody uses some of it. Returns false if there isn't enough
  function takeAtp(pool, n) {
    const has = atpOf(pool);
    if (has < n - 1e-6) return false;
    for (const c of pool) if (c.atp) c.atp = has - n > 1e-9 ? c.atp * (1 - n / has) : 0;
    return true;
  }

  // ---------- Work ----------
  // Who has something to do every second, and with whom: it stays the same as long as they do. pools: see above
  function shiftOf(creatures, pools) {
    return {
      tubes: tubesOf(creatures),
      pools: pools.filter(pool => pool.filter(c => atpHeld(c)).length > 1),
      workers: pools.flatMap(pool => pool.filter(c => jobOf(c)?.makes).map(c => ({ c, pool })))
    };
  }
  // One second of it: the jobs work, and what they make goes round. The same code runs in the browser
  // and, while the owner is away, on the server.
  // made: counts what was made, for the "while you were away" note
  // atpPace(cell): how fast powerhouses work where it is
  // passed(from, to, kind, n): hears of all that goes from one to another. to: null for ATP, which is there for all
  // room(creature): for how much more plankton it has room
  function workStep({ tubes, pools, workers }, made, atpPace, passed, room = () => 0) {
    for (const { c, pool } of workers) {
      const job = jobOf(c), full = Object.entries(job.makes).some(([kind, n]) => (kind === 'atp' ? !hasRoomFor(pool, n) : have(c, kind) >= 6));
      if (!c.jobBusy && !full && Object.entries(job.takes).every(([kind, n]) => (kind === 'atp' ? atpOf(pool) : have(c, kind)) >= n)) {
        for (const [kind, n] of Object.entries(job.takes)) kind === 'atp' ? takeAtp(pool, n) : add(c, kind, -n);
        c.jobBusy = true;
      }
      if (!c.jobBusy) continue;
      c.jobWork = (c.jobWork || 0) + 1000 * (job.makes.atp && atpPace ? atpPace(c) : 1);
      if (c.jobWork < grown(c, 'time')) continue;
      c.jobWork = 0;
      c.jobBusy = false;
      for (const [kind, n] of Object.entries(job.makes)) {
        add(c, kind, n);
        if (made) made[kind] = (made[kind] || 0) + n;
        if (kind === 'atp') passed?.(c, null, kind, n);
      }
    }
    pump(tubes, room, passed);
    for (const pool of pools) level(pool);
  }

  // Wild creatures are pushed out of solid cells. Returns the cell it touched
  function pushOut(body, cells) {
    let touched = null;
    for (const c of cells) {
      if (!isSolid(c) || c.health <= 0) continue;
      const dx = body.x - c.x, dy = body.y - c.y, dist = Math.hypot(dx, dy) || 1;
      const room = (c.radius || 30) * 0.95 + Math.min(body.radius || 9, 40) * 0.8;
      if (dist >= room) continue;
      body.x = c.x + dx / dist * room;
      body.y = c.y + dy / dist * room;
      touched = c;
    }
    return touched;
  }

  // Tails and stingers grow with every level: by how much, as a factor on how long and wide they are
  const tailGrowth = (c) => 1 + 0.18 * Math.min(3, c.cellSpeedLevel || 0);
  const stingGrowth = (c) => 1 + 0.15 * Math.min(4, c.cellStrengthLevel || 0);

  // ---------- Bodies ----------
  // Cells join in squares, side by side and one above the other, by the four long ones of their eight
  // sides. body: { id, col, row, turn }: its slot, and which way it points there in quarters of a circle.
  // Sides are numbered clockwise from the front: 0 is where a stinger grows, 2 where a tail does
  const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const SLOT = 49;               // From the middle of one to the middle of the next
  const stepsApart = (a, b) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
  const keepsFree = (c) => [...(c.hasSword ? [0] : []), ...(c.hasCellTail || c.type === 'tadpole' ? [2] : [])]; // Sides nobody can join

  // Which way a cell has to point in its body, in quarters of a circle, so that its stinger and its tail
  // are on the outside. Best the way most others with one point: tails push, and stingers fight, together.
  // Then the way it points already. null if there is none
  function wayOut(cell, mates) {
    const { col, row, turn: now = 0 } = cell.body, others = mates.filter(c => c.body.col !== col || c.body.row !== row), needs = keepsFree(cell);
    const taken = new Set(others.map(c => `${c.body.col},${c.body.row}`));
    const isFree = (side) => { const [dc, dr] = SIDES[side % 4]; return !taken.has(`${col + dc},${row + dr}`); };
    const worth = (turn) => 2 * others.filter(c => keepsFree(c).length && (c.body.turn || 0) === turn).length + (turn === now);
    const ways = [0, 1, 2, 3].filter(turn => needs.every(side => isFree(side + turn)));
    return ways.length ? ways.reduce((a, b) => (worth(b) > worth(a) ? b : a)) : null;
  }

  // Bodies used to be honeycombs: { id, q, r, turn }, turned in sixths. Those are laid out anew: every
  // cell as close to where it was as it can be, and nothing in the way of a stinger or a tail
  function toSquares(creatures) {
    const bodies = new Map();
    for (const c of creatures) if (c.body && !Number.isFinite(c.body.col)) bodies.set(c.body.id, [...(bodies.get(c.body.id) || []), c]);
    for (const mates of bodies.values()) layOut(mates);
    return creatures;
  }
  function layOut(mates) {
    const average = (list) => ({ x: list.reduce((n, p) => n + p.x, 0) / list.length, y: list.reduce((n, p) => n + p.y, 0) / list.length });
    const key = (col, row) => `${col},${row}`, turned = ({ body }) => (body.turn || 0) * Math.PI / 3;
    // Every second row lay half a cell aside. shift: which way those move
    function arrange(shift) {
      const spots = mates.map(({ body: { q = 0, r = 0 } }) => ({ x: q + Math.floor((r + shift) / 2), y: r })), middle = average(spots), taken = new Map();
      const plan = mates.map((c, i) => ({ c, to: spots[i], needs: keepsFree(c), off: Math.hypot(spots[i].x - middle.x, spots[i].y - middle.y) }))
        .sort((a, b) => (a.needs.length > 0) - (b.needs.length > 0) || a.off - b.off); // From the middle outwards, and last those that need room
      const beside = (p, side) => { const [dc, dr] = SIDES[(side + p.turn) % 4]; return key(p.col + dc, p.row + dr); };
      let contacts = 0, moved = 0;
      for (const p of plan) {
        const kept = new Set([...taken.values()].flatMap(o => o.needs.map(side => beside(o, side))));
        let best = null;
        for (const spot of new Set(taken.size ? [...taken.values()].flatMap(o => SIDES.map((_, side) => beside(o, side))) : [key(p.to.x, p.to.y)])) {
          if (taken.has(spot) || kept.has(spot)) continue;
          const [col, row] = spot.split(',').map(Number), close = SIDES.filter(([dc, dr]) => taken.has(key(col + dc, row + dr))).length, far = (col - p.to.x) ** 2 + (row - p.to.y) ** 2;
          for (let turn = 0; turn < 4; turn++) {
            if (p.needs.some(side => taken.has(beside({ col, row, turn }, side)))) continue;
            const off = Math.atan2(Math.sin(turn * Math.PI / 2 - turned(p.c)), Math.cos(turn * Math.PI / 2 - turned(p.c))), cost = far + 0.4 * off * off - 0.1 * close;
            if (!best || cost < best.cost - 1e-9) best = { col, row, turn, cost, close, far };
          }
        }
        if (!best) continue;
        contacts += best.close;
        moved += best.far;
        taken.set(key(best.col, best.row), Object.assign(p, best));
      }
      return { taken, plan, worth: taken.size * 1e6 + contacts * 1e3 - moved };
    }
    const { taken, plan } = [0, 1].map(arrange).reduce((a, b) => (b.worth > a.worth ? b : a)), laid = [...taken.values()];
    // The same place in the water, and the same way ahead
    const now = average(laid.map(p => ({ x: p.col * SLOT, y: p.row * SLOT }))), isSomewhere = mates.every(c => Number.isFinite(c.x) && Number.isFinite(c.y));
    const at = isSomewhere && average(mates), heading = (mates[0].angle || 0) - turned(mates[0]);
    for (const p of plan) {
      const { c, col, row, turn } = p;
      c.body = taken.get(key(col, row)) === p ? { id: c.body.id, col, row, turn } : null;
      if (!c.body || !isSomewhere) continue;
      const dx = col * SLOT - now.x, dy = row * SLOT - now.y;
      Object.assign(c, { x: at.x + dx * Math.cos(heading) - dy * Math.sin(heading), y: at.y + dx * Math.sin(heading) + dy * Math.cos(heading), angle: heading + turn * Math.PI / 2 });
    }
  }

  // ---------- Protectors ----------
  const ARMOUR = 0.2; // Share of a hit that gets through
  // The Protector standing in the line of a hit: the one closest to where it comes from. Not one with a
  // circle around it: that protects everybody but itself
  function guardOf(target, from, creatures) {
    const dx = target.x - from.x, dy = target.y - from.y, far = dx * dx + dy * dy;
    if (!far) return null;
    let guard = null, first = 1;
    for (const c of creatures) {
      if (c === target || !c.hasProtector || c.circle > 0 || c.health <= 0) continue;
      const along = ((c.x - from.x) * dx + (c.y - from.y) * dy) / far;
      if (along <= 0 || along >= first) continue;
      if (Math.hypot(from.x + dx * along - c.x, from.y + dy * along - c.y) > (c.radius || 30) * 1.1) continue;
      first = along;
      guard = c;
    }
    return guard;
  }

  const api = {
    JOBS, JOB_ORDER, STORAGE, PROTECTOR, GLAND_COOLDOWN, TOUGHER,
    jobOf, speedOf, towedSpeedOf, tailGrowth, stingGrowth, healthTimes, grown, protects, setCircle, stepsOf, isSolid, kindOf, isFarmer, atpHeld, itemsIn, storageRoom, groupsBy, networks, tubesOf, currentsOf, gives, atpOf, holdOf, hasRoomFor, level, takeAtp, shiftOf, workStep, pushOut,
    SIDES, SLOT, stepsApart, keepsFree, wayOut, toSquares, ARMOUR, guardOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Structures = api;
})(this);

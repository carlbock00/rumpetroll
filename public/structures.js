// Jobs: what a cell can become instead of a fighter. A storage cell or a wall is
// still a cell that moves (slowly), joins others and stays when its owner leaves.
// Cells joined into one body share what they make. Protectors guard whoever is behind them.
// Loaded by the browser as a script and by the server through require().
(function (root) {
  // cost: in items (plankton is one), tech: colony research it needs.
  // speed: share of a plain cell's speed. health: times a plain cell's.
  // takes/makes: per round of `time` ms. solid: wild creatures can't swim through it.
  // A cell gets better at its job in three steps, and at nothing else. grows: what it is worth without
  // any of them, after the first, and so on. steps: what each costs. better: in a word
  const JOBS = {
    storage: {
      name: 'Vacuole', icon: '🫙', effect: 'Stores 150 plankton and items, and 60 ATP, for its body', tech: 'differentiation', cost: { plankton: 10, lipid: 1 }, speed: 0.35, health: 2,
      better: 'Roomier', grows: { room: [150, 200, 260, 330], atp: [60, 80, 100, 130] }, steps: [{ plankton: 25, lipid: 1 }, { plankton: 50, lipid: 2 }, { plankton: 90, lipid: 3 }]
    },
    wall: {
      name: 'Cell wall', icon: '🧱', effect: '3× health, and nothing wild swims through it. Barely moves', tech: 'differentiation', cost: { plankton: 6 }, speed: 0.1, health: 3, solid: true,
      better: 'Thicker', grows: { health: [3, 3.5, 4.1, 4.8] }, steps: [{ plankton: 8 }, { plankton: 14, lime: 1 }, { plankton: 22, lime: 2 }]
    },
    spikes: {
      name: 'Spine cell', icon: '🌵', effect: 'A wall that hurts whatever touches it', tech: 'spines', cost: { plankton: 10, silica: 1 }, speed: 0.1, health: 2.5, solid: true,
      better: 'Sharper', grows: { spikes: [8, 12, 17, 24] }, steps: [{ plankton: 10 }, { plankton: 16, silica: 1 }, { plankton: 22, silica: 2 }]
    },
    power: {
      name: 'Powerhouse', icon: '⚡', effect: 'Burns 2 plankton into 1 ATP every 30 s', tech: 'powerhouse', cost: { plankton: 12, pyrite: 1 }, speed: 0.3, health: 1.2, takes: { plankton: 2 }, makes: { atp: 1 }, time: 30000,
      better: 'Hotter', grows: { time: [30000, 24000, 19000, 15000] }, steps: [{ plankton: 10 }, { plankton: 16, pyrite: 1 }, { plankton: 22, pyrite: 2 }]
    },
    ribo: {
      name: 'Ribosome', icon: '🧶', effect: 'Makes 2 enzymes from 3 ATP and a nucleotide', tech: 'ribosome', cost: { plankton: 15, pyrite: 1, lipid: 1 }, speed: 0.3, health: 1.2, takes: { atp: 3, nucleotide: 1 }, makes: { enzyme: 2 }, time: 20000,
      better: 'Quicker', grows: { time: [20000, 16000, 12500, 10000] }, steps: [{ plankton: 12 }, { plankton: 18, lipid: 1 }, { plankton: 22, lipid: 2 }]
    },
    gland: {
      name: 'Toxin gland', icon: '🧪', effect: 'Shoots enemies nearby, 1 ATP a shot', tech: 'toxinGland', cost: { plankton: 15, sulfur: 1 }, speed: 0.3, health: 1.4,
      better: 'Further', grows: { range: [330, 370, 410, 460], poison: [15, 19, 24, 30] }, steps: [{ plankton: 12, sulfur: 1 }, { plankton: 18, sulfur: 1 }, { plankton: 22, sulfur: 2 }]
    }
  };
  const JOB_ORDER = ['storage', 'wall', 'spikes', 'power', 'ribo', 'gland'];
  const STORAGE = { room: 330, atp: 130 }; // The most a vacuole can ever hold. room: for plankton and items alike, as in every creature
  const TOUGHER = 20;                      // Health that every step in what it does gives a cell
  const KEPT_FREE = 10;                   // Room a body's plankton leaves in there for what else it makes
  const ATP_HELD = { power: 3, ribo: 6, gland: 8 };
  const GLAND_COOLDOWN = 1200;
  const FLOW = 2;                // Of each thing, per cell and second, through a body

  const jobOf = (c) => (c && c.job && Object.prototype.hasOwnProperty.call(JOBS, c.job) ? JOBS[c.job] : null);
  const speedOf = (c) => jobOf(c)?.speed ?? 1;
  // What it is worth at its job, as far as it has come there. what: a name in `grows`
  function grown(c, what) {
    const steps = jobOf(c)?.grows?.[what];
    return steps && steps[Math.max(0, Math.min(steps.length - 1, c.jobLevel || 0))];
  }
  const healthTimes = (c) => grown(c, 'health') ?? jobOf(c)?.health ?? 1;
  // How far a cell has come in what it does: its job, or its way of fighting
  const stepsOf = (c) => Math.max(0, (c.job && c.jobLevel) || 0, (c.hasSword && c.cellStrengthLevel) || 0, (c.hasProtector && c.cellHealthLevel) || 0, (c.hasCellTail && c.cellSpeedLevel) || 0);
  const isSolid = (c) => !!jobOf(c)?.solid;
  const kindOf = (c) => c.job || (c.hasProtector && 'protector') || (c.hasSword && 'sword') || (c.hasCellTail && 'tail') || c.type; // In a word, for the story of who was lost
  const atpRoom = (c) => (grown(c, 'atp') || ATP_HELD[c.job] || 0) - (c.atp || 0);
  const planktonIn = (c) => c.food || 0; // Kept apart from the other items
  const itemsIn = (c) => Object.values(c.items || {}).reduce((n, k) => n + (k > 0 ? k : 0), 0);

  const have = (c, kind) => (kind === 'atp' ? c.atp || 0 : kind === 'plankton' ? planktonIn(c) : c.items?.[kind] || 0);
  // How much more of something a cell would like at hand
  function wants(c, kind) {
    if (c.job === 'power' && kind === 'plankton') return 4 - planktonIn(c);
    if (c.job === 'ribo' && kind === 'atp') return 6 - (c.atp || 0);
    if (c.job === 'ribo' && kind === 'nucleotide') return 1 - (c.items?.nucleotide || 0);
    if (c.job === 'gland' && kind === 'atp') return 8 - (c.atp || 0);
    return 0;
  }
  // What a cell makes and can hand on
  function spare(c, kind) {
    if (c.job === 'storage') return Math.floor(have(c, kind));
    if (c.job === 'power' && kind === 'atp') return c.atp || 0;
    if (c.job === 'ribo' && kind === 'enzyme') return c.items?.enzyme || 0;
    if (c.type === 'bacteria' && c.isFarming && kind === 'plankton') return Math.floor(planktonIn(c));
    return 0;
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
    if (c.job !== 'storage') return 0;
    if (kind === 'atp') return grown(c, 'atp') - (c.atp || 0);
    return Math.max(0, grown(c, 'room') - planktonIn(c) - itemsIn(c) - (kind === 'plankton' ? KEPT_FREE : 0));
  }

  // One second of a body's work: its jobs work, and what they make goes round.
  // The same code runs in the browser and, while the owner is away, on the server.
  // made: counts what was made, for the "while you were away" note
  // atpPace(cell): how fast powerhouses work where it is
  function shareStep(mates, made, atpPace) {
    for (const c of mates) {
      const job = jobOf(c);
      if (!job || !job.makes) continue;
      const full = Object.keys(job.makes).some(kind => (kind === 'atp' ? atpRoom(c) <= 0 : have(c, kind) >= 6));
      if (!c.jobBusy && !full && Object.entries(job.takes).every(([kind, n]) => have(c, kind) >= n)) {
        for (const [kind, n] of Object.entries(job.takes)) add(c, kind, -n);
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
      }
    }
    if (mates.length < 2) return;
    const first = [...mates].sort((a, b) => (b.job === 'gland') - (a.job === 'gland')); // Defence before anything
    for (const kind of ['plankton', 'atp', 'nucleotide', 'enzyme']) {
      // To whoever needs it, then into storage
      for (const to of first) {
        let need = Math.min(FLOW, wants(to, kind));
        for (const from of mates) {
          if (need <= 0) break;
          if (from === to) continue;
          const n = Math.min(need, spare(from, kind));
          if (n <= 0) continue;
          add(from, kind, -n);
          add(to, kind, n);
          need -= n;
        }
      }
      for (const from of mates) {
        if (from.job === 'storage') continue;
        let left = Math.min(FLOW, spare(from, kind));
        for (const to of mates) {
          if (left <= 0) break;
          const n = Math.min(left, storageRoom(to, kind));
          if (n <= 0) continue;
          add(from, kind, -n);
          add(to, kind, n);
          left -= n;
        }
      }
    }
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

  // ---------- Bodies ----------
  const SIDES = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
  const ring = (q, r) => (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;

  // ---------- Protectors ----------
  const ARMOUR = 0.3; // Share of a hit that gets through
  // The Protector standing in the line of a hit: the one closest to where it comes from
  function guardOf(target, from, creatures) {
    const dx = target.x - from.x, dy = target.y - from.y, far = dx * dx + dy * dy;
    if (!far) return null;
    let guard = null, first = 1;
    for (const c of creatures) {
      if (c === target || !c.hasProtector || c.health <= 0) continue;
      const along = ((c.x - from.x) * dx + (c.y - from.y) * dy) / far;
      if (along <= 0 || along >= first) continue;
      if (Math.hypot(from.x + dx * along - c.x, from.y + dy * along - c.y) > (c.radius || 30) * 1.1) continue;
      first = along;
      guard = c;
    }
    return guard;
  }

  const api = {
    JOBS, JOB_ORDER, STORAGE, ATP_HELD, GLAND_COOLDOWN, TOUGHER,
    jobOf, speedOf, healthTimes, grown, stepsOf, isSolid, kindOf, itemsIn, wants, shareStep, pushOut,
    SIDES, ring, ARMOUR, guardOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Structures = api;
})(this);

// Jobs: what a cell can become instead of a fighter. A storage cell or a wall is
// still a cell that moves (slowly), joins others and stays when its owner leaves.
// Cells joined into one body share what they make. Protectors guard whoever is behind them.
// Loaded by the browser as a script and by the server through require().
(function (root) {
  // cost: in items (plankton is one), tech: colony research it needs.
  // speed: share of a plain cell's speed. health: times a plain cell's.
  // takes/makes: per round of `time` ms. solid: wild creatures can't swim through it.
  const JOBS = {
    storage: { name: 'Vacuole', icon: '🫙', effect: 'Stores 150 plankton and items, and 60 ATP, for its body', tech: 'differentiation', cost: { plankton: 10, lipid: 1 }, speed: 0.35, health: 2 },
    wall: { name: 'Cell wall', icon: '🧱', effect: '3× health, and nothing wild swims through it. Barely moves', tech: 'differentiation', cost: { plankton: 6 }, speed: 0.1, health: 3, solid: true },
    spikes: { name: 'Spine cell', icon: '🌵', effect: 'A wall that hurts whatever touches it', tech: 'spines', cost: { plankton: 10, silica: 1 }, speed: 0.1, health: 2.5, solid: true },
    power: { name: 'Powerhouse', icon: '⚡', effect: 'Burns 2 plankton into 1 ATP every 30 s', tech: 'powerhouse', cost: { plankton: 12, pyrite: 1 }, speed: 0.3, health: 1.2, takes: { plankton: 2 }, makes: { atp: 1 }, time: 30000 },
    ribo: { name: 'Ribosome', icon: '🧶', effect: 'Makes 2 enzymes from 3 ATP and a nucleotide', tech: 'ribosome', cost: { plankton: 15, pyrite: 1, lipid: 1 }, speed: 0.3, health: 1.2, takes: { atp: 3, nucleotide: 1 }, makes: { enzyme: 2 }, time: 20000 },
    gland: { name: 'Toxin gland', icon: '🧪', effect: 'Shoots enemies nearby, 1 ATP a shot', tech: 'toxinGland', cost: { plankton: 15, sulfur: 1 }, speed: 0.3, health: 1.4 }
  };
  const JOB_ORDER = ['storage', 'wall', 'spikes', 'power', 'ribo', 'gland'];
  const STORAGE = { room: 150, atp: 60 }; // room: for plankton and items alike, as in every creature
  const KEPT_FREE = 10;                   // Room a body's plankton leaves in there for what else it makes
  const ATP_HELD = { power: 3, ribo: 6, gland: 8, storage: STORAGE.atp };
  const GLAND_RANGE = 330, GLAND_DAMAGE = 15, GLAND_COOLDOWN = 1200;
  const SPIKE_DAMAGE = 8;        // A second, to whatever touches a spine cell
  const FLOW = 2;                // Of each thing, per cell and second, through a body

  const jobOf = (c) => (c && c.job && Object.prototype.hasOwnProperty.call(JOBS, c.job) ? JOBS[c.job] : null);
  const speedOf = (c) => jobOf(c)?.speed ?? 1;
  const healthTimes = (c) => jobOf(c)?.health ?? 1;
  const isSolid = (c) => !!jobOf(c)?.solid;
  const kindOf = (c) => c.job || (c.hasProtector && 'protector') || (c.hasSword && 'sword') || (c.hasCellTail && 'tail') || c.type; // In a word, for the story of who was lost
  const atpRoom = (c) => (ATP_HELD[c.job] || 0) - (c.atp || 0);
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
    if (kind === 'atp') return STORAGE.atp - (c.atp || 0);
    return Math.max(0, STORAGE.room - planktonIn(c) - itemsIn(c) - (kind === 'plankton' ? KEPT_FREE : 0));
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
      if (c.jobWork < job.time) continue;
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
    JOBS, JOB_ORDER, STORAGE, ATP_HELD, GLAND_RANGE, GLAND_DAMAGE, GLAND_COOLDOWN, SPIKE_DAMAGE,
    jobOf, speedOf, healthTimes, isSolid, kindOf, itemsIn, wants, shareStep, pushOut,
    SIDES, ring, ARMOUR, guardOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Structures = api;
})(this);

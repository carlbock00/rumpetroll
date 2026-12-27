// Badges: who has earned what. The rules are in public/goals.js. They belong to a player and not
// to a colony: when that dies, they stay. A browser only shows how far somebody is. What counts is
// decided here, by what the server knows itself.
const Goals = require('./public/goals');
const { accounts, saves, stats } = require('./db');

const LOOK_EVERY = 2000, SAVE_EVERY = 10000; // ms

module.exports = function createBadges({ players, colonyOf, tell, isEndless = () => false }) {
  // name → { earned: { badge: { tier, at } }, n: what has been counted, kinds: items held so far }
  const records = new Map();
  const unsaved = new Set(), untold = new Set(); // Names

  function recordOf(name) {
    let r = records.get(name) || saves.get('badges', name);
    if (!r) { // What an account did before there were badges counts as well
      const user = accounts.byName(name), { kills = 0, leviathans = 0, eaten = 0 } = user ? stats.get(user.id) : {};
      r = { earned: {}, n: { kills, leviathans, eaten }, kinds: [] };
    }
    records.set(name, r);
    return r;
  }
  const changed = (name) => { unsaved.add(name); untold.add(name); };

  // Something was done that is counted: see measure() in goals.js
  function count(name, what, n = 1) {
    const r = recordOf(name);
    r.n[what] = (r.n[what] || 0) + n;
    changed(name);
  }

  // Has anybody earned something new?
  function look() {
    for (const { name, creatures, isDead } of Object.values(players)) {
      if (isDead) continue;
      const r = recordOf(name), news = [];
      for (const c of creatures) for (const kind in c.items) if (c.items[kind] > 0 && !r.kinds.includes(kind)) { r.kinds.push(kind); changed(name); }
      const m = Goals.measure({ creatures, colony: colonyOf(name), isEndless: isEndless(creatures), ...r });
      for (const badge of Object.values(Goals.BADGES)) {
        const tier = Goals.reached(badge, m);
        if (tier <= (r.earned[badge.id]?.tier || 0)) continue;
        r.earned[badge.id] = { tier, at: Date.now() };
        news.push(badge.id);
        changed(name);
      }
      if (untold.delete(name)) tell(name, 'badges', { ...r, news });
    }
  }
  setInterval(look, LOOK_EVERY);

  function save() {
    if (unsaved.size) saves.together(() => { for (const name of unsaved) saves.put('badges', name, records.get(name)); });
    unsaved.clear();
    const here = new Set(Object.values(players).map(p => p.name));
    for (const name of records.keys()) if (!here.has(name)) records.delete(name);
  }
  setInterval(save, SAVE_EVERY);

  // The saves themselves have been renamed or dropped already, see people.js
  function rename(from, to) {
    records.delete(to);
    if (records.has(from)) records.set(to, records.get(from));
    if (unsaved.has(from)) unsaved.add(to);
    forget(from);
  }
  function forget(name) { for (const known of [records, unsaved, untold]) known.delete(name); }

  // For others to see: [{ id, tier }]
  const listOf = (name) => { const { earned } = recordOf(name); return Object.keys(Goals.BADGES).filter(id => earned[id]).map(id => ({ id, tier: earned[id].tier })); };

  return { recordOf, count, look, save, rename, forget, listOf };
};

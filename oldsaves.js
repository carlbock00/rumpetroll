// Brings over what the game kept in JSON files before everything went into the database.
// Runs once per data folder. The files stay as they are.
const fs = require('fs');
const path = require('path');
const config = require('./config');
const Creature = require('./creature');
const Structures = require('./public/structures');
const { accounts, saves } = require('./db');

const read = (name) => {
  try { return JSON.parse(fs.readFileSync(path.join(config.dataDir, name), 'utf8')); } catch (error) {
    if (error.code !== 'ENOENT') console.error(`Could not read ${name}:`, error.message);
    return {};
  }
};
const isGuest = (name) => !name || (/^Player\d*$/.test(name) && !accounts.byName(name)); // As guests were called

// Protectors used to live on plankton. Those from then start out with all the ATP they can hold, or
// their colonies would lie there without any protection the next night
function fillProtectors() {
  if (saves.get('meta', 'bases')) return;
  saves.together(() => {
    for (const [name, colony] of saves.all('colony')) {
      if (!colony.creatures?.some(c => c.hasProtector)) continue;
      for (const c of colony.creatures) if (c.hasProtector) c.atp = Structures.protects(c, 'holds');
      saves.put('colony', name, colony);
    }
    saves.put('meta', 'bases', { at: Date.now() });
  });
}

module.exports = function bringOldSaves() {
  bringFiles();
  fillProtectors();
};
function bringFiles() {
  if (saves.get('meta', 'imported')) return;
  const now = Date.now(), LONG_AGO = 1;
  const colonies = new Map(), sleepers = new Map();
  for (const [name, p] of Object.entries(read('user_positions.json'))) {
    if (isGuest(name) || !p) continue;
    if (p.exploredRegions?.length) saves.put('map', name, p.exploredRegions);
    if (p.diedWhileInactive) colonies.set(name, { died: true });
    else if (p.type) colonies.set(name, { asleep: LONG_AGO, creatures: Creature.cleanAll(p.creatures?.length ? p.creatures : [p]).map(Creature.forSaving) });
  }
  for (const n of Object.values(read('idle_npcs.json'))) {
    const name = n?.ownerName || n?.name;
    if (isGuest(name) || !(n.health > 0) || colonies.get(name)?.died) continue;
    if (!sleepers.has(name)) sleepers.set(name, []);
    sleepers.get(name).push({ ...n, id: n.originalCreatureId || n.id });
  }
  for (const [name, list] of sleepers) colonies.set(name, { asleep: now, creatures: Creature.cleanAll(list).map(Creature.forSaving) });
  saves.together(() => {
    for (const [name, colony] of colonies) saves.put('colony', name, colony);
    for (const [name, tree] of Object.entries(read('colonies.json'))) if (!isGuest(name) && tree) saves.put('tree', name, tree);
    const work = read('colony_work.json');
    if (work.at) saves.put('work', '*', work);
    saves.put('meta', 'imported', { at: now, colonies: colonies.size });
  });
  if (colonies.size) console.log(`Brought over ${colonies.size} colonies from the old files`);
}

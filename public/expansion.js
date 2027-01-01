// Expansion: the colony tech tree, colony levels, active abilities, world
// events and their HUD. Loaded before game.js, which calls the functions below
// and calls initExpansion() once all of its own state exists.

// ---------- The colony tree ----------
// One tree for the colony as a whole: how it evolves and grows, how its
// creatures work together, and how it masters the ocean. What makes a single
// creature stronger lives in that creature's own tree (Creature tab).
// Paid only with DNA, which the colony earns through XP: 1 DNA per colony level
// (and 1 per Leviathan). Plankton and other items are for creatures' own upgrades.
//   dna   - tech, researched once for this many DNA
//   ranks - gene, each rank costs 1 DNA
//   needs - what has to be researched before, one or several
//   at    - [column, era, row]: the tree grows from top to bottom, era by era. An era can have two rows
const COLONY_TREE = {
  // Birth and family
  nucleus: { at: [2, 0], icon: '🔵', name: 'Nucleus', hint: 'Guard the blueprint, outgrow the tail', effect: 'Unlocks Mitosis: tadpoles become cells', dna: 1 },
  fission: { at: [0, 1], needs: 'nucleus', icon: '✂️', name: 'Cell Division', hint: 'One becomes two', effect: 'Cells can split in two', dna: 2 },
  hibernate: { at: [0, 2], needs: 'fission', icon: '💤', name: 'Hibernation', hint: 'Sleep deeply, and you won\'t wake alone', effect: 'Job: brood cell. It sleeps, and gives birth to tadpoles', dna: 3 },
  twins: { at: [0, 3], needs: 'hibernate', icon: '👯', name: 'Twins', hint: 'Life likes to say things twice', effect: 'Births come in pairs', dna: 3 },
  photosynthesis: { at: [1, 3], needs: ['hibernate', 'endosymbiosis'], icon: '☀️', name: 'Photosynthesis', hint: 'Eat the light', effect: 'Brood cells can bear bacteria, and those farm plankton', dna: 4 },
  broodCare: { at: [0, 4], needs: 'twins', icon: '🍼', name: 'Brood Care', hint: 'No child is born hungry', effect: 'Newborns start with +5 plankton', ranks: 3, gene: 'brood' },
  gestation: { at: [1, 4], needs: 'twins', icon: '⏳', name: 'Fast Gestation', hint: 'The dream grows shorter', effect: 'Hibernate in half the time', dna: 4 },
  spores: { at: [0, 4, 1], needs: 'broodCare', icon: '🌱', name: 'Spores', hint: 'Even the end carries a seed', effect: 'Your last creature survives a fatal blow, every 3 min', ranks: 1, gene: 'spores' },
  // Joining and sharing
  adhesion: { at: [1, 1], needs: 'nucleus', icon: '🧲', name: 'Cell Adhesion', hint: 'Some touches never let go', effect: 'Cells can join. Tadpoles can grow grabbing arms', dna: 1 },
  nanotubes: { at: [1, 2], needs: 'adhesion', icon: '🪢', name: 'Nanotubes', hint: 'Give without letting go', effect: 'Tubes that bring goods from one creature to another', dna: 2 },
  endosymbiosis: { at: [2, 2], needs: 'adhesion', icon: '🦠', name: 'Endosymbiosis', hint: 'Strangers move in and become family', effect: 'Tadpoles and bacteria can join bodies too', dna: 2 },
  foraging: { at: [2, 3], needs: 'endosymbiosis', icon: '🧺', name: 'Foraging', hint: 'Go out, come home, share', effect: 'Tadpoles can gather plankton for a base', dna: 3 },
  sharedStores: { at: [2, 3, 1], needs: 'foraging', icon: '🤲', name: 'Shared Stores', hint: 'One mouth, many bellies', effect: 'Plankton you can\'t hold goes to your hungriest creature', dna: 2 },
  schooling: { at: [2, 4], needs: 'sharedStores', icon: '🐟', name: 'Schooling', hint: 'Wounds close faster in good company', effect: '+50% healing near another of yours', ranks: 3, gene: 'school' },
  // Jobs for cells: fighters first, workers from the Proterozoic on
  differentiation: { at: [3, 1], needs: ['nucleus', 'endocytosis'], icon: '🎭', name: 'Differentiation', hint: 'Be one thing, and be it forever', effect: 'Cells can become fighters: Swimmer, Stinger or Protector', dna: 2 },
  turgor: { at: [3, 2], needs: 'differentiation', icon: '🎈', name: 'Turgor', hint: 'What fills you holds you up', effect: 'Jobs: vacuole for storage, and cell wall', dna: 2 },
  spines: { at: [3, 2, 1], needs: 'turgor', icon: '🌵', name: 'Spines', hint: 'Even stillness has teeth', effect: 'Job: wall that hurts. Tadpoles can grow nematocysts', dna: 2 },
  filter: { at: [4, 2], needs: 'differentiation', icon: '🧽', name: 'Filter Feeding', hint: 'Stand still, and let the sea come to you', effect: 'Job: collar cell. It takes plankton out of the water over a vent', dna: 2 },
  powerhouse: { at: [4, 2, 1], needs: 'filter', icon: '⚡', name: 'Powerhouse', hint: 'A fire that burns underwater', effect: 'Job: makes ATP out of 2 plankton. By hand it takes 10', dna: 3 },
  immunity: { at: [3, 3], needs: 'powerhouse', icon: '🛡️', name: 'Immunity', hint: 'Know what is yours. Fight the rest', effect: 'Tadpoles can become guards of a Protector', dna: 3 },
  toxinGland: { at: [4, 3], needs: 'powerhouse', icon: '🧪', name: 'Toxin Gland', hint: 'A whisper that kills from afar', effect: 'Job: shoots enemies with ATP', dna: 3 },
  ribosome: { at: [5, 3], needs: 'powerhouse', icon: '🧶', name: 'Ribosome', hint: 'Read the thread, weave the world', effect: 'Job: makes enzymes', dna: 3 },
  packHunting: { at: [4, 4], needs: 'toxinGland', icon: '🐺', name: 'Pack Hunting', hint: 'The second bite goes deeper', effect: '+25% damage on an enemy another of yours just hit', dna: 3 },
  // Living off the ocean
  endocytosis: { at: [5, 0], icon: '🫧', name: 'Endocytosis', hint: 'What you embrace becomes yours', effect: 'Pick up items, not just plankton', dna: 1 },
  adaptation: { at: [5, 1], needs: 'endocytosis', icon: '✨', name: 'Adaptation', hint: 'Change, before the sea changes you', effect: 'Opens abilities for all your creatures, such as a dash', dna: 1 },
  startle: { at: [5, 2], needs: 'adaptation', icon: '👁️', name: 'Startle Reflex', hint: 'Be gone before the bite arrives', effect: 'SPACE to dodge a strike, alone or in twos', dna: 2 },
  chemotaxis: { at: [6, 2], needs: 'adaptation', icon: '👃', name: 'Chemotaxis', hint: 'Distant places have a taste', effect: 'Landmarks show on the map. Tadpoles can grow receptors', dna: 2 },
  reefBuilders: { at: [6, 3], needs: 'chemotaxis', icon: '🪸', name: 'Reef Dwellers', hint: 'The coral mends what the sea breaks', effect: 'Reefs heal 2× more', ranks: 2, gene: 'reef' },
  currentRiders: { at: [5, 4], needs: 'reefBuilders', icon: '🌊', name: 'Current Riders', hint: 'Stop swimming. Start arriving.', effect: 'Currents carry you 35% faster', ranks: 2, gene: 'rider' },
  thermophily: { at: [6, 4], needs: 'reefBuilders', icon: '🌋', name: 'Thermophily', hint: 'What burns others keeps you warm', effect: 'Vent plumes don\'t burn your colony', dna: 3 },
  // The age of iron: what this takes comes out of a factory. goods: out of all the stores of the colony
  minerals: { at: [3, 5], needs: 'ribosome', icon: '⛏️', name: 'Biomineralization', hint: 'Eat the mountain, and wear it', effect: 'Jobs: drill cell, smelter, lipid press and forge. Two nanotubes, and ore becomes iron', dna: 3 },
  plating: { at: [3, 5, 1], needs: 'minerals', icon: '🐌', name: 'Iron Scales', hint: 'There is a snail that wears iron', effect: 'Cells can put on scales: they take a third less damage', dna: 1, goods: { scale: 60 } },
  convoys: { at: [1, 5, 1], needs: 'minerals', icon: '📦', name: 'Convoys', hint: 'What one place has, another one needs', effect: 'Tadpoles can carry goods from one Vacuole to another, however far', dna: 1, goods: { scale: 40 } },
  ironTeeth: { at: [5, 5, 1], needs: 'minerals', icon: '🦷', name: 'Iron Teeth', hint: 'The hardest tooth in the sea is made of rust', effect: 'Stingers can be tipped with iron: 40% more damage', dna: 1, goods: { scale: 120 } }
};
const needsOf = (node) => [].concat(node.needs || []); // Their names

const TREE_ERAS = ['Hadean', 'Archean', 'Proterozoic', 'Ediacaran', 'Cambrian', 'Ordovician'];

// ---------- Creature abilities ----------
// Bought by one creature with its own items, and kept for life (a tadpole keeps
// its abilities when it becomes a cell).
//   perk - ability checked with hasPerk(), flag - boolean creature field
//   tech - what the colony has to research for it, unless it is Adaptation (see techFor). A tadpole starts with little to
//   choose from, and every step in the colony tree adds something
const CREATURE_ABILITIES = {
  tadpole: [
    { id: 'jet', perk: 'jet', icon: '💨', name: 'Jet Burst', effect: 'SPACE to dash', cost: { plankton: 5 } },
    { id: 'ram', perk: 'ram', needs: 'jet', icon: '💥', name: 'Ramming Head', effect: 'Dashing deals damage', cost: { plankton: 10, lime: 1 } },
    { id: 'venom', perk: 'venom', tech: 'spines', icon: '💉', name: 'Nematocyst', effect: 'Hits poison for 4s', cost: { plankton: 10, sulfur: 1 } },
    { id: 'grip', perk: 'grip', tech: 'adhesion', icon: '🐙', name: 'Grabbing Arms', effect: 'Your strikes hold an enemy fast for a moment', cost: { plankton: 10, tendril: 1 } },
    { id: 'magnet', perk: 'magnet', tech: 'chemotaxis', icon: '🧲', name: 'Receptors', effect: 'Pulls in nearby plankton', cost: { plankton: 8, pyrite: 1 } },
    { id: 'guard', perk: 'guard', tech: 'immunity', icon: '🛡️', name: 'Guard', effect: 'Can guard a base: it swims round the Protector and fights by itself, also while you are away. Takes 2 ATP an hour', cost: { plankton: 10, enzyme: 2, atp: 15 } },
    { id: 'gather', perk: 'gather', tech: 'foraging', icon: '🧺', name: 'Gatherer', effect: 'Can gather for a base: it collects plankton around it and brings it home by itself, also while you are away', cost: { plankton: 10, enzyme: 1, atp: 8 } },
    { id: 'carry', perk: 'carry', tech: 'convoys', icon: '📦', name: 'Carrier', effect: 'Can carry goods from one base to another by itself, also while you are away. Nothing wild goes for it', cost: { plankton: 10, scale: 10 } }
  ],
  cell: [
    { id: 'mito', perk: 'mito', icon: '🔆', name: 'Mitochondria', effect: 'Heal 2.5× faster', cost: { plankton: 14, enzyme: 1 } },
    { id: 'mail', perk: 'mail', tech: 'plating', icon: '🐌', name: 'Iron scales', effect: 'A third less damage', cost: { scale: 30 } },
    // One of three callings: the first step down any closes the others
    { id: 'motorTail', track: 'Swimmer', flag: 'hasCellTail', icon: '🚤', name: 'Motor Tail', effect: 'A tail: swims 3× as fast', cost: { plankton: 15, enzyme: 1 } },
    { id: 'twin', track: 'Swimmer', perk: 'twin', needs: 'motorTail', icon: '🌀', name: 'Twin Flagella', effect: '+15% speed, drives a joined body harder', cost: { plankton: 30, enzyme: 1, flavin: 1 } },
    { id: 'sword', track: 'Stinger', flag: 'hasSword', icon: '⚔️', name: 'Stinger', effect: '+37 damage, 2× head-on', cost: { plankton: 25, silica: 1, barb: 1 } },
    { id: 'phago', track: 'Stinger', perk: 'phago', needs: 'sword', icon: '👄', name: 'Phagocytosis', effect: 'Kills: +40 health, +3 plankton', cost: { plankton: 30, enzyme: 1, flavin: 1 } },
    { id: 'tipped', track: 'Stinger', perk: 'tipped', tech: 'ironTeeth', needs: 'sword', icon: '🦷', name: 'Iron tip', effect: '40% more damage', cost: { scale: 40 } },
    { id: 'nova', track: 'Stinger', perk: 'nova', needs: 'phago', icon: '☣️', name: 'Toxin Nova', effect: 'E to blast all around', cost: { plankton: 40, sulfur: 3, ribozyme: 1 } },
    { id: 'protector', track: 'Protector', flag: 'hasProtector', icon: '⛨', name: 'Protector', effect: 'Where it stands still, it blows a bubble: everybody inside takes only a tenth of the damage. Lives on ATP, and is frail without its bubble', cost: { plankton: 20, lipid: 2 } },
    { id: 'spicules', track: 'Protector', perk: 'spicules', needs: 'protector', icon: '🌵', name: 'Spicules', effect: 'Reflect 60% of bites', cost: { atp: 15, silica: 2 } },
    { id: 'sanctuary', track: 'Protector', perk: 'sanctuary', needs: 'spicules', icon: '🏥', name: 'Sanctuary', effect: 'Heals all who touch it 4× faster', cost: { atp: 25, lipid: 2, ribozyme: 1 } },
    { id: 'lantern', track: 'Protector', perk: 'lantern', needs: 'protector', icon: '🏮', name: 'Lantern', effect: 'It shines on all in its bubble, and they heal 3× as fast', cost: { lantern: 1, atp: 20 } },
    { id: 'hybrid', perk: 'hybrid', needsAny: ['twin', 'nova', 'sanctuary'], icon: '🧬', name: 'Hybrid', effect: 'Opens the other two tracks to this cell', cost: { plankton: 50, ribozyme: 2, flavin: 2, nucleotide: 1 } }
  ],
  bacteria: [
    { id: 'chloro', perk: 'chloro', icon: '🌿', name: 'Chloroplast', effect: 'Farm 3× faster', cost: { plankton: 8 } },
    { id: 'thylakoid', perk: 'thylakoid', needs: 'chloro', icon: '🥞', name: 'Thylakoids', effect: 'Farm 2× faster again', cost: { plankton: 16, lipid: 2 } },
    { id: 'nitro', perk: 'nitro', needs: 'thylakoid', icon: '⚛️', name: 'Nitrogenase', effect: 'Farming makes a nucleotide per 90s', cost: { plankton: 26, pyrite: 1, ribozyme: 1 } },
    { id: 'quorum', perk: 'quorum', icon: '📡', name: 'Quorum', effect: '+50% farm per bacteria neighbour', cost: { plankton: 10 } },
    { id: 'symbiosis', perk: 'symbiosis', needs: 'quorum', icon: '🤝', name: 'Symbiosis', effect: 'Allies nearby heal 4×', cost: { plankton: 16, enzyme: 1 } },
    { id: 'biofilm', perk: 'biofilm', needs: 'symbiosis', icon: '🕸️', name: 'Biofilm', effect: 'Slows nearby enemies', cost: { plankton: 22, lime: 2 } },
    { id: 'capsule', perk: 'capsule', icon: '💊', name: 'Capsule', effect: '+60 health', cost: { plankton: 8, lipid: 1 } },
    { id: 'antibiotic', perk: 'antibiotic', needs: 'capsule', icon: '⚗️', name: 'Antibiotics', effect: 'Burns nearby enemies', cost: { plankton: 18, sulfur: 1, flavin: 1 } }
  ]
};
const allAbilities = () => Object.values(CREATURE_ABILITIES).flat();
const ownsAbility = (tad, id) => {
  const ability = allAbilities().find(a => a.id === id);
  return ability.perk ? hasPerk(tad, ability.perk) : !!tad[ability.flag];
};

// The first step down a track is a job, like the others in structures.js; all the rest are abilities.
// Both stay out of sight until the colony has researched them
const isJob = (ability) => !!ability.track && !ability.needs;
const techFor = (ability) => ability.tech || (isJob(ability) ? 'differentiation' : 'adaptation');
// Plankton goes in by itself, other items take a tech
const canPickUp = (kind) => kind === 'plankton' || hasTech('endocytosis');
// A colony from before these were needed knows them if one of its creatures shows it: by an
// ability, a job, or an item (which every cell has taken to become one)
const RULES = 2; // Colonies know by which ones they were founded, or brought up to date: 2 since splitting and bacteria have a technology of their own
function rememberTechs() {
  const learn = (id, shown) => {
    if (hasTech(id) || !shown()) return;
    colony.tech.push(id);
    colonyDirty = true;
  };
  const learned = (test) => myTadpoles.some(t => allAbilities().some(a => test(a) && ownsAbility(t, a.id)));
  learn('adaptation', () => learned(a => techFor(a) === 'adaptation'));
  // Vacuole and Cell Wall used to be techs of their own, and then came with Differentiation
  learn('turgor', () => hasTech('vacuole') || hasTech('cellWall') || myTadpoles.some(t => Structures.jobOf(t)?.tech === 'turgor'));
  learn('differentiation', () => hasTech('turgor') || myTadpoles.some(Structures.jobOf) || learned(isJob));
  learn('endocytosis', () => myTadpoles.some(t => t.type !== 'tadpole' || itemCount(t) > 0));
  if ((colony.v || 1) < 2 && myTadpoles.length) { // Nobody forgets what they could do before
    learn('fission', () => hasTech('nucleus') && (colony.tech.length > 2 || myTadpoles.filter(t => t.type === 'cell').length > 1));
    learn('photosynthesis', () => hasTech('hibernate') || myTadpoles.some(t => t.type === 'bacteria'));
    colony.v = RULES;
    colonyDirty = true;
  }
}

// The calling a cell has taken up instead, when that rules an ability out
function closedBy(tad, ability) {
  const duty = Home.DUTIES[ability.id] && Object.keys(Home.DUTIES).find(id => id !== ability.id && hasPerk(tad, id)); // A tadpole is one or the other, as cells are
  if (duty) return hasPerk(tad, ability.id) ? '' : CREATURE_ABILITIES.tadpole.find(a => a.id === duty).name;
  if (ability.track && Structures.jobOf(tad)) return Structures.jobOf(tad).name;
  if (!ability.track || hasPerk(tad, 'hybrid')) return '';
  const owned = CREATURE_ABILITIES.cell.filter(a => a.track && ownsAbility(tad, a.id)).map(a => a.track);
  return owned.includes(ability.track) ? '' : owned[0] || '';
}
// What is still missing before this ability, if anything
function missingStep(tad, ability) {
  if (!hasTech(techFor(ability))) return COLONY_TREE[techFor(ability)].name;
  const steps = ability.needsAny || (ability.needs ? [ability.needs] : []);
  return steps.length && !steps.some(id => ownsAbility(tad, id)) ? steps.map(id => allAbilities().find(a => a.id === id).name).join(' or ') : '';
}

// What else is in its way
const whyNotNow = (tad, ability) => noWayOut(tad, ability);
function buyAbility(tad, ability) {
  if (isDead || isSecondaryWindow || ownsAbility(tad, ability.id) || !hasItems(tad, ability.cost)) return;
  if (missingStep(tad, ability) || closedBy(tad, ability) || whyNotNow(tad, ability)) return;
  const healthBefore = maxHealthOf(tad);
  spendItems(tad, ability.cost);
  if (ability.perk) tad.perks = [...(tad.perks || []), ability.perk];
  else tad[ability.flag] = true;
  if (ability.id === 'protector') Object.assign(tad, { atp: tad.atp || 0, ebb: 1, open: 0, circle: 0 }); // It needs ATP before it can do anything
  Sound.play('upgrade');
  if (bodyOf(tad) && ability.flag && pointOut(tad, matesOf(tad))) refreshBodies();
  applyColonyTech(tad);
  heal(tad, maxHealthOf(tad) - healthBefore);
  syncCreaturesToServer();
  updateSelectionCount();
  updateUpgradeMenu();
}

// ---------- Creature levels ----------
// Paid by each creature with its own items. Bonuses come from game.js's tables, so these are
// looked up when needed. costs: what each level costs. of: whose they are, for what is written about them

// Tadpoles and bacteria have the same three. A cell gets better at what it does, and at nothing else: in
// its way of fighting, or in its job (see structures.js). Besides that it only needs room, as long as it
// has something to save up for. What cells had learnt before that was so still counts
function creatureTracks(tad) {
  if (tad.type === 'tadpole') return [
    { field: 'healthLevel', icon: '❤️', name: 'Health', costs: [{ plankton: 4 }, { plankton: 6 }, { plankton: 9, lime: 1 }, { plankton: 13, lime: 1 }, { plankton: 18, lime: 2 }] },
    { field: 'strengthLevel', icon: '⚡', name: 'Damage', costs: [{ plankton: 4 }, { plankton: 6 }, { plankton: 9, pyrite: 1 }, { plankton: 13, pyrite: 1 }, { plankton: 18, pyrite: 2 }] },
    { field: 'capacityLevel', icon: '🥚', name: 'Storage', costs: [{ plankton: 3 }, { plankton: 5 }, { plankton: 8 }] }
  ];
  if (tad.type === 'bacteria') return [
    { field: 'healthLevel', icon: '❤️', name: 'Health', costs: [{ plankton: 6 }, { plankton: 10, lime: 1 }, { plankton: 15, lime: 1 }] },
    { field: 'strengthLevel', icon: '⚡', name: 'Damage', costs: [{ plankton: 6 }, { plankton: 10, pyrite: 1 }, { plankton: 15, pyrite: 1 }] },
    { field: 'capacityLevel', icon: '🥚', name: 'Storage', costs: [{ plankton: 5 }, { plankton: 9 }, { plankton: 14 }] }
  ];
  if (tad.job) return [jobTrack(tad.job)];
  return [{ field: 'cellCapacityLevel', icon: '💧', name: 'Storage', costs: [{ plankton: 6 }, { plankton: 10 }, { plankton: 15 }] }, ...['motorTail', 'sword', 'protector'].filter(id => ownsAbility(tad, id)).map(fighterLevels)];
}
// How far a tadpole can get in health and damage: one level from the start, and one more with every era that the
// colony tree has reached. Room there is always, or nobody could save up for becoming a cell
const eraReached = () => Math.max(-1, ...colony.tech.map(id => COLONY_TREE[id]?.at[1] ?? -1));
const levelsOpen = (tad, track) => (tad.type !== 'tadpole' || track.field === 'capacityLevel' ? track.costs.length : Math.min(track.costs.length, Math.max(tad[track.field] || 0, eraReached() + 2)));
function fighterLevels(id) {
  return {
    motorTail: { of: 'Swimmer', field: 'cellSpeedLevel', icon: '🌊', name: 'Speed', costs: [{ plankton: 8 }, { plankton: 12 }, { plankton: 18, flavin: 1 }] },
    sword: { of: 'Stinger', field: 'cellStrengthLevel', icon: '⚡', name: 'Damage', costs: [{ plankton: 8 }, { plankton: 12 }, { plankton: 18, silica: 1 }, { plankton: 25, silica: 2, ribozyme: 1 }] },
    protector: { of: 'Protector', field: 'cellHealthLevel', icon: '⛨', name: 'Bubble', costs: [{ atp: 8 }, { atp: 20, lipid: 1 }, { atp: 45, lipid: 2, flavin: 1 }] }
  }[id];
}
function jobTrack(id) {
  const { name, icon, better, steps } = Structures.JOBS[id];
  return { of: name, field: 'jobLevel', icon, name: better, costs: steps };
}

// What the next level of a track gives, or the one after that many, measured with the real formulas
function trackGain(tad, track, level = tad[track.field] || 0) {
  const [before, after] = [level, level + 1].map(n => ({ ...tad, [track.field]: n })), grown = (what) => Structures.grown(after, what), gains = [];
  const gain = (of) => Math.round(of(after) - of(before));
  if (track.name === 'Damage') gains.push(`+${gain(attackDamageOf)} damage`);
  if (track.name === 'Storage') gains.push(`+${gain(storageOf)} storage`);
  if (track.name === 'Bubble') gains.push(`Reaches ${Structures.protects(after, 'radius')}, holds ${Structures.protects(after, 'holds')} ATP, takes ${Structures.protects(after, 'burns')} an hour`);
  if (track.name === 'Speed') gains.push(`+${gain(t => (t.cellSpeedLevel ? CELL_SPEED_BONUSES[t.cellSpeedLevel - 1] : 0) * 100)}% speed`);
  if (track.field === 'jobLevel') {
    if (grown('room')) gains.push(`Holds ${grown('room')}, and ${grown('atp')} ATP`);
    if (grown('spikes')) gains.push(`Hurts for ${grown('spikes')} a second`);
    if (grown('time')) gains.push(`${Object.entries(Structures.JOBS[tad.job].makes).map(([kind, n]) => (kind === 'atp' ? `${n} ATP` : countText(kind, n))).join(', ')} every ${grown('time') / 1000} s`);
    if (grown('range')) gains.push(`Shoots ${Math.round((grown('range') / Structures.grown(before, 'range') - 1) * 100)}% further, ${grown('poison')} damage`);
  }
  if (gain(maxHealthOf)) gains.push(`+${gain(maxHealthOf)} health`);
  return gains.join(', ');
}

function buyCreatureLevel(tad, track) {
  const level = tad[track.field] || 0, cost = track.costs[level];
  if (isDead || isSecondaryWindow || !cost || level >= levelsOpen(tad, track) || !hasItems(tad, cost)) return;
  const healthBefore = maxHealthOf(tad);
  spendItems(tad, cost);
  tad[track.field] = level + 1;
  Sound.play('upgrade');
  heal(tad, maxHealthOf(tad) - healthBefore);
  applyColonyTech(tad);
  syncCreaturesToServer();
  updateSelectionCount();
  updateUpgradeMenu();
}

// ---------- Jobs ----------
// A cell can work for the colony instead of fighting: for good, and not alongside a track
const fighterTrack = (tad) => (tad.type === 'cell' && CREATURE_ABILITIES.cell.find(a => a.track && ownsAbility(tad, a.id))?.track) || '';

// What it is to the player: its job, its way of fighting, or plainly its kind
function kindOf(tad) {
  const job = Structures.jobOf(tad), track = fighterTrack(tad);
  if (job) return job;
  if (track) return { icon: CREATURE_ABILITIES.cell.find(a => a.track === track).icon, name: track };
  return { tadpole: { icon: '○', name: 'Tadpole' }, cell: { icon: '<svg class="cell-icon" viewBox="0 0 14 14"><path d="M4.6 1h4.8L13 4.6v4.8L9.4 13H4.6L1 9.4V4.6z"/></svg>', name: 'Cell' }, bacteria: { icon: '◎', name: 'Bacteria' } }[tad.type];
}
const titleOf = (tad) => kindOf(tad).name + (myTadpoles.length > 1 ? ` #${myTadpoles.indexOf(tad) + 1}` : '');

function takeJob(tad, id) {
  const job = Structures.JOBS[id];
  if (isDead || isSecondaryWindow || tad.type !== 'cell' || tad.job || fighterTrack(tad) || !hasTech(job.tech)) return;
  if (!hasItems(tad, job.cost)) return;
  const healthBefore = maxHealthOf(tad);
  spendItems(tad, job.cost);
  tad.job = id;
  tad.atp = 0;
  Sound.play('upgrade');
  heal(tad, maxHealthOf(tad) - healthBefore);
  if (selectedTadpoles.has(tad.id)) { tad.moveTarget = tad.attackTarget = null; }
  syncCreaturesToServer();
  updateSelectionCount();
  updateUpgradeMenu();
}


const newColony = () => ({ level: 1, xp: 0, picks: 0, mutations: {}, tech: [], found: [], v: RULES });
let colony = newColony(); // picks = unspent DNA, mutations = gene ranks
let colonyLoadedFor = null; // Whose saved colony we have
let lastColonyLoadAttempt = 0;
let colonyDirty = false;
let lastColonySync = 0;
let killStreak = { count: 0, at: 0 };
let secondWindReadyAt = 0;
let lastHudKey = '';

let areaEffects = []; // expanding rings: { x, y, radius, kind, at }
let telegraphs = []; // boss slams about to land: { x, y, radius, delay, at }

const DASH_TIME = 170;
const DASH_STEP = 15; // extra pixels per physics step
const DASH_COOLDOWN = 5000;
const NOVA_COOLDOWN = 9000;
const NOVA_RADIUS = 190;
const NITRO_INTERVAL = 90000;

const hasTech = (id) => colony.tech.includes(id);
const hasPerk = (tad, perk) => Array.isArray(tad.perks) && tad.perks.includes(perk);
const mutationCount = (key) => colony.mutations[key] || 0;
const xpNeeded = (level) => Math.round(6 + 4 * level + 0.3 * level * level);
const distanceBetween = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- Derived stats ----------
function maxHealthOf(tad) {
  const extra = 0;
  if (tad.type === 'cell') {
    const level = tad.cellHealthLevel || 0;
    return Math.round((CELL_MAX_HEALTH + Math.max(level > 0 ? CELL_HEALTH_BONUSES[level - 1] : 0, Structures.TOUGHER * Structures.stepsOf(tad)) + extra) * Structures.healthTimes(tad));
  }
  if (tad.type === 'bacteria') return BACTERIA_MAX_HEALTH + (tad.healthLevel ? BACTERIA_HEALTH_BONUSES[Math.min(tad.healthLevel, BACTERIA_HEALTH_BONUSES.length) - 1] : 0) + (hasPerk(tad, 'capsule') ? 60 : 0) + extra;
  const level = tad.healthLevel || 0;
  return MAX_HEALTH + (level > 0 ? HEALTH_BONUSES[level - 1] : 0) + extra;
}

function attackDamageOf(tad) {
  const level = tad.strengthLevel || 0;
  let damage = playerStrength + (level > 0 ? STRENGTH_BONUSES[level - 1] : 0);
  if (tad.type === 'cell') {
    const cellLevel = tad.cellStrengthLevel || 0;
    damage += (cellLevel > 0 ? CELL_STRENGTH_BONUSES[cellLevel - 1] : 0) + (tad.hasSword ? 25 : 0);
    damage *= 1.5 * Structures.biteOf(tad);
  }
  return damage;
}

function regenFactor(tad) {
  let factor = reefHealFactor(tad) * Biomes.valueAt('heal', tad.x, tad.y);
  if (myTadpoles.some(t => t !== tad && distanceBetween(t, tad) < 200)) factor *= 1 + 0.5 * mutationCount('school');
  factor *= Wildlife.healing(tad);
  if (hasPerk(tad, 'mito')) factor *= 2.5;
  const home = tad.circle > 0 ? tad : Home.coverOf(tad);
  if (home && hasPerk(home, 'lantern')) factor *= 3;
  if (tad.type === 'cell' && (tad.cellHealthLevel || 0) >= 2) factor *= tad.cellHealthLevel === 2 ? 1.5 : 2;
  let aura = 1;
  for (const ally of myTadpoles) {
    if (hasPerk(ally, 'sanctuary') && distanceBetween(ally, tad) < ally.radius + tad.radius + 10) aura = 4; // Touching it
    else if (ally !== tad && ally.type === 'bacteria' && hasPerk(ally, 'symbiosis') && distanceBetween(ally, tad) < 250) aura = Math.max(aura, 4);
  }
  return factor * aura;
}

function farmFactor(tad) {
  let factor = ventFarmFactor(tad) * Biomes.valueAt('farm', tad.x, tad.y);
  if (hasPerk(tad, 'chloro')) factor *= 3;
  if (hasPerk(tad, 'thylakoid')) factor *= 2;
  if (hasPerk(tad, 'quorum')) {
    const neighbours = myTadpoles.filter(t => t !== tad && t.type === 'bacteria' && distanceBetween(t, tad) < 300).length;
    factor *= 1 + 0.5 * Math.min(4, neighbours);
  }
  return factor;
}

const hibernationDuration = (cell) => (Structures.grown(cell, 'sleep') || HIBERNATION_DURATION) * (hasTech('gestation') ? 0.5 : 1);

// Pack Hunting: a hit lands harder when another of your creatures hit the same enemy just before
const packMarks = new Map(); // enemy id → { by, at }
function packHit(tad, target) {
  const now = Date.now();
  const mark = packMarks.get(target.id);
  packMarks.set(target.id, { by: tad.id, at: now });
  if (packMarks.size > 200) packMarks.delete(packMarks.keys().next().value);
  return hasTech('packHunting') && !!mark && mark.by !== tad.id && now - mark.at < 3000;
}

// Shared Stores: who takes a bite the eater has no room for
function overflowTaker(eater) {
  if (!hasTech('sharedStores')) return null;
  return myTadpoles
    .filter(t => t !== eater && (t.food || 0) < getFoodCapacity(t))
    .sort((a, b) => (a.food || 0) / getFoodCapacity(a) - (b.food || 0) / getFoodCapacity(b))[0] || null;
}

// Large creatures can't be approached as closely, so attacks on them reach further
const reachTo = (target) => ATTACK_RANGE + Math.max(0, (target.radius || 0) - 40);

function heal(tad, amount) {
  const max = maxHealthOf(tad);
  if (tad.health < max) tad.health = Math.min(max, tad.health + amount);
}

function reflectDamage(tad, npc, damage) {
  if (tad.type !== 'cell' || !hasPerk(tad, 'spicules')) return;
  tad.lastFoe = { id: npc.id, time: Date.now() };
  socket.emit('attackNPC', { npcId: npc.id, damage: damage * 0.6, attackerId: tad.id, attackerX: tad.x, attackerY: tad.y });
}

// Something hits a creature. Returns it
function takeHit(tad, from, damage, { pierce, crit, angle } = {}) {
  const victim = tad;
  damage *= Combat.weakness(victim);
  if (!victim.hasProtector || !pierce) damage *= Home.softness(victim);
  const cover = victim.circle ? victim : Home.coverOf(victim);
  if (cover) {
    Home.wave(cover, from);
    if (cover !== victim) Bubbles.hit(victim);
  }
  if (from.id && npcs[from.id]) {
    reflectDamage(victim, from, damage);
    raiseAlarm(victim, npcs[from.id]);
  }
  victim.health -= damage;
  victim.lastHit = Date.now();
  victim.hurtBy = Away.foeOf(from);
  Combat.feel(victim, from, damage, crit, angle);
  if (crit || damage > 0.3 * maxHealthOf(victim)) spawnDamageText(victim.x, victim.y - victim.radius - 36, damage, null, true);
  return victim;
}

// Spores: the colony's last creature survives a fatal blow
function trySecondWind(tad) {
  if (!mutationCount('spores') || Date.now() < secondWindReadyAt) return false;
  if (myTadpoles.some(t => t !== tad && t.health > 0)) return false;
  secondWindReadyAt = Date.now() + 180000;
  tad.health = maxHealthOf(tad) * 0.5;
  areaEffects.push({ x: tad.x, y: tad.y, radius: 120, kind: 'phoenix', at: Date.now() });
  announce('Saved by spores', 'phoenix');
  return true;
}

// Returns how much food one plankton is worth
function eatPlankton(eater) {
  if (!Base.isGatherer(eater) && eater.job !== 'collector') gainXp(1); // What comes in by itself is no achievement
  return 1;
}

function birthExtras(parent, child) {
  // Newborns are the creature's own: they start without its abilities or levels
  child.food = Math.min(getFoodCapacity(child), (child.food || 0) + 5 * mutationCount('brood'));
  if (!hasTech('twins')) return;
  // The other one leaves on the other side
  const angle = child.angle + Math.PI;
  const twin = { ...child, id: `${child.id}_twin`, angle, wiggleOffset: 0, bornFrom: { ...child.bornFrom, angle } };
  if (twin.type === 'tadpole') initializeTadpole(twin);
  myTadpoles.push(twin);
}

// ---------- Colony XP ----------
function gainXp(amount) {
  if (isDead || isSecondaryWindow) return;
  colony.xp += amount;
  while (colony.xp >= xpNeeded(colony.level)) {
    colony.xp -= xpNeeded(colony.level);
    colony.level++;
    colony.picks++;
    announce(`Level ${colony.level} · +1 DNA`, 'level');
    document.getElementById('colonyLevel').animate([{ transform: 'scale(2.4)', color: '#fff' }, { transform: 'none' }], { duration: 900, easing: 'ease-out' });
  }
  colonyDirty = true;
  showXpGain(amount);
}

// Every gain shows beside the bar, and makes it light up. Quick gains add up to one number
let xpGained = { sum: 0, at: 0, fade: null };
function showXpGain(amount) {
  const now = performance.now(), label = document.getElementById('xpGain'), big = amount >= 5;
  xpGained.sum = now - xpGained.at < 1500 ? xpGained.sum + amount : amount;
  xpGained.at = now;
  xpGained.fade?.cancel();
  label.textContent = `+${xpGained.sum} XP`;
  xpGained.fade = label.animate([
    { opacity: 1, transform: `scale(${big ? 1.9 : 1.35})` },
    { opacity: 1, transform: 'none', offset: big ? 0.2 : 0.1 },
    { opacity: 1, transform: 'none', offset: 0.75 },
    { opacity: 0, transform: 'translateY(-8px)' }
  ], { duration: 2000, easing: 'ease-out' });
  document.getElementById('colonyXpBar').animate([
    { boxShadow: `0 0 ${big ? 16 : 9}px ${big ? 4 : 2}px rgba(255, 213, 74, 0.95)` },
    { boxShadow: '0 0 0 0 rgba(255, 213, 74, 0)' }
  ], { duration: big ? 1100 : 600, easing: 'ease-out' });
}

// ---------- Colony research ----------
// What can be done with a node: 'full', 'locked', 'poor' or 'ready'
function nodeState(node) {
  if (node.ranks ? mutationCount(node.gene) >= node.ranks : hasTech(node.id)) return 'full';
  if (!isResearched(node) && !needsOf(node).every(id => isResearched(COLONY_TREE[id]))) return 'locked'; // What has begun can go on
  return colony.picks >= dnaCost(node) && goodsOf(node).every(([kind, n]) => Factory.stock(kind) >= n) ? 'ready' : 'poor';
}

const dnaCost = (node) => (node.ranks ? 1 : node.dna);
const goodsOf = (node) => (freeItems ? [] : Object.entries(node.goods || {})); // Out of all stores, wherever they are

const isResearched = (node) => (node.ranks ? mutationCount(node.gene) > 0 : hasTech(node.id));

function research(id) {
  const node = COLONY_TREE[id];
  if (isDead || isSecondaryWindow || nodeState(node) !== 'ready') return;
  const healthBefore = myTadpoles.map(maxHealthOf);
  colony.picks -= dnaCost(node);
  for (const [kind, n] of goodsOf(node)) Factory.take(kind, n);
  if (node.ranks) colony.mutations[node.gene] = mutationCount(node.gene) + 1;
  else colony.tech.push(id);
  Sound.play('tech');
  researched(healthBefore);
  document.getElementById(`node-${id}`).animate([{ boxShadow: '0 0 0 0 rgba(255, 226, 140, 0.95)', scale: 1.06 }, { boxShadow: '0 0 0 26px rgba(255, 226, 140, 0)', scale: 1 }], { duration: 900, easing: 'ease-out' });
}

// Cheat (/research): everything at once, for free
function researchEverything() {
  if (isDead || isSecondaryWindow) return;
  const healthBefore = myTadpoles.map(maxHealthOf);
  for (const [id, node] of Object.entries(COLONY_TREE)) {
    if (node.ranks) colony.mutations[node.gene] = node.ranks;
    else if (!hasTech(id)) colony.tech.push(id);
  }
  researched(healthBefore);
}

function researched(healthBefore) {
  myTadpoles.forEach((tad, i) => {
    applyColonyTech(tad);
    heal(tad, maxHealthOf(tad) - healthBefore[i]);
  });
  colonyDirty = true;
  syncCreaturesToServer();
  updateSelectionCount();
  updateUpgradeMenu();
}

// Fields that follow from the colony's research and the creature's own levels
function applyColonyTech(tad) {
  tad.canHibernate = tad.job === 'brood' && hasTech('hibernate');
  tad.cellSpeedBonus = tad.cellSpeedLevel ? CELL_SPEED_BONUSES[tad.cellSpeedLevel - 1] : 0;
  if (tad.type === 'cell' && tad.hasCellTail && !tad.cellTail) tad.cellTail = []; // Filled in by updateCellTail
}

// The last creature died, and all research, levels and discoveries with it (the server drops them
// too), or somebody else is going to play in this window
function forgetColony() {
  colony = newColony();
  colonyLoadedFor = null;
  colonyDirty = false;
}

// Nothing is sent until the saved colony has been fetched, so a fresh page
// can't overwrite saved progress with a level 1 colony.
function syncColony(now) {
  if (isSecondaryWindow || !isOnline) return;
  const who = me.name;
  if (colonyLoadedFor !== who) {
    if (now - lastColonyLoadAttempt < 1500) return;
    lastColonyLoadAttempt = now;
    socket.emit('colonyLoad', (reply) => {
      if (who !== me.name) return;
      if (reply.colony && !isDead) {
        colony = { ...newColony(), v: 1, ...reply.colony };
      }
      colonyLoadedFor = who;
      colonyDirty = true;
    });
    return;
  }
  if (colonyDirty && now - lastColonySync > 1500) {
    socket.emit('colonySync', colony);
    colonyDirty = false;
    lastColonySync = now;
  }
}

// ---------- Abilities ----------
// Whatever consists of more than two is too heavy to get out of the way
const isNimble = (tad) => matesOf(tad).length <= 2;
const canDash = (tad) => hasPerk(tad, 'jet') && isNimble(tad) && tad.type !== 'bacteria' && !tad.isHibernating && !tad.isTransforming;
const canNova = (tad) => tad.type === 'cell' && hasPerk(tad, 'nova') && !tad.isHibernating;
const selectedCreaturesWith = (test) => myTadpoles.filter(t => selectedTadpoles.has(t.id) && test(t));

// SPACE: a small creature gets out of the way, once the colony has the reflex for it. Out of a snare's grip
// any of them can always tear itself. One with a Jet Burst doesn't need the reflex, and goes a good deal further
const canDodge = (tad) => !!Wildlife.holdsOf(tad) || (hasTech('startle') && isNimble(tad));
const canEscape = (tad) => canDodge(tad) || matesOf(tad).some(canDash);
function useDash() {
  if (isDead || isSecondaryWindow) return;
  const now = Date.now();
  for (const tad of Combat.whoDodges(canEscape)) {
    const jet = matesOf(tad).find(t => canDash(t) && now >= (t.dashReadyAt || 0)), foe = tad.attackTarget || attackTarget;
    // At what it is after, unless it has to get away from something. One that rams goes right into it
    const isAtFoe = jet && foe && !isSteered(tad) && (hasPerk(jet, 'ram') || !Combat.threatTo(tad));
    const angle = isAtFoe ? Math.atan2(foe.y - tad.y, foe.x - tad.x) : Combat.wayFor(tad);
    if (!jet) {
      if (canDodge(tad)) Combat.slip(tad, angle);
      continue;
    }
    jet.dashReadyAt = now + DASH_COOLDOWN;
    jet.dash = { angle, until: now + DASH_TIME, hit: new Set(), ghosts: [] };
    tad.vx += Math.cos(angle) * 1.2;
    tad.vy += Math.sin(angle) * 1.2;
  }
}

// Runs every physics step for each own creature, right after it moved
function updateDash(tad) {
  const dash = tad.dash;
  if (!dash) return;
  const now = Date.now();
  if (now > dash.until) {
    if (now > dash.until + 300) tad.dash = null;
    return;
  }
  dash.ghosts.push({ x: tad.x, y: tad.y, at: now });
  tad.x += Math.cos(dash.angle) * DASH_STEP;
  tad.y += Math.sin(dash.angle) * DASH_STEP;
  if (!hasPerk(tad, 'ram')) return;
  for (const npc of Object.values(npcs)) {
    // Ramming a sleeping player by accident would be unfair
    if ((npc.isIdlePlayer && !npc.isWild) || dash.hit.has(npc.id)) continue;
    if (distanceBetween(npc, tad) > npc.radius + tad.radius + 14) continue;
    dash.hit.add(npc.id);
    const damage = attackDamageOf(tad) * 1.5;
    tad.lastFoe = { id: npc.id, time: Date.now() };
    socket.emit('attackNPC', { npcId: npc.id, damage, venom: hasPerk(tad, 'venom'), attackerId: tad.id, attackerX: tad.x, attackerY: tad.y });
  }
}

function useNova() {
  if (isDead || isSecondaryWindow) return;
  const now = Date.now();
  for (const tad of selectedCreaturesWith(canNova)) {
    if (now < (tad.novaReadyAt || 0)) continue;
    tad.novaReadyAt = now + NOVA_COOLDOWN;
    areaAttack(tad, tad.x, tad.y, NOVA_RADIUS, attackDamageOf(tad), 'nova');
  }
}

function areaAttack(tad, x, y, radius, damage, kind) {
  areaEffects.push({ x, y, radius, kind, at: Date.now() });
  socket.emit('areaAttack', { x, y, radius, damage, kind, attackerId: tad.id });
}

// ---------- Per-step update ----------
function updateExpansion() {
  const now = Date.now();
  rememberTechs();
  syncColony(now);
  if (isSecondaryWindow) return;
  // What the colony has found and learned is known once the saved one is here
  if (colonyLoadedFor === me.name) {
    updateBiome(now);
    updateLandmarks(now);
    updatePlaces(now);
    Species.update(now);
  }
  updateItems(now);

  for (const tad of myTadpoles) {
    applyColonyTech(tad);

    if (tad.type !== 'bacteria') continue;
    if (hasPerk(tad, 'antibiotic') && now > (tad.antibioticAt || 0)) {
      tad.antibioticAt = now + 1000;
      const threat = Object.values(npcs).some(n => (!n.isIdlePlayer || n.isWild) && !n.calm && distanceBetween(n, tad) < 130 + n.radius);
      if (threat) areaAttack(tad, tad.x, tad.y, 130, 8, 'nova');
    }
    if (hasPerk(tad, 'nitro') && tad.isFarming) {
      tad.nitroAt = tad.nitroAt || now + NITRO_INTERVAL;
      if (now > tad.nitroAt) {
        // Bacteria can't use nucleotides, so it goes to the closest creature that can
        const taker = myTadpoles
          .filter(t => t.type !== 'bacteria' && roomFor(t, 'nucleotide'))
          .sort((a, b) => distanceBetween(a, tad) - distanceBetween(b, tad))[0];
        if (taker) {
          changeItem(taker, 'nucleotide', 1);
          makeRoom(taker, 1);
          tad.nitroAt = now + NITRO_INTERVAL;
          spawnDamageText(taker.x, taker.y, 0, '+1 Nucleotide');
        }
      }
    }
  }

  areaEffects = areaEffects.filter(e => now - e.at < 600);
  telegraphs = telegraphs.filter(t => now - t.at < t.delay + 100);

  renderColonyHud();
}

// ---------- World drawing (called inside render, in world space) ----------
const EFFECT_COLORS = { nova: '150, 255, 90', burst: '255, 150, 60', phoenix: '255, 190, 80', slam: '255, 70, 90' };

function drawExpansionWorld() {
  const now = Date.now();
  ctx.save();

  for (const t of telegraphs) {
    const progress = Math.min(1, (now - t.at) / t.delay);
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 70, 90, 0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.radius * progress, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 70, 90, 0.28)';
    ctx.fill();
  }

  drawToxinShots();
  drawJoining();
  drawHandovers();

  for (const e of areaEffects) {
    const progress = Math.min(1, (now - e.at) / 600);
    const color = EFFECT_COLORS[e.kind];
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.radius * (1 - Math.pow(1 - progress, 3)), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${color}, ${0.22 * (1 - progress)})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${color}, ${0.9 * (1 - progress)})`;
    ctx.lineWidth = 4 * (1 - progress) + 1;
    ctx.stroke();
  }

  for (const tad of myTadpoles) {
    if (!tad.dash) continue;
    for (const ghost of tad.dash.ghosts) {
      const alpha = 0.45 * (1 - (now - ghost.at) / 400);
      if (alpha <= 0) continue;
      ctx.beginPath();
      ctx.arc(ghost.x, ghost.y, tad.radius * 0.85, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(170, 220, 255, ${alpha})`;
      ctx.fill();
    }
  }

  for (const npc of Object.values(npcs)) {
    const x = npc.renderX || npc.x;
    const y = npc.renderY || npc.y;
    if (npc.venomed) {
      for (let i = 0; i < 3; i++) {
        const phase = (now / 700 + i / 3) % 1;
        ctx.beginPath();
        ctx.arc(x + Math.sin(i * 2.4) * npc.radius * 0.7, y - phase * (npc.radius + 14), 2.5 * (1 - phase) + 0.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(150, 255, 90, ${0.9 * (1 - phase)})`;
        ctx.fill();
      }
    }
    if (npc.variant === 'golden') {
      const pulse = 0.5 + Math.sin(now / 180) * 0.2;
      const glow = ctx.createRadialGradient(x, y, npc.radius * 0.5, x, y, npc.radius * 3.5);
      glow.addColorStop(0, `rgba(255, 213, 74, ${pulse * 0.6})`);
      glow.addColorStop(1, 'rgba(255, 213, 74, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, npc.radius * 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (npc.variant === 'boss') {
      drawNameTag({ name: 'Leviathan' }, x, y - npc.radius * 1.5 - 14);
    }
  }
  ctx.restore();
}

// Arrows at the screen edge: your own creatures out of view, and other players nearby
const PLAYER_ARROW_RANGE = 2000;
const ARROW_PANELS = ['#creatureList', '#statsDisplay', '#colonyHud', '#selectionMenu', '.overlay-bottom', '#ranks', '#actions', '.overlay-top', '#goalPanel', '#biomeMark'];

// What one of ours is doing out there, in a word or two
function doingOf(tad) {
  if (Alerts.isCalling(tad)) return 'under attack';
  if (tad.isHibernating) return `gives birth in ${Math.max(1, Math.ceil((tad.hibernationStartTime + hibernationDuration(tad) - Date.now()) / 1000))} s`;
  if (Works.statusFor(tad)?.is === 'lacks') return 'needs something';
  if (tad.health < maxHealthOf(tad) * 0.35) return 'badly hurt';
  const trip = Journeys.tripOf(tad);
  if (trip?.far > Journeys.FAR) return `on its way · ${Journeys.inTime(trip.left)}`;
  return hasOrders(headOf(unitOf(tad))) || hasOrders(tad) ? 'on its way' : tad.isFarming ? 'farms' : '';
}
function drawCreatureArrows() { // In pixels of the screen, see onGlass()
  const outOfView = (t) => Math.abs(t.x - camera.x) > view.width / 2 + 10 || Math.abs(t.y - camera.y) > view.height / 2 + 10;
  const distance = (t) => Math.hypot(t.x - camera.x, t.y - camera.y), arrows = [];
  const goTo = (list) => () => { moveTarget = attackTarget = null; selectThose(list); updateSelectionCount(); };
  // A whole base is one thing, and so is a joined creature
  const far = new Set(myTadpoles.filter(outOfView)), isIn = new Map(myTadpoles.map(t => [t, t.circle > 0 ? t : Base.coverOf(t, myTadpoles)]));
  for (const pool of Base.poolsOf(myTadpoles)) {
    const homes = pool.filter(t => t.circle > 0), all = pool.filter(t => isIn.get(t));
    if (!homes.length || !all.every(t => far.has(t))) continue;
    const home = homes.reduce((a, b) => (distance(b) < distance(a) ? b : a)), hours = Base.hoursOf(home, myTadpoles, farmsAnHour), isCalling = all.some(Alerts.isCalling);
    all.forEach(t => far.delete(t));
    arrows.push({ x: home.x, y: home.y, tads: all, icon: '⛨', name: 'Base', note: isCalling ? 'under attack' : hours === Infinity ? `${all.length} inside` : `${Safety.inWords(hours)} of ATP`, health: Math.min(...homes.map(t => t.health / maxHealthOf(t))), isOurs: true, isBase: true, isCalling, color: hours < 1 ? '255, 176, 120' : '128, 236, 222', click: goTo([home]) });
  }
  for (const tad of far) {
    if (!far.has(tad) || (tad.body && matesOf(tad)[0] !== tad && far.has(matesOf(tad)[0]))) continue; // Its first cell speaks for a joined one
    const mates = matesOf(tad), isCalling = mates.some(Alerts.isCalling);
    if (Base.isOnDuty(tad) && !isCalling && !selectedTadpoles.has(tad.id)) continue; // They come and go around their base all the time
    arrows.push({
      x: tad.x, y: tad.y, tads: mates, icon: kindOf(tad).icon, name: mates.length > 1 ? `Body of ${mates.length}` : kindOf(tad).name, number: mates.length > 1 ? '' : ` #${myTadpoles.indexOf(tad) + 1}`,
      note: isCalling ? 'under attack' : doingOf(tad), health: mates.reduce((n, t) => n + t.health / maxHealthOf(t), 0) / mates.length, isOurs: true, isCalling, color: '111, 211, 160', click: goTo(mates)
    });
  }
  for (const player of Object.values(players)) {
    // One arrow per player, to the closest of their creatures; none while any is in view
    const theirs = player.creatures?.length ? player.creatures : [player];
    const closest = theirs.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    if (theirs.every(outOfView) && distance(closest) < PLAYER_ARROW_RANGE) {
      arrows.push({ x: closest.x, y: closest.y, icon: '👤', name: player.name || 'Player', note: theirs.length > 1 ? `${theirs.length} creatures` : '', color: '255, 170, 120' });
    }
  }
  const isHardlyInView = ({ x, y, radius }) => Math.abs(x - camera.x) > view.width / 2 + radius * 0.8 || Math.abs(y - camera.y) > view.height / 2 + radius * 0.8;
  for (const npc of Object.values(npcs)) if (npc.variant === 'behemoth' && isHardlyInView(npc) && distance(npc) < PLAYER_ARROW_RANGE) arrows.push({ x: npc.x, y: npc.y, icon: '🏮', name: Behemoth.nameNow(), note: npc.calm ? '' : 'angry', color: npc.calm ? '255, 216, 130' : '255, 120, 100' });
  const sought = SeaMap.soughtNow();
  if (sought && outOfView(sought)) arrows.push({ ...sought, icon: '◎', note: '', color: '236, 230, 255' });
  if (!arrows.length) return;

  const { x: left, y: top, side } = Phone.map, panels = [{ left: 0, top: 0, right: left + side + 10, bottom: top + side + 10 }]; // The minimap
  for (const panel of ARROW_PANELS) {
    const r = document.querySelector(panel)?.getBoundingClientRect();
    if (r?.width) panels.push(r);
  }
  const covered = (x, y) => panels.some(r => x > r.left - 20 && x < r.right + 20 && y > r.top - 16 && y < r.bottom + 16);

  const placed = [];
  for (const a of arrows.sort((a, b) => distance(a) - distance(b))) {
    const dx = a.x - camera.x, dy = a.y - camera.y;
    let scale = Math.min((view.screenWidth / 2 - 26) / Math.abs(dx || 1), (view.screenHeight / 2 - 26) / Math.abs(dy || 1));
    const at = () => [view.screenWidth / 2 + dx * scale, view.screenHeight / 2 + dy * scale];
    for (let i = 0; i < 40 && covered(...at()); i++) scale *= 0.96; // In from behind a panel
    const [x, y] = at();
    // Arrows that would overlap share one label
    const same = placed.find(p => p.isOurs && a.isOurs && !p.isBase && !a.isBase && Math.abs(p.x - x) < 130 && Math.abs(p.y - y) < 34);
    if (same) {
      same.tads.push(...a.tads);
      same.count = (same.count || 1) + 1;
      same.health = Math.min(same.health, a.health);
      if (a.isCalling && !same.isCalling) Object.assign(same, { isCalling: true, note: a.note });
      if (same.name !== a.name) Object.assign(same, { name: 'creatures', icon: '✳' });
      same.click = goTo(same.tads);
    } else placed.push({ ...a, tads: [...(a.tads || [])], x, y, dx, dy, far: distance(a) });
  }
  placed.forEach(drawArrow);
}
// A round badge with what it is, its health around it, and beside it its name, how far it is and what it does
function drawArrow({ x, y, dx, dy, icon, name, number = '', note = '', count = 1, health = null, far, isCalling, isBase, color: usual, click, tads }) {
  const color = isCalling ? '255, 98, 92' : usual, way = Math.atan2(dy, dx), beat = isCalling ? 1.12 + 0.1 * Math.sin(performance.now() / 130) : 1, R = isBase ? 15 : 13, isLeft = dx > 0;
  ctx.save();
  ctx.translate(x - Math.cos(way) * 7, y - Math.sin(way) * 7);
  if (isCalling) drawGlow(0, 0, 40, color, 0.6);
  ctx.save();
  ctx.rotate(way);
  ctx.translate(R + 7, 0);
  ctx.scale(beat, beat);
  ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-3, 6.5); ctx.lineTo(-0.5, 0); ctx.lineTo(-3, -6.5); ctx.closePath();
  ctx.fillStyle = `rgb(${color})`; ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(6, 20, 34, 0.86)'; ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = `rgba(${color}, 0.25)`; ctx.stroke();
  if (health !== null) {
    const share = Math.max(0.02, Math.min(1, health));
    ctx.beginPath(); ctx.arc(0, 0, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * share);
    ctx.strokeStyle = share > 0.6 ? 'rgb(120, 232, 170)' : share > 0.3 ? 'rgb(255, 206, 110)' : 'rgb(255, 110, 96)'; ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = `rgb(${color})`;
  if (icon.startsWith('<')) { ctx.beginPath(); for (let i = 0; i < 8; i++) ctx.lineTo(Math.cos((i + 0.5) / 8 * Math.PI * 2) * 6.2, Math.sin((i + 0.5) / 8 * Math.PI * 2) * 6.2); ctx.closePath(); ctx.strokeStyle = `rgb(${color})`; ctx.lineWidth = 1.7; ctx.stroke(); }
  else { ctx.font = `600 ${isBase ? 16 : 13}px ${LOOK_FONT}`; ctx.fillText(icon, 0, 1); }
  const side = isLeft ? -1 : 1, tx = side * (R + 9), label = count > 1 ? `${tads.length} ${name === 'creatures' ? name : `× ${name}`}` : `${name}${number}`, more = [`${Math.round(far / 10) * 10}`, note].filter(Boolean).join(' · ');
  ctx.textAlign = isLeft ? 'right' : 'left';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(3, 12, 22, 0.6)';
  ctx.lineWidth = 3;
  for (const [text, font, style, ty] of [[label, `700 12px ${LOOK_FONT}`, `rgb(${color})`, -6.5], [more, `500 11px ${LOOK_FONT}`, isCalling ? 'rgb(255, 168, 158)' : 'rgba(214, 230, 242, 0.8)', 7.5]]) {
    ctx.font = font;
    ctx.strokeText(text, tx, ty);
    ctx.fillStyle = style;
    ctx.fillText(text, tx, ty);
  }
  ctx.restore();
  const { x: hx, y: hy } = seaAt({ x: x - Math.cos(way) * 7, y: y - Math.sin(way) * 7 });
  Hover.add(hx, hy, (R + 5) / view.zoom, click ? 'Click to go there' : '', click || null);
}

// ---------- HUD ----------
// News about the world and the colony, as a line in the chat. What is still to be read there isn't
// said a second time below it: it moves down, and tells how often it has happened
function announce(text, kind) {
  const line = document.createElement('div'), before = [...chatDisplay.children].find(l => l.dataset.news === text), times = before ? Number(before.dataset.times) + 1 : 1;
  before?.remove();
  Object.assign(line.dataset, { news: text, times });
  line.className = `chat-message news ${kind}`;
  line.textContent = times > 1 ? `${text} ×${times}` : text;
  showChatLine(line);
  if (!before) Sound.news(kind);
}

function renderColonyHud() {
  // Runs every physics step, so only touch the DOM when something changed
  const now = Date.now();
  const abilities = [];
  const dashers = selectedCreaturesWith(canDash), dodgers = selectedCreaturesWith(t => Wildlife.holdsOf(t) || canDodge(t) && Combat.isFighting(t) && Combat.slipFar(anchorOf(t)) > 0).map(anchorOf);
  const bombers = selectedCreaturesWith(canNova);
  const readiness = (list, field, cooldown) => {
    const wait = Math.max(0, Math.min(...list.map(t => (t[field] || 0) - now)));
    return Math.round(20 * (1 - Math.min(1, wait / cooldown))) * 5;
  };
  if (dashers.length) abilities.push({ id: 'dashAbility', name: 'Dash', ready: readiness(dashers, 'dashReadyAt', DASH_COOLDOWN) });
  else if (dodgers.length) abilities.push({ id: 'dashAbility', name: 'Dodge', ready: readiness(dodgers, 'slipReadyAt', Strikes.SPACE_REST) });
  if (bombers.length) abilities.push({ id: 'novaAbility', ready: readiness(bombers, 'novaReadyAt', NOVA_COOLDOWN) });

  const key = JSON.stringify([colony, myTadpoles.map(t => [t.type, Math.floor(t.food || 0), t.items]), [...selectedTadpoles], abilities, isDead]);
  if (key === lastHudKey) return;
  lastHudKey = key;

  document.getElementById('colonyLevel').textContent = colony.level;
  document.getElementById('colonyXpText').textContent = `${colony.xp} / ${xpNeeded(colony.level)} XP`;
  document.getElementById('colonyXpFill').style.width = `${(colony.xp / xpNeeded(colony.level)) * 100}%`;

  const treeButton = document.getElementById('openTreeBtn');
  treeButton.innerHTML = `<span>Colony tree<span class="key"> (T)</span></span>${colony.picks > 0 ? `<span class="count">${colony.picks} DNA</span>` : ''}`;
  treeButton.classList.toggle('ready', Object.values(COLONY_TREE).some(n => nodeState(n) === 'ready'));
  if (!upgradeMenu.classList.contains('hidden')) updateUpgradeMenu();
  else { // Their buttons light up when there is something to do
    updateUpgrades();
    updateEvolution();
  }

  for (const id of ['dashAbility', 'novaAbility']) {
    const el = document.getElementById(id);
    const ability = abilities.find(a => a.id === id);
    el.classList.toggle('hidden', !ability || isDead);
    if (!ability) continue;
    if (ability.name) el.lastChild.textContent = ` ${ability.name}`;
    el.style.setProperty('--ready', `${ability.ready}%`);
    el.classList.toggle('ready', ability.ready === 100);
  }
}

// Everything has a fixed place in the tree. Shown is what you have researched and
// what you can research next. The step after that is a small token: hovering
// shows its card, a click keeps it open and brings up what follows.
const lookedAt = new Set(); // Tokens that were opened, until the tree is closed
const isOpenTech = (node) => lookedAt.has(node.id) || isResearched(node) || needsOf(node).every(id => isResearched(COLONY_TREE[id]));

function buildColonyTree() {
  const tree = document.getElementById('colonyTree'), svgNS = 'http://www.w3.org/2000/svg';
  tree.append(Object.assign(document.createElementNS(svgNS, 'svg'), { id: 'treeLines' }));
  const rows = TREE_ERAS.map((name, era) => {
    const band = Object.assign(document.createElement('section'), { id: `era-${era}`, innerHTML: `<h3>${name}${era < 4 ? `<small>Tadpoles: level ${['II', 'III', 'IV', 'V'][era]}</small>` : ''}</h3><div class="tree-rows"></div>` }); // See levelsOpen()
    tree.append(band);
    return band.lastElementChild;
  });
  const order = ({ at: [column, era, row = 0] }) => era * 100 + row * 10 + column;
  for (const node of Object.values(COLONY_TREE).sort((a, b) => order(a) - order(b))) {
    const [column, era, row = 0] = node.at, button = document.createElement('button');
    button.id = `node-${node.id}`;
    button.style.gridArea = `${row + 1} / ${column + 1}`;
    button.innerHTML = '<span class="node-icon"></span><span class="node-name"></span><span class="node-effect"></span><span class="node-cost"></span>';
    button.children[0].textContent = node.icon;
    button.children[1].textContent = node.name;
    button.addEventListener('click', () => {
      if (isOpenTech(node)) return research(node.id);
      lookedAt.add(node.id);
      renderColonyTree();
    });
    rows[era].append(button);
  }
  new ResizeObserver(drawTreeLines).observe(tree); // Also when the page opens
}

function renderColonyTree() {
  document.getElementById('walletDna').textContent = colony.picks;
  document.getElementById('walletXp').textContent = `${colony.xp}/${xpNeeded(colony.level)} XP`;
  document.getElementById('walletFill').style.width = `${(colony.xp / xpNeeded(colony.level)) * 100}%`;
  const nodes = Object.values(COLONY_TREE);
  document.getElementById('walletNote').classList.toggle('hidden', nodes.some(isResearched));

  const eras = TREE_ERAS.map((_, era) => (era ? 'tree-era' : 'tree-era reached'));
  let seen = 1; // Eras with something to see, always the first ones
  for (const node of nodes) {
    const state = nodeState(node), owned = isResearched(node), open = isOpenTech(node), token = !open && needsOf(node).some(id => isOpenTech(COLONY_TREE[id])), button = document.getElementById(`node-${node.id}`);
    if (open || token) seen = Math.max(seen, node.at[1] + 1);
    button.className = ['colony-node', state, owned && 'owned', open ? 'card' : token ? 'token' : 'hidden'].filter(Boolean).join(' ');
    // What a tech does stays a riddle until you have it. But not what it needs
    const lacks = owned ? [] : needsOf(node).filter(id => !isResearched(COLONY_TREE[id])).map(id => COLONY_TREE[id].name);
    button.querySelector('.node-effect').textContent = owned ? node.effect : lacks.length ? `Needs ${lacks.join(' and ')}` : node.hint;
    const rank = mutationCount(node.gene), pips = node.ranks > 1 ? `${rank}/${node.ranks} · ` : '';
    const cost = button.querySelector('.node-cost'), price = pips + (state === 'full' ? '✓' : `${dnaCost(node)} 🧬`), goods = state === 'full' ? [] : goodsOf(node);
    cost.innerHTML = [price, ...goods.map(([kind, n]) => `<span${Factory.stock(kind) < n ? ' class="lack"' : ''}>${Math.min(n, Factory.stock(kind))}/${n} <img class="cost-icon" src="${itemIcon(kind)}" alt="${Landmarks.ITEMS[kind].name}"></span>`)].join(' · ');
    if (owned) eras[node.at[1]] = 'tree-era reached';
  }
  eras.forEach((name, era) => { document.getElementById(`era-${era}`).className = name + (era < seen ? '' : ' far'); });
  drawTreeLines();
}

// From the lower edge of what something needs down to it, wherever they stand. The brightest go on top
function drawTreeLines() {
  const tree = document.getElementById('colonyTree'), lines = document.getElementById('treeLines');
  if (!tree.clientWidth) return;
  const from = tree.getBoundingClientRect(), spot = (id) => { const r = document.getElementById(`node-${id}`).getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2 - from.left + tree.scrollLeft, top: r.top - from.top + tree.scrollTop, low: r.bottom - from.top + tree.scrollTop } : null; };
  const all = Object.values(COLONY_TREE).flatMap(node => needsOf(node).map(id => {
    const a = spot(id), b = spot(node.id), isOwned = isResearched(node), isMet = isResearched(COLONY_TREE[id]);
    if (!a || !b) return null;
    const half = Math.max(12, (b.top - a.low) / 2), kind = isOwned && isMet ? 'lit' : isMet && isOpenTech(node) ? 'next' : isOpenTech(node) ? 'ahead' : '';
    return { kind, d: `M${a.x},${a.low - 2} C${a.x},${a.low + half} ${b.x},${b.top - half} ${b.x},${b.top + 2}` };
  })).filter(Boolean).sort((a, b) => ['', 'ahead', 'next', 'lit'].indexOf(a.kind) - ['', 'ahead', 'next', 'lit'].indexOf(b.kind));
  lines.style.height = `${tree.scrollHeight}px`;
  lines.innerHTML = all.map(({ kind, d }) => `<path class="${kind}" d="${d}"/>`).join('');
}

// Evolution checklist: what an option needs and whether you have it
// hint: a word or two behind it. about: more, for whoever points at it
const techNeed = (id) => ({ text: COLONY_TREE[id].name, met: hasTech(id), tech: id, about: 'Research it in the colony tree' });
const planktonNeed = (tad, n) => ({
  text: `Plankton ${Math.min(heldOf(tad, 'plankton'), n)}/${n}`, met: hasItems(tad, { plankton: n }),
  ...(storageOf(tad) < n ? { hint: `holds ${storageOf(tad)}`, about: 'Upgrade its Storage first', page: 'upgrades' } : getFoodCapacity(tad) < n && { hint: `room for ${getFoodCapacity(tad)}`, about: 'Its items take up the room: drop some, or upgrade its Storage' })
});
const itemNeed = (tad, kind, n) => ({ text: `${Landmarks.ITEMS[kind].name} ${Math.min(heldOf(tad, kind), n)}/${n}`, met: hasItems(tad, { [kind]: n }), about: `From ${Landmarks.ITEMS[kind].from}` });
const nucleotideNeed = (count) => ({ text: `Nucleotide ${Math.min(count, 1)}/1`, met: count >= 1 || freeItems, hint: 'from cells', about: 'Cells drop it when you kill them' });

function showEvolutionNeeds(option, needs) {
  const ready = needs.every(n => n.met);
  option.classList.toggle('unaffordable', !ready);
  option.classList.toggle('ready', ready);
  option.classList.remove('locked');
  const list = option.querySelector('.evolution-needs');
  const key = JSON.stringify(needs);
  if (list.dataset.key === key) return; // Rebuilding would swallow a click in progress
  list.dataset.key = key;
  list.replaceChildren(...needs.map(need => {
    const leadsOn = need.tech ? () => showTreeNode(need.tech) : need.page && (() => showMenuPage(need.page)); // To where one gets it
    const row = document.createElement(leadsOn && !need.met ? 'button' : 'div');
    row.className = need.met ? 'need met' : 'need';
    row.textContent = `${need.met ? '✓' : '✗'} ${need.text}`;
    if (need.met) return row;
    if (need.hint) row.textContent += ` (${need.hint})`;
    if (need.about) row.title = need.about;
    if (leadsOn) {
      row.classList.add('need-link');
      row.textContent += ' →';
      row.addEventListener('click', leadsOn);
    }
    return row;
  }), ...(needs.length && ready ? [Object.assign(document.createElement('div'), { className: 'need go', textContent: 'Click to start' })] : []));
}

// Makes a button lead to a research that is still missing
function linkToResearch(button, id) {
  button.textContent = `Research ${COLONY_TREE[id].name}`;
  button.classList.add('need-link');
  button.addEventListener('click', () => showTreeNode(id));
  return button;
}

function showTreeNode(id) {
  openColonyTree();
  // Show the whole way there, even where it isn't in reach yet
  const way = new Set([id]);
  for (const step of way) needsOf(COLONY_TREE[step]).forEach(need => way.add(need));
  way.forEach(step => lookedAt.add(step));
  renderColonyTree();
  const button = document.getElementById(`node-${id}`);
  button.scrollIntoView({ block: 'center', inline: 'center' });
  button.animate([{ boxShadow: '0 0 0 4px #ffd54a' }, { boxShadow: '0 0 0 4px transparent' }], { duration: 700, iterations: 3 });
}

const MENU_PAGES = {
  colony: { page: () => pageTechnology, title: 'Colony tree', key: 't' },
  upgrades: { page: () => pageUpgrades, title: 'Upgrades', key: 'u' },
  evolution: { page: () => pageEvolution, title: 'Evolution', key: 'v' },
  badges: { page: () => document.getElementById('pageBadges'), title: 'Badges', key: 'b' }
};
const openMenuPage = () => (upgradeMenu.classList.contains('hidden') ? null : upgradeMenu.dataset.page);

function showMenuPage(name) {
  for (const [other, info] of Object.entries(MENU_PAGES)) info.page().classList.toggle('hidden', other !== name);
  document.getElementById('menuTitle').textContent = MENU_PAGES[name].title;
  upgradeMenu.dataset.page = name;
  upgradeMenu.classList.remove('hidden');
  lookedAt.clear();
  updateUpgradeMenu();
  Badges.renderPage();
  // Where the tree is taller than the window, start at the first era with something left to research
  const next = Object.values(COLONY_TREE).filter(n => ['ready', 'poor'].includes(nodeState(n))).map(n => n.at[1]);
  const first = next.length ? Math.min(...next) : 0;
  if (name === 'colony') document.querySelector('.upgrade-container').scrollTop = first ? document.getElementById(`era-${first}`).offsetTop : 0;
}
const openUpgradeMenu = () => showMenuPage('upgrades');
const openColonyTree = () => showMenuPage('colony');

function initExpansion() {
  initLandmarks();
  initItems();
  initJobs();
  initBodies();
  for (const [id, node] of Object.entries(COLONY_TREE)) node.id = id;
  buildColonyTree();

  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, textarea') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const menuOpen = !upgradeMenu.classList.contains('hidden');
    const key = e.key.toLowerCase();
    const page = Object.keys(MENU_PAGES).find(name => MENU_PAGES[name].key === key);
    // T opens the colony tree, U and V the selected creature's upgrades and evolution, B the badges; the same key or Escape closes
    if (page || (menuOpen && key === 'escape')) {
      if (!page || openMenuPage() === page) upgradeMenu.classList.add('hidden');
      else showMenuPage(page);
      return;
    }
    if (menuOpen) return;
    if (e.code === 'Space') {
      e.preventDefault(); // Also stops Space from pressing a focused button
      useDash();
    } else if (e.key.toLowerCase() === 'e') {
      useNova();
    }
  });
  document.getElementById('openTreeBtn').addEventListener('click', openColonyTree);
  document.getElementById('dashAbility').addEventListener('click', useDash);
  document.getElementById('novaAbility').addEventListener('click', useNova);

  socket.on('connect', () => { colonyDirty = true; });
  // The game loop stops in a hidden tab, so send unsaved progress right away
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !colonyDirty || isSecondaryWindow) return;
    if (colonyLoadedFor !== me.name || !isOnline) return;
    socket.emit('colonySync', colony);
    colonyDirty = false;
  });

  socket.on('worldEvent', (event) => {
    if (event.text) announce(event.kind === 'behemoth' ? `${Behemoth.nameNow('A ')} is passing by` : event.text, event.kind);
  });

  socket.on('killReward', (reward) => {
    if (isDead || isSecondaryWindow) return;
    const now = Date.now();
    killStreak.count = now - killStreak.at < 8000 ? killStreak.count + 1 : 1;
    killStreak.at = now;
    const multiplier = Math.min(3, 1 + 0.25 * (killStreak.count - 1));
    const xp = Math.round(reward.xp * multiplier);
    if (xp > 0) {
      gainXp(xp);
      const streak = killStreak.count > 1 ? `  ×${killStreak.count} streak` : '';
      spawnDamageText(reward.x, reward.y - 20, 0, `+${xp} XP${streak}`);
    }
    Sound.play('kill');
    if (reward.variant === 'boss' || reward.variant === 'behemoth') {
      colony.picks += reward.variant === 'boss' ? 1 : 2;
      colonyDirty = true;
    }
    const killer = myTadpoles.find(t => t.id === reward.attackerId);
    if (!killer) return;
    if (killer.type === 'cell' && hasPerk(killer, 'phago')) {
      heal(killer, 40);
      changeItem(killer, 'plankton', 3);
    }
  });

  socket.on('areaEffect', (effect) => areaEffects.push({ ...effect, at: Date.now() }));
  socket.on('telegraph', (t) => telegraphs.push({ ...t, at: Date.now() }));
  socket.on('slam', (slam) => {
    areaEffects.push({ x: slam.x, y: slam.y, radius: slam.radius, kind: 'slam', at: Date.now() });
    if (isSecondaryWindow || testMode) return;
    for (const tad of myTadpoles) {
      if (distanceBetween(tad, slam) > slam.radius + tad.radius) continue;
      takeHit(tad, slam, slam.damage);
    }
  });

  socket.on('leaderboard', (board) => {
    document.getElementById('leaderboard').classList.remove('hidden');
    const rowOf = ({ name, level, isAsleep }) => {
      const make = (tag, textContent) => Object.assign(document.createElement(tag), { textContent }), row = make('li', '');
      row.classList.toggle('me', name === me.name);
      row.append(make('span', name), ...(isAsleep ? [Object.assign(make('i', ''), { title: 'Asleep: its player is away' })] : []), ...(Vents.isKeeper(name) ? [Object.assign(make('em', '♛'), { title: 'Holds a great vent' })] : []), make('span', level));
      return row;
    };
    const rows = board.map(rowOf);
    if (!isDead && !board.some(entry => entry.name === me.name)) { // Further down, but one always finds oneself
      rows.push(rowOf({ name: me.name, level: colony.level }));
      rows.at(-1).classList.add('below');
    }
    document.getElementById('leaderboardList').replaceChildren(...rows);
  });

  renderColonyHud();
}

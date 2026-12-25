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
//   at    - [lane, era]: the tree grows from left to right, one column per era
const COLONY_TREE = {
  // Birth and family
  nucleus: { at: [1, 0], icon: '🔵', name: 'Nucleus', hint: 'Guard the blueprint, outgrow the tail', effect: 'Unlocks Mitosis: tadpoles become cells', dna: 1 },
  hibernate: { at: [0, 1], needs: 'nucleus', icon: '💤', name: 'Hibernate', hint: 'Sleep deeply, and you won\'t wake alone', effect: 'Cells can hibernate to give birth', dna: 2 },
  twins: { at: [0, 2], needs: 'hibernate', icon: '👯', name: 'Twins', hint: 'Life likes to say things twice', effect: 'Births come in pairs', dna: 3 },
  broodCare: { at: [0, 3], needs: 'twins', icon: '🍼', name: 'Brood Care', hint: 'No child is born hungry', effect: 'Newborns start with +5 plankton', ranks: 3, gene: 'brood' },
  spores: { at: [0, 4], needs: 'broodCare', icon: '🌱', name: 'Spores', hint: 'Even the end carries a seed', effect: 'Your last creature survives a fatal blow, every 3 min', ranks: 1, gene: 'spores' },
  gestation: { at: [1, 4], needs: 'broodCare', icon: '⏳', name: 'Fast Gestation', hint: 'The dream grows shorter', effect: 'Hibernate in half the time', dna: 4 },
  // Joining and sharing
  adhesion: { at: [1, 1], needs: 'nucleus', icon: '🧲', name: 'Cell Adhesion', hint: 'Some touches never let go', effect: 'Cells can join edge to edge into one body', dna: 1 },
  endosymbiosis: { at: [1, 2], needs: 'adhesion', icon: '🦠', name: 'Endosymbiosis', hint: 'Strangers move in and become family', effect: 'Tadpoles and bacteria can join bodies too', dna: 2 },
  nanotubes: { at: [1, 3], needs: 'endosymbiosis', icon: '🪢', name: 'Nanotubes', hint: 'Give without letting go', effect: 'Lines carry items straight between creatures far apart', dna: 4 },
  sharedStores: { at: [2, 3], needs: 'endosymbiosis', icon: '🤲', name: 'Shared Stores', hint: 'One mouth, many bellies', effect: 'Plankton you can\'t hold goes to your hungriest creature', dna: 2 },
  schooling: { at: [2, 4], needs: 'sharedStores', icon: '🐟', name: 'Schooling', hint: 'Wounds close faster in good company', effect: '+50% healing near another of yours', ranks: 3, gene: 'school' },
  // Jobs for cells
  differentiation: { at: [3, 1], needs: 'nucleus', icon: '🎭', name: 'Differentiation', hint: 'Be one thing, and be it forever', effect: 'Cells can take on a job: fighter, wall or storage', dna: 1 },
  spines: { at: [2, 2], needs: 'differentiation', icon: '🌵', name: 'Spines', hint: 'Even stillness has teeth', effect: 'Job: wall that hurts', dna: 2 },
  powerhouse: { at: [3, 2], needs: 'differentiation', icon: '⚡', name: 'Powerhouse', hint: 'A fire that burns underwater', effect: 'Job: burns plankton into ATP', dna: 2 },
  toxinGland: { at: [3, 3], needs: 'powerhouse', icon: '🧪', name: 'Toxin Gland', hint: 'A whisper that kills from afar', effect: 'Job: shoots enemies with ATP', dna: 3 },
  ribosome: { at: [4, 3], needs: 'powerhouse', icon: '🧶', name: 'Ribosome', hint: 'Read the thread, weave the world', effect: 'Job: makes enzymes', dna: 3 },
  packHunting: { at: [3, 4], needs: 'toxinGland', icon: '🐺', name: 'Pack Hunting', hint: 'The second bite goes deeper', effect: '+25% damage on an enemy another of yours just hit', dna: 3 },
  // Living off the ocean
  endocytosis: { at: [5, 0], icon: '🫧', name: 'Endocytosis', hint: 'What you embrace becomes yours', effect: 'Pick up items, not just plankton', dna: 1 },
  adaptation: { at: [5, 1], needs: 'endocytosis', icon: '✨', name: 'Adaptation', hint: 'Change, before the sea changes you', effect: 'Unlocks abilities: a dash, poison and more', dna: 1 },
  startle: { at: [4, 2], needs: 'adaptation', icon: '👁️', name: 'Startle Reflex', hint: 'Be gone before the bite arrives', effect: 'SPACE to dodge a strike', dna: 2 },
  chemotaxis: { at: [5, 2], needs: 'adaptation', icon: '👃', name: 'Chemotaxis', hint: 'Distant places have a taste', effect: 'Sense landmarks on the minimap before you explore', dna: 2 },
  reefBuilders: { at: [5, 3], needs: 'chemotaxis', icon: '🪸', name: 'Reef Dwellers', hint: 'The coral mends what the sea breaks', effect: 'Reefs heal 2× more', ranks: 2, gene: 'reef' },
  currentRiders: { at: [4, 4], needs: 'reefBuilders', icon: '🌊', name: 'Current Riders', hint: 'Stop swimming. Start arriving.', effect: 'Currents carry you 35% faster', ranks: 2, gene: 'rider' },
  thermophily: { at: [5, 4], needs: 'reefBuilders', icon: '🌋', name: 'Thermophily', hint: 'What burns others keeps you warm', effect: 'Vent plumes don\'t burn your colony', dna: 3 }
};

const TREE_ERAS = ['Hadean', 'Archean', 'Proterozoic', 'Ediacaran', 'Cambrian'];
const TREE_LANES = 6;

// ---------- Creature abilities ----------
// Bought by one creature with its own items, and kept for life (a tadpole keeps
// its abilities when it becomes a cell).
//   perk - ability checked with hasPerk(), flag - boolean creature field
const CREATURE_ABILITIES = {
  tadpole: [
    { id: 'jet', perk: 'jet', icon: '💨', name: 'Jet Burst', effect: 'SPACE to dash', cost: { plankton: 5 } },
    { id: 'ram', perk: 'ram', needs: 'jet', icon: '💥', name: 'Ramming Head', effect: 'Dashing deals damage', cost: { plankton: 10, lime: 1 } },
    { id: 'venom', perk: 'venom', icon: '💉', name: 'Nematocyst', effect: 'Hits poison for 4s', cost: { plankton: 10, sulfur: 1 } },
    { id: 'grip', perk: 'grip', icon: '🐙', name: 'Grabbing Arms', effect: 'Your strikes hold an enemy fast for a moment', cost: { plankton: 10, tendril: 1 } },
    { id: 'magnet', perk: 'magnet', icon: '🧲', name: 'Receptors', effect: 'Pulls in nearby plankton', cost: { plankton: 8, pyrite: 1 } }
  ],
  cell: [
    { id: 'mito', perk: 'mito', icon: '🔆', name: 'Mitochondria', effect: 'Heal 2.5× faster', cost: { plankton: 14, enzyme: 1 } },
    // One of three callings: the first step down any closes the others
    { id: 'motorTail', track: 'Swimmer', flag: 'hasCellTail', icon: '🚤', name: 'Motor Tail', effect: 'A tail, and a 3rd speed level', cost: { plankton: 15, enzyme: 1 } },
    { id: 'twin', track: 'Swimmer', perk: 'twin', needs: 'motorTail', icon: '🌀', name: 'Twin Flagella', effect: '+15% speed, drives a joined body harder', cost: { plankton: 30, enzyme: 1, flavin: 1 } },
    { id: 'sword', track: 'Stinger', flag: 'hasSword', icon: '⚔️', name: 'Stinger', effect: '+37 damage, 2× head-on', cost: { plankton: 25, silica: 1, pyrite: 2 } },
    { id: 'phago', track: 'Stinger', perk: 'phago', needs: 'sword', icon: '👄', name: 'Phagocytosis', effect: 'Kills: +40 health, +3 plankton', cost: { plankton: 30, enzyme: 1, flavin: 1 } },
    { id: 'nova', track: 'Stinger', perk: 'nova', needs: 'phago', icon: '☣️', name: 'Toxin Nova', effect: 'E to blast all around', cost: { plankton: 40, sulfur: 3, ribozyme: 1 } },
    { id: 'protector', track: 'Protector', flag: 'hasProtector', icon: '⛨', name: 'Armour', effect: '-70% damage taken, stops hits on whoever is behind it, and shields the whole colony while you are away', cost: { plankton: 20, lipid: 2 } },
    { id: 'spicules', track: 'Protector', perk: 'spicules', needs: 'protector', icon: '🌵', name: 'Spicules', effect: 'Reflect 60% of bites', cost: { plankton: 30, silica: 2 } },
    { id: 'sanctuary', track: 'Protector', perk: 'sanctuary', needs: 'spicules', icon: '🏥', name: 'Sanctuary', effect: 'Heals all who touch it 4× faster', cost: { plankton: 40, lipid: 2, ribozyme: 1 } },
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
const techFor = (ability) => (isJob(ability) ? 'differentiation' : 'adaptation');
// Plankton goes in by itself, other items take a tech
const canPickUp = (kind) => kind === 'plankton' || hasTech('endocytosis');
// A colony from before these were needed knows them if one of its creatures shows it: by an
// ability, a job, or an item (which every cell has taken to become one)
function rememberTechs() {
  const learn = (id, shown) => {
    if (hasTech(id) || !shown()) return;
    colony.tech.push(id);
    colonyDirty = true;
  };
  const learned = (test) => myTadpoles.some(t => allAbilities().some(a => test(a) && ownsAbility(t, a.id)));
  learn('adaptation', () => learned(a => !isJob(a)));
  // Vacuole and Cell Wall used to be techs of their own
  learn('differentiation', () => hasTech('vacuole') || hasTech('cellWall') || myTadpoles.some(Structures.jobOf) || learned(isJob));
  learn('endocytosis', () => myTadpoles.some(t => t.type !== 'tadpole' || itemCount(t) > 0));
}

// The calling a cell has taken up instead, when that rules an ability out
function closedBy(tad, ability) {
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

function buyAbility(tad, ability) {
  if (isDead || isSecondaryWindow || ownsAbility(tad, ability.id) || !hasItems(tad, ability.cost)) return;
  if (missingStep(tad, ability) || closedBy(tad, ability)) return;
  const healthBefore = maxHealthOf(tad);
  spendItems(tad, ability.cost);
  if (ability.perk) tad.perks = [...(tad.perks || []), ability.perk];
  else tad[ability.flag] = true;
  applyColonyTech(tad);
  heal(tad, maxHealthOf(tad) - healthBefore);
  syncCreaturesToServer();
  updateSelectionCount();
  updateUpgradeMenu();
}

// ---------- Creature levels ----------
// Each creature levels up its own body, paying with its own items. Bonuses come
// from game.js's tables, so these are looked up when needed.
//   costs        - what each level costs
//   needsAbility - this creature's ability required before the last level
function creatureTracks(tad) {
  if (tad.type === 'tadpole') return [
    { field: 'healthLevel', icon: '❤️', name: 'Health', max: HEALTH_BONUSES.length, costs: [{ plankton: 4 }, { plankton: 6 }, { plankton: 9, lime: 1 }, { plankton: 13, lime: 1 }, { plankton: 18, lime: 2 }] },
    { field: 'strengthLevel', icon: '⚡', name: 'Damage', max: STRENGTH_BONUSES.length, costs: [{ plankton: 4 }, { plankton: 6 }, { plankton: 9, pyrite: 1 }, { plankton: 13, pyrite: 1 }, { plankton: 18, pyrite: 2 }] },
    { field: 'capacityLevel', icon: '🥚', name: 'Storage', max: CAPACITY_BONUSES.length, costs: [{ plankton: 3 }, { plankton: 5 }, { plankton: 8 }] }
  ];
  if (tad.type === 'cell') return [
    { field: 'cellHealthLevel', icon: '❤️', name: 'Health', max: CELL_HEALTH_BONUSES.length, costs: [{ plankton: 8 }, { plankton: 12, lipid: 1 }, { plankton: 18, lipid: 2, flavin: 1 }] },
    { field: 'cellStrengthLevel', icon: '⚡', name: 'Damage', max: CELL_STRENGTH_BONUSES.length, costs: [{ plankton: 8 }, { plankton: 12 }, { plankton: 18, silica: 1 }, { plankton: 25, silica: 2, ribozyme: 1 }] },
    { field: 'cellCapacityLevel', icon: '💧', name: 'Storage', max: CELL_CAPACITY_BONUSES.length, costs: [{ plankton: 6 }, { plankton: 10 }, { plankton: 15 }] },
    { field: 'cellSpeedLevel', icon: '🌊', name: 'Speed', max: CELL_SPEED_BONUSES.length, costs: [{ plankton: 8 }, { plankton: 12 }, { plankton: 18, flavin: 1 }], needsAbility: 'motorTail' }
  ];
  return [];
}

// What one more level of a track gives, measured with the real formulas
function trackGain(tad, track) {
  const measure = {
    Health: () => maxHealthOf(tad),
    Damage: () => attackDamageOf(tad),
    Storage: () => storageOf(tad),
    Speed: () => (tad.cellSpeedLevel ? CELL_SPEED_BONUSES[tad.cellSpeedLevel - 1] : 0) * 100
  }[track.name];
  const before = measure();
  tad[track.field] = (tad[track.field] || 0) + 1;
  const after = measure();
  tad[track.field] -= 1;
  const unit = { Health: 'health', Damage: 'damage', Storage: 'storage', Speed: '% speed' }[track.name];
  return `+${Math.round(after - before)}${unit.startsWith('%') ? '' : ' '}${unit}`;
}

function buyCreatureLevel(tad, track) {
  const level = tad[track.field] || 0;
  const cost = track.costs[level];
  if (isDead || isSecondaryWindow || level >= track.max || !hasItems(tad, cost)) return;
  if (track.needsAbility && level === track.max - 1 && !ownsAbility(tad, track.needsAbility)) return;
  const healthBefore = maxHealthOf(tad);
  spendItems(tad, cost);
  tad[track.field] = level + 1;
  heal(tad, maxHealthOf(tad) - healthBefore);
  applyColonyTech(tad);
  syncCreaturesToServer();
  updateSelectionCount();
  updateUpgradeMenu();
}

// The upgrades page. On the left the creature's levels, on the right its abilities:
// gold for what it has, green for what it can get next. The rest shows up in its turn.
function renderCreatureUpgrades(tad) {
  const box = document.getElementById('creatureUpgrades');
  const tracks = tad ? creatureTracks(tad) : [];
  const abilities = tad ? CREATURE_ABILITIES[tad.type] || [] : [];
  const key = JSON.stringify([tad?.id, tad && titleOf(tad), tad?.items, Math.floor(tad?.food || 0), tracks.map(t => tad[t.field] || 0), abilities.map(a => ownsAbility(tad, a.id)), tad?.job, colony.tech, colony.mutations]);
  if (box.dataset.key === key) return; // Rebuilding would swallow a click in progress
  box.dataset.key = key;
  box.replaceChildren();
  if (!tad) return;

  const add = (parent, className, html = '') => parent.appendChild(Object.assign(document.createElement('div'), { className, innerHTML: html }));
  const job = Structures.jobOf(tad)?.name || fighterTrack(tad);
  add(box, 'creature-head', `<strong>${titleOf(tad)}</strong><span class="purse">${Object.entries(carriedBy(tad)).filter(([kind, n]) => n > 0 || kind === 'plankton')
    .map(([kind, n]) => `<span data-item="${kind}"><img class="cost-icon" src="${itemIcon(kind)}" alt="${Landmarks.ITEMS[kind].name}">${n}</span>`).join('')}<small>${storedIn(tad)}/${storageOf(tad)}</small></span>`);

  const levels = add(box, 'creature-levels');
  for (const track of tracks) if (track.name !== 'Storage' || tad.job !== 'storage') levels.append(levelRow(tad, track)); // A vacuole holds as much as it can
  const mito = abilities.find(a => a.id === 'mito'); // For every cell, whatever its job
  if (mito && (ownsAbility(tad, mito.id) || !missingStep(tad, mito))) levels.append(abilityRow(tad, mito));

  // A cell has one job for good: one of the three fighters, or work for the colony
  const jobless = tad.type === 'cell' && !job;
  const cards = [];
  for (const ability of abilities) {
    const owned = ownsAbility(tad, ability.id);
    if (ability === mito || (!owned && (closedBy(tad, ability) || missingStep(tad, ability)))) continue;
    const card = abilityCard(tad, jobless ? { ...ability, name: ability.track } : ability, owned, () => buyAbility(tad, ability));
    if (jobless) card.title = abilities.filter(a => a.track === ability.track && a !== ability).map(a => `Leads to ${a.name}: ${a.effect}`).join('\n');
    cards.push(card);
  }
  for (const id of jobless ? Structures.JOB_ORDER.filter(id => hasTech(Structures.JOBS[id].tech)) : tad.job ? [tad.job] : []) {
    cards.push(abilityCard(tad, Structures.JOBS[id], !jobless, () => takeJob(tad, id)));
  }
  // What the colony tree still has for it: jobs, or the way on for a fighter
  const more = jobless ? Structures.JOB_ORDER.some(id => !hasTech(Structures.JOBS[id].tech)) && 'Jobs'
    : fighterTrack(tad) && !hasTech('adaptation') && 'Abilities';
  box.classList.toggle('single', !tracks.length || !(cards.length || more));
  if (!cards.length && !more) {
    // A bacterium has no levels, so its page would be empty
    if (!tracks.length) box.append(linkToResearch(Object.assign(document.createElement('button'), { className: 'need' }), 'adaptation'));
    return;
  }
  const side = add(box, 'creature-side');
  add(side, 'creature-subhead', jobless ? 'Give it a job <small>one per cell, for good</small>' : 'Abilities');
  const grid = add(side, 'ability-grid');
  grid.style.setProperty('--columns', cards.length === 4 ? 2 : Math.min(3, cards.length));
  grid.append(...cards);
  if (!more) return;
  const link = Object.assign(document.createElement('button'), { className: 'need need-link', textContent: `${cards.length ? `More ${more.toLowerCase()}` : more} are researched in the colony tree →` });
  link.addEventListener('click', openColonyTree);
  side.append(link);
}

// One level row: what it is, how far it has come, and a button for the next step
function trackRow({ icon, name }, level, max) {
  const row = Object.assign(document.createElement('div'), { className: 'creature-track' });
  const pips = Array.from({ length: max }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('');
  row.innerHTML = `<span class="track-icon">${icon}</span><span class="track-name">${name}</span><span class="track-pips">${pips}</span>`;
  const button = Object.assign(document.createElement('button'), { className: 'track-buy', textContent: 'Max', disabled: level >= max });
  row.append(button);
  return { row, button };
}

function levelRow(tad, track) {
  const level = tad[track.field] || 0;
  const { row, button } = trackRow(track, level, track.max);
  if (level >= track.max) return row;
  if (track.needsAbility && level === track.max - 1 && !ownsAbility(tad, track.needsAbility)) {
    button.textContent = `${allAbilities().find(a => a.id === track.needsAbility).track}s only`;
    button.disabled = true;
    button.classList.add('gated');
    return row;
  }
  offer(tad, button, trackGain(tad, track), track.costs[level], () => buyCreatureLevel(tad, track));
  return row;
}

// An ability that every creature of its kind can have, shown like a level
function abilityRow(tad, ability) {
  const owned = ownsAbility(tad, ability.id);
  const { row, button } = trackRow(ability, owned ? 1 : 0, 1);
  if (!owned) offer(tad, button, ability.effect, ability.cost, () => buyAbility(tad, ability));
  return row;
}

function offer(tad, button, gain, cost, buy) {
  button.innerHTML = `${gain}<small>${costHtml(tad, cost)}</small>`;
  button.classList.add(hasItems(tad, cost) ? 'ready' : 'poor');
  button.addEventListener('click', buy);
}

// Something the creature has, or can get next
function abilityCard(tad, { icon, name, effect, cost }, owned, buy) {
  const card = document.createElement('button');
  card.className = `ability ${owned ? 'owned' : hasItems(tad, cost) ? 'ready' : 'poor'}`;
  card.innerHTML = `<span class="ability-icon">${icon}</span><span class="ability-name">${name}</span>
    <span class="ability-effect">${effect}</span>
    <span class="ability-cost">${owned ? '✓' : costHtml(tad, cost)}</span>`;
  if (!owned) card.addEventListener('click', buy);
  return card;
}

// ---------- Jobs ----------
// A cell can work for the colony instead of fighting: for good, and not alongside a track
const fighterTrack = (tad) => (tad.type === 'cell' && CREATURE_ABILITIES.cell.find(a => a.track && ownsAbility(tad, a.id))?.track) || '';

// What it is to the player: its job, its way of fighting, or plainly its kind
function kindOf(tad) {
  const job = Structures.jobOf(tad), track = fighterTrack(tad);
  if (job) return job;
  if (track) return { icon: CREATURE_ABILITIES.cell.find(a => a.track === track).icon, name: track };
  return { tadpole: { icon: '○', name: 'Tadpole' }, cell: { icon: '⬡', name: 'Cell' }, bacteria: { icon: '◎', name: 'Bacteria' } }[tad.type];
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
  heal(tad, maxHealthOf(tad) - healthBefore);
  if (selectedTadpoles.has(tad.id)) { tad.moveTarget = tad.attackTarget = null; }
  syncCreaturesToServer();
  updateSelectionCount();
  updateUpgradeMenu();
}


const newColony = () => ({ level: 1, xp: 0, picks: 0, mutations: {}, tech: [], found: [] });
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
const DASH_COOLDOWN = 3000;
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
    return Math.round((CELL_MAX_HEALTH + (level > 0 ? CELL_HEALTH_BONUSES[level - 1] : 0) + extra) * Structures.healthTimes(tad));
  }
  if (tad.type === 'bacteria') return BACTERIA_MAX_HEALTH + (hasPerk(tad, 'capsule') ? 60 : 0) + extra;
  const level = tad.healthLevel || 0;
  return MAX_HEALTH + (level > 0 ? HEALTH_BONUSES[level - 1] : 0) + extra;
}

function attackDamageOf(tad) {
  const level = tad.strengthLevel || 0;
  let damage = playerStrength + (level > 0 ? STRENGTH_BONUSES[level - 1] : 0);
  if (tad.type === 'cell') {
    const cellLevel = tad.cellStrengthLevel || 0;
    damage += (cellLevel > 0 ? CELL_STRENGTH_BONUSES[cellLevel - 1] : 0) + (tad.hasSword ? 25 : 0);
    damage *= 1.5;
  }
  return damage;
}

function regenFactor(tad) {
  let factor = reefHealFactor(tad) * Biomes.valueAt('heal', tad.x, tad.y);
  if (myTadpoles.some(t => t !== tad && distanceBetween(t, tad) < 200)) factor *= 1 + 0.5 * mutationCount('school');
  factor *= Wildlife.healing(tad);
  if (hasPerk(tad, 'mito')) factor *= 2.5;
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

const hibernationDuration = () => HIBERNATION_DURATION * (hasTech('gestation') ? 0.5 : 1);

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

// Something hits a creature, unless a Protector stands in the way. Returns who took it
function takeHit(tad, from, damage, { pierce, crit, angle } = {}) {
  const victim = Structures.guardOf(tad, from, myTadpoles) || tad;
  damage *= Combat.weakness(victim);
  if (victim.hasProtector && !pierce) damage *= Structures.ARMOUR;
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
function eatPlankton() {
  gainXp(1);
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
  if (node.needs && !isResearched(node) && !isResearched(COLONY_TREE[node.needs])) return 'locked'; // What has begun can go on
  return colony.picks >= dnaCost(node) ? 'ready' : 'poor';
}

const dnaCost = (node) => (node.ranks ? 1 : node.dna);

const isResearched = (node) => (node.ranks ? mutationCount(node.gene) > 0 : hasTech(node.id));

function research(id) {
  const node = COLONY_TREE[id];
  if (isDead || isSecondaryWindow || nodeState(node) !== 'ready') return;
  const healthBefore = myTadpoles.map(maxHealthOf);
  colony.picks -= dnaCost(node);
  if (node.ranks) colony.mutations[node.gene] = mutationCount(node.gene) + 1;
  else colony.tech.push(id);
  researched(healthBefore);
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
  tad.canHibernate = hasTech('hibernate');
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
        colony = { ...newColony(), ...reply.colony };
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
const canDash = (tad) => hasPerk(tad, 'jet') && tad.type !== 'bacteria' && !tad.isHibernating && !tad.isTransforming;
const canNova = (tad) => tad.type === 'cell' && hasPerk(tad, 'nova') && !tad.isHibernating;
const selectedCreaturesWith = (test) => myTadpoles.filter(t => selectedTadpoles.has(t.id) && test(t));

// SPACE: a creature gets out of the way, once the colony has the reflex for it. Out of a snare's grip
// it can always tear itself. One with a Jet Burst doesn't need the reflex, and goes a good deal further
const canDodge = (tad) => hasTech('startle') || !!Wildlife.holdsOf(tad);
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
    if (npc.isIdlePlayer || dash.hit.has(npc.id)) continue;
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
      const threat = Object.values(npcs).some(n => !n.isIdlePlayer && !n.calm && distanceBetween(n, tad) < 130 + n.radius);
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
const ARROW_PANELS = ['#creatureList', '#statsDisplay', '#colonyHud', '#selectionMenu', '.overlay-bottom', '#ranks', '#actions', '.overlay-top', '#goalPanel'];

function drawCreatureArrows() {
  const outOfView = (t) => Math.abs(t.x - camera.x) > view.width / 2 + 10 || Math.abs(t.y - camera.y) > view.height / 2 + 10;
  const distance = (t) => Math.hypot(t.x - camera.x, t.y - camera.y);
  const arrows = [];
  myTadpoles.forEach((tad, i) => {
    if (outOfView(tad)) arrows.push({ x: tad.x, y: tad.y, names: [`#${i + 1}`], color: '111, 211, 160' });
  });
  for (const player of Object.values(players)) {
    // One arrow per player, to the closest of their creatures; none while any is in view
    const theirs = player.creatures?.length ? player.creatures : [player];
    const closest = theirs.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    if (theirs.every(outOfView) && distance(closest) < PLAYER_ARROW_RANGE) {
      arrows.push({ x: closest.x, y: closest.y, names: [player.name || 'Player'], color: '255, 170, 120' });
    }
  }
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
    let scale = Math.min((view.width / 2 - 26) / Math.abs(dx || 1), (view.height / 2 - 26) / Math.abs(dy || 1));
    const at = () => [view.width / 2 + dx * scale, view.height / 2 + dy * scale];
    for (let i = 0; i < 40 && covered(...at()); i++) scale *= 0.96; // In from behind a panel
    const [x, y] = at();
    // Arrows that would overlap share one label
    const same = placed.find(p => p.color === a.color && Math.abs(p.x - x) < 110 && Math.abs(p.y - y) < 20);
    if (same) same.names.push(...a.names);
    else placed.push({ ...a, x, y, dx, dy, far: distance(a) });
  }

  for (const { x, y, dx, dy, names, color, far } of placed) {
    ctx.save();
    ctx.translate(x, y);
    ctx.save();
    ctx.rotate(Math.atan2(dy, dx));
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-7, 8);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-7, -8);
    ctx.closePath();
    ctx.fillStyle = `rgba(${color}, 0.9)`;
    ctx.fill();
    ctx.restore();
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = dx > 0 ? 'right' : 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = `rgba(${color}, 0.9)`;
    const label = names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '');
    ctx.fillText(`${label} · ${Math.round(far)}`, dx > 0 ? -18 : 18, 0);
    ctx.restore();
  }
}

// ---------- HUD ----------
// News about the world and the colony, as a line in the chat
function announce(text, kind) {
  const line = document.createElement('div');
  line.className = `chat-message news ${kind}`;
  line.textContent = text;
  showChatLine(line);
  Sound.news(kind);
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
  else if (dodgers.length) abilities.push({ id: 'dashAbility', name: 'Dodge', ready: readiness(dodgers, 'slipReadyAt', Strikes.DODGE_REST) });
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
const isOpenTech = (node) => !node.needs || lookedAt.has(node.id) || isResearched(node) || isResearched(COLONY_TREE[node.needs]);

function buildColonyTree() {
  const svgNS = 'http://www.w3.org/2000/svg';
  const tree = document.getElementById('colonyTree');
  TREE_ERAS.forEach((name, era) => {
    const heading = Object.assign(document.createElement('div'), { id: `era-${era}`, textContent: name });
    heading.style.gridColumn = era + 1; // Fills its column, behind the cards
    tree.append(heading);
  });
  // Lines are drawn in grid units: one era wide, one lane tall
  const lines = document.createElementNS(svgNS, 'svg');
  lines.id = 'treeLines';
  lines.setAttribute('preserveAspectRatio', 'none');
  tree.append(lines);

  for (const node of Object.values(COLONY_TREE)) {
    const [lane, era] = node.at;
    if (node.needs) {
      const path = document.createElementNS(svgNS, 'path');
      path.id = `line-${node.id}`;
      path.setAttribute('d', treeLine(COLONY_TREE[node.needs].at, node.at));
      lines.append(path);
    }
    const button = document.createElement('button');
    button.id = `node-${node.id}`;
    button.style.gridArea = `${lane + 2} / ${era + 1}`; // The headings are the first row
    button.innerHTML = `
      <span class="node-icon">${node.icon}</span>
      <span class="node-name">${node.name}</span>
      <span class="node-cost"></span>
      <span class="node-effect"></span>`;
    button.addEventListener('click', () => {
      if (isOpenTech(node)) return research(node.id);
      lookedAt.add(node.id);
      renderColonyTree();
    });
    tree.append(button);
  }
}

// From one card to the next. Between two lanes it turns halfway; both ends lie under the cards
function treeLine([from, era], [to]) {
  const x = era + 1, y = from + 0.5, end = to + 0.5;
  if (y === end) return `M${era + 0.8},${y} H${x + 0.12}`;
  const turn = 0.13 * Math.sign(end - y);
  return `M${era + 0.8},${y} H${x - 0.035} Q${x},${y} ${x},${y + turn} V${end - turn} Q${x},${end} ${x + 0.035},${end} H${x + 0.12}`;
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
    const state = nodeState(node);
    const owned = isResearched(node);
    const open = isOpenTech(node);
    const token = !open && isOpenTech(COLONY_TREE[node.needs]);
    const button = document.getElementById(`node-${node.id}`);
    if (open || token) seen = Math.max(seen, node.at[1] + 1);
    button.className = ['colony-node', state, owned && 'owned', open ? 'card' : token ? 'token' : 'hidden'].filter(Boolean).join(' ');

    // What a tech does stays a riddle until you have it
    button.querySelector('.node-effect').textContent = owned ? node.effect : node.hint;
    const rank = mutationCount(node.gene);
    const pips = node.ranks > 1 ? `${'●'.repeat(rank)}${'○'.repeat(node.ranks - rank)} ` : '';
    button.querySelector('.node-cost').textContent = pips + (state === 'full' ? '✓' : `${dnaCost(node)} 🧬`);
    document.getElementById(`line-${node.id}`)?.setAttribute('class', owned ? (isResearched(COLONY_TREE[node.needs]) ? 'lit' : 'hidden') : token ? '' : !open ? 'hidden' : state === 'locked' ? 'ahead' : 'next');
    if (owned) eras[node.at[1]] = 'tree-era reached';
  }
  eras.forEach((name, era) => { document.getElementById(`era-${era}`).className = name; });
  document.getElementById('colonyTree').style.gridTemplateColumns = `repeat(${seen}, minmax(256px, 1fr))${seen < TREE_ERAS.length ? ` repeat(${TREE_ERAS.length - seen}, 112px)` : ''}`;
  // Lines share their first stretch, so the brightest go on top
  const lines = document.getElementById('treeLines');
  lines.style.gridColumnEnd = seen + 1;
  lines.setAttribute('viewBox', `0 0 ${seen} ${TREE_LANES}`);
  for (const kind of ['.ahead', '.next', '.lit']) lines.append(...lines.querySelectorAll(kind));
}

// Evolution checklist: what an option needs and whether you have it
const techNeed = (id) => ({ text: `${COLONY_TREE[id].name} tech`, met: hasTech(id), tech: id });
const planktonNeed = (tad, n) => ({
  text: `Plankton ${Math.min(heldOf(tad, 'plankton'), n)}/${n}`, met: hasItems(tad, { plankton: n }),
  hint: storageOf(tad) < n ? `this ${tad.type} holds ${storageOf(tad)}: upgrade its Storage first (U)` : getFoodCapacity(tad) < n ? 'its items take up the room: drop some, or upgrade its Storage' : null
});
const nucleotideNeed = (count) => ({ text: `Nucleotide ${Math.min(count, 1)}/1`, met: count >= 1 || freeItems, hint: 'dropped by cells you kill' });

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
    const row = document.createElement(need.tech && !need.met ? 'button' : 'div');
    row.className = need.met ? 'need met' : 'need';
    row.textContent = `${need.met ? '✓' : '✗'} ${need.text}`;
    if (need.met) return row;
    if (need.hint) row.textContent += ` (${need.hint})`;
    if (need.tech) {
      row.classList.add('need-link');
      row.textContent += ': research it in the colony tree →';
      row.addEventListener('click', () => showTreeNode(need.tech));
    }
    return row;
  }), ...(needs.length && ready ? [Object.assign(document.createElement('div'), { className: 'need go', textContent: 'Ready! Click to start' })] : []));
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
  for (let node = COLONY_TREE[id]; node; node = COLONY_TREE[node.needs]) lookedAt.add(node.id);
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
  // Where the tree is wider than the window, start at the first era with something left to research
  const next = Object.values(COLONY_TREE).filter(n => ['ready', 'poor'].includes(nodeState(n))).map(n => n.at[1]);
  const tree = document.getElementById('colonyTree');
  tree.scrollLeft = document.getElementById(`era-${next.length ? Math.min(...next) : 0}`).offsetLeft - document.getElementById('era-0').offsetLeft;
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
    if (event.text) announce(event.text, event.kind);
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
    if (reward.variant === 'boss') {
      colony.picks++;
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
    document.getElementById('leaderboardList').replaceChildren(...board.map(entry => {
      const row = document.createElement('li');
      if (entry.id === myId) row.className = 'me';
      const name = document.createElement('span');
      name.textContent = entry.name;
      const level = document.createElement('span');
      level.textContent = entry.level;
      row.append(name, level);
      return row;
    }));
  });

  renderColonyHud();
}

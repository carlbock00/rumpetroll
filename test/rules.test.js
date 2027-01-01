// Some rules are needed on both sides, and the browser has them in scripts of its own: they must not drift apart
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Creature = require('../creature');
const Structures = require('../public/structures');

const source = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const constant = (text, name) => {
  const found = new RegExp(`const ${name} = ([^;]+);`).exec(text);
  assert.ok(found, `There is no ${name}`);
  return new Function(`return ${found[1]}`)();
};

test('what upgrades and types of creatures are worth', () => {
  const game = source('public/game.js'), { tables: t, TYPES } = Creature;
  const same = (value, name) => assert.deepEqual(value, constant(game, name), name);
  same(t.HEALTH, 'HEALTH_BONUSES'); same(t.STRENGTH, 'STRENGTH_BONUSES'); same(t.CAPACITY, 'CAPACITY_BONUSES');
  same(t.BACTERIA_HEALTH, 'BACTERIA_HEALTH_BONUSES'); same(t.BACTERIA_CAPACITY, 'BACTERIA_CAPACITY_BONUSES');
  same(t.CELL_HEALTH, 'CELL_HEALTH_BONUSES'); same(t.CELL_STRENGTH, 'CELL_STRENGTH_BONUSES'); same(t.CELL_CAPACITY, 'CELL_CAPACITY_BONUSES'); same(t.CELL_SPEED, 'CELL_SPEED_BONUSES');
  same(TYPES.tadpole.health, 'MAX_HEALTH'); same(TYPES.cell.health, 'CELL_MAX_HEALTH'); same(TYPES.bacteria.health, 'BACTERIA_MAX_HEALTH');
  same(TYPES.tadpole.radius, 'TADPOLE_RADIUS'); same(TYPES.cell.radius, 'CELL_RADIUS'); same(TYPES.bacteria.radius, 'BACTERIA_RADIUS');
  same(Object.fromEntries(Object.entries(TYPES).map(([type, { room }]) => [type, room])), 'ROOM');
  same(Creature.damage({ type: 'tadpole' }), 'ATTACK_DAMAGE');
});

// Plankton and items share one room, so a price is only fair if all of it fits in at once. ATP is paid by the
// whole colony, and no price is more than one large Protector holds. Goods lie in the stores of the base
test('whatever there is to buy, a creature can hold the price', () => {
  const game = source('public/game.js'), expansion = source('public/expansion.js'), { tables: t, TYPES } = Creature, Structures = require('../public/structures');
  const abilities = constant(expansion, 'CREATURE_ABILITIES'), found = (name) => new RegExp(`function ${name}\\([a-z]+\\) \\{[\\s\\S]*?\\n\\}`).exec(expansion)[0];
  const tracks = new Function('Structures', 'ownsAbility', `${['creatureTracks', 'fighterLevels', 'jobTrack'].map(found).join('\n')}; return creatureTracks`)(Structures, () => true);
  const sum = ({ atp = 0, ...own }) => { assert.ok(atp <= Structures.PROTECTOR.holds.at(-1)); return Object.entries(own).reduce((n, [kind, some]) => n + (require('../public/landmarks').ITEMS[kind].goods ? 0 : some), 0); }, most = { tadpole: TYPES.tadpole.room + t.CAPACITY.at(-1), cell: TYPES.cell.room + t.CELL_CAPACITY.at(-1), bacteria: TYPES.bacteria.room + t.BACTERIA_CAPACITY.at(-1) };
  for (const type in TYPES) {
    const prices = [...abilities[type].map(a => [a.name, a.cost]), ...tracks({ type }).flatMap(track => track.costs.map((cost, i) => [`${track.name} ${i + 1}`, cost]))];
    if (type === 'cell') prices.push(['Splitting', constant(game, 'SPLIT_PRICE')], ...Object.values(Structures.JOBS).map(job => [job.name, job.cost]));
    if (type === 'tadpole') prices.push(['Mitosis', { plankton: constant(game, 'MITOSIS_COST'), nucleotide: 1 }]);
    for (const [name, price] of prices) assert.ok(sum(price) <= most[type], `${type}: ${name} takes ${sum(price)}, and it holds ${most[type]}`);
    // Storage itself, and the first step of everything, without any Storage upgrade
    for (const [name, price] of prices) if (/ 1$/.test(name)) assert.ok(sum(price) <= TYPES[type].room, `${type}: ${name}`);
    for (const a of abilities[type]) if (!a.needs && !a.needsAny) assert.ok(sum(a.cost) <= TYPES[type].room, `${type}: ${a.name}`);
  }
  // As many levels as there are bonuses for
  const levels = { healthLevel: t.HEALTH, strengthLevel: t.STRENGTH, capacityLevel: t.CAPACITY, cellHealthLevel: t.CELL_HEALTH, cellStrengthLevel: t.CELL_STRENGTH, cellCapacityLevel: t.CELL_CAPACITY, cellSpeedLevel: t.CELL_SPEED };
  for (const type of ['tadpole', 'cell']) for (const { field, costs } of tracks({ type })) assert.equal(costs.length, levels[field].length, `${type}: ${field}`);
  assert.deepEqual(tracks({ type: 'bacteria' }).map(({ costs }) => costs.length), [t.BACTERIA_HEALTH.length, 3, t.BACTERIA_CAPACITY.length]);
  // A cell with a job has no other levels, so what it holds has to do
  for (const [job, { steps, grows }] of Object.entries(Structures.JOBS)) {
    assert.deepEqual(tracks({ type: 'cell', job }).map(({ field }) => field), ['jobLevel']);
    steps.forEach((cost, jobLevel) => assert.ok(sum(cost) <= Creature.roomOf({ type: 'cell', job, jobLevel }), `${job} ${jobLevel + 1}`));
    for (const worth of Object.values(grows)) assert.equal(worth.length, steps.length + 1, job);
  }
});

test('how much XP a level takes', () => {
  const [here, there] = ['expansion.js', 'public/expansion.js'].map(name => constant(source(name), 'xpNeeded'));
  for (let level = 1; level < 200; level++) assert.equal(here(level), there(level));
});

test('the colours of jobs', () => {
  const colors = constant(source('public/jobs.js'), 'JOB_COLORS'), drawn = constant(source('portrait.js'), 'JOB_COLORS');
  const hex = (rgb) => '#' + rgb.split(',').map(n => Number(n).toString(16).padStart(2, '0')).join('');
  assert.deepEqual(Object.fromEntries(Object.entries(colors).map(([job, rgb]) => [job, hex(rgb)])), drawn);
});

test('every message a browser sends is let in, and every one that is let in has a handler', () => {
  const names = (files, pattern) => new Set(files.flatMap(f => [...source(f).matchAll(pattern)].map(m => m[1])));
  const list = (dir) => fs.readdirSync(path.join(__dirname, '..', dir)).filter(f => f.endsWith('.js')).map(f => path.join(dir, f));
  const sent = names(list('public'), /socket\.emit\('(\w+)'/g), handled = names(list('.'), /(?:socket\.on|cheat)\('(\w+)'/g);
  for (const chosen of ['playerInactive', 'playerActive', 'ranks', 'profile']) sent.add(chosen); // On the spot (net.js, ranks.js)
  const letIn = new Set(Object.keys(require('../gate').MESSAGES));
  assert.deepEqual([...sent].filter(m => !letIn.has(m)), [], 'missing in gate.js');
  assert.deepEqual([...letIn].filter(m => !handled.has(m)), [], 'without a handler');
});

test('every biome has a sound of its own', () => {
  const moods = constant(source('public/sound.js').replace(/\/\/ The page for those.*$/m, ''), 'MOODS'), { BIOMES } = require('../public/biomes');
  assert.deepEqual(Object.keys(moods).filter(id => id !== 'night').sort(), Object.keys(BIOMES).sort());
  for (const [id, { root, chords }] of Object.entries(moods)) for (const chord of chords) {
    assert.equal(chord.length, 4, id);
    assert.ok(root + Math.min(...chord) >= 33 && root + Math.max(...chord) <= 79, `${id}: neither a growl nor a whistle`);
  }
});

test('every kind of wild creature can be discovered, for so little XP that nobody rushes through the first levels', () => {
  const kinds = constant(source('public/species.js'), 'KINDS'), variants = [...source('expansion.js').matchAll(/^  (\w+): \{ type: '(?:tadpole|cell)'/gm)].map(m => m[1]), needed = constant(source('expansion.js'), 'xpNeeded');
  assert.ok(variants.length > 12);
  assert.deepEqual(Object.keys(kinds).sort(), [...new Set(['tadpole', 'cell', ...variants.map(v => v.replace(/Half$|Quarter$/, ''))])].sort());
  const xp = (...which) => which.reduce((sum, kind) => sum + kinds[kind][1], 0), MOST_FIND_XP = constant(source('expansion.js').replace(/,[^;\n]*;/g, ';'), 'MOST_FIND_XP');
  assert.ok(Object.values(kinds).every(([name, n]) => name && n >= 1 && n <= MOST_FIND_XP)); // More the server would not believe
  assert.ok(xp('tadpole', 'cell', 'glimmer', 'grazer', 'bell', 'cleaner') < needed(1), 'What lives around the start isn\'t enough for a level');
  assert.ok(xp(...Object.keys(kinds)) < needed(1) + needed(2) + needed(3), 'and all of them together not for three');
});

test('scales of iron take a third off every blow, and a tip of iron makes a sting bite deeper', () => {
  const stinger = { type: 'cell', hasSword: true, cellStrengthLevel: 2 };
  assert.ok(Structures.mailOf({ type: 'cell', perks: ['mail'] }) < 0.7 && Structures.mailOf({ type: 'cell' }) === 1);
  assert.ok(Math.abs(Creature.damage({ ...stinger, perks: ['tipped'] }) / Creature.damage(stinger) - 1.4) < 0.01);
  assert.equal(Creature.damage({ type: 'cell', perks: ['tipped'] }), Creature.damage({ type: 'cell' }), 'without a sting there is nothing to tip');
});

test('only a Leviathan has the heart for a forge, and only a Behemoth the lantern', () => {
  const Landmarks = require('../public/landmarks');
  assert.equal(Structures.JOBS.forge.cost.heart, 1);
  assert.match(Landmarks.ITEMS.heart.from, /Leviathan/);
  assert.match(Landmarks.ITEMS.lantern.from, /Behemoth/);
});

test('the first lipids are no hard work: a Protector takes two, and three wild cells or two jellyfish leave as many', () => {
  const loot = source('items.js'), average = (line, kind) => Number(new RegExp(`${kind}: ([0-9.]+)`).exec(line)[1]);
  const cell = /if \(npc\.type === 'cell'\) return roll\(richer\((\{.*?\})\)\)/.exec(loot)[1], bell = /bell: (\{.*?\})/.exec(loot)[1];
  assert.ok(average(cell, 'lipid') * 3 >= 2 && average(bell, 'lipid') * 2 >= 2);
});

test('a collar cell reaches as far as its vent puffs plankton, and no further than the server lets it', () => {
  const collar = Number(/COLLAR = \{ range: (\d+)/.exec(source('public/world.js'))[1]), [, from, more] = /function puff\(id, b\) \{\n.*dist = (\d+) \+ Math\.random\(\) \* (\d+)/.exec(source('world.js'));
  assert.ok(collar >= Number(from) + Number(more), `${collar}`);
  assert.ok(collar < constant(source('fights.js'), 'STRAYED'));
});

// Some rules are needed on both sides, and the browser has them in scripts of its own: they must not drift apart
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Creature = require('../creature');

const source = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const constant = (text, name) => {
  const found = new RegExp(`const ${name} = ([^;]+);`).exec(text);
  assert.ok(found, `There is no ${name}`);
  return new Function(`return ${found[1]}`)();
};

test('what upgrades and types of creatures are worth', () => {
  const game = source('public/game.js'), { tables: t, TYPES } = Creature;
  const same = (value, name) => assert.deepEqual(value, constant(game, name), name);
  same(t.HEALTH, 'HEALTH_BONUSES'); same(t.STRENGTH, 'STRENGTH_BONUSES'); same(t.CAPACITY, 'FOOD_CAPACITY_BONUSES');
  same(t.CELL_HEALTH, 'CELL_HEALTH_BONUSES'); same(t.CELL_STRENGTH, 'CELL_STRENGTH_BONUSES'); same(t.CELL_CAPACITY, 'CELL_CAPACITY_BONUSES'); same(t.CELL_SPEED, 'CELL_SPEED_BONUSES');
  same(TYPES.tadpole.health, 'MAX_HEALTH'); same(TYPES.cell.health, 'CELL_MAX_HEALTH'); same(TYPES.bacteria.health, 'BACTERIA_MAX_HEALTH');
  same(TYPES.tadpole.radius, 'TADPOLE_RADIUS'); same(TYPES.cell.radius, 'CELL_RADIUS'); same(TYPES.bacteria.radius, 'BACTERIA_RADIUS');
  same(Creature.mostFood({ type: 'tadpole' }), 'TADPOLE_BASE_FOOD_CAPACITY'); same(Creature.mostFood({ type: 'cell' }), 'CELL_FOOD_CAPACITY'); same(Creature.mostFood({ type: 'bacteria' }), 'BACTERIA_FOOD_CAPACITY');
  same(Creature.damage({ type: 'tadpole' }), 'ATTACK_DAMAGE');
  const holds = constant(source('public/items.js'), 'ITEM_CAPACITY');
  for (const type in TYPES) assert.equal(TYPES[type].items, holds[type], type);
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

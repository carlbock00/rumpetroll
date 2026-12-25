// Badges: what there is to earn, and that the server gives them to those who have earned them
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Goals = require('../public/goals');
const Terrain = require('../public/terrain');
const Biomes = require('../public/biomes');
const Landmarks = require('../public/landmarks');
const Structures = require('../public/structures');
const Creature = require('../creature');
const { startServer, sleep, until } = require('./helpers');

describe('the rules', () => {
  const { BADGES } = Goals, best = (id) => BADGES[id].want.at(-1);

  test('"Safe to sleep" comes first, and everything can be reached', () => {
    assert.equal(Object.keys(BADGES)[0], 'sleep');
    const expansion = fs.readFileSync(path.join(__dirname, '..', 'public', 'expansion.js'), 'utf8');
    const tree = new Function(`return ${/const COLONY_TREE = (\{[\s\S]*?\n\});/.exec(expansion)[1]}`)();
    assert.equal(best('research'), Object.keys(tree).length);
    assert.equal(best('places'), Object.keys(Terrain.KINDS).length);
    assert.equal(best('biomes'), Object.keys(Biomes.BIOMES).length - 1); // The open ocean is where everybody starts
    assert.equal(best('items'), Object.keys(Landmarks.ITEMS).length - 1); // Without plankton
    const species = fs.readFileSync(path.join(__dirname, '..', 'public', 'species.js'), 'utf8'), kinds = new Function(`return ${/const KINDS = (\{[\s\S]*?\n  \});/.exec(species)[1]}`)();
    assert.equal(best('species'), Object.keys(kinds).length);
    assert.equal(best('roles'), Object.keys(Structures.JOBS).length + 3); // And Protector, Stinger and Swimmer
    assert.ok(best('family') < Creature.MOST_CREATURES && best('body') < 30);
    for (const badge of Object.values(BADGES)) if (badge.want) assert.ok(badge.want.every((n, i) => n > (badge.want[i - 1] || 0)), badge.id);
  });

  test('how far somebody is', () => {
    const cell = (more) => ({ type: 'cell', food: 20, ...more }), body = (id) => ({ id, col: 0, row: 0, turn: 0 });
    const at0 = { x: 0, y: 0 }, creatures = [cell({ ...at0, hasProtector: true, circle: 150, atp: 7, body: body('A') }), cell({ x: 49, y: 0, job: 'storage', atp: 5.5, body: body('A') }), cell({ x: 98, y: 0, hasSword: true, body: body('A') }), { x: 0, y: 140, type: 'tadpole', food: 1 }];
    const m = Goals.measure({ creatures, colony: { level: 7, tech: ['nucleus', 'adhesion'], mutations: { brood: 2, school: 0 }, found: ['biome:ice', 'biome:rift', 'place:atoll', 'strand:g1'] }, n: { kills: 12 }, kinds: ['lipid', 'lime', 'silica'] });
    assert.deepEqual([m.protectors, m.fighters, m.fuel, m.home, m.body, m.roles, m.research, m.level, m.biomes, m.places, m.strands, m.items, m.kills, m.eaten], [1, 3, 12, 1, 3, 3, 3, 7, 2, 1, 1, 3, 12, 0]);
    const at = (id) => Goals.reached(BADGES[id], m);
    assert.deepEqual(['sleep', 'cell', 'family', 'body', 'roles', 'level', 'biomes', 'places', 'items', 'kills', 'nights'].map(at), [1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0]);
    assert.deepEqual({ ...Goals.progress(BADGES.kills, m, 1) }, { have: 12, want: 100, share: 0.12, text: 'Kill 100 creatures' });
    assert.deepEqual(['sleep', 'kills', 'kills', 'kills', 'kills'].map((id, i) => Goals.metalOf(BADGES[id], [1, 0, 1, 2, 3][i])), ['gold', 'none', 'bronze', 'silver', 'gold']);
    const poor = Goals.measure({ creatures: [cell({ ...at0, hasProtector: true, atp: 4, circle: 150 }), { x: 0, y: 160, type: 'tadpole' }] });
    assert.equal(Goals.reached(BADGES.sleep, poor), 0);
    assert.equal(Goals.progress(BADGES.sleep, poor).have, 1);
    assert.equal(poor.home, 0); // One is outside
  });

  test('a power supply is a bacterium, a Powerhouse and a Protector in one network', () => {
    const supply = (...links) => { const m = Goals.measure({ creatures: [{ type: 'cell', hasProtector: true, lines: links[0] }, { type: 'cell', job: 'power', lines: links[1] }, { type: 'bacteria', isFarming: true, lines: links[2] }] }); return [m.farmers, m.powerhouses, m.supplied, Goals.reached(BADGES.power, m)]; };
    assert.deepEqual(supply(['1'], ['1', '2'], ['2']), [1, 1, 1, 1]);
    assert.deepEqual(supply(['1'], ['1'], []), [1, 1, 0, 0]);
  });
});

describe('on the server', () => {
  let server;
  before(async () => { server = await startServer(); });
  after(() => server.stop());
  const earned = (window, id) => window.next('badges', b => b.news.includes(id), 8000);

  test('they are given when they are earned, and stay when the colony dies, the player signs up and the server starts again', async () => {
    const browser = server.browser(), y = 260000;
    await browser.ask('session');
    let window = await browser.play();
    const first = window.me.creatures[0].id;
    assert.deepEqual(window.me.badges.earned, {});
    window.say('report', { ids: [first, 'b', 'c'], c: [{ id: first, type: 'cell', x: 0, y, hasProtector: true, atp: 11, circle: 150, items: {} }, { id: 'b', type: 'cell', x: 90, y, food: 25, items: { lipid: 1, lime: 1 } }] });
    window.say('badges', { earned: { leviathans: 3 } }); // Nobody can give one to themselves
    assert.ok((await earned(window, 'cell')).earned.cell.at > Date.now() - 10000);
    assert.equal(window.heard.filter(h => h.event === 'badges' && h.message.earned.sleep).length, 0); // Two fighters are not enough
    window.say('report', { ids: [first, 'b', 'c'], c: [{ id: 'c', type: 'tadpole', x: 120, y }] });
    const news = await earned(window, 'sleep');
    assert.equal(news.earned.sleep.tier, 1);
    assert.deepEqual([news.kinds.sort(), news.earned.leviathans], [['lime', 'lipid'], undefined]);

    const answer = await browser.post('register', { username: 'Badger', email: 'badger@example.org', password: 'long enough' });
    assert.ok(answer.success, answer.error);
    for (const creatureId of [first, 'b', 'c']) window.say('creatureDied', { creatureId });
    window.say('playerDied');
    await sleep(100);
    await window.close();
    await server.restart();
    window = await browser.play();
    assert.deepEqual([window.me.isNew, window.me.you.name, Object.keys(window.me.badges.earned).sort()], [true, 'Badger', ['cell', 'sleep']]);

    // Others can see them, in the game and on the page
    const profile = await window.ask('profile', 'Badger');
    assert.deepEqual(profile.badges, [{ id: 'sleep', tier: 1 }, { id: 'cell', tier: 1 }]);
    assert.match((await server.browser().page('/u/Badger')).text, /Safe to sleep[\s\S]*First cell/);
    await window.close();
  });

  test('what others do to a sleeping colony counts for its owner', async () => {
    const browser = server.browser(), y = 270000;
    await browser.ask('session');
    let window = await browser.play();
    const name = window.me.you.name;
    window.put(0, y, { type: 'cell', hasProtector: true, atp: 5 });
    await sleep(100);
    await window.close();
    const raider = await server.browser().play();
    raider.put(60, y);
    const victim = await until(() => raider.sees(c => c.ownerName === name && c.circle === 150), 'the circle');
    raider.say('attackNPC', { npcId: victim.id, damage: 10, attackerId: raider.me.creatures[0].id, attackerX: 60, attackerY: y });
    await raider.next('npcDamaged');
    window = await browser.play();
    assert.equal((await earned(window, 'held')).n.held, 1);
    await window.close();
    await raider.close();
  });
});

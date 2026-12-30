// The Behemoth and its outriders (behemoth.js): peaceful until somebody strikes one of them, hard to hurt as
// long as outriders are with it, and gone for nobody else than those who fight it
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, sleep, until } = require('./helpers');
const Biomes = require('../public/biomes');
const Terrain = require('../public/terrain');

const CELL = { type: 'cell', radius: 30, health: 120, strengthLevel: 3 };

// Open water for each test, far from the others
let lane = 0;
function somewhere() {
  for (let i = 0, y = 90000 + 17000 * lane++; i < 9000; i++) {
    const at = { x: (i % 90 - 45) * 900, y: y + Math.floor(i / 90) * 160 };
    if ([[0, 0], [900, 0], [-900, 0], [0, 900], [0, -900]].every(([dx, dy]) => Biomes.idAt(at.x + dx, at.y + dy) === 'open') && Array.from({ length: 60 }, (_, k) => Terrain.distanceAt(at.x + Math.cos(k * 2.4) * k * 14, at.y + Math.sin(k * 2.4) * k * 14)).every(d => d > 70)) return at;
  }
  throw new Error('no open water');
}

let server;
before(async () => { server = await startServer({ env: { CHEATS: 'on', BEHEMOTH_COMES: '1500' } }); });
after(async () => { await Promise.all(open.map(leave => leave())); await server.stop(); }); // Also those of a test that failed

const open = [];
// A player there with one creature. go: where it is from now on
async function player(at, body = CELL) {
  const window = await server.browser().play(), me = { ...at, id: window.me.creatures[0].id };
  const stay = () => window.put(me.x, me.y, body), timer = setInterval(stay, 80);
  stay();
  await sleep(250);
  const leave = async () => { clearInterval(timer); if (window.isOpen) await window.close(); };
  open.push(leave);
  const all = (kind) => [...window.inSight.values()].filter(c => c.variant === kind), lord = () => all('behemoth')[0], riders = () => all('outrider');
  return {
    window, me, lord, riders,
    go: (to) => { Object.assign(me, to); stay(); },
    call: async () => { window.say('spawnEvent', 'behemoth'); await until(() => lord() && riders().length === 6, 'a Behemoth with its outriders', 8000); },
    // Strikes at it from right beside it
    strike: (npc, damage) => { Object.assign(me, { x: npc.x + npc.radius + 20, y: npc.y }); stay(); window.say('attackNPC', { npcId: npc.id, damage, attackerId: me.id }); },
    strikes: () => window.heard.filter(h => h.event === 'strike' && h.message.to === me.id && /behemoth|outrider/.test(h.message.id)).length,
    waves: () => window.heard.filter(h => h.event === 'wave').map(h => h.message),
    leave
  };
}
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

describe('the Behemoth', { concurrency: true }, () => {
  test('it swims its rounds with its outriders in its wake, and harms nobody', async () => {
    const p = await player(somewhere());
    await p.call();
    const from = { ...p.lord() };
    p.go({ x: from.x + 130, y: from.y }); // Right in its way
    await sleep(6000);
    assert.equal(p.lord().calm, true);
    assert.equal(p.strikes() + p.waves().length, 0);
    assert.ok(far(p.lord(), from) > 60, 'it swims on');
    assert.ok(p.riders().every(o => far(o, p.lord()) < 330), 'they follow it');
    await p.leave();
  });

  test('whoever strikes an outrider has all of them to deal with, and nobody else', async () => {
    const p = await player(somewhere()), other = await player({ x: p.me.x + 60, y: p.me.y });
    await p.call();
    const [first] = p.riders();
    for (let i = 0; i < 40 && p.lord().calm; i++) { p.strike(first, 5); await sleep(150); }
    assert.ok([p.lord(), ...p.riders()].every(c => c.provoked), 'all of them are angry');
    for (let i = 0; i < 120 && p.strikes() < 3; i++) { p.go({ x: p.lord().x + 135, y: p.lord().y }); other.go({ x: p.lord().x - 135, y: p.lord().y }); await sleep(120); }
    assert.ok(p.strikes() >= 3);
    assert.equal(other.strikes(), 0);
    await Promise.all([p.leave(), other.leave()]);
  });

  test('as long as outriders are with it hardly a blow gets through. Then it can be beaten, and leaves rare things', async () => {
    const p = await player(somewhere());
    await p.call();
    const blow = async (npc, damage) => {
      p.window.heard.length = 0;
      for (let i = 0; i < 20; i++) {
        p.strike(npc, damage);
        await sleep(110);
        const hit = p.window.heard.find(h => h.event === 'npcDamaged' && h.message.npcId === npc.id);
        if (hit) return hit.message.damage;
      }
      throw new Error('it could not be struck');
    };
    assert.equal(p.lord().guards, 6);
    assert.ok(await blow(p.lord(), 200) < 25);
    for (let i = 0; i < 400 && p.riders().length; i++) { p.strike(p.riders()[0], 400); await sleep(60); }
    assert.equal(p.riders().length, 0);
    await until(() => !p.lord().guards, 'it to be on its own', 3000);
    let most = 0;
    for (let i = 0; i < 6 && most < 190; i++) most = Math.max(most, await blow(p.lord(), 200)); // Before a wave it is closed
    assert.ok(most >= 190, `${most} of 200`);
    p.window.heard.length = 0;
    for (let i = 0; i < 80 && p.lord(); i++) { p.strike(p.lord(), 900); await sleep(80); }
    const heard = (event, isIt = () => true) => p.window.heard.filter(h => h.event === event && isIt(h.message));
    await until(() => heard('killReward', m => m.variant === 'behemoth').length, 'its reward', 4000);
    assert.equal(heard('killReward', m => m.variant === 'behemoth')[0].message.xp, 250);
    assert.ok(heard('worldEvent', m => m.kind === 'slain').some(h => /^Behemoth slain: /.test(h.message.text)));
    const spilt = heard('itemSpawned').map(h => h.message.kind);
    assert.ok(['ribozyme', 'mitochondrion', 'flavin'].every(kind => spilt.includes(kind)), spilt.join());
    await p.leave();
  });

  test('it sends out a wave when somebody stays close to it', async () => {
    const p = await player(somewhere());
    await p.call();
    for (let i = 0; i < 160 && !p.waves().length; i++) {
      if (p.lord().calm) p.strike(p.lord(), 5);
      else p.go({ x: p.lord().x + 140, y: p.lord().y });
      await sleep(100);
    }
    const [wave] = p.waves();
    assert.equal(wave.id, p.lord().id);
    assert.ok(wave.delay >= 2000 && wave.radius > 200, 'time to get away');
    assert.equal(wave.foes.length, 1); // It hurts only those
    await p.leave();
  });

  test('left alone it calms down, its wounds close and its outriders come back', async () => {
    const p = await player(somewhere());
    await p.call();
    for (let i = 0; i < 150 && p.riders().length > 5; i++) { p.strike(p.riders()[0], 400); await sleep(90); }
    assert.ok(p.riders().length < 6, 'one of them less');
    for (let i = 0; i < 60 && p.lord().health > 13000; i++) { p.strike(p.lord(), 1500); await sleep(110); }
    const hurt = p.lord().health;
    assert.ok(hurt <= 13000, `${hurt}`);
    const lair = { ...p.lord() };
    p.go({ x: lair.x + 1500, y: lair.y });
    await until(() => p.lord()?.calm, 'it to calm down', 22000);
    await until(() => p.lord()?.health > hurt && p.riders().length === 6, 'it to recover', 16000);
    await p.leave();
  });

  test('it cannot be fought from inside a bubble: it never comes in', async () => {
    const at = somewhere(), p = await player(at, { type: 'cell', radius: 30, health: 420, hasProtector: true, atp: 50, circle: 150 });
    await p.call();
    p.window.say('attackNPC', { npcId: p.lord().id, damage: 5, attackerId: p.me.id, attackerX: p.lord().x + 100, attackerY: p.lord().y }); // Too far away, doesn't count
    let least = Infinity;
    for (let i = 0; i < 90; i++) { least = Math.min(least, far(p.lord(), at)); await sleep(100); }
    assert.ok(least > 150 + 60, `as close as ${Math.round(least)}`);
    assert.equal(p.strikes(), 0);
    await p.leave();
  });

  test('it comes by itself where a colony has come far, and for nobody else', async () => {
    const [far_, young] = await Promise.all([player(somewhere()), player(somewhere())]);
    far_.window.say('colonySync', { level: 22, xp: 1, picks: 0, tech: ['nucleus'], mutations: {}, found: [] });
    await until(() => far_.lord(), 'a Behemoth to come by', 24000);
    assert.ok(far(far_.lord(), far_.me) > 1200, 'out of sight');
    assert.ok(far_.window.heard.some(h => h.event === 'worldEvent' && h.message.kind === 'behemoth'));
    assert.equal(young.lord(), undefined);
    await Promise.all([far_.leave(), young.leave()]);
  });
});

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, sleep, until } = require('./helpers');
const Biomes = require('../public/biomes');
const Terrain = require('../public/terrain');

const KINDS = { calm: ['grazer', 'glimmer', 'bell', 'cleaner'], foes: ['amoeba', 'harpooner', 'snare', 'burster', 'hunter'] };
const CELL = { type: 'cell', radius: 30, health: 120 }, TADPOLE = { type: 'tadpole', radius: 9, health: 70 };

// A place of its own for every test, all in the same kind of water, and with or without rock
let lane = 0;
function somewhere(biome, isGood) {
  for (let tries = 0; tries < 9; tries++) for (let i = 0, y = 40000 + 17000 * lane++; i < 4000; i++) {
    const at = { x: (i % 80 - 40) * 900, y: y + Math.floor(i / 80) * 160 }; // Lanes far enough apart to be on one's own
    if ([[0, 0], [700, 0], [-700, 0], [0, 700], [0, -700]].every(([dx, dy]) => Biomes.idAt(at.x + dx, at.y + dy) === biome) && isGood(at.x, at.y)) return at;
  }
  throw new Error(`no such place in ${biome}`);
}
const isOpenWater = (x, y) => Array.from({ length: 40 }, (_, i) => Terrain.distanceAt(x + Math.cos(i * 2.4) * i * 16, y + Math.sin(i * 2.4) * i * 16)).every(d => d > 70);
const hasRock = (x, y) => Terrain.distanceAt(x, y) > 40 && Terrain.distanceAt(x, y) < Terrain.FAR - 5;

let server;
before(async () => { server = await startServer({ env: { CHEATS: 'on', HUNTERS_COME: '1' } }); });
after(() => server.stop());

// A player there, with one creature of this kind, and an animal that comes when it is called
async function meet(kind, body, { x, y } = somewhere('open', isOpenWater)) {
  const window = await server.browser().play(), me = { x, y, id: window.me.creatures[0].id, body: { ...body } };
  const stay = () => window.put(me.x, me.y, me.body), far = (c) => Math.hypot(c.x - me.x, c.y - me.y);
  stay();
  const timer = setInterval(stay, 100);
  await sleep(300);
  const all = () => [...window.inSight.values()].filter(c => c.variant?.startsWith(kind)).sort((a, b) => far(a) - far(b));
  const call = async () => {
    const before = new Set(all().map(c => c.id));
    window.say('spawnEvent', kind);
    await until(() => all().some(c => !before.has(c.id)), `a ${kind}`, 10000);
    return all().find(c => !before.has(c.id));
  };
  // When something first came. These tests wait for what has to happen, since a busy computer slows the sea down
  const times = new Map(), note = (what) => { if (!times.has(what)) times.set(what, Date.now()); };
  window.ws.on('message', () => {
    const { event, message } = window.heard.at(-1) || {};
    if (['strike', 'aim', 'dart', 'burst'].includes(event)) note(`${event} ${message.id}${event === 'strike' ? ` ${strikes().length}` : ''}`);
    for (const c of window.inSight.values()) if (c.fuse) note(`fuse ${c.id}`);
  });
  const strikes = () => window.heard.filter(h => h.event === 'strike' && h.message.to === me.id && h.message.id.startsWith(`npc_${kind}`)).map(h => h.message);
  const leave = async () => { clearInterval(timer); await window.close(); };
  return { window, me, all, call, far, strikes, times, leave };
}

describe('wild animals', { concurrency: true }, () => {
  test('a hunter keeps coming back to a cell, too often for a plain one, not for one that heals well', async () => {
    const { call, strikes, times, leave } = await meet('hunter', CELL);
    await call();
    await until(() => strikes().length >= 3, 'three bites', 50000);
    const at = [1, 2, 3].map(n => times.get(`strike ${strikes()[0].id} ${n}`)), every = Math.min(...at.slice(1).map((t, i) => t - at[i])) / 1000;
    // What the browser makes of it. See takeHit() and the healing in public/game.js
    const code = fs.readFileSync(path.join(__dirname, '../public/game.js'), 'utf8'), number = (name) => Number(new RegExp(`const ${name} = ([\\d.]+)`).exec(code)[1]);
    const { damage } = require('../expansion').VARIANTS.hunter, { CRIT, STYLES } = require('../public/strikes');
    const bite = damage * number('CELL_DAMAGE_RESISTANCE') * (1 + CRIT.chance * (CRIT.times - 1)) * (1 - STYLES.cell.dodge), heals = number('HEALTH_REGEN_RATE') * 60 * (every - 1);
    assert.ok(every > 4 && every < 8, `one every ${every} s`);
    assert.ok(heals < bite * 0.8, `a plain cell heals ${heals} of ${bite}`);
    assert.ok(heals * 1.5 > bite * 0.95, `with Health 2 it heals ${heals * 1.5} of ${bite}`); // Mitochondria and Health 3 do more
    await leave();
  });

  test('a hunter does nothing to a tadpole on its own', async () => {
    const { me, call, far, strikes, leave } = await meet('hunter', TADPOLE), hunter = await call();
    for (let i = 0; i < 24; i++) { // Even if it comes close
      await sleep(250);
      Object.assign(me, { x: me.x + (hunter.x - me.x) * 0.2, y: me.y + (hunter.y - me.y) * 0.2 });
    }
    assert.ok(far(hunter) < 300);
    assert.equal(strikes().length, 0);
    await leave();
  });

  test('among anemones a hunter does not notice a cell from afar', async () => {
    const { me, call, strikes, leave } = await meet('hunter', CELL, somewhere('anemones', isOpenWater)), hunter = await call();
    for (let i = 0; i < 28; i++) { // In open water this would be close enough
      Object.assign(me, { x: hunter.x + 330, y: hunter.y });
      await sleep(250);
    }
    assert.equal(strikes().length, 0);
    await leave();
  });

  test('only one hunter at a time goes for a cell', async () => {
    const { call, strikes, leave } = await meet('hunter', CELL);
    await call();
    await sleep(1100);
    await call();
    await until(() => strikes().length >= 3, 'three bites', 50000);
    assert.equal(new Set(strikes().map(s => s.id)).size, 1);
    await leave();
  });

  test('angry wild tadpoles bite cells as well, and a colony of nothing but cells hears whom', async () => {
    const window = await server.browser().play(), { x, y } = somewhere('open', isOpenWater), cells = ['one', 'two']; // Neither is named like its player
    const stay = () => {
      window.say('report', { ids: cells, c: cells.map((id, i) => ({ id, x: x + i * 49, y, ...CELL })) });
      window.say('move', { x, y, vx: 0, vy: 0 });
    };
    stay();
    await sleep(300);
    window.say('spawnEvent', 'swarm');
    await until(() => { stay(); return window.heard.some(h => h.event === 'strike' && h.message.id.startsWith('npc_swarm') && cells.includes(h.message.to)); }, 'a bite', 15000);
    await window.close();
  });

  // One of ours beside a Protector, and an animal that would go for it. circle: how wide the Protector's is
  async function shelter(kind, body, near = () => true) {
    const window = await server.browser().play(), id = window.me.creatures[0].id, state = { circle: 150, ...somewhere('open', isOpenWater) };
    const stay = () => {
      const { x, y, circle } = state;
      window.say('report', { ids: [id, 'base'], c: [{ id, x: x + 70, y, ...body }, { id: 'base', x, y, ...CELL, hasProtector: true, atp: 9, circle }] });
      window.say('move', { x: x + 70, y, vx: 0, vy: 0 });
    };
    stay();
    const timer = setInterval(stay, 100);
    await sleep(400);
    const wild = () => [...window.inSight.values()].filter(c => c.variant?.startsWith(kind) && near(c));
    // Those that found nothing to hunt swim off: then another one comes
    const one = async () => {
      if (!wild().length) { window.say('spawnEvent', kind); await until(() => wild().length, `a ${kind}`, 10000); }
      return wild()[0];
    };
    await one();
    const strikes = () => window.heard.filter(h => ['strike', 'aim'].includes(h.event) && h.message.id.startsWith(`npc_${kind}`));
    return { window, id, state, one, stay, strikes, leave: async () => { clearInterval(timer); await window.close(); } };
  }
  for (const [kind, body] of [['swarm', TADPOLE], ['hunter', CELL], ['harpooner', CELL]]) {
    test(`in the circle of a Protector a ${kind} leaves everybody alone, and goes for them once it is gone`, async () => {
      const { window, state, strikes, leave } = await shelter(kind, body);
      await sleep(9000);
      assert.equal(strikes().length, 0);
      state.circle = 0;
      let calledAt = 0;
      await until(() => {
        if (Date.now() - calledAt > 7000) { calledAt = Date.now(); window.say('spawnEvent', kind); } // By now they may be far away
        return strikes().length;
      }, 'an attack', 30000);
      await leave();
    });
  }
  test('the wall of a bubble holds wild creatures back', async () => {
    const { window, state, leave } = await shelter('swarm', TADPOLE), home = { ...state }, left = [];
    const wild = () => [...window.inSight.values()].filter(c => c.kind === 0 && !c.isIdlePlayer && !c.variant && Math.hypot(c.x - home.x, c.y - home.y) < 1400); // It stays in its own part of the sea
    const far = (c) => Math.hypot(c.easedX - state.x, c.easedY - state.y);
    await until(() => wild().length > 2, 'some wild creatures', 12000);
    for (let i = 0; i < 8; i++) { // Each time it stands so that one of them is just inside
      const { id, easedX, easedY } = wild()[i % wild().length], a = i * 0.8;
      Object.assign(state, { x: easedX + Math.cos(a) * 138, y: easedY + Math.sin(a) * 138 });
      await sleep(1300);
      const it = window.sees(c => c.id === id);
      if (it) left.push(Math.round(far(it)));
    }
    assert.ok(left.length > 5 && left.every(d => d >= 147), `${left}`);
    await leave();
  });
  test('whoever strikes from within the circle is struck back', async () => {
    const { window, id, state, one, stay, strikes, leave } = await shelter('swarm', TADPOLE), goBeside = async () => { const { id: npcId, x, y } = await one(); Object.assign(state, { x: x - 95, y }); stay(); return npcId; };
    for (let i = 0; i < 12; i++) { await goBeside(); await sleep(200); } // However close they are
    assert.equal(strikes().length, 0);
    await until(async () => { window.say('attackNPC', { npcId: await goBeside(), damage: 1, attackerId: id }); return strikes().length; }, 'one that strikes back', 20000);
    await leave();
  });

  test('an amoeba leaves everybody alone until it is struck, then it and its pieces go for whoever did that', async () => {
    const { window, me, all, call, strikes, leave } = await meet('amoeba', { ...CELL, strengthLevel: 3 }), prey = await call();
    const other = await meet('amoeba', CELL, { x: me.x + 40, y: me.y }), beside = () => { Object.assign(me, { x: prey.x + 85, y: prey.y }); Object.assign(other.me, { x: prey.x - 85, y: prey.y }); };
    for (let i = 0; i < 25; i++) { beside(); await sleep(100); }
    assert.equal(strikes().length + other.strikes().length, 0);
    assert.equal(prey.calm, true);
    const strike = (npc, damage) => { Object.assign(me, { x: npc.x + npc.radius + 20, y: npc.y }); window.put(me.x, me.y, me.body); window.say('attackNPC', { npcId: npc.id, damage, attackerId: me.id }); };
    for (let i = 0; i < 40 && !strikes().length; i++) { if (prey.calm) strike(prey, 5); await sleep(200); }
    assert.ok(strikes().length > 0 && !prey.calm);
    const pieces = () => all().filter(c => c.variant === 'amoebaHalf');
    for (let i = 0; i < 40 && pieces().length < 2; i++) { strike(prey, 60); await sleep(200); }
    assert.deepEqual(pieces().map(c => !!c.calm), [false, false]);
    assert.equal(other.strikes().length, 0);
    await Promise.all([leave(), other.leave()]);
  });

  test('an amoeba falls apart into two, and those once more', async () => {
    const { window, me, all, call, leave } = await meet('amoeba', { ...CELL, strengthLevel: 3 }), born = new Map();
    let prey = await call();
    const old = new Set(all().map(c => c.id));
    old.delete(prey.id);
    const mine = () => all().filter(c => !old.has(c.id));
    for (const end = Date.now() + 45000; Date.now() < end && [...born.values()].filter(v => v === 'amoebaQuarter').length < 4;) {
      for (const c of mine()) born.set(c.id, c.variant);
      prey = mine().find(c => c.variant !== 'amoebaQuarter') || prey;
      Object.assign(me, { x: prey.x + 40, y: prey.y });
      window.say('attackNPC', { npcId: prey.id, damage: 60, attackerId: me.id });
      await sleep(200);
    }
    const count = (kind) => [...born.values()].filter(v => v === kind).length;
    assert.deepEqual([count('amoeba'), count('amoebaHalf'), count('amoebaQuarter')], [1, 2, 4]);
    await leave();
  });

  test('a snare holds on to who comes close, until it tears itself away', async () => {
    const { window, me, call, leave } = await meet('snare', TADPOLE, somewhere('gardens', hasRock));
    let snare, isWarned = false;
    for (let i = 0; i < 3 && !isWarned; i++) { // On a busy computer one can miss that moment: then another one
      if (snare) { window.say('dodge', { id: me.id, angle: 0 }); await until(() => !snare.grip, 'it to let go', 3000); }
      snare = await call();
      const beside = [0, 0.4, -0.4, 0.8, -0.8, 1.4, -1.4, 2.2, -2.2, Math.PI].map(a => ({ x: snare.x + Math.cos(snare.angle + a) * 55, y: snare.y + Math.sin(snare.angle + a) * 55 }));
      Object.assign(me, beside.find(p => Terrain.distanceAt(p.x, p.y) > 12 && Terrain.sees(snare, p)) || beside[0]);
      await until(() => snare.isTense || snare.grip, 'it to tense up', 15000);
      isWarned = !snare.grip;
    }
    assert.ok(isWarned, 'a warning comes first');
    await until(() => snare.grip === me.id, 'its grip', 15000);
    window.say('dodge', { id: me.id, angle: 0 });
    await until(() => !snare.grip, 'it to let go', 3000);
    await sleep(1200);
    assert.ok(!snare.grip); // It has to recover first
    await leave();
  });

  for (const kind of ['hunter', 'harpooner']) test(`a ${kind} that is beaten leaves its barb`, async () => {
    const { window, me, call, leave } = await meet(kind, CELL), foe = await call();
    const barb = window.next('itemSpawned', m => m.kind === 'barb' && Math.hypot(m.x - foe.x, m.y - foe.y) < 220, 25000), blows = setInterval(() => { // After it, wherever it goes
      Object.assign(me, { x: foe.x + 40, y: foe.y });
      window.say('attackNPC', { npcId: foe.id, damage: 60, attackerId: me.id });
    }, 250);
    await barb;
    clearInterval(blows);
    await leave();
  });

  test('a snare that is beaten leaves one of its arms', async () => {
    const { window, me, call, leave } = await meet('snare', { ...TADPOLE, healthLevel: 5, strengthLevel: 5, health: 270 }, somewhere('gardens', hasRock)), snare = await call();
    Object.assign(me, { x: snare.x + Math.cos(snare.angle) * 60, y: snare.y + Math.sin(snare.angle) * 60 });
    await sleep(400);
    const died = window.next('npcDied', m => m.id === snare.id, 20000), arm = window.next('itemSpawned', m => m.kind === 'tendril', 20000);
    const blows = setInterval(() => window.say('attackNPC', { npcId: snare.id, damage: 60, attackerId: me.id }), 350);
    await died;
    const { x, y } = await arm;
    clearInterval(blows);
    assert.ok(Math.hypot(x - snare.x, y - snare.y) < 120);
    await leave();
  });

  test('sticky arms hold on to what they strike, but not again and again', async () => {
    const { window, me, call, leave } = await meet('grazer', { ...TADPOLE, perks: ['grip'] }), one = await call(), hit = () => window.say('attackNPC', { npcId: one.id, damage: 3, attackerId: me.id });
    const near = setInterval(() => Object.assign(me, { x: one.x + 40, y: one.y }), 50); // It flees from whoever hurts it
    await sleep(400);
    hit();
    await until(() => one.held, 'it to be held', 5000);
    const at = { x: one.x, y: one.y };
    await sleep(700);
    assert.ok(Math.hypot(one.x - at.x, one.y - at.y) < 25, 'it can\'t get away');
    await until(() => !one.held, 'it to be free again', 5000);
    hit();
    await sleep(900);
    assert.ok(!one.held, 'nobody can be held all the time');
    clearInterval(near);
    await leave();
  });

  test('a burster lights up next to its prey and bursts', async () => {
    const { window, me, all, call, times, leave } = await meet('burster', TADPOLE), one = await call();
    Object.assign(me, { x: one.x + 120, y: one.y });
    const { id, damage, radius } = await window.next('burst', undefined, 25000);
    assert.ok(times.get(`burst ${id}`) - times.get(`fuse ${id}`) > 800, 'there has to be time to get away');
    assert.ok(damage > 0 && radius > 60);
    await until(() => !all().some(c => c.id === id), 'it to be gone');
    await leave();
  });

  test('a harpooner shows that it takes aim before it shoots', async () => {
    const { window, me, call, times, leave } = await meet('harpooner', TADPOLE), one = await call();
    Object.assign(me, { x: one.x + 280, y: one.y });
    const aim = await window.next('aim', m => m.to === me.id, 20000), at = times.get(`aim ${aim.id}`), dart = await window.next('dart', m => m.id === aim.id);
    assert.ok(times.get(`dart ${aim.id}`) - at > 400, 'there has to be time to see it coming');
    const way = Math.atan2(me.y - dart.y, me.x - dart.x);
    assert.ok(Math.abs(Math.atan2(Math.sin(dart.angle - way), Math.cos(dart.angle - way))) < 0.15, 'it aims at whom it looks at');
    await leave();
  });

  test('grazers never hit back, and the herd flees when one is hurt', async () => {
    const { window, me, all, call, far, strikes, leave } = await meet('grazer', TADPOLE), old = new Set(all().map(c => c.id)), one = await call();
    const herd = all().filter(c => !old.has(c.id) && Math.hypot(c.x - one.x, c.y - one.y) < 150);
    assert.ok(herd.length >= 3);
    Object.assign(me, { x: one.x + 40, y: one.y });
    await sleep(300);
    const start = herd.map(far);
    window.say('attackNPC', { npcId: one.id, damage: 14, attackerId: me.id });
    await until(() => herd.every((c, i) => far(c) > start[i] + 70), 'all of them to flee', 20000);
    assert.equal(strikes().length, 0);
    await leave();
  });

  test('a herd flees even if the server is held up just when one is hurt', async () => {
    const own = await startServer({ env: { CHEATS: 'on' } }); // Others mustn't wait for this
    try {
      const window = await own.browser().play(), at = somewhere('open', isOpenWater), id = window.me.creatures[0].id, me = { ...at }, stay = () => window.put(me.x, me.y, TADPOLE), timer = setInterval(stay, 100);
      const grazers = () => [...window.inSight.values()].filter(c => c.variant === 'grazer'), far = (c) => Math.hypot(c.x - me.x, c.y - me.y);
      for (let round = 0; round < 4; round++) {
        Object.assign(me, { x: at.x + 4000 * round });
        stay();
        await sleep(300);
        window.say('spawnEvent', 'grazer');
        const one = await until(() => grazers().filter(c => far(c) < 700).sort((a, b) => far(a) - far(b))[0], 'a grazer', 10000);
        Object.assign(me, { x: one.x + 40, y: one.y });
        await sleep(250);
        window.heard = [];
        window.say('attackNPC', { npcId: one.id, damage: 14, attackerId: id });
        await window.next('npcDamaged', d => d.npcId === one.id);
        await own.holdUp(450);
        const start = far(one);
        await until(() => far(one) > start + 70, `it to flee in round ${round}`, 6000);
      }
      clearInterval(timer);
      await window.close();
    } finally { await own.stop(); }
  });
  test('cleaners come to who is hurt', async () => {
    const { me, all, call, far, leave } = await meet('cleaner', { ...TADPOLE, health: 20 }), one = await call();
    Object.assign(me, { x: one.x + 200, y: one.y });
    await until(() => all().filter(c => far(c) < 45).length >= 2, 'them to come', 20000);
    await leave();
  });

  test('a new colony meets nothing dangerous of this kind in the open ocean, but a cell attracts a hunter', async () => {
    const { window, me, all, leave } = await meet('hunter', TADPOLE);
    const seen = (kinds) => [...window.inSight.values()].map(c => c.variant).filter(kind => kinds.includes(kind));
    await until(() => seen(KINDS.calm).length, 'harmless ones', 20000);
    await sleep(2500);
    assert.deepEqual(seen(KINDS.foes), []);
    Object.assign(me.body, CELL);
    await until(() => all().length, 'a hunter', 20000);
    await leave();
  });
});

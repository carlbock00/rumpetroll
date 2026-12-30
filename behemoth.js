// The Behemoth, the largest animal of the sea, and the outriders that swim in its wake. They are peaceful:
// whoever leaves them alone is left alone. Whoever strikes one of them has all of them to deal with. As
// long as outriders are at its side, hardly a blow gets through to the Behemoth, and what does they mend.
// So they have to go first. Every few seconds it draws itself together and sends out a wave, which hurts
// those it is angry at, if they are still close to it by then. Left in peace, it calms down, its wounds close and new
// outriders slip out from under it. Part of wildlife.js; how they look is in public/behemoth.js.
const Terrain = require('./public/terrain');
const Landmarks = require('./public/landmarks');

const { PI, sin, cos, hypot, min, max, round, random } = Math, TAU = PI * 2;
const STEP = 1 / 30;               // Seconds, as in wildlife.js

// Whose colony has come this far gets to see one now and then. Times in ms
const SOON = Number(process.env.BEHEMOTH_COMES) || 0; // For tests: so soon the first one comes
const COMES = { level: 20, first: SOON ? [SOON, SOON] : [150000, 270000], every: [14 * 60000, 20 * 60000], stays: 12 * 60000, from: 1500, to: 1800, apart: 5000 };
const CRUISE = { speed: 40, coming: 78, turns: 0.014, beside: 430, far: 1250 }; // beside: how far off it passes
const HUNT = { sees: 1000, loses: 1200, speed: 112, turns: 0.05, reach: 44 };
const WAVE = { first: [3500, 5000], every: [8000, 10500], charge: 2400, radius: 230, near: 215, damage: 135, closed: 0.4 }; // A body of four cells needs two seconds to get out of it
const RAGE = { below: 0.4, haste: 1.2, waves: 0.65 }; // Badly hurt it is quicker, and its waves come sooner
const TEMPER = 12000;              // So long after the last blow it is still angry
const HEALS = 0.05;                // Share of its health that comes back in a second once it is calm
const OUTRIDERS = 6, COMES_BACK = 12000;
const COVERS = 1.4, MENDS = 14;    // What each outrider at its side is worth: how much it keeps off, and health it gives back in a second
const AT_ITS_SIDE = 420;
// speed: a tadpole does 168. bites: how many of them go for somebody at the same time, the others mend meanwhile
const RIDE = { speed: 205, first: 74, row: 54, side: 32, bites: 3, mends: [2400, 4200], dares: 3200, reach: 24, sees: 640 };
const SCATTERS = { speed: 178, gone: 900, longest: 45000 };

const between = ([from, to]) => from + random() * (to - from);
const angleTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const distanceBetween = (a, b) => hypot(a.x - b.x, a.y - b.y);

// tools: what wildlife.js has for all animals
module.exports = function createBehemoth(ctx, tools) {
  const { combat } = ctx, { groups, minds, join, newGroup, leave, steer, swimTo, glide, coast, preyOf, nearest, awayFrom, isAngry, isFairGame } = tools;
  const dueAt = new Map();         // Player's name → when the next one comes by

  // ---------- Coming and going ----------
  function bring(at, way) {
    const group = newGroup('behemoth', at), npc = ctx.spawnVariant('behemoth', at.x, at.y);
    Object.assign(group, { lord: npc.id, wake: [], leavesAt: Date.now() + COMES.stays });
    Object.assign(join(group, npc), { way, side: random() < 0.5 ? -1 : 1 });
    for (let i = 0; i < 40; i++) group.wake.push({ x: at.x - cos(way) * i * 12, y: at.y - sin(way) * i * 12 });
    for (let i = 0; i < OUTRIDERS; i++) addOutrider(group, npc, placeInWake(group, i, 0));
    return npc;
  }
  function addOutrider(group, lord, at) {
    const taken = ridersOf(group).map(o => minds.get(o.id).place), npc = ctx.spawnVariant('outrider', at.x, at.y);
    join(group, npc).place = [...Array(OUTRIDERS).keys()].find(i => !taken.includes(i)) ?? 0;
  }
  const ridersOf = (group) => group.members.map(id => ctx.npcs()[id]).filter(n => n?.variant === 'outrider' && n.health > 0);

  // places: where players are, see livePlaces() in server.js. One at a time in a stretch of the sea
  function tend(places) {
    const now = Date.now(), seen = new Set();
    for (const p of places) {
      if (seen.has(p.name) || ctx.levelOf(p.name) < COMES.level) continue;
      seen.add(p.name); // The first place of each is the one its player looks at
      if (!dueAt.has(p.name)) dueAt.set(p.name, now + between(COMES.first));
      if ([...groups].some(g => g.kind === 'behemoth' && distanceBetween(g, p) < COMES.apart)) dueAt.set(p.name, max(dueAt.get(p.name), now + between(COMES.every)));
      else if (now > dueAt.get(p.name)) comeBy(p);
    }
  }
  // Out of sight, in open water
  function comeBy(p, from = COMES.from, to = COMES.to) {
    for (let i = 0; i < 24; i++) {
      const a = random() * TAU, far = from + random() * (to - from), at = { x: p.x + cos(a) * far, y: p.y + sin(a) * far };
      if (!isOpen(at) || !ctx.isClear(at.x, at.y) || bubbleNear(at, 200)) continue;
      const npc = bring(at, angleTo(at, p));
      ctx.tellNear(at.x, at.y, 'worldEvent', { kind: 'behemoth', text: 'A Behemoth is passing by', npcId: npc.id });
      return npc;
    }
    return null;
  }
  // Room for all of it, with its outriders
  const isOpen = (at) => [0, 1, 2, 3, 4, 5, 6, 7].every(i => Terrain.distanceAt(at.x + cos(i * PI / 4) * 110, at.y + sin(i * PI / 4) * 110) > 60) && Terrain.distanceAt(at.x, at.y) > 60;
  // It keeps well away from the bubbles of Protectors. Whoever is in there it can't get at, and won't be fought from there
  const bubbleNear = (at, room) => ctx.bubbles().find(b => hypot(b.x - at.x, b.y - at.y) < b.r + room);

  // Reefs, vents and pools it swims around, too
  const placeNear = (at) => Landmarks.landmarksNear(at.x, at.y, 700).find(l => ['reef', 'vent', 'soup'].includes(l.kind) && distanceBetween(l, at) < (l.radius || 110) + 210);

  // ---------- The Behemoth ----------
  function behemoth(npc, m, now) {
    const g = m.group, last = g.wake[0];
    if (!last || distanceBetween(last, npc) > 12) { g.wake.unshift({ x: npc.x, y: npc.y }); g.wake.length = min(g.wake.length, 60); }
    npc.guards = ridersOf(g).filter(o => distanceBetween(o, npc) < AT_ITS_SIDE).length;
    if (!isAngry(npc, m, now, TEMPER)) return cruise(npc, m, now);
    g.ridersAt = now + COMES_BACK;
    const prey = preyOf(npc, m, now, HUNT, (c, playerId, player) => g.foes.has(playerId) && isFairGame(c, playerId, player) && !player.safe?.has(c.id));
    if (m.waveAt) {                  // It has drawn itself together
      if (now >= m.waveAt) Object.assign(m, { waveAt: 0, nextWave: now + between(WAVE.every) * (isRaging(npc) ? RAGE.waves : 1) });
      return coast(npc, 0.9);
    }
    if (now < (m.landsAt || 0)) return coast(npc, 0.93);
    if (!prey) return cruise(npc, m, now);
    const { c, playerId, dist } = prey, touching = npc.radius + (c.radius || 9), speed = HUNT.speed * (isRaging(npc) ? RAGE.haste : 1);
    m.nextWave ||= now + between(WAVE.first);
    if (now > m.nextWave && dist < WAVE.near) {
      m.waveAt = now + WAVE.charge;
      return ctx.tellNear(npc.x, npc.y, 'wave', { id: npc.id, radius: WAVE.radius, delay: WAVE.charge, damage: WAVE.damage, foes: [...g.foes] }); // It hurts nobody else
    }
    if (dist > touching + HUNT.reach * 0.4) swimTo(npc, c, speed, HUNT.turns, now);
    else coast(npc, 0.95);
    if (dist < touching + HUNT.reach && Terrain.sees(npc, c)) {
      m.landsAt = combat.strike(npc, c, { of: playerId, damage: ctx.damageOf(npc) * (c.type === 'cell' ? ctx.cellResistance : 1), reach: touching + HUNT.reach }) || m.landsAt;
    }
  }
  const isRaging = (npc) => npc.health < npc.maxHealth * RAGE.below;

  // Slowly on its way, past whoever is around, and back again. When its time is up it swims off
  function cruise(npc, m, now) {
    const g = m.group, isCalm = !npc.provoked, near = companyOf(npc), dist = near ? distanceBetween(npc, near) : 0;
    if (isCalm) {
      m.nextWave = m.waveAt = 0;
      npc.health = min(npc.maxHealth, npc.health + npc.maxHealth * HEALS * STEP);
      if (ridersOf(g).length < OUTRIDERS && now > (g.ridersAt || 0)) {
        g.ridersAt = now + COMES_BACK;
        addOutrider(g, npc, { x: npc.x - cos(m.way) * npc.radius * 0.5, y: npc.y - sin(m.way) * npc.radius * 0.5 });
      }
    }
    if (dist < CRUISE.beside * 1.25) m.hasMet = true;
    else if (dist > CRUISE.far) m.hasMet = false;
    if (now > (m.turnAt || 0)) {
      m.turnAt = now + 1300 + random() * 1500;
      const inTheWay = bubbleNear(npc, npc.radius + 330) || placeNear(npc);
      let want = m.way + (random() - 0.5) * 0.6;
      if (inTheWay) want = angleTo(inTheWay, npc) + m.side * 0.7;
      else if (near && now > g.leavesAt) want = angleTo(near, npc);
      else if (near && !m.hasMet) want = angleTo(npc, near) + m.side * min(1.2, CRUISE.beside / max(1, dist));
      m.way = Terrain.openAngle(npc.x, npc.y, want, 420, npc.radius);
    }
    steer(npc, m.way, isCalm && (m.hasMet || dist < CRUISE.far) ? CRUISE.speed : CRUISE.coming, CRUISE.turns);
  }
  function companyOf(npc) {
    let best = null;
    for (const p of Object.values(ctx.players())) if (!p.isInactive && !p.isIdle && !p.isDead && (!best || distanceBetween(p, npc) < distanceBetween(best, npc))) best = p;
    return best && distanceBetween(best, npc) < COMES.apart ? best : null;
  }

  // ---------- The outriders ----------
  // Two rows of them, where the Behemoth has been a moment ago
  function placeInWake({ wake }, place, now) {
    const row = Math.floor(place / 2), side = place % 2 ? 1 : -1, i = min(wake.length - 2, round((RIDE.first + row * RIDE.row + 40) / 12)), at = wake[max(0, i)], next = wake[max(0, i) + 1] || at;
    const way = angleTo(next, at), off = side * (RIDE.side - row * 3 + 5 * sin(now / 900 + place * 1.7));
    return { x: at.x - sin(way) * off, y: at.y + cos(way) * off };
  }
  function outrider(npc, m, now) {
    const g = m.group, lord = ctx.npcs()[g.lord];
    if (!lord || lord.health <= 0) return scatter(npc, m, now);
    const prey = isAngry(npc, m, now, TEMPER) && nearest(npc, RIDE.sees, (c, playerId, player) => g.foes.has(playerId) && isFairGame(c, playerId, player) && !player.safe?.has(c.id));
    npc.mends = !!prey && !m.daresUntil && distanceBetween(npc, lord) < AT_ITS_SIDE;
    if (!prey) {
      m.daresUntil = 0;
      return swimAfter(npc, placeInWake(g, m.place, now), 3);
    }
    if (m.daresUntil) {              // It is after somebody: one bite, then it is off again
      if (now < (m.landsAt || 0)) return coast(npc, 0.86);
      if (m.hasBitten || now > m.daresUntil) Object.assign(m, { daresUntil: 0, hasBitten: false, mendsUntil: now + between(RIDE.mends) });
      else return bite(npc, m, prey, now);
    }
    m.mendsUntil ||= now + random() * 2600;
    if (now > m.mendsUntil && ridersOf(g).filter(o => minds.get(o.id)?.daresUntil).length < RIDE.bites) m.daresUntil = now + RIDE.dares;
    mend(npc, m, lord, prey.c, now);
  }
  function bite(npc, m, { c, playerId, dist }, now) {
    const touching = npc.radius + (c.radius || 9);
    if (combat.isBusy(npc)) return coast(npc);
    swimTo(npc, c, RIDE.speed, 0.14, now);
    if (dist > touching + RIDE.reach || !Terrain.sees(npc, c)) return;
    m.landsAt = combat.strike(npc, c, { of: playerId, damage: ctx.damageOf(npc) * (c.type === 'cell' ? ctx.cellResistance : 1), reach: touching + RIDE.reach });
    m.hasBitten = !!m.landsAt;
  }
  // At the side of the Behemoth that is turned away from whoever fights it
  function mend(npc, m, lord, foe, now) {
    const a = angleTo(foe, lord) + (m.place / (OUTRIDERS - 1) * 2 - 1) * 1.35 + 0.16 * sin(now / 640 + m.seed), far = lord.radius + 40 + 6 * sin(now / 410 + m.seed);
    swimAfter(npc, { x: lord.x + cos(a) * far, y: lord.y + sin(a) * far }, 3.6);
    if (npc.mends) lord.health = min(lord.maxHealth, lord.health + MENDS * STEP);
  }
  function swimAfter(npc, goal, haste) {
    const to = angleTo(npc, goal), speed = min(RIDE.speed, 6 + distanceBetween(npc, goal) * haste);
    glide(npc, cos(to) * speed, sin(to) * speed, 0.15, 0.7);
  }
  // Without the Behemoth they are lost, and off they go
  function scatter(npc, m, now) {
    m.lostAt ||= now;
    Object.assign(npc, { mends: false, provoked: false, calm: true });
    const { angle, fright } = awayFrom(npc, SCATTERS.gone);
    if ((now - m.lostAt > 5000 && !fright) || now - m.lostAt > SCATTERS.longest) {
      leave(npc);
      delete ctx.npcs()[npc.id];
      return;
    }
    if (now > (m.fleeAt || 0)) Object.assign(m, { fleeAt: now + 400, way: Terrain.openAngle(npc.x, npc.y, (fright ? angle : m.seed) + (m.seed / PI - 1) * 0.5, 150, npc.radius) });
    steer(npc, m.way, SCATTERS.speed, 0.08);
  }

  // How much of a blow gets through to it. Drawn together before its wave it is hard to hurt, too
  const softness = (npc) => (npc.variant === 'behemoth' ? (minds.get(npc.id)?.waveAt ? WAVE.closed : 1) / (1 + COVERS * (npc.guards || 0)) : 1);

  const isOfHerd = (npc) => npc.variant === 'behemoth' || npc.variant === 'outrider';

  return { behemoth, outrider, tend, comeBy, softness, isOfHerd };
};

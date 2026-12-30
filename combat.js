// Wild creatures in a fight: when they strike, how they circle their prey and dodge, and how
// long they are open after a miss (rules: public/strikes.js). Everyone near hears of a strike
// when it begins. Whether it lands shows at the moment of impact, and is up to the browser of
// whoever it is aimed at. Between wild creatures it is decided here.
const Strikes = require('./public/strikes');
const Terrain = require('./public/terrain');
const Structures = require('./public/structures');

const DODGE_FAR = { tadpole: 50, cell: 40, bacteria: 24 };
const DODGE_STEPS = 5;
const LEAP_STEPS = 3;
const STRIKE_EFFORT = 10; // Of the 100 a cell can sprint on

module.exports = function createCombat(ctx) {
  // Kept here and not on the creatures, because those are sent to every browser as they are
  const fighters = new Map();
  function fighterOf(npc) {
    if (!fighters.has(npc.id)) fighters.set(npc.id, { hitsAt: 0, readyAt: 0, openUntil: 0, dodgedAt: 0, dodge: null, spin: Math.random() < 0.5 ? -1 : 1, spinUntil: 0 });
    return fighters.get(npc.id);
  }
  setInterval(() => { for (const id of fighters.keys()) if (!ctx.npcs()[id]) fighters.delete(id); }, 10000);

  const isOpen = (npc) => Date.now() < (fighters.get(npc.id)?.openUntil || 0);
  const weakness = (npc) => (isOpen(npc) ? Strikes.OPEN_TIMES : 1); // How much more a hit hurts it
  const headStart = (npc) => (npc.isTired ? 0 : (Strikes.styleOf(npc, true).leap || 0) * 0.4); // So much before it is in reach it begins to coil
  const isBusy = (npc) => isOpen(npc) || !!fighters.get(npc.id)?.dodge;

  // Strikes at a creature in reach, unless it is still busy with its last strike.
  // of: the player whose creature that is, or nothing if it is a wild or a sleeping one.
  // It begins when that player hears of it: a long line costs nobody the time to get away.
  // Returns when it will land, or 0 if it doesn't strike
  function strike(npc, prey, { of, damage, pierce, reach }) {
    const f = fighterOf(npc), style = Strikes.styleOf(npc, true), lag = ctx.players()[of]?.lag || 0;
    if (Date.now() < f.readyAt || isBusy(npc)) return 0;
    const now = Date.now() + lag;
    const { times, crit } = Strikes.luck();
    f.of = of;
    f.leap = style.leap && !npc.isTired ? { at: now + style.coil, left: LEAP_STEPS, of, prey } : null;
    if (npc.chaseEnergy > STRIKE_EFFORT) npc.chaseEnergy -= STRIKE_EFFORT;
    f.hitsAt = now + Strikes.impactOf(style);
    f.readyAt = now + Strikes.lengthOf(style) + Strikes.between(style.rest);
    npc.lastAttack = Date.now();
    damage = Math.round(damage * times * 10) / 10;
    ctx.tellNear(npc.x, npc.y, 'strike', { id: npc.id, to: prey.id, damage, crit, pierce, reach, at: Math.round(performance.now() + lag) });
    if (of) return f.hitsAt;
    if (ctx.npcs()[prey.id] === prey) sees(prey, npc, style);
    setTimeout(() => {
      if (ctx.npcs()[npc.id] !== npc || ctx.npcs()[prey.id] !== prey || prey.health <= 0) return;
      const isDodged = (fighters.get(prey.id)?.dodgedAt || 0) >= now;
      if (isDodged) missed(npc);
      else if (Math.hypot(prey.x - npc.x, prey.y - npc.y) < reach * 1.3) land(npc, prey, damage, crit);
    }, Strikes.impactOf(style));
    return f.hitsAt;
  }

  // How far a blow shoves someone: sleepers with a heavy job hardly, and nobody in a Protector's circle
  const pushOf = (prey) => (prey.isCovered || prey.circle ? 0 : prey.variant === 'behemoth' ? 0.06 : prey.isIdlePlayer ? Structures.speedOf(prey) : 1);
  function land(npc, prey, damage, crit) {
    const angle = Math.atan2(prey.y - npc.y, prey.x - npc.x);
    const push = pushOf(prey);
    prey.vx += Math.cos(angle) * push;
    prey.vy += Math.sin(angle) * push;
    ctx.hurtWild(prey, damage * weakness(prey), npc, crit);
  }

  // Someone strikes at a wild creature, and it may see that coming, unless it is taken by surprise
  function sees(npc, from, style) {
    const f = fighterOf(npc), now = Date.now(), own = Strikes.styleOf(npc, true), isAlert = npc.provoked || now - npc.lastAttack < 3000;
    if (npc.isIdlePlayer || !isAlert || isBusy(npc) || now - f.dodgedAt < Strikes.DODGE_REST) return;
    const isStriking = now < f.hitsAt; // Then it has other things on its mind
    if (Math.random() > own.dodge * (isStriking ? 0.35 : 1)) return;
    setTimeout(() => {
      if (ctx.npcs()[npc.id] === npc && !isBusy(npc)) dodge(npc, from);
    }, Strikes.impactOf(style) * (0.22 + Math.random() * 0.13)); // In time to be seen by everyone
  }

  // To the side, where there is room, and then it strikes back at once
  function dodge(npc, from) {
    const f = fighterOf(npc), now = Date.now(), far = DODGE_FAR[npc.type] || DODGE_FAR.tadpole;
    const away = Math.atan2(npc.y - from.y, npc.x - from.x), drift = npc.vy * Math.cos(away) - npc.vx * Math.sin(away);
    const side = Math.abs(drift) > 0.3 ? Math.sign(drift) : Math.random() < 0.5 ? -1 : 1;
    const angle = [side, -side].map(s => away + s * 1.35).find(a => Terrain.freeLine(npc.x, npc.y, npc.x + Math.cos(a) * far, npc.y + Math.sin(a) * far, npc.radius));
    if (angle === undefined) return;
    Object.assign(f, { leap: null, dodge: { angle, step: far / DODGE_STEPS, left: DODGE_STEPS }, dodgedAt: now, readyAt: Math.min(f.readyAt, now + 260), spin: -Math.sign(Math.sin(angle - away)) || 1 });
    ctx.tellNear(npc.x, npc.y, 'dodge', { id: npc.id, angle });
  }

  // of: the player who says so, if it struck at one of theirs
  function missed(npc, of) {
    const f = fighterOf(npc), now = Date.now(), style = Strikes.styleOf(npc, true);
    if (f.of !== of || Math.abs(now - f.hitsAt) > 1500 || isOpen(npc)) return; // It isn't striking, or everyone knows already
    f.openUntil = now + style.open;
    f.readyAt = f.openUntil + Math.random() * 250;
    ctx.tellNear(npc.x, npc.y, 'opened', { id: npc.id, time: style.open });
  }

  // Is its prey running away from it? News of where players are comes five times a second
  function isRunning(npc, prey) {
    const f = fighterOf(npc), now = Date.now(), was = f.saw;
    if (!was || now - was.at > 700) f.saw = { x: prey.x, y: prey.y, at: now, isOff: was?.isOff };
    else if (now - was.at >= 240) {
      const dist = Math.hypot(prey.x - npc.x, prey.y - npc.y) || 1;
      const off = ((prey.x - was.x) * (prey.x - npc.x) + (prey.y - was.y) * (prey.y - npc.y)) / dist / (now - was.at) * 1000;
      f.saw = { x: prey.x, y: prey.y, at: now, isOff: off > 25 }; // Pixels per second
    }
    return !!f.saw.isOff;
  }

  // Between strikes it keeps going around its prey, now one way, now the other
  function circle(npc, prey, hold, speed) {
    const f = fighterOf(npc), now = Date.now();
    if (now > f.spinUntil) {
      if (f.spinUntil) f.spin = -f.spin;
      f.spinUntil = now + 1800 + Math.random() * 3200;
    }
    const dx = prey.x - npc.x, dy = prey.y - npc.y, dist = Math.hypot(dx, dy) || 1, ux = dx / dist, uy = dy / dist;
    const inward = Math.max(-1, Math.min(1, (dist - hold) / 18)), round = 0.6 * f.spin;
    npc.vx += (ux * inward - uy * round) * speed;
    npc.vy += (uy * inward + ux * round) * speed;
    npc.vx *= 0.985;
    npc.vy *= 0.985;
  }

  // Who swims away from a strike is leapt at. The dart ends right next to the prey
  function leap(npc, f) {
    const { of, prey, left } = f.leap, owner = ctx.players()[of];
    const at = (owner?.creatures?.length > 1 ? owner.creatures.find(c => c.id === prey.id) : owner) || prey;
    const dx = at.x - npc.x, dy = at.y - npc.y, dist = Math.hypot(dx, dy) || 1, far = Strikes.styleOf(npc, true).leap;
    const go = Math.min(far / LEAP_STEPS, Math.max(0, dist - npc.radius - (prey.radius || 9) - 6) / left);
    if (Terrain.freeLine(npc.x, npc.y, npc.x + dx / dist * go, npc.y + dy / dist * go, npc.radius)) {
      npc.x += dx / dist * go;
      npc.y += dy / dist * go;
    }
    if (!--f.leap.left) f.leap = null;
  }

  // One step, after the creature has moved
  function step(npc) {
    const f = fighters.get(npc.id);
    if (f?.leap && Date.now() >= f.leap.at) leap(npc, f);
    if (f?.dodge) {
      npc.x += Math.cos(f.dodge.angle) * f.dodge.step;
      npc.y += Math.sin(f.dodge.angle) * f.dodge.step;
      if (!--f.dodge.left) f.dodge = null;
    } else if (f && isOpen(npc)) {
      npc.vx *= 0.93;
      npc.vy *= 0.93;
    }
  }

  return { strike, pushOf, sees, missed, circle, step, weakness, isBusy, isRunning, headStart };
};

// Fights, eating and dying. The browsers say who strikes whom. Here it is checked that they
// could have: near enough, not stronger than the creature is, not more often than it can.
// How a strike goes is in public/strikes.js, what wild creatures do in combat.js.
const Creature = require('./creature');
const Structures = require('./public/structures');
const Strikes = require('./public/strikes');

const HARDEST = 3.15;     // The most one blow can be, times its normal damage (lucky, at full speed, in a pack)
const BLOW_TIME = 700;    // In this time a creature deals STEADY times its normal damage at most,
const STEADY = 1.6;       // or up to SAVED times at once, if it has waited
const SAVED = 5;
const STUNG = 2;          // All of that twice with a stinger, which hits first
const ANNOUNCED = 3000;   // A strike can be said to have missed this long after it began
const STRAYED = 280;      // A creature can be this far from where it was last reported
const FARTHEST = 900;     // Nobody strikes at something further away than this
const SLACK = 1.5;        // Both sides have moved since the blow was struck
const MOST_SPLASH = 200;

module.exports = function createFights(ctx) {
  const { players, npcs, food, people, sight, expansion, combat, wildlife, colonies } = ctx;
  const finite = Number.isFinite;

  // The creature behind a message, and where it is
  function striker(player, data) {
    const c = player.creatures.find(o => o.id === data.attackerId) || player.creatures[0];
    if (!c) return null;
    const x = data.attackerX ?? data.x, y = data.attackerY ?? data.y;
    const isThere = finite(x) && finite(y) && Math.hypot(x - c.x, y - c.y) < STRAYED;
    return { c, x: isThere ? x : c.x, y: isThere ? y : c.y };
  }
  // How much of a blow counts
  function strength(player, c, wanted) {
    if (people.isFree(player)) return finite(wanted) && wanted > 0 ? wanted : 0;
    const normal = Creature.damage(c) * (c.hasSword ? STUNG : 1), now = Date.now(), blows = player.blows ||= new Map();
    const b = blows.get(c.id) || { left: normal * SAVED, at: now };
    b.left = Math.min(normal * SAVED, b.left + (now - b.at) / BLOW_TIME * normal * STEADY);
    b.at = now;
    const damage = Math.min(finite(wanted) ? wanted : Creature.damage(c), normal * HARDEST, b.left);
    if (!(damage > 0)) return 0;
    b.left -= damage;
    if (blows.size > 4 * Creature.MOST_CREATURES) blows.clear(); // Mostly of the dead
    blows.set(c.id, b);
    return damage;
  }

  // What a blow at a target counts, or 0 if this player can't have struck it
  function blow(player, data, target, range) {
    const from = striker(player, data);
    return from && Math.hypot(target.x - from.x, target.y - from.y) < range ? strength(player, from.c, data.damage) : 0;
  }

  // Whom a strike is aimed at: a wild or a sleeping creature, or one of another player's
  function preyOf(player, id) {
    if (Object.hasOwn(npcs, id)) return npcs[id];
    for (const other of Object.values(players)) {
      const c = other !== player && other.creatures.find(o => o.id === id);
      if (c) return c;
    }
    return null;
  }

  // New colonies can't be attacked. Whoever tries is told so, now and then
  function isSafe(owner, socket) {
    const left = colonies.night.safeFor(owner);
    if (!left) return false;
    if (Date.now() - (socket.data.toldSafeAt || 0) > 6000) {
      socket.data.toldSafeAt = Date.now();
      socket.emit('colonyNews', { text: `${owner} is new here: safe for ${Math.ceil(left / 60000)} more min`, kind: 'base' });
    }
    return true;
  }

  // And whoever attacks somebody else is safe no longer
  function attacks(player, whom) {
    if (colonies.night.forfeit(player.name)) people.tell(player.name, 'safetyOver', { whom });
  }

  // Strikes of players' creatures under way: creature → { to, at }
  const begun = new Map();
  setInterval(() => { for (const [id, { at }] of begun) if (Date.now() - at > ANNOUNCED) begun.delete(id); }, 10000).unref();

  function register(socket) {
    const mine = () => { const p = players[socket.id]; return p && !p.isDead ? p : null; };

    // One of its creatures begins to strike. Everyone near sees that coming. The blow itself follows below
    socket.on('strike', (data) => {
      const player = mine(), c = data && player?.creatures.find(o => o.id === data.id);
      const prey = c && typeof data.to === 'string' && preyOf(player, data.to);
      if (!prey || Math.hypot(prey.x - c.x, prey.y - c.y) > FARTHEST) return;
      begun.set(c.id, { to: prey.id, at: Date.now() });
      sight.near(c.x, c.y, 'strike', { id: c.id, to: prey.id }, socket);
      if (Object.hasOwn(npcs, prey.id)) combat.sees(prey, c, Strikes.styleOf(c));
    });
    // One of its creatures gets out of the way
    socket.on('dodge', (data) => {
      const c = data && mine()?.creatures.find(o => o.id === data.id);
      if (!c || !finite(data.angle)) return;
      wildlife.tornLoose(c.id);
      sight.near(c.x, c.y, 'dodge', { id: c.id, angle: data.angle }, socket);
    });
    // A strike at one of its creatures hit nothing: whoever struck is open for a moment
    socket.on('missed', (data) => {
      const player = mine(), id = data?.id, s = begun.get(id);
      if (!player || typeof id !== 'string') return;
      if (Object.hasOwn(npcs, id)) return combat.missed(npcs[id], player.id);
      if (!s || Date.now() - s.at > ANNOUNCED || !player.creatures.some(c => c.id === s.to)) return;
      begun.delete(id);
      sight.near(player.x, player.y, 'opened', { id });
    });

    socket.on('attackNPC', (data) => {
      const player = mine();
      let npc = data && Object.hasOwn(npcs, data.npcId) && npcs[data.npcId];
      const from = npc && player && striker(player, data);
      if (!from || Math.hypot(npc.x - from.x, npc.y - from.y) > expansion.reach(npc) * SLACK) return;
      if (npc.isIdlePlayer) {
        if (isSafe(npc.ownerName, socket)) return;
        if (colonies.night.shieldOf(npc.ownerName)?.isUp) {
          const force = strength(player, from.c, data.damage);
          if (!force) return;
          attacks(player, npc.ownerName);
          colonies.guarded(npc, force, player);
          colonies.night.rise(npc.ownerName, npc, socket.id); // They strike back from behind it
          return;
        }
      }
      // A sleeping Protector takes the hits meant for creatures behind it
      if (npc.isIdlePlayer) npc = Structures.guardOf(npc, from, people.sleepersOf(npc.ownerName)) || npc;

      const damage = strength(player, from.c, data.damage) * (npc.isIdlePlayer && npc.hasProtector ? Structures.ARMOUR : 1) * combat.weakness(npc);
      if (!damage) return;
      npc.health = Math.max(0, npc.health - damage);
      npc.lastHit = Date.now();
      npc.provoked = true;
      npc.provokedBy = socket.id;
      if (npc.isIdlePlayer) {
        attacks(player, npc.ownerName);
        colonies.guarded(npc, 0, player); // Remembers who it was
        colonies.night.rise(npc.ownerName, npc, socket.id);
      }
      const angle = Math.atan2(npc.y - from.y, npc.x - from.x);
      npc.vx += Math.cos(angle) * combat.pushOf(npc);
      npc.vy += Math.sin(angle) * combat.pushOf(npc);
      sight.near(npc.x, npc.y, 'npcDamaged', { npcId: npc.id, health: npc.health, damage, crit: !!data.crit, angle, by: player.id, x: npc.x, y: npc.y });
      expansion.onAttack(npc, socket.id, { venom: !!data.venom && !!from.c.perks?.includes('venom'), grip: !!from.c.perks?.includes('grip'), attackerId: from.c.id });
      if (npc.health <= 0) expansion.kill(npc, from.c.id);
    });

    // Another player's creature: its own browser says whether it got away, and what the blow does to it
    socket.on('attackPlayer', (data) => {
      const player = mine(), target = data && Object.hasOwn(players, data.targetId) && players[data.targetId];
      if (!player || !target || target === player || target.isDead || target.isInactive) return;
      const from = striker(player, data);
      const victim = target.creatures.find(c => c.id === data.creatureId);
      if (!from || !victim || Math.hypot(victim.x - from.x, victim.y - from.y) > (ctx.attackRange + victim.radius) * SLACK + 60) return;
      if (isSafe(target.name, socket)) return;
      const damage = strength(player, from.c, data.damage);
      if (!damage) return;
      attacks(player, target.name);
      const strike = player.creatures.some(c => c.id === data.strike) ? data.strike : from.c.id; // Joined cells strike as one
      people.tell(target.name, 'playerAttacked', { by: from.c.id, strike, creatureId: victim.id, damage, crit: !!data.crit, x: from.x, y: from.y });
    });

    // A toxin cloud around a creature. Sleeping players are never hit by it
    socket.on('areaAttack', (data) => {
      const player = mine(), from = player && data && striker(player, data);
      const damage = from && finite(data.radius) ? strength(player, from.c, data.damage) : 0;
      if (!damage) return;
      const radius = Math.min(MOST_SPLASH, Math.max(0, data.radius));
      sight.near(from.x, from.y, 'areaEffect', { x: from.x, y: from.y, radius, kind: 'nova' }, socket);
      for (const npc of Object.values(npcs)) {
        if (npc.isIdlePlayer || npc.health <= 0 || Math.hypot(npc.x - from.x, npc.y - from.y) > radius + npc.radius) continue;
        const angle = Math.atan2(npc.y - from.y, npc.x - from.x);
        npc.vx += Math.cos(angle) * 2;
        npc.vy += Math.sin(angle) * 2;
        expansion.damageNPC(npc, damage, socket.id, from.c.id);
      }
    });

    socket.on('eatFood', (id) => {
      const player = mine(), item = typeof id === 'string' && Object.hasOwn(food, id) && food[id];
      if (!player || !item || !player.creatures.some(c => Math.hypot(c.x - item.x, c.y - item.y) < STRAYED + 100)) return;
      delete food[id];
      player.score++;
      people.tally(player.id, 'eaten');
      expansion.credit(player.name, 1);
      sight.foodWent({ foodId: id, playerId: player.id });
    });

    // One of its creatures died. What it carried, its browser drops; the plankton comes from here
    socket.on('creatureDied', (data) => {
      const player = mine(), c = player?.creatures.find(o => o.id === data?.creatureId);
      if (!c) return;
      player.creatures = player.creatures.filter(o => o !== c);
      expansion.dropFood(c.x, c.y, 'plankton', 30, 60000);
      people.tally(player.id, 'deaths');
      sight.near(c.x, c.y, 'otherCreatureDied', { playerId: player.id, creatureId: c.id, x: c.x, y: c.y }, socket);
      for (const npc of Object.values(npcs)) if (npc.attackTarget === c.id) npc.attackTarget = null;
    });

    // That was the last one: the next life begins from nothing
    socket.on('playerDied', () => {
      const player = mine();
      if (!player) return;
      people.lastOneDied(player);
      for (const npc of Object.values(npcs)) {
        if (npc.provokedBy === socket.id) { npc.provoked = false; npc.provokedBy = null; }
        if (npc.attackTarget === socket.id) npc.attackTarget = null;
      }
    });
  }

  return { register, blow };
};

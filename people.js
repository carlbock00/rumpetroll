// Who is here: whose window is whose, whose creatures are whose, and what stays when they leave.
// Everything belongs to a name, an account's or a guest's. Its creatures are either played
// (in `players`, reported by its browser) or lie asleep in the sea (idle NPCs that anybody
// can raid). Both are saved, so nothing depends on the server or a browser staying up.
const Creature = require('./creature');
const config = require('./config');
const { accounts, saves, stats, oldCreatures, forgetOldCreatures } = require('./db');
const { bucket, addressOf } = require('./gate');
const Motion = require('./public/motion');
const Structures = require('./public/structures');
const Idling = require('./public/idling');
const Base = require('./public/base');

const HOUR = 3600000;
const HIDDEN_FOR = 3000;              // A hidden tab stands still. After this long its creatures fall asleep
const SLEEP_LIMIT = 48 * HOUR;        // Then the sleepers leave the sea. They stay saved
const GUEST_SLEEP_LIMIT = 2 * HOUR;
const GUEST_KEPT = 8 * 24 * HOUR;     // Then a guest's colony is forgotten
const SAVE_EVERY = 5000, SLEEPERS_SAVED_IN = 15; // Seconds for a round of all sleepers
const MOST_REGIONS = 30000;           // Of the explored map
const OLDEST = 500;                   // News of a creature can say it was so this long ago, in ms
const GAINS = 0.06;                   // Speed a creature can gain in a step of its browser by swimming
const LONGEST_LINE = 150;             // What a slow line is made up for, one way: see strike() in combat.js
const FASTEST = 800, LEAP = 2500;     // Pixels a second a creature can keep up, about twice what any does, and at once

module.exports = function createPeople(ctx) {
  const { io, players, npcs } = ctx;
  const windows = new Map(); // name → its open windows (sockets); one plays, the others watch
  const playedByHand = new Set(); // Names of those who have pressed something since the server started
  const maps = new Map();    // name → what it has explored, while it is here
  const issued = new Map();  // guest number → when, for those who have not connected yet

  const playerOf = (name) => Object.values(players).find(p => p.name === name) || null;
  const socketsOf = (name) => [...(windows.get(name) || [])];
  const tell = (name, event, data) => { for (const s of socketsOf(name)) s.emit(event, data); };
  const coloniesAsleep = () => new Set(Object.values(npcs).filter(n => n.isIdlePlayer && !n.isWild).map(n => n.ownerName)).size;
  const sleepersOf = (name) => Object.values(npcs).filter(n => n.isIdlePlayer && n.ownerName === name);

  // ---------- Names ----------
  function newGuestNumber() {
    const now = Date.now();
    for (const [n, at] of issued) if (now - at > HOUR) issued.delete(n);
    for (let tries = 0; ; tries++) {
      const from = 1000 * 10 ** Math.floor(tries / 30); // More digits once it gets crowded
      const n = from + Math.floor(Math.random() * 9 * from), name = `Guest ${n}`;
      if (issued.has(n) || windows.has(name) || saves.has(name)) continue;
      issued.set(n, now);
      return n;
    }
  }
  // Who a session is. Browsers without cookies are guests for as long as they stay connected
  function identify(session) {
    const user = accounts.ofSession(session);
    if (user) return { userId: user.id, name: user.username, isAdmin: accounts.isAdmin(user) };
    return { userId: 0, name: `Guest ${session?.guest || newGuestNumber()}`, isGuest: true };
  }
  const mayCheat = (me) => config.cheats || !!me?.isAdmin;
  const isFree = (player) => mayCheat(io.sockets.sockets.get(player.id)?.data.me); // Of all limits
  const about = (me) => ({ name: me.name, isGuest: !!me.isGuest, isAdmin: !!me.isAdmin, cheats: mayCheat(me) });

  // ---------- Coming and going ----------
  const STILL_THERE = 1500; // The window that plays has this long to answer when another one opens

  // A page from before the last update is told to load again. Not over and over, should something on the way keep the old one
  const outdated = new Map(); // name or address → when it was told so
  function isOutdated(socket, { name }) {
    if (!config.online || socket.handshake.auth?.version === ctx.version) return false;
    const now = Date.now(), keys = [[name, 2], [`at ${addressOf(socket.request)}`, 6]]; // Without cookies everybody is somebody new each time
    if (outdated.size > 4000) outdated.clear();
    return keys.map(([key, most]) => {
      const before = (outdated.get(key) || []).filter(at => now - at < 120000);
      outdated.set(key, [...before, now]);
      return before.length < most;
    }).every(Boolean);
  }

  function arrive(socket) {
    const me = socket.data.me = identify(socket.request.session);
    if (isOutdated(socket, me)) {
      socket.emit('goodbye', { why: 'updated' });
      return void setTimeout(() => socket.disconnect(true), 300);
    }
    if (!windows.has(me.name)) windows.set(me.name, new Set());
    windows.get(me.name).add(socket);
    settle(socket);
  }
  // Plays, or watches what another window plays. One that has gone without a word
  // (a laptop shut, a page reloaded on a bad line) is replaced
  function settle(socket) {
    const { me } = socket.data, playing = playerOf(me.name), old = playing && io.sockets.sockets.get(playing.id);
    if (!playing) return begin(socket);
    if (!old || playing.id === socket.handshake.auth?.was) return takeOver(playing, socket); // The same page, back on a new line
    old.timeout(STILL_THERE).emit('stillThere', (isGone) => {
      if (!socket.connected) return;
      const now = playerOf(me.name);
      if (!now) begin(socket);
      else if (isGone && now.id === old.id) takeOver(now, socket);
      else watch(socket, now);
    });
  }

  // more: isSecondary, or resumed: nothing has happened to the creatures meanwhile
  function greet(socket, player, more) {
    const { name } = player;
    socket.data.watches = !!more.isSecondary;
    socket.emit('init', { id: player.id, you: about(socket.data.me), version: ctx.version, creatures: player.creatures.map(({ line, ...c }) => c), safeFor: ctx.safeFor(name), foes: ctx.foesOf(name), badges: ctx.badgesOf(name), ...more });
    if (!maps.has(name)) maps.set(name, new Set(saves.get('map', name) || []));
    if (maps.get(name).size && !more.resumed) socket.emit('restoreExploredRegions', { regions: [...maps.get(name)] });
    ctx.sight.join(socket);
  }
  // Starts to play in this window: with the creatures this name left, or a new tadpole
  function begin(socket) {
    const me = socket.data.me;
    const { creatures, died } = wake(me);
    const isNew = !creatures.length;
    if (isNew) creatures.push(Creature.clean({ id: socket.id, ...ctx.openWater() }));
    const player = players[socket.id] = {
      id: socket.id, name: me.name, userId: me.userId, isGuest: !!me.isGuest,
      color: '', score: 0, vx: 0, vy: 0, isIdle: false, isInactive: false, isDead: !!died,
      creatures, arrivedAt: Date.now(), lastSeen: Date.now(), tally: {}
    };
    if (isNew) {
      ctx.colonyBegan(me.name);
      ctx.firstMeal(creatures[0]);
    }
    lead(player);
    greet(socket, player, { isNew, died: died || false });
    if (!died) ctx.arrived?.(player);
  }
  const watch = (socket, playing) => greet(socket, playing, { isSecondary: true });
  function takeOver(playing, socket) {
    const old = io.sockets.sockets.get(playing.id);
    handOver(playing, socket);
    greet(socket, playing, { resumed: true });
    old?.disconnect(true);
  }
  // The same player goes on in another window
  function handOver(player, socket) {
    delete players[player.id];
    player.id = socket.id;
    player.isInactive = false;
    players[socket.id] = player;
    socket.data.watches = false;
  }

  function leave(socket) {
    const { me } = socket.data;
    ctx.sight.leave(socket);
    const others = windows.get(me.name);
    others?.delete(socket);
    if (others && !others.size) windows.delete(me.name);
    const player = players[socket.id];
    if (player && others?.size) {
      const [next] = others;
      handOver(player, next);
      tell(me.name, 'primaryChanged', { newPrimaryId: next.id });
      return;
    }
    if (player) player.isDead ? remove(player) : fallAsleep(player);
    if (windows.has(me.name)) return;
    if (me.isGuest && isUntouched(me.name)) return forget(me.name); // Only had a look, or wasn't a person at all
    saveMap(me.name);
    maps.delete(me.name);
  }
  function remove(player) {
    count(player, true);
    delete players[player.id];
  }

  // ---------- Asleep in the sea ----------
  // A colony nobody would miss: one plain tadpole that has not eaten yet. Or it has, but only by drifting about: many of
  // those who look at a new address are programs, and never press anything
  function isUntouched(name) {
    const [c, ...more] = sleepersOf(name);
    return !!c && !more.length && c.type === 'tadpole' && !c.healthLevel && !c.strengthLevel && !c.capacityLevel && !c.perks.length && !Object.keys(c.items).length &&
      (playedByHand.has(name) ? !c.food && ctx.xpOf(name) === 0 : ctx.levelOf({ name }) === 1);
  }

  // creatures: cleaned up
  // They stay around the spot they were left at (home), see public/idling.js
  function putInSea(name, creatures, since, isGuest) {
    const now = Date.now(), key = `${name.replace(/\W/g, '_')}_${since.toString(36)}`;
    creatures.forEach((c, i) => {
      const id = `idle_${key}_${i}`, mates = c.body ? creatures.filter(o => o.body?.id === c.body.id) : [c];
      npcs[id] = {
        ...c, id, originalCreatureId: c.id, name, ownerName: name, isIdlePlayer: true, isGuest: !!isGuest, asleepSince: since,
        home: Idling.settle(c, mates, Structures.speedOf, (o) => o.hasProtector, Base.bubbleOf(c, creatures)), // Protectors stand still
        health: Math.max(1, c.health), perks: c.perks || [], items: c.items || {},
        cellSpeedBonus: Creature.speedBonus(c), color: '#a0a0a0', vx: 0, vy: 0, lastHit: 0, lastAttack: 0, lastMoveTime: now,
        moveTarget: null, targetChangeTime: now, provoked: false, provokedBy: null, attackTarget: null,
        chaseEnergy: 100, maxChaseEnergy: 100, isTired: false, tiredStartTime: 0, isSprinting: false
      };
    });
  }
  function fallAsleep(player) {
    const { name } = player, now = Date.now();
    remove(player);
    for (const n of sleepersOf(name)) delete npcs[n.id];
    const creatures = Creature.cleanAll(player.creatures.map(Creature.forSaving)), bare = player.creatures.filter(c => c.bare).map(c => c.id);
    putInSea(name, creatures, now, player.isGuest);
    for (const n of sleepersOf(name)) if (bare.includes(n.originalCreatureId)) Object.assign(n, { bare: true, bareUntil: now + Base.OUTLAW });
    keep(name, creatures, now);
  }
  // asleep: since when, or 0 while they are played
  const keep = (name, creatures, asleep) => saves.put('colony', name, { asleep, creatures: creatures.map(Creature.forSaving) });
  const asCreatures = (sleepers) => Creature.cleanAll(sleepers.map(n => ({ ...n, id: n.originalCreatureId || n.id })));
  const atHome = (sleepers) => asCreatures(sleepers).map((c, i) => ({ ...c, x: sleepers[i].home.x, y: sleepers[i].home.y })); // For saving: they don't stray, however often the server starts

  // The creatures a name left behind, taken out of the sea. died: they were all killed meanwhile, and how
  function wake(me) {
    const asleep = sleepersOf(me.name);
    const saved = saves.get('colony', me.name);
    let creatures = asCreatures(asleep);
    for (const n of asleep) delete npcs[n.id];
    if (!creatures.length && saved?.died) return { creatures: [], died: saved.died };
    if (!creatures.length) creatures = Creature.cleanAll(saved ? saved.creatures : me.userId && oldCreatures(me.userId));
    if (me.userId) forgetOldCreatures(me.userId);
    return { creatures };
  }

  // One of the sleepers was killed. Only with the last of them the colony is lost
  function sleeperDied(npc) {
    const name = npc.ownerName, left = sleepersOf(name);
    if (left.length) return keep(name, atHome(left), npc.asleepSince || Date.now());
    const user = accounts.byName(name);
    if (user) stats.add(user.id, { deaths: 1 }, { level: ctx.levelOf({ name }) });
    forgetMap(name);
    const died = ctx.colonyLost(name) || true;
    saves.put('colony', name, { died }); // Until its owner has read it, see startAgain
    tell(name, 'diedWhileInactive', died);
  }

  // The last creature of somebody who is playing was killed. The highest level stays in the account's numbers
  function lastOneDied(player) {
    count(player, true);
    player.isDead = true;
    saves.drop('colony', player.name);
    forgetMap(player.name);
    ctx.colonyLost(player.name);
  }
  // What a colony has explored is gone with it
  function forgetMap(name) {
    maps.get(name)?.clear();
    saves.drop('map', name);
  }

  // After a start: whoever was here lately lies in the sea again
  function restore() {
    const now = Date.now();
    let n = 0;
    for (const [name, saved] of saves.all('colony')) {
      const isGuest = name.startsWith('Guest '), limit = isGuest ? GUEST_SLEEP_LIMIT : SLEEP_LIMIT;
      if (!saved.creatures || now - (saved.asleep || now) > limit) continue;
      const since = saved.asleep || now;
      if (!saved.asleep) keep(name, Creature.cleanAll(saved.creatures), since);
      putInSea(name, Creature.cleanAll(saved.creatures), since, isGuest);
      n++;
    }
    console.log(`${n} colonies asleep in the sea`);
  }

  // ---------- What the browser tells ----------
  // The first creature stands for the player where only one position or type is asked for
  function lead(player) {
    const c = player.creatures[0];
    if (!c) return;
    Object.assign(player, { type: c.type, radius: c.radius, health: c.health, maxHealth: c.maxHealth, food: c.food, angle: c.angle });
    if (!Number.isFinite(player.x)) Object.assign(player, { x: c.x, y: c.y });
  }
  // Nobody gets across the sea in one leap. New creatures appear next to old ones
  function canBeThere(player, creatures, known) {
    if (!config.online || isFree(player)) return true;
    let farthest = 0;
    for (const c of creatures) {
      const before = known.get(c.id);
      const from = before ? [before] : [...known.values()];
      if (before !== c) farthest = Math.max(farthest, Math.min(...from.map(o => Math.hypot(o.x - c.x, o.y - c.y))));
    }
    return (player.mayMove ||= bucket(FASTEST, LEAP))(farthest);
  }
  // Between two reports its creatures go on as they did. time: of this step of the sea
  function moveOn(player, time) {
    const isGoing = ({ line }) => !!line && (line.vx !== 0 || line.vy !== 0 || line.ax !== 0 || line.ay !== 0);
    for (const c of player.creatures) if (isGoing(c)) Object.assign(c, Motion.onLine(c.line, time));
    if (isGoing(player)) Object.assign(player, Motion.onLine(player.line, time));
  }
  // Something was there when its browser said so, by our clock. By now it is a little further on
  function put(thing, { s, ax, ay }) {
    const time = performance.now(), at = Number.isFinite(s) ? Math.min(time, Math.max(time - OLDEST, s)) : time;
    const gains = Motion.swims(Number.isFinite(ax) ? ax : 0, Number.isFinite(ay) ? ay : 0, GAINS);
    thing.line = Motion.lineOf(thing.x, thing.y, thing.vx || 0, thing.vy || 0, ...gains, at, Motion.PICTURE);
    return Object.assign(thing, Motion.onLine(thing.line, time));
  }

  // ids: all its creatures in order, if that changed. c: what is new about each. s: when that was so
  function report(player, data) {
    if (!data || typeof data !== 'object' || player.isDead) return true;
    const known = new Map(player.creatures.map(c => [c.id, c]));
    const news = new Map((Array.isArray(data.c) ? data.c : []).slice(0, Creature.MOST_CREATURES).map(r => [r?.id, r]));
    const ids = Array.isArray(data.ids) ? [...new Set(data.ids)].slice(0, Creature.MOST_CREATURES) : [...known.keys()];
    let complete = true;
    const creatures = ids.map(id => {
      const before = known.get(id), told = news.get(id);
      const now = told ? Creature.clean(told, before) : before;
      if (told && now && (!now.line || 'x' in told || 'y' in told)) put(now, { s: data.s, ax: told.ax, ay: told.ay });
      if (!now) complete = false;
      return now || before;
    }).filter(Boolean);
    if (creatures.length && !canBeThere(player, creatures, known)) {
      greet(io.sockets.sockets.get(player.id), player, {}); // Back to where they were
      return true;
    }
    if (creatures.length) player.creatures = creatures;
    player.lastSeen = Date.now();
    lead(player);
    return complete;
  }

  function register(socket) {
    const mine = () => players[socket.id];
    socket.on('touched', () => playedByHand.add(socket.data.me.name));
    // Its creature closest to an enemy, many times a second: what wild creatures go by
    socket.on('move', (data) => {
      const player = mine();
      if (!player || ![data?.x, data?.y].every(Number.isFinite)) return;
      const nearest = player.creatures.reduce((best, c) => Math.min(best, Math.hypot(c.x - data.x, c.y - data.y)), Infinity);
      if (nearest > 1500 && !mayCheat(socket.data.me)) return;
      const speed = (v) => (Number.isFinite(v) ? Math.max(-60, Math.min(60, v)) : 0);
      put(Object.assign(player, { x: data.x, y: data.y, vx: speed(data.vx), vy: speed(data.vy), lastSeen: Date.now(), isInactive: false }), data);
    });
    // What time it is here. trip: how long the quickest of its questions so far took, there and back
    socket.on('clock', (trip, answer) => {
      if (typeof answer === 'function') answer(Math.round(performance.now() * 10) / 10);
      const player = mine();
      if (player && Number.isFinite(trip)) Object.assign(player, { trip: Math.max(0, Math.min(9999, trip)), lag: Math.max(0, Math.min(LONGEST_LINE, trip / 2)) });
    });
    socket.on('report', (data) => {
      const player = mine();
      if (player && !report(player, data)) socket.emit('reportAll');
    });
    socket.on('playerInactive', (data) => {
      const player = mine();
      if (!player || windows.get(player.name)?.size > 1) return; // Another window of the same player is open
      report(player, data);
      player.isInactive = true;
      player.hiddenSince = Date.now();
    });
    socket.on('playerActive', () => {
      const player = mine();
      if (player) player.isInactive = false;
      else if (!socket.data.watches) {
        settle(socket);
      }
    });
    // Somebody whose colony is gone begins anew
    socket.on('startAgain', () => {
      const { name } = socket.data.me, player = playerOf(name);
      if (player && !(player.isDead && player.id === socket.id)) return;
      if (player) remove(player);
      if (saves.get('colony', name)?.died) saves.drop('colony', name);
      begin(socket);
    });
    // Newly explored parts of the map
    socket.on('syncExploredRegions', (data) => {
      const map = maps.get(socket.data.me.name);
      if (!map || !Array.isArray(data?.regions)) return;
      for (const key of data.regions.slice(0, MOST_REGIONS)) {
        if (map.size >= MOST_REGIONS) break;
        if (typeof key === 'string' && /^-?\d{1,5},-?\d{1,5}$/.test(key)) map.add(key);
      }
    });
    socket.on('disconnect', () => leave(socket));
  }

  // ---------- Saving ----------
  function saveMap(name) {
    const map = maps.get(name);
    if (map?.size && !(name.startsWith('Guest ') && !saves.has(name))) saves.put('map', name, [...map]);
  }
  // Adds what a player did since the last time to its account's numbers
  function count(player, isLast) {
    const now = Date.now();
    if (!isLast && now - (player.countedAt || player.arrivedAt) < 30000) return;
    const seconds = (now - (player.countedAt || player.arrivedAt)) / 1000;
    player.countedAt = now;
    if (player.userId) stats.add(player.userId, { ...player.tally, seconds }, { level: ctx.levelOf(player), creatures: player.creatures.length });
    player.tally = {};
  }
  // Somebody looks at its numbers: up to now, not up to half a minute ago
  function countNow(name) {
    const player = playerOf(name);
    if (player && !player.isDead && Date.now() - (player.countedAt || 0) > 5000) count(player, true);
  }
  function tally(playerId, what, n = 1) {
    const player = players[playerId];
    if (!player) return;
    player.tally[what] = (player.tally[what] || 0) + n;
    ctx.counted(player.name, what, n);
  }

  function saveAll() {
    saves.together(() => {
      for (const p of Object.values(players)) {
        if (!p.isDead && !(p.isGuest && Date.now() - p.arrivedAt < 30000)) keep(p.name, p.creatures, 0);
        count(p);
      }
    });
  }
  let round = []; // Sleepers still to be saved in this round: [name, creatures]
  let share = 1;
  function saveSomeSleepers(all) {
    if (!round.length || all) {
      const groups = new Map();
      for (const n of Object.values(npcs)) if (n.isIdlePlayer && !n.isWild) groups.has(n.ownerName) ? groups.get(n.ownerName).push(n) : groups.set(n.ownerName, [n]);
      round = [...groups.keys()];
      share = Math.ceil(round.length / SLEEPERS_SAVED_IN);
    }
    const names = round.splice(0, all ? Infinity : share);
    if (names.length) saves.together(() => names.forEach(name => {
      const asleep = sleepersOf(name);
      if (asleep.length) keep(name, atHome(asleep), asleep[0].asleepSince);
    }));
  }
  setInterval(saveAll, SAVE_EVERY);
  setInterval(saveSomeSleepers, 1000);
  setInterval(() => { for (const name of maps.keys()) saveMap(name); }, 60000);
  setInterval(() => {
    const now = Date.now();
    for (const player of Object.values(players)) {
      if (player.isInactive && now - player.hiddenSince > HIDDEN_FOR && !player.isDead) fallAsleep(player);
    }
    for (const n of Object.values(npcs)) {
      if (n.isIdlePlayer && now - n.asleepSince > (n.isGuest ? GUEST_SLEEP_LIMIT : SLEEP_LIMIT)) delete npcs[n.id];
    }
  }, 1000);
  setInterval(() => {
    for (const name of saves.oldGuests(Date.now() - GUEST_KEPT)) if (!windows.has(name)) forget(name);
  }, HOUR);

  // Before the server stops
  function close() {
    for (const player of Object.values(players)) {
      count(player, true);
      if (!player.isDead) keep(player.name, player.creatures, Date.now());
    }
    saveSomeSleepers(true);
    for (const name of maps.keys()) saveMap(name);
  }

  // ---------- Accounts change ----------
  // Everything that belonged to one name now belongs to another
  function rename(from, to, me) {
    if (from === to) return;
    const player = playerOf(from);
    saves.rename(from, to);
    for (const n of sleepersOf(from)) Object.assign(n, { name: to, ownerName: to, isGuest: false });
    if (maps.has(from)) { maps.set(to, maps.get(from)); maps.delete(from); }
    if (windows.has(from)) { windows.set(to, windows.get(from)); windows.delete(from); }
    if (player) Object.assign(player, { name: to, userId: me.userId, isGuest: false });
    ctx.renamed(from, to);
    for (const s of socketsOf(to)) {
      s.data.me = me;
      s.emit('you', about(me));
    }
  }
  // Closes the windows of a name, or some of them. why: told to them ('banned', 'deleted' or 'loggedOut')
  function dismiss(name, why, which = () => true) {
    for (const s of socketsOf(name).filter(which)) {
      s.emit('goodbye', { why });
      s.disconnect(true);
    }
  }
  // Nothing of it is left
  function forget(name, why = 'deleted') {
    dismiss(name, why);
    for (const n of sleepersOf(name)) delete npcs[n.id];
    saves.dropAll(name);
    playedByHand.delete(name);
    ctx.forgotten(name);
  }

  return { arrive, register, moveOn, restore, close, putInSea, atHome, identify, newGuestNumber, mayCheat, isFree, about, playerOf, socketsOf, tell, sleepersOf, coloniesAsleep, sleeperDied, lastOneDied, tally, countNow, rename, dismiss, forget, isHere: (name) => windows.has(name) && !!playerOf(name) };
};

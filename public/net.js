// The line to the server. Our own creatures live here in the browser, and we report what
// is new about them. Everything else in the sea we only get to know as far as our creatures
// can see (sight.js on the server). Loaded before game.js, sharing its scope.
const socket = io({ autoConnect: false, auth: (give) => give({ was: playedOn }) });
let myId = null;               // Of the player: the connection that plays
let playedOn = null;           // The connection this page last played on
let isOnline = false;          // Connected, and the server has told us who we are
let isSecondaryWindow = false; // Another window plays these creatures, this one looks on
let gameVersion = null;        // Changes with every new version of the game

let players = {};              // Others in sight: id → { id, name, creatures }
const strangers = {};          // Their creatures: id → creature
let mirrored = null;           // Ourselves, as another window plays us

const isPlaying = () => isOnline && !isDead && !isSecondaryWindow && !document.hidden;

// ---------- Notices ----------
const noticeBox = document.getElementById('notice');
function showNotice(text) {
  noticeBox.textContent = text;
  noticeBox.classList.toggle('hidden', !text);
}

// ---------- Coming and going ----------
let lostTimer = 0;
socket.on('disconnect', (reason) => {
  isOnline = false;
  if (isSwitching || reason === 'io server disconnect') return; // We asked for it, or were told why
  clearTimeout(lostTimer);
  lostTimer = setTimeout(() => showNotice('Connection lost. Trying again…'), 700);
});
socket.on('connect_error', () => {
  showNotice('No connection. Trying again…');
  if (!socket.active) setTimeout(() => socket.connect(), 5000); // Turned away at the door. Otherwise it tries again by itself
});
// Another window asks whether this one is still there
socket.on('stillThere', (answer) => answer());
socket.on('goodbye', ({ why }) => {
  if (isSwitching) return;
  if (why === 'banned') return showNotice('This account has been closed for a while.');
  if (why === 'kicked') return showNotice('You have been sent away by a moderator.');
  location.reload(); // Logged in or out elsewhere
});
// The window that played was closed: start this one again, as the one that plays
socket.on('primaryChanged', ({ newPrimaryId }) => {
  if (isSecondaryWindow && newPrimaryId === socket.id) location.reload();
});

function takeIdentity(you) {
  const isOther = me.name && you.name !== me.name;
  me = you;
  document.body.classList.toggle('may-cheat', me.cheats);
  showWho();
  return isOther;
}
// Signed up, or took another name: the same colony goes on
socket.on('you', (you) => {
  if (colonyLoadedFor === me.name) colonyLoadedFor = you.name;
  if (currentUser) currentUser.username = you.name;
  takeIdentity(you);
});

socket.on('init', ({ id, you, version, creatures, isNew, isSecondary, resumed, died }) => {
  if (gameVersion && version !== gameVersion) return location.reload();
  gameVersion = version;
  clearTimeout(lostTimer);
  showNotice(isSecondary ? 'Only watching: you are playing in another window' : '');
  myId = id;
  isOnline = true;
  if (takeIdentity(you) || isSwitching) { // Somebody else's colony
    isDead = false;
    deathScreen.classList.add('hidden');
    myTadpoles = [];
    exploredRegions.clear();
    forgetColony();
  }
  isSwitching = false;
  isSecondaryWindow = !!isSecondary;
  if (!isSecondary) playedOn = socket.id;
  serverKnows.clear();
  if (died) return showDeath('You Died While Inactive', 'The last of your creatures was killed while you were away.');
  if (document.hidden && !isSecondary) socket.emit('playerInactive'); // Opened in the background
  if (isDead || (resumed && myTadpoles.length)) return; // Nothing has happened to them meanwhile

  wakeUpWith(creatures);
  if (isNew) {
    tutorialState.startPos = { x: myTadpoles[0].x, y: myTadpoles[0].y };
    checkTutorialTriggers();
  }
});
socket.on('diedWhileInactive', () => showDeath('You Died While Inactive', 'The last of your creatures was killed while you were away.'));

// Our creatures as the server kept them, while this page was gone, hidden or cut off. Those we
// still have go on where they are now; those that are gone were killed
const LOOKS = { tadpole: '#FFFFFF', cell: '#4a5f7f', bacteria: '#7fbf7f' };
const plain = () => ({ // What the server leaves out because there is nothing to say
  angle: 0, food: 0, atp: 0, items: {}, perks: [], lines: [], body: null, group: null, job: null,
  healthLevel: 0, strengthLevel: 0, capacityLevel: 0, cellHealthLevel: 0, cellStrengthLevel: 0, cellCapacityLevel: 0, cellSpeedLevel: 0,
  hasProtector: false, hasSword: false, hasCellTail: false, isFarming: false, isHibernating: false, isSplitting: false, isTransforming: false
});
function wakeUpWith(records) {
  const before = new Map(myTadpoles.map(t => [t.id, t]));
  myTadpoles = records.map(record => {
    const known = before.get(record.id);
    const { x, y, type } = record;
    if (known && known.type === type) return Object.assign(known, plain(), record, { renderX: x, renderY: y, vx: 0, vy: 0 });
    const tad = {
      ...plain(), ...record, name: me.name, color: LOOKS[type], vx: 0, vy: 0, renderX: x, renderY: y, wiggleOffset: Math.random() * Math.PI * 2, lastHit: 0, lastAttack: 0
    };
    if (type === 'tadpole') initializeTadpole(tad);
    else if (tad.hasCellTail) initializeCellTail(tad);
    return tad;
  });
  moveTarget = attackTarget = null;
  for (const id of selectedTadpoles) if (!myTadpoles.some(t => t.id === id)) selectedTadpoles.delete(id);
  if (!selectedTadpoles.size) selectedTadpoles.add(myTadpoles[0].id);
  if (!before.size) initializeParticles(myTadpoles[0].x, myTadpoles[0].y);
  updateSelectionCount();
}

// A second window shows the same creatures as the first, gliding after their news
function mirrorCreatures(list) {
  const count = myTadpoles.length;
  myTadpoles = list.map((seen, i) => {
    let tad = myTadpoles.find(t => t.id === seen.id) || (i === 0 && myTadpoles[0]);
    if (!tad) {
      tad = { x: seen.x, y: seen.y, lastHit: 0, lastAttack: 0 };
      initializeTadpole(tad);
    }
    if (selectedTadpoles.delete(tad.id)) selectedTadpoles.add(seen.id);
    const { x, y } = tad, near = Math.hypot(seen.x - x, seen.y - y) < 200;
    Object.assign(tad, seen, { name: me.name, color: LOOKS[seen.type] });
    if (near) Object.assign(tad, { x: x + (seen.x - x) * 0.3, y: y + (seen.y - y) * 0.3 });
    else Object.assign(tad, { renderX: seen.x, renderY: seen.y });
    return tad;
  });
  if (myTadpoles.length !== count) updateSelectionCount();
}

// ---------- What we tell about our own ----------
const TOLD = ['type', 'x', 'y', 'vx', 'vy', 'angle', 'radius', 'health', 'food', 'atp', 'act', 'items', 'perks', 'body', 'lines', 'group', 'job',
  'healthLevel', 'strengthLevel', 'capacityLevel', 'cellHealthLevel', 'cellStrengthLevel', 'cellCapacityLevel', 'cellSpeedLevel',
  'hasProtector', 'hasSword', 'hasCellTail', 'canHibernate', 'isFarming'];
const ONE_DECIMAL = ['x', 'y', 'health'];
const serverKnows = new Map(); // creature id → what the server knows of it
let knownOrder = '';

function report() {
  if (!isPlaying() || !socket.connected || !myTadpoles.length) return;
  const c = [], order = myTadpoles.map(t => t.id);
  for (const tad of myTadpoles) {
    if (!serverKnows.has(tad.id)) serverKnows.set(tad.id, {});
    const known = serverKnows.get(tad.id), news = { id: tad.id };
    for (const key of TOLD) {
      let value = (key === 'act' ? Cells.report(tad) : tad[key]) ?? null; // act: dividing, sleeping...: others see it too
      if (typeof value === 'number') value = ONE_DECIMAL.includes(key) ? Math.round(value * 10) / 10 : Math.round(value * 100) / 100;
      const mark = value && typeof value === 'object' ? JSON.stringify(value) : value;
      if (known[key] === mark) continue;
      known[key] = mark;
      news[key] = value;
    }
    if (Object.keys(news).length > 1) c.push(news);
  }
  for (const id of serverKnows.keys()) if (!order.includes(id)) serverKnows.delete(id);
  const isReordered = order.join() !== knownOrder;
  knownOrder = order.join();
  if (c.length || isReordered) socket.emit('report', isReordered ? { ids: order, c } : { c });
}
const syncCreaturesToServer = report; // Right away, when something important has changed
socket.on('reportAll', () => { serverKnows.clear(); knownOrder = ''; report(); });

// Wild creatures go by the one of ours that is closest to any of them
function reportPosition() {
  let closest = myTadpoles[0], best = Infinity;
  for (const npc of Object.values(npcs)) {
    if (npc.isIdlePlayer) continue;
    for (const tad of myTadpoles) {
      const dist = Math.hypot(tad.x - npc.x, tad.y - npc.y);
      if (dist < best) { best = dist; closest = tad; }
    }
  }
  const { x, y, vx, vy } = closest, tenth = (n) => Math.round(n * 10) / 10, hundredth = (n) => Math.round(n * 100) / 100;
  socket.emit('move', { x: tenth(x), y: tenth(y), vx: hundredth(vx), vy: hundredth(vy) });
}

// Newly explored parts of the map
let mapNews = [];
function explore(region) {
  if (exploredRegions.has(region)) return;
  exploredRegions.add(region);
  mapNews.push(region);
}
socket.on('restoreExploredRegions', ({ regions }) => { for (const region of regions) exploredRegions.add(region); });

let positionAt = 0, reportAt = 0, mapAt = 0;
function tellServer(now) {
  if (!isPlaying() || !myTadpoles.length) return;
  if (now - positionAt > 50) { positionAt = now; reportPosition(); }
  if (now - reportAt > 200) { reportAt = now; report(); }
  if (now - mapAt > 5000 && mapNews.length) {
    mapAt = now;
    socket.emit('syncExploredRegions', { regions: mapNews.splice(0) });
  }
}

// A hidden tab stands still. Its creatures fall asleep in the sea, and wake up when we look again
document.addEventListener('visibilitychange', () => {
  if (!isOnline || isSecondaryWindow) return;
  if (document.hidden) report();
  socket.emit(document.hidden ? 'playerInactive' : 'playerActive');
});
addEventListener('pagehide', report);

// ---------- What we see ----------
const NPC = 0, PLAYER = 1, CREATURE = 2;
const inSight = new Map(); // The server's short number for a thing → { kind, thing }

socket.on('sight', ({ r, a = [], m = [], t = [], c = [], g = [], f = [], e = [] }) => {
  const now = Date.now();
  if (r) for (const n of [...inSight.keys()]) lose(n);
  if (r) food = {};
  for (const n of g) lose(n);
  for (const [n, kind, thing] of a) appear(n, kind, thing, now);
  for (let i = 0; i < m.length; i += 5) {
    const npc = inSight.get(m[i])?.thing;
    if (npc) moveNpc(npc, m[i + 1], m[i + 2], m[i + 3], m[i + 4], now);
  }
  for (let i = 0; i < t.length; i += 4) {
    const creature = inSight.get(t[i])?.thing;
    if (creature) Object.assign(creature, { x: t[i + 1], y: t[i + 2], angle: t[i + 3] });
  }
  for (const [n, news, dropped] of c) change(n, news, dropped, now);
  for (const item of f) food[item.id] = item.vent ? { ...item, goneAt: now + item.ttl } : item;
  for (const id of e) delete food[id];
  if (isSecondaryWindow && mirrored?.creatures.length) mirrorCreatures(mirrored.creatures);
});

function appear(n, kind, thing, now) {
  inSight.set(n, { kind, thing });
  if (kind === PLAYER) {
    thing.creatures = [];
    if (thing.id === myId) mirrored = thing;
    else players[thing.id] = thing;
  } else if (kind === CREATURE) {
    const owner = inSight.get(thing.of)?.thing;
    if (!owner) return;
    Object.assign(thing, { playerId: owner.id, name: owner.name });
    owner.creatures.push(thing);
    owner.creatures.sort((a, b) => (a.i || 0) - (b.i || 0));
    if (owner !== mirrored) strangers[thing.id] = thing;
  } else {
    Object.assign(thing, { renderX: thing.x, renderY: thing.y, heardAt: now, spawnTime: now, wiggleOffset: Math.random() * Math.PI * 2 });
    delete thing.attackLungeTime; // That was before
    if (thing.type === 'tadpole') initializeTadpole(thing);
    else if (thing.type === 'cell') {
      thing.angle = 0;
      if (thing.hasCellTail) initializeCellTail(thing);
    }
    npcs[thing.id] = thing;
  }
}

function moveNpc(npc, x, y, vx, vy, now) {
  const isFar = Math.hypot(x - npc.x, y - npc.y) > 500;
  Object.assign(npc, { x, y, vx, vy, heardAt: now });
  if (isFar) Object.assign(npc, { renderX: x, renderY: y });
}
// Between two messages it goes on as it did. Every physics step
function driftOn(npc, now) {
  if (now - npc.heardAt > 500) return;
  npc.x += npc.vx * 0.5; // The server's steps are twice as long
  npc.y += npc.vy * 0.5;
}

function change(n, news, dropped = [], now) {
  const { kind, thing } = inSight.get(n) || {};
  if (!thing) return;
  if (kind === NPC && news.attackLungeTime) news.attackLungeTime = now; // Clocks differ
  Object.assign(thing, news);
  for (const key of dropped) key === 'health' ? (thing.health = 0) : delete thing[key];
  if (kind === PLAYER) for (const c of thing.creatures) c.name = thing.name;
  if (kind === CREATURE && 'i' in news) players[thing.playerId]?.creatures.sort((a, b) => (a.i || 0) - (b.i || 0));
}

// Out of sight, or gone
function lose(n) {
  const { kind, thing } = inSight.get(n) || {};
  inSight.delete(n);
  if (kind === NPC) {
    delete npcs[thing.id];
    if (attackTarget === thing) attackTarget = null;
  } else if (kind === PLAYER) {
    delete players[thing.id];
    if (mirrored === thing) mirrored = null;
  } else if (kind === CREATURE) loseStranger(thing);
}
function loseStranger(creature) {
  const owner = players[creature.playerId] || mirrored;
  if (owner) owner.creatures = owner.creatures.filter(c => c !== creature);
  if (strangers[creature.id] === creature) delete strangers[creature.id];
  if (attackTarget === creature) attackTarget = null;
}

// Once everything is loaded
const goOnline = () => checkSession().then(() => socket.connect());

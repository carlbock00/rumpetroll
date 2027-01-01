// The line to the server. Our own creatures live here in the browser, and we report what
// is new about them. Everything else in the sea we only get to know as far as our creatures
// can see (sight.js on the server). Loaded before game.js, sharing its scope.
// One open line from the start. Only where that is not possible it asks again and again
// Online, the version stands in the address of every script. A phone may bring back a page from long ago, which has to notice
const PAGE_VERSION = new URL(document.currentScript.src).searchParams.get('v');
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true, auth: (give) => give({ was: playedOn, version: PAGE_VERSION }) });
let myId = null;               // Of the player: the connection that plays
let playedOn = null;           // The connection this page last played on
let isOnline = false;          // Connected, and the server has told us who we are
let isSecondaryWindow = false; // Another window plays these creatures, this one looks on
let gameVersion = PAGE_VERSION; // Changes with every new version of the game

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

// ---------- What time it is on the server ----------
// All news says when it was so, by the server's clock (public/motion.js)
const clock = Motion.createClock();
let asks = 0, askedAt = 0;
function askTime(now) {
  if (!socket.connected || now - askedAt < (asks < 8 ? 150 : 2500)) return;
  askedAt = now;
  asks++;
  const asked = performance.now();
  socket.emit('clock', clock.trip, (there) => clock.answer(asked, there));
}
socket.on('connect', () => { // It may have started again, and its clock with it
  clock.forget();
  asks = askedAt = 0;
});

// How good the line is, for whoever writes /ping
async function showPing() {
  const trips = clock.trips.sort((a, b) => a - b), ms = (n) => `${Math.round(n)} ms`;
  const { busy, held } = await fetch('/healthz').then(answer => answer.json()).catch(() => ({}));
  announce(`Line: ${ms(trips[trips.length >> 1] || 0)} there and back, up to ${ms(trips.at(-1) || 0)} (${socket.io.engine.transport.name}). Server: ${busy ?? '?'}% busy, held up for ${ms(held || 0)} at most`, 'base');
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

socket.on('init', ({ id, you, version, creatures, isNew, isSecondary, resumed, died, safeFor, foes, badges }) => {
  if (gameVersion && version !== gameVersion && sessionStorage.getItem('loadedFor') !== version) { // Once: if that doesn't help, better an old page than none
    sessionStorage.setItem('loadedFor', version);
    return location.reload();
  }
  gameVersion = version;
  clearTimeout(lostTimer);
  showNotice(isSecondary ? 'Only watching: you are playing in another window' : '');
  myId = id;
  isOnline = true;
  if (takeIdentity(you) || isSwitching) { // Somebody else's colony
    isDead = false;
    deathScreen.classList.add('hidden');
    Farewell.close();
    myTadpoles = [];
    exploredRegions.clear();
    forgetColony();
  }
  const isAnew = isSwitching && isNew && !died; // The last colony is gone, here is the next one
  isSwitching = false;
  isSecondaryWindow = !!isSecondary;
  Safety.setSafeFor(safeFor, isAnew, foes);
  Badges.hear(badges);
  if (!isSecondary) playedOn = socket.id;
  tellAll();
  if (died) return showDeath(died); // While nobody was here
  if (document.hidden && !isSecondary) socket.emit('playerInactive'); // Opened in the background
  if (isDead || (resumed && myTadpoles.length)) return; // Nothing has happened to them meanwhile

  wakeUpWith(creatures);
});
socket.on('diedWhileInactive', (died) => showDeath(died));

// Our creatures as the server kept them, while this page was gone, hidden or cut off. Those we
// still have go on where they are now; those that are gone were killed
const LOOKS = { tadpole: '#FFFFFF', cell: '#4a5f7f', bacteria: '#7fbf7f' };
const plain = () => ({ // What the server leaves out because there is nothing to say
  goes: null, route: null, angle: 0, food: 0, atp: 0, items: {}, perks: [], lines: [], outs: [], cargo: [], filters: [], body: null, group: null, job: null,
  healthLevel: 0, strengthLevel: 0, capacityLevel: 0, cellHealthLevel: 0, cellStrengthLevel: 0, cellCapacityLevel: 0, cellSpeedLevel: 0, jobLevel: 0,
  ebb: 0, circle: undefined, span: 0, bare: false, // circle: not known yet. Until then its health is that of one with a bubble
  guards: null, gathers: null, hasProtector: false, hasSword: false, hasCellTail: false, isFarming: false, isHibernating: false, isSplitting: false, isTransforming: false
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
  Journeys.goOn();
  for (const id of selectedTadpoles) if (!myTadpoles.some(t => t.id === id)) selectedTadpoles.delete(id);
  if (!selectedTadpoles.size) selectedTadpoles.add(myTadpoles[0].id);
  if (!before.size) {
    const { x, y } = myTadpoles[0];
    initializeParticles(x, y);
    Object.assign(camera, { x, y, targetX: x, targetY: y });
  }
  updateSelectionCount();
}

// A second window shows the same creatures as the first. Every step
function mirrorCreatures(list, time) {
  const count = myTadpoles.length;
  myTadpoles = list.map((seen, i) => {
    Motion.follow(seen, time, Motion.PICTURE);
    let tad = myTadpoles.find(t => t.id === seen.id) || (i === 0 && myTadpoles[0]);
    if (!tad) {
      tad = { x: seen.x, y: seen.y, lastHit: 0, lastAttack: 0 };
      initializeTadpole(tad);
    }
    if (selectedTadpoles.delete(tad.id)) selectedTadpoles.add(seen.id);
    return Object.assign(tad, seen, { name: me.name, color: LOOKS[seen.type], x: seen.easedX, y: seen.easedY });
  });
  if (myTadpoles.length !== count) updateSelectionCount();
}

// ---------- What we tell about our own ----------
// Where they are is told apart from the rest: as soon as others would be wrong about it
const WRONG_BY = 1, TURNED = 0.1; // Pixels, and an angle
const toldPlaces = new Map();     // creature id → { line, angle }: what the others go by. Also 'watched', see reportPosition
const tenth = (n) => Math.round(n * 10) / 10, hundredth = (n) => Math.round(n * 100) / 100;
const GAINS = 0.06;               // Speed a creature can gain in a step by swimming, as on the server
const speeds = new WeakMap();     // creature → what it swam at in the last four steps
function noteSpeeds() {
  for (const tad of myTadpoles) {
    const last = speeds.get(tad) || [];
    last.unshift([tad.vx, tad.vy]);
    if (last.length > 4) last.pop();
    speeds.set(tad, last);
  }
}
function placeNews(id, tad, time) {
  const pace = Biomes.valueAt('speed', tad.x, tad.y), flow = tad.isHibernating ? { x: 0, y: 0 } : colonyFlow(tad);
  const last = speeds.get(tad), then = last?.[3] || [tad.vx, tad.vy], [ax, ay] = Motion.swims((tad.vx - then[0]) / 3 * pace, (tad.vy - then[1]) / 3 * pace, GAINS);
  const news = {
    x: tenth(tad.x), y: tenth(tad.y), vx: hundredth(tad.vx * pace + flow.x), vy: hundredth(tad.vy * pace + flow.y),
    ax: Math.round(ax * 1000) / 1000, ay: Math.round(ay * 1000) / 1000, angle: hundredth(tad.angle || 0)
  };
  toldPlaces.set(id, { line: Motion.lineOf(news.x, news.y, news.vx, news.vy, news.ax, news.ay, time, Motion.PICTURE), angle: news.angle });
  return news;
}
function isWrong(id, tad, time) {
  const told = toldPlaces.get(id);
  return !told || Motion.isOff(told.line, tad.x, tad.y, time, WRONG_BY) || Math.abs(wrapAngle((tad.angle || 0) - told.angle)) > TURNED;
}

const TOLD = ['goes', 'route', 'type', 'radius', 'health', 'food', 'atp', 'act', 'items', 'perks', 'body', 'lines', 'outs', 'cargo', 'filters', 'group', 'job',
  'healthLevel', 'strengthLevel', 'capacityLevel', 'cellHealthLevel', 'cellStrengthLevel', 'cellCapacityLevel', 'cellSpeedLevel', 'jobLevel',
  'hasProtector', 'hasSword', 'hasCellTail', 'canHibernate', 'isFarming', 'ebb', 'circle', 'span', 'bare', 'guards', 'gathers'];
const serverKnows = new Map(); // creature id → what the server knows of it
let knownOrder = '';

// isBrief: only where they are
function report(isBrief = false) {
  if (!isPlaying() || !socket.connected || !myTadpoles.length) return;
  const c = [], order = myTadpoles.map(t => t.id), time = clock.now();
  const moved = new Set(), bodies = new Set(); // Joined cells are told together, or their body would come apart
  for (const tad of myTadpoles) if (isWrong(tad.id, tad, time)) tad.body ? bodies.add(tad.body.id) : moved.add(tad.id);
  for (const tad of myTadpoles) {
    if (!serverKnows.has(tad.id)) serverKnows.set(tad.id, {});
    const known = serverKnows.get(tad.id), isNew = !toldPlaces.has(tad.id);
    const news = { id: tad.id, ...((isNew || (tad.body ? bodies.has(tad.body.id) : moved.has(tad.id))) && placeNews(tad.id, tad, time)) };
    if (!isBrief || isNew) for (const key of TOLD) {
      let value = (key === 'act' ? Cells.report(tad) : tad[key]) ?? null; // act: dividing, sleeping...: others see it too
      if (typeof value === 'number') value = key === 'health' ? tenth(value) : hundredth(value);
      const mark = value && typeof value === 'object' ? JSON.stringify(value) : value;
      if (known[key] === mark) continue;
      known[key] = mark;
      news[key] = value;
    }
    if (Object.keys(news).length > 1) c.push(news);
  }
  for (const id of serverKnows.keys()) if (!order.includes(id)) { serverKnows.delete(id); toldPlaces.delete(id); }
  const isReordered = order.join() !== knownOrder;
  knownOrder = order.join();
  if (c.length || isReordered) socket.emit('report', { s: Math.round(time), ...(isReordered && { ids: order }), c });
}
const syncCreaturesToServer = () => report(); // Right away, when something important has changed
function tellAll() {
  serverKnows.clear();
  toldPlaces.clear();
  knownOrder = '';
}
socket.on('reportAll', () => { tellAll(); report(); });

// Where the player is: at the creature they look at. The sea is alive around the others as well (server.js)
function reportPosition() {
  const watched = shownCreature() || myTadpoles[0], time = clock.now(), told = toldPlaces.get('watched');
  if (told && !Motion.isOff(told.line, watched.x, watched.y, time, WRONG_BY)) return;
  const { angle, ...place } = placeNews('watched', watched, time);
  socket.emit('move', { s: Math.round(time), ...place });
}

// Newly explored parts of the map
let mapNews = [];
function explore(region) {
  if (exploredRegions.has(region)) return;
  exploredRegions.add(region);
  mapNews.push(region);
}
socket.on('restoreExploredRegions', ({ regions }) => { for (const region of regions) exploredRegions.add(region); });

const PLACES_EVERY = 30, REPORT_EVERY = 200; // At most
let placesAt = 0, reportAt = 0, mapAt = 0;
function tellServer(now) {
  askTime(now);
  noteSpeeds();
  if (!isPlaying() || !myTadpoles.length) return;
  if (now - placesAt >= PLACES_EVERY) {
    placesAt = now;
    reportPosition();
    const isBrief = now - reportAt < REPORT_EVERY;
    if (!isBrief) reportAt = now;
    report(isBrief);
  }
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
addEventListener('pagehide', () => report());

// ---------- What we see ----------
const NPC = 0, PLAYER = 1, CREATURE = 2;
const inSight = new Map(); // The server's short number for a thing → { kind, thing }

// s: when all this was so. m: wild creatures that don't swim on as they did, t: those of other players
socket.on('sight', ({ s, r, a = [], m = [], t = [], c = [], g = [], f = [], e = [] }) => {
  clock.heard(s);
  const now = Date.now(), time = clock.now();
  if (r) for (const n of [...inSight.keys()]) lose(n);
  if (r) food = {};
  for (const n of g) lose(n);
  for (const [n, kind, thing] of a) appear(n, kind, thing, now, s, time);
  for (let i = 0; i < m.length; i += 7) {
    const npc = inSight.get(m[i])?.thing;
    if (npc) Motion.tell(npc, Motion.lineOf(m[i + 1], m[i + 2], m[i + 3], m[i + 4], m[i + 5], m[i + 6], s, Motion.STEP), time);
  }
  for (let i = 0; i < t.length; i += 8) {
    const creature = inSight.get(t[i])?.thing;
    if (!creature) continue;
    creature.angle = t[i + 7];
    Motion.tell(creature, Motion.lineOf(t[i + 1], t[i + 2], t[i + 3], t[i + 4], t[i + 5], t[i + 6], s, Motion.PICTURE), time);
  }
  for (const [n, news, dropped] of c) change(n, news, dropped);
  for (const item of f) food[item.id] = item.vent ? { ...item, goneAt: now + item.ttl } : item;
  for (const id of e) delete food[id];
});

function appear(n, kind, thing, now, at, time) {
  inSight.set(n, { kind, thing });
  if (kind !== PLAYER) Motion.tell(thing, Motion.lineOf(thing.x, thing.y, thing.vx, thing.vy, thing.ax, thing.ay, at, kind === NPC ? Motion.STEP : Motion.PICTURE), time);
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
    Object.assign(thing, { renderX: thing.x, renderY: thing.y, spawnTime: now, wiggleOffset: Math.random() * Math.PI * 2 });
    if (thing.type === 'tadpole') initializeTadpole(thing);
    else if (thing.type === 'cell') {
      thing.angle = 0;
      if (thing.hasCellTail) initializeCellTail(thing);
    }
    npcs[thing.id] = thing;
  }
}

function change(n, news, dropped = []) {
  const { kind, thing } = inSight.get(n) || {};
  if (!thing) return;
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

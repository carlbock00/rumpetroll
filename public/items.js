// Inventory in the browser: breaking objects, picking up items, the creature list
// at the top right (select, items), and passing items from one creature to another.
// Kinds and places come from landmarks.js. Loaded before game.js, sharing its scope.
const GIVE_TIME = 450;     // How long handing over one item takes
const TOSS_TIME = 450;     // How long an item sinks away from whoever dropped it
const PASS_RANGE = 500;    // How near a creature has to be to be passed something
const PASS_TIME = 40000;   // How long it is kept for that one
const MOST_THROWN = 30;    // Items that can be thrown at once, as on the server. Of plankton there is no limit
const PULL_RANGE = 130;    // Loose items this close drift to a creature with room
const FADE_TIME = 10000;   // Loose items blink this long before they dissolve
const FETCH_TIME = 20000;  // How long an item waits for the creature you sent for it

let looseItems = {};       // id → { kind, n, x, y, owner }
let objectStates = {};     // object id → { hp, broken } (only damaged or broken ones)
let objectShakes = {};     // object id → time of the last hit
const objectTargets = {};  // object id → what creatures attack (one per object)
let mouseAt = null;        // Where the mouse is over the canvas, in pixels of the page
let pressedSlot = null;    // { from, kind, slot, pointer, x, y }: pressed, but not moved yet
let draggedItem = null;    // The same once it is dragged, with its icon and the takers there are
let handovers = [];        // { from, to, kind, all, startedAt }: under way, or waiting for an earlier one. all: the whole stack, or one
let passes = [];           // { to, kind, n, at, goal, item }: dropped for one that is to come and get it
let tosses = [];           // { kind, x, y, at, pass }: just dropped, and the server is yet to say where it lies

// Plankton is kept in tad.food and the rest in tad.items, but only these few functions care
const itemCount = (tad) => Object.values(tad.items || {}).reduce((sum, n) => sum + n, 0); // Without plankton
const heldOf = (tad, kind) => (kind === 'plankton' ? Math.floor(tad.food || 0) : tad.items?.[kind] || 0);
const carriedBy = (tad) => ({ plankton: heldOf(tad, 'plankton'), ...tad.items });
const storedIn = (tad) => heldOf(tad, 'plankton') + itemCount(tad); // Of storageOf(tad)
const kindLimit = (kind) => Landmarks.ITEMS[kind].max ?? Infinity;
const inStacks = (kind) => !!Landmarks.ITEMS[kind].stacks;
// How many more of a kind a creature can take, besides what is on its way to it. An item is
// worth more than a plankton: in a full creature it pushes one out, see makeRoom
const sumOf = (list, isCounted) => list.reduce((sum, p) => sum + (isCounted(p.kind) ? p.n : 0), 0);
function roomFor(tad, kind, coming = []) {
  const left = kindLimit(kind) - heldOf(tad, kind) - sumOf(coming, k => k === kind);
  const free = storageOf(tad) - itemCount(tad) - sumOf(coming, k => !inStacks(k)) - (inStacks(kind) ? heldOf(tad, 'plankton') + sumOf(coming, inStacks) : 0);
  return Math.max(0, Math.min(left, free));
}
function whyNoRoom(tad, kind, coming = []) {
  const limit = kindLimit(kind);
  return heldOf(tad, kind) + sumOf(coming, k => k === kind) < limit ? 'Storage full' : `Can only carry ${limit === 1 ? 'one' : limit}`;
}
const countText = (kind, n) => `${n} ${Landmarks.ITEMS[kind].name}`;

// Prices are lists of items: { plankton: 12, lipid: 1 }
let freeItems = false; // Cheat: nothing costs anything
const itemCost = (price) => (freeItems ? [] : Object.entries(price));
// ATP is no item: all of the colony's pays for it (home.js)
const ATP = {
  name: 'ATP', about: 'A base lives on it, as whoever swims about lives on plankton.', stacks: true, says: () => [
    ['Made', 'a Powerhouse turns 2 plankton into 1. By hand it takes 10, and most other items burn as well'],
    ['Shared', 'by everybody in the bubble. Further out it needs a nanotube'],
    ['Used', 'by Protectors, guards, Toxin glands and Ribosomes, and to improve them'],
    ...(Home.state().p ? [['Your base', `makes ${perHour(Home.state().makes)} an hour, uses ${perHour(Home.state().burns)}`]] : [])
  ]
};
const perHour = (n) => (n > 0 && n < 10 ? String(Math.round(n * 10) / 10) : String(Math.round(n)));
const infoOf = (kind) => (kind === 'atp' ? ATP : Landmarks.ITEMS[kind]);
const paysFor = (tad, kind) => (kind === 'atp' ? Home.atp(tad) : Factory.isGoods(kind) ? Factory.stock(kind, tad) : heldOf(tad, kind)); // Goods of the whole base
const hasItems = (tad, price) => itemCost(price).every(([kind, n]) => paysFor(tad, kind) >= n);

function changeItem(tad, kind, by) {
  const had = kind === 'plankton' ? tad.food || 0 : tad.items?.[kind] || 0;
  // Stops at the limit, but never takes away what was there already
  const n = Math.max(0, Math.min(had + by, Math.max(had, kind === 'plankton' ? getFoodCapacity(tad) : kindLimit(kind))));
  if (kind === 'plankton') {
    tad.food = n;
    return;
  }
  const items = { ...(tad.items || {}), [kind]: n };
  if (!n) delete items[kind];
  tad.items = items;
}
// It has just taken n items. If it was full, as many plankton go: back to whoever gave it the
// items, as far as that one has room, and else into the water beside it
function makeRoom(tad, n, giver = null) {
  const out = Math.min(n, storedIn(tad) - storageOf(tad), heldOf(tad, 'plankton'));
  if (out <= 0) return;
  const back = giver ? Math.min(out, roomFor(giver, 'plankton')) : 0;
  if (back) {
    changeItem(tad, 'plankton', -back);
    changeItem(giver, 'plankton', back);
  }
  if (out > back) throwItem(tad, 'plankton', out - back);
}
function spendItems(tad, price) {
  for (const [kind, n] of itemCost(price)) kind === 'atp' ? Home.spend(n, tad) : Factory.isGoods(kind) ? Factory.take(kind, n, tad) : changeItem(tad, kind, -n);
}

const isBroken = (id) => !!objectStates[id]?.broken;
const reefStands = (reef) => reef.domes.some((_, i) => !isBroken(`${reef.id}:d${i}`));

function setObjectState({ id, hp, broken }) {
  if (hp !== null && hp < (objectStates[id]?.hp ?? Infinity)) objectShakes[id] = Date.now();
  const was = objectStates[id], object = hp !== null && !was?.broken && hp < (was?.hp ?? Infinity) && Landmarks.objectById(id);
  if (object) broken ? Dust.crumble(object) : Dust.chip(object);
  if (hp === null) delete objectStates[id];
  else objectStates[id] = { hp, broken };
  const target = objectTargets[id];
  if (!target) return;
  target.health = hp ?? target.fullHealth;
  if (!broken) return;
  // Nobody should start again by themselves once it grows back
  if (attackTarget === target) attackTarget = null;
  for (const tad of myTadpoles) if (tad.attackTarget === target) tad.attackTarget = null;
  delete objectTargets[id];
}

function initItems() {
  const load = () => socket.emit('getItems', (state) => {
    asking.clear(); // Whatever we were waiting for isn't coming any more
    looseItems = Object.fromEntries(state.loose.map(i => [i.id, { ...i, goneAt: Date.now() + i.left }]));
    objectStates = Object.fromEntries(state.objects.map(o => [o.id, { hp: o.hp, broken: o.broken }]));
  });
  socket.on('connect', load);
  if (socket.connected) load();
  socket.on('itemSpawned', (item) => {
    looseItems[item.id] = { ...item, bornAt: Date.now(), goneAt: Date.now() + item.left };
    if (item.owner === socket.id) settleToss(looseItems[item.id]);
  });
  socket.on('itemUnsealed', (id) => { if (looseItems[id]) looseItems[id].sealed = false; });
  socket.on('itemGone', (id) => {
    const item = looseItems[id];
    if (item && Date.now() > item.goneAt - 300) Dust.decay(item); // Its time was up. Otherwise someone took it
    if (item?.pass) endPass(item.pass);
    delete looseItems[id];
  });
  // Someone took part of a stack
  socket.on('itemLeft', ({ id, n, left }) => {
    if (looseItems[id]) Object.assign(looseItems[id], { n, goneAt: Date.now() + left });
    if (looseItems[id]?.pass) looseItems[id].pass.n = n;
  });
  socket.on('itemDrift', (moved) => {
    for (const [id, x, y] of moved) {
      const item = looseItems[id];
      if (item) Object.assign(item, { fixX: x - item.x, fixY: y - item.y });
    }
  });
  socket.on('objectState', setObjectState);

  canvas.addEventListener('mousemove', (e) => { mouseAt = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('mouseleave', () => { mouseAt = null; });
  addEventListener('pointermove', dragTo);
  addEventListener('pointerup', letGo);
  for (const event of ['pointercancel', 'blur']) addEventListener(event, stopDragging);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') stopDragging(); });
  // Letting go over the row it came from is no click on it
  creatureList.addEventListener('click', (e) => { if (hasJustDragged) e.stopImmediatePropagation(); }, true);

  // Anything with data-item gets the tooltip
  document.addEventListener('mouseover', (e) => { if (!isFinger) showItemTip(draggedItem ? null : e.target.closest?.('[data-item]')); });
  // A finger can't point without touching: a tap shows it, and the next one hides it
  let isFinger = false;
  document.addEventListener('pointerdown', (e) => {
    isFinger = e.pointerType === 'touch';
    if (isFinger) showItemTip(null);
  }, true);
  document.addEventListener('click', (e) => { if (isFinger && !hasJustDragged) showItemTip(e.target.closest?.('[data-item]')); });
  document.addEventListener('mouseleave', () => showItemTip(null));
}

// ---------- Breaking objects ----------
// The standing object at a point in the world, as something creatures can attack
function objectAt(x, y) {
  const farFrom = (o) => { const at = Minerals.seenAt(o); return Math.hypot(at.x - x, at.y - y) / at.k; };
  const found = Landmarks.objectsNear(x, y, 100 + Math.hypot(x - camera.x, y - camera.y) * Sea.LEAN) // What lies on the floor is seen elsewhere than it is
    .filter(o => !o.isLasting && !isBroken(o.id) && farFrom(o) < o.radius + 8)
    .sort((a, b) => farFrom(a) - farFrom(b))[0];
  if (!found) return null;
  return objectTargets[found.id] ||= {
    ...found, isObject: true, fullHealth: found.hp, health: objectStates[found.id]?.hp ?? found.hp
  };
}

function hitObject(tad, target, damage) {
  const guarded = target.kind === 'spawner' && Object.values(npcs).some(n => n.pool === target.id.split(':')[0]);
  if (guarded) {
    spawnDamageText(target.x, target.y - 10, 0, 'Guarded: kill the guards first');
    return;
  }
  socket.emit('hitObject', { id: target.id, damage, attackerId: tad.id, x: tad.x, y: tad.y });
}

// ---------- Picking up ----------
function updateItems(now) {
  updatePasses(now);
  for (const item of Object.values(looseItems)) {
    item.puller = null; // glideAll moves it
    if (item.asked || item.sealed || myTadpoles.length === 0) continue;
    if (!canPickUp(item.kind)) {
      const touched = myTadpoles.some(t => Math.hypot(t.x - item.x, t.y - item.y) < t.radius + 14);
      if (touched && !item.touched) sayCannotPickUp(item);
      item.touched = touched;
      continue;
    }

    // The creature it was passed to, or that you sent for it, gets it, even if another of yours is closer
    const sent = item.pass?.to || (now < (item.sentUntil || 0) && myTadpoles.find(t => t.id === item.wantedBy && roomFor(t, item.kind)));
    let taker = null, best = PULL_RANGE;
    let near = false;
    for (const tad of myTadpoles) {
      const dist = Math.hypot(tad.x - item.x, tad.y - item.y);
      if (dist < PULL_RANGE + 40) near = true;
      if (dist < best && !tad.isHibernating && (sent ? sent === tad : item.thrownBy !== tad.id) && !(inStacks(item.kind) && asking.has(tad)) && roomFor(tad, item.kind)) { best = dist; taker = tad; }
    }
    // What you threw away stays put until you click it or have moved off
    if (item.owner === socket.id) {
      if (!near) {
        item.owner = null;
        item.isUnwanted = true; // Whoever comes close takes it, but nobody goes and fetches it
      }
      continue;
    }
    if (!taker || now - (item.bornAt || 0) < (item.pass ? TOSS_TIME + 150 : 350)) continue;
    if (best < taker.radius + 14) {
      item.asked = true;
      takeItem(taker, item);
    } else {
      item.puller = taker;
    }
  }
  updateHandovers(now);
}

const sayCannotPickUp = (item) => spawnDamageText(item.x, item.y - 10, 0, `Needs ${COLONY_TREE.endocytosis.name}`);
const looseItemAt = (x, y) => Object.values(looseItems).find(i => Math.hypot(i.x - x, i.y - y) < 18);

// Also how you take back something you dropped
function fetchItemAt(x, y) {
  const item = looseItemAt(x, y);
  const tad = item && activeCreature();
  if (!tad) return false;
  if (item.sealed) {
    spawnDamageText(item.x, item.y - 10, 0, 'Guarded: kill the guards first');
    return true;
  }
  if (!canPickUp(item.kind)) {
    sayCannotPickUp(item);
    return true;
  }
  if (!roomFor(tad, item.kind)) {
    spawnDamageText(tad.x, tad.y - 10, 0, whyNoRoom(tad, item.kind));
    return true;
  }
  if (item.pass) endPass(item.pass);
  item.owner = null;
  item.isUnwanted = false;
  item.wantedBy = tad.id;
  item.sentUntil = Date.now() + FETCH_TIME;
  if (Math.hypot(tad.x - item.x, tad.y - item.y) > PULL_RANGE * 0.8 && !tad.isFarming) {
    tad.moveTarget = moveTarget = { x: item.x, y: item.y };
    tad.attackTarget = attackTarget = null;
    tad.collectFoodAt = null;
  }
  return true;
}

const asking = new Set(); // Whoever waits for the server to say how much of a pile it gets
function takeItem(tad, item) {
  const { x, y } = tad;
  if (inStacks(item.kind)) asking.add(tad);
  socket.emit('takeItem', item.id, roomFor(tad, item.kind), (kind, n) => {
    asking.delete(tad);
    if (looseItems[item.id]) setTimeout(() => { if (looseItems[item.id]) looseItems[item.id].asked = false; }, kind ? 0 : 1000); // The rest is there for others
    if (!kind) return; // Someone else was faster
    // It may have died or filled up while waiting: put back what no longer fits
    const fits = myTadpoles.includes(tad) ? Math.min(n, roomFor(tad, kind)) : 0;
    if (fits < n) socket.emit('dropItems', { x, y, items: { [kind]: n - fits } });
    if (!fits) return;
    changeItem(tad, kind, fits);
    Sound.play('take');
    if (!inStacks(kind)) makeRoom(tad, fits);
    spawnDamageText(tad.x, tad.y - 10, 0, `+${countText(kind, fits)}`);
    syncCreaturesToServer();
  });
}

function dropAllItems(tad) {
  const items = carriedBy(tad);
  if (Object.values(items).some(n => n > 0)) socket.emit('dropItems', { x: tad.x, y: tad.y, items });
  tad.items = {};
  tad.food = 0;
}

// to: the creature that is to come and get it. Without one it stays there until you click it
function throwItem(tad, kind, most = 1, to = null) {
  const all = Math.min(most, heldOf(tad, kind)), n = inStacks(kind) ? all : Math.min(all, MOST_THROWN);
  if (!n) return;
  changeItem(tad, kind, -n);
  const at = Date.now(), { x, y } = spotBeside(tad, to);
  const pass = to && { to, kind, n, at, goal: goalOf(unitOf(to)), item: null };
  if (pass) passes.push(pass);
  tosses.push({ kind, x: tad.x, y: tad.y, at, pass, by: tad.id });
  socket.emit('dropItems', { x, y, items: { [kind]: n }, thrown: true });
  if (n < all) return throwItem(tad, kind, all - n, to); // The rest is a stack of its own
  syncCreaturesToServer();
}

// Clear of all your creatures, so it is easy to see and click. If it is for another one: on
// that one's side, and only as far from it as it swims in a few seconds
function spotBeside(tad, to) {
  const dist = tad.radius + 55, turn = Math.random() * Math.PI * 2;
  const spots = Array.from({ length: 12 }, (_, i) => ({ x: tad.x + Math.cos(turn + i * Math.PI / 6) * dist, y: tad.y + Math.sin(turn + i * Math.PI / 6) * dist }));
  const room = (spot) => Math.min(...myTadpoles.map(t => Math.hypot(t.x - spot.x, t.y - spot.y) - t.radius));
  if (!to) return spots.reduce((best, spot) => (room(spot) > room(best) + 1 ? spot : best));
  const unit = unitOf(to), aim = { x: to.x + unit.vx * 36, y: to.y + unit.vy * 36 }; // Where it is when the item is there
  const reach = 75 + (canAct(unit) && !isSteered(unit) ? topSpeedOf(unit) * 240 : 0); // What lies 75 px away drifts to it
  const way = distanceBetween(tad, aim), share = (way - reach) / way;
  const far = { x: tad.x + (aim.x - tad.x) * share, y: tad.y + (aim.y - tad.y) * share };
  if (way - reach > dist && Terrain.sees(tad, far)) return far;
  const open = spots.filter(spot => Terrain.sees(tad, spot));
  const cost = (spot) => distanceBetween(spot, aim) + (room(spot) < 12 ? 150 : 0);
  return (open.length ? open : spots).reduce((best, spot) => (cost(spot) < cost(best) ? spot : best));
}

// The server has put it into the sea. Drops of a kind come back in the order they were sent
function settleToss(item) {
  const toss = tosses.find(t => t.kind === item.kind);
  if (!toss) return;
  tosses.splice(tosses.indexOf(toss), 1);
  item.flight = { x: toss.x - item.x, y: toss.y - item.y }; // Drawn sinking from there
  item.thrownBy = toss.by; // That one only takes it back if you tell it to
  if (!toss.pass) return;
  item.owner = null;
  if (!passes.includes(toss.pass)) return; // The one it was for is gone
  item.pass = toss.pass;
  toss.pass.item = item;
}

// ---------- Passing items on ----------
// Between creatures joined into one body, or linked by a nanotube (see bodies.js), also
// through others in between, an item is handed over directly. Otherwise it is dropped into
// the water, and the other one comes and gets it as soon as it can (see groups.js).
// all: as many as the other one has room for, and not just one. Plankton always goes like that
function passItem(from, to, kind, all = inStacks(kind)) {
  if (whyNotPass(from, to, kind)) return false;
  if (isConnected(from, to) || Home.shareBubble(from, to)) handovers.push({ from, to, kind, all, startedAt: 0 });
  else throwItem(from, kind, all ? roomFor(to, kind, comingTo(to)) : 1, to);
  return true;
}

const comingTo = (tad) => passes.filter(p => p.to === tad);

// What speaks against it, or '' if nothing does
function whyNotPass(from, to, kind) {
  if (!myTadpoles.includes(from) || !myTadpoles.includes(to)) return 'Gone';
  const queued = handovers.filter(h => h.from === from && h.kind === kind);
  if (heldOf(from, kind) <= queued.length || queued.some(h => h.all)) return 'On its way';
  if (isConnected(from, to) || Home.shareBubble(from, to)) return roomFor(to, kind) ? '' : whyNoRoom(to, kind);
  if (distanceBetween(from, to) > PASS_RANGE) return 'Too far away';
  if (to.isHibernating) return 'Asleep';
  return roomFor(to, kind, comingTo(to)) ? '' : whyNoRoom(to, kind, comingTo(to));
}

// What nobody comes for is there for anyone: most likely the one that dropped it takes it back
function endPass(pass) {
  passes = passes.filter(p => p !== pass);
  if (pass.item) pass.item.pass = null;
}

function updatePasses(now) {
  tosses = tosses.filter(t => now - t.at < 5000);
  for (const pass of passes) {
    const { to, kind, item, at } = pass, isFull = myTadpoles.includes(to) && !roomFor(to, kind);
    if (item && isFull) spawnDamageText(to.x, to.y - 14, 0, whyNoRoom(to, kind));
    if (!myTadpoles.includes(to) || isFull || now - at > (item ? PASS_TIME : 5000)) endPass(pass);
  }
}

// In a bubble it drifts over slowly, however far that is. Nobody has to swim for it
const driftTime = ({ from, to }) => (isConnected(from, to) ? GIVE_TIME : 700 + distanceBetween(from, to) * 9);
function updateHandovers(now) {
  const occupied = new Set(); // A creature does one handover at a time
  for (const h of [...handovers]) {
    const { from, to, kind, all } = h;
    const isOver = !myTadpoles.includes(from) || !myTadpoles.includes(to) || !heldOf(from, kind);
    const drifts = !isConnected(from, to);
    if (isOver || (drifts && !Home.shareBubble(from, to)) || !roomFor(to, kind)) {
      handovers.splice(handovers.indexOf(h), 1);
      // They may have come apart meanwhile: then it is dropped for the other one
      if (!isOver && !passItem(from, to, kind, all)) spawnDamageText(to.x, to.y - 14, 0, whyNotPass(from, to, kind));
      continue;
    }
    const waiting = !drifts && (occupied.has(from) || occupied.has(to));
    if (!waiting && !h.startedAt) h.startedAt = now;
    if (!drifts) occupied.add(from).add(to);
    if (waiting || now - h.startedAt < driftTime(h)) continue;
    handovers.splice(handovers.indexOf(h), 1);
    const n = all ? Math.min(heldOf(from, kind), roomFor(to, kind)) : 1;
    changeItem(from, kind, -n);
    changeItem(to, kind, n);
    if (!inStacks(kind)) makeRoom(to, n, from);
    spawnDamageText(to.x, to.y - 10, 0, `+${countText(kind, n)}`);
    syncCreaturesToServer();
  }
}

// The item crossing from one to the other, and who can have what is being dragged
function drawHandovers() {
  const now = Date.now();
  for (const h of handovers) {
    const { from, to, kind, all, startedAt } = h, n = all && !inStacks(kind) ? Math.min(4, heldOf(from, kind)) : 1, R = n > 1 ? 17 : 13;
    if (!startedAt) continue;
    const u = Math.min(1, (now - startedAt) / driftTime(h)), drifts = !isConnected(from, to), done = drifts ? u * u * (3 - 2 * u) : u, long = distanceBetween(from, to) || 1;
    // In the water of a bubble it drifts in a small one of its own, a little off the straight way
    const off = drifts ? Math.sin(done * Math.PI) * Math.min(26, long * 0.12) + Math.sin(now / 420 + startedAt) * 3 : 0;
    const x = from.x + (to.x - from.x) * done - (to.y - from.y) / long * off, y = from.y + (to.y - from.y) * done + (to.x - from.x) / long * off;
    ctx.fillStyle = drifts ? 'rgba(160, 225, 235, 0.13)' : 'rgba(8, 12, 24, 0.75)';
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
    if (drifts) {
      ctx.strokeStyle = 'rgba(190, 244, 246, 0.65)'; ctx.lineWidth = 1.3; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, R - 3.5, -2.6, -1.9); ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; ctx.lineWidth = 1.7; ctx.lineCap = 'round'; ctx.stroke();
    }
    drawPile(kind, n, x, y, 7.5);
  }
  for (const tad of draggedItem?.takers || []) {
    const isOver = tad === draggedItem.over;
    ctx.strokeStyle = `rgba(130, 255, 150, ${isOver ? 1 : 0.5})`;
    ctx.lineWidth = isOver ? 3 : 1.5;
    ctx.beginPath(); ctx.arc(tad.renderX ?? tad.x, tad.renderY ?? tad.y, tad.radius + 9, 0, Math.PI * 2); ctx.stroke();
  }
}

// ---------- Dragging an item ----------
// Onto another creature, in the list or in the sea, to pass it on. Into the water to drop it.
// Where a picture stands for all of a kind, with their number, all of them go
let hasJustDragged = false;

function dragTo(e) {
  if (e.pointerId !== (pressedSlot || draggedItem)?.pointer) return; // Another finger
  if (pressedSlot && Math.hypot(e.clientX - pressedSlot.x, e.clientY - pressedSlot.y) > 5) {
    const { from, kind, all } = pressedSlot, n = all ? heldOf(from, kind) : 1;
    draggedItem = { ...pressedSlot, icon: Object.assign(document.createElement('div'), { className: 'drag-icon', innerHTML: `<img src="${itemIcon(kind)}" alt="">${n > 1 ? `<b>${n}</b>` : ''}` }), takers: [], over: null };
    pressedSlot = null;
    draggedItem.slot.classList.add('lifted');
    document.body.append(draggedItem.icon);
    document.body.classList.add('dragging');
    showItemTip(null);
  }
  if (!draggedItem) return;
  Object.assign(draggedItem, { x: e.clientX, y: e.clientY });
  draggedItem.icon.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  markTakers();
}

// What is under the pointer: { tad } one of yours, in the list or in the sea, or { isWater }
function dropSpot({ x, y }) {
  const el = document.elementFromPoint(x, y), row = el?.closest('.creature-item');
  if (row) return { tad: myTadpoles.find(t => t.id === row.dataset.creatureId) };
  if (el?.closest('#atpBar')) return { isFire: true };
  if (el !== canvas) return {};
  const at = seaAt({ x, y });
  const tad = myTadpoles.filter(t => distanceBetween(t, at) < t.radius + 14).sort((a, b) => distanceBetween(a, at) - distanceBetween(b, at))[0];
  return tad ? { tad } : { isWater: true };
}

// Shows who can have it, and why the others can't
function markTakers() {
  const { from, kind, x, y } = draggedItem;
  if (!myTadpoles.includes(from) || !heldOf(from, kind)) return stopDragging();
  draggedItem.takers = myTadpoles.filter(t => t !== from && !whyNotPass(from, t, kind));
  draggedItem.over = draggedItem.takers.find(t => t === dropSpot(draggedItem).tad);
  for (const row of creatureList.querySelectorAll('.creature-item')) {
    const tad = myTadpoles.find(t => t.id === row.dataset.creatureId);
    if (tad === from) continue;
    const isTaker = draggedItem.takers.includes(tad);
    row.classList.toggle('taker', isTaker);
    row.classList.toggle('no-taker', !isTaker);
    row.classList.toggle('over', !!tad && tad === draggedItem.over);
    row.querySelector('.creature-line').dataset.why = isTaker ? '' : whyNotPass(from, tad, kind);
  }
  // A long list moves along at its edges
  const box = creatureList.getBoundingClientRect();
  if (!Phone.isSmall && x > box.left && x < box.right && y > box.top - 40 && y < box.bottom + 40) creatureList.scrollTop += y < box.top + 24 ? -6 : y > box.bottom - 24 ? 6 : 0;
  if (Phone.isSmall && y > box.top - 20 && y < box.bottom + 20) creatureList.scrollLeft += x < box.left + 40 ? -6 : x > box.right - 40 ? 6 : 0;
}

function letGo(e) {
  if (e.pointerId !== (pressedSlot || draggedItem)?.pointer) return;
  pressedSlot = null;
  if (!draggedItem) return;
  hasJustDragged = true;
  setTimeout(() => { hasJustDragged = false; });
  const { from, kind, all } = draggedItem, { tad, isWater, isFire } = dropSpot(draggedItem);
  if (isFire && Base.FUEL[kind]) { for (let n = all ? heldOf(from, kind) : 1; n > 0 && Home.burn(shownCreature(), kind, from); n--); draggedItem.icon.remove(); return stopDragging(); }
  const why = tad && tad !== from && whyNotPass(from, tad, kind);
  if (why) spawnDamageText(tad.x, tad.y - 14, 0, why);
  const isPassed = !!tad && tad !== from && passItem(from, tad, kind, all);
  if (isWater) throwItem(from, kind, all ? Infinity : 1);
  if (isPassed || isWater) draggedItem.icon.remove();
  stopDragging();
}

// Its icon returns to where it came from, unless it is somewhere else now
function stopDragging() {
  pressedSlot = null;
  if (!draggedItem) return;
  const { icon, slot } = draggedItem, home = slot.getBoundingClientRect();
  draggedItem = null;
  icon.animate({ transform: `translate(${home.x + home.width / 2}px, ${home.y + home.height / 2}px)`, opacity: 0.3 }, 160).onfinish = () => icon.remove();
  document.body.classList.remove('dragging');
  slot.classList.remove('lifted');
  for (const row of creatureList.querySelectorAll('.creature-item')) row.classList.remove('taker', 'no-taker', 'over');
}

// ---------- Tooltip: what an item is, where it comes from, what it is for ----------
function showItemTip(el) {
  const tip = document.getElementById('itemTip');
  tip.classList.toggle('hidden', !el);
  if (!el) return;
  const kind = el.dataset.item, info = infoOf(kind), isCommon = !!info.stacks;
  // Plankton pays for everything, so its own list says enough
  const levels = isCommon ? [] : ['tadpole', 'bacteria'].flatMap(type => creatureTracks({ type })
    .filter(track => track.costs.some(cost => cost[kind])).map(track => `higher ${type} ${track.name} levels`));
  if (!isCommon) for (const id of ['motorTail', 'sword', 'protector']) if (hasTech('differentiation') && fighterLevels(id).costs.some(cost => cost[kind])) levels.push(`better ${fighterLevels(id).of}s`);
  if (!isCommon) for (const { name, tech, cost, steps } of Object.values(Structures.JOBS)) if ([cost, ...steps].some(c => c[kind])) levels.push(hasTech(tech) ? name : 'jobs');
  // What isn't researched yet is only hinted at
  const abilities = isCommon ? [] : allAbilities().filter(a => a.cost[kind]).map(a => (hasTech(techFor(a)) ? (isJob(a) ? a.track : a.name) : isJob(a) ? 'jobs' : 'abilities'));
  const uses = [...new Set([...(info.uses || []), ...levels, ...abilities])].join(', '), burns = Home.state().p && Base.FUEL[kind];
  const lines = info.says ? info.says() : [['Found', info.from], ['Used for', uses], ...(burns ? [['Burns', `for ${burns} ATP`]] : [])];
  tip.innerHTML = `<strong><img src="${itemIcon(kind)}" alt="">${info.name}</strong><p>${info.about}</p>
    ${lines.map(([what, says]) => `<p><b>${what}:</b> ${says}</p>`).join('')}${el.dataset.hint ? `<p class="tip-hint">${el.dataset.hint}</p>` : ''}`;
  // Above the item, kept on screen
  const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(innerWidth - t.width - 8, r.x + r.width / 2 - t.width / 2))}px`;
  tip.style.top = `${r.y - t.height - 8 > 8 ? r.y - t.height - 8 : r.bottom + 8}px`;
  // Beside the creature list, so the other rows stay in reach
  const list = el.closest('#creatureList, .creature-card')?.getBoundingClientRect();
  if (list && !Phone.isSmall) {
    tip.style.left = `${list.x - t.width - 8}px`;
    tip.style.top = `${Math.max(8, Math.min(innerHeight - t.height - 8, r.y))}px`;
  }
}

// ---------- The creature list: one row per creature, with its items ----------
const activeCreature = () => selectedCreature() || (myTadpoles.length === 1 ? myTadpoles[0] : null);

// What choosing who joins a group makes of each row
function pickState(tad) {
  if (waitingForSupportTarget) return tad.id === supportSourceId ? 'source' : 'target';
  return '';
}

// Plankton comes and goes all the time. Only its numbers are rewritten then, so that
// nothing under the mouse is replaced
let liveNumbers = []; // { el, read }

let pressedInList = false; // Rebuilding would break a click or a drag in progress
document.addEventListener('pointerdown', (e) => { pressedInList = !!e.target.closest?.('#creatureList'); }, true);
for (const event of ['pointerup', 'pointercancel']) document.addEventListener(event, () => setTimeout(() => { pressedInList = false; }), true);

function renderCreatureList() {
  if (draggedItem) markTakers();
  else if (!pressedInList) rebuildCreatureList();
  for (const { el, read } of liveNumbers) {
    const text = read();
    if (el.textContent !== text) el.textContent = text;
  }
}

function rebuildCreatureList() {
  const list = document.getElementById('creatureList');
  const main = activeCreature();
  const itemsOf = (tad) => (isSecondaryWindow ? { plankton: heldOf(tad, 'plankton') } : carriedBy(tad)); // Others aren't sent to a second window
  const shown = myTadpoles.length > 1 ? myTadpoles : []; // A lone creature needs no selector
  const groups = groupNumbers();
  const rows = shown.map((tad, i) => ({
    tad, number: i + 1, isMain: tad === main,
    selected: selectedTadpoles.has(tad.id), picked: isPicked(tad), pick: pickState(tad),
    group: groups.get(tad),
    items: itemsOf(tad),
    giving: handovers.filter(h => h.from === tad).map(h => [h.kind, h.startedAt]),
    coming: comingTo(tad).map(p => [p.kind, p.n])
  }));
  // Those that act together stand together, held by a chain
  const firstOf = (r) => (r.group ? rows.findIndex(o => o.group === r.group) : r.number - 1);
  const order = new Map(rows.map(r => [r, firstOf(r)]));
  rows.sort((a, b) => order.get(a) - order.get(b) || a.number - b.number);
  rows.forEach((r, i) => {
    const up = !!r.group && rows[i - 1]?.group === r.group, down = !!r.group && rows[i + 1]?.group === r.group;
    r.chain = up && down ? 'mid' : up ? 'end' : down ? 'start' : '';
  });
  const opens = !Phone.isSmall && rows.length > 1; // The selected one's row, to show all that is in it. On a phone the card does
  const key = JSON.stringify([opens, rows.map(r => ({ ...r, tad: [r.tad.id, r.tad.type, r.tad.job, r.tad.hasProtector, Math.floor(r.tad.atp || 0)], items: { ...r.items, plankton: r.items.plankton > 0 } }))]);
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  if (list.querySelector('.inv-slot:hover')) showItemTip(null); // Its slot is about to be replaced
  const scrolled = [list.scrollLeft, list.scrollTop];
  liveNumbers = [];
  const parts = rows.map(creatureRow), mainRow = parts[rows.findIndex(r => r.isMain)];
  Hold.moveTo(opens ? mainRow : null);
  Hold.show(shownCreature());
  list.classList.toggle('opens', opens);
  if (rows.length > 1) {
    const header = document.createElement('div');
    header.className = 'creature-list-header';
    const hasBase = myTadpoles.some(t => Structures.atpHeld(t) > 0); // All they have together
    header.innerHTML = `<span>Selected: ${pickedIds.size}</span><span class="all-told">${(hasBase ? ['plankton', 'atp'] : ['plankton']).map(kind => `<span data-item="${kind}"><img class="cost-icon" src="${itemIcon(kind)}" alt="${infoOf(kind).name}"><b></b></span>`).join('')}</span>`;
    const [plankton, atp] = header.querySelectorAll('b');
    liveNumbers.push({ el: plankton, read: () => `${myTadpoles.reduce((sum, t) => sum + heldOf(t, 'plankton'), 0)}` });
    if (atp) liveNumbers.push({ el: atp, read: () => `${Home.atp()}` });
    parts.unshift(header);
  }
  list.replaceChildren(...parts);
  [list.scrollLeft, list.scrollTop] = scrolled;
  if (mainRow && list.dataset.main !== main.id) bringIntoView(mainRow, list); // It may have been chosen in the sea
  list.dataset.main = main?.id || '';
}
function bringIntoView(row, list) {
  const r = row.getBoundingClientRect(), l = list.getBoundingClientRect(), GAP = 8;
  list.scrollTop += Math.min(0, r.top - l.top - GAP) || Math.max(0, r.bottom - l.bottom + GAP);
  list.scrollLeft += Math.min(0, r.left - l.left - GAP) || Math.max(0, r.right - l.right + GAP);
}

// Clicks on the row itself (select, group) are handled in game.js
function creatureRow({ tad, number, isMain, selected, picked, pick, chain, items, giving, coming }) {
  const row = document.createElement('div');
  row.className = ['creature-item', selected && 'selected', selected && !picked && 'along', chain && `chained chain-${chain}`, pick && `pick-${pick}`].filter(Boolean).join(' ');
  row.dataset.creatureId = tad.id;
  row.dataset.creatureIndex = number - 1;
  const isMixed = [...Object.entries(items), ...coming].some(([kind, n]) => n > 0 && kind !== 'plankton');
  const atp = Structures.atpHeld(tad) && !Home.isInBase(tad) ? `<img class="cost-icon" src="${itemIcon('atp')}" alt="ATP">${Math.floor(tad.atp || 0)}` : '';
  row.innerHTML = `<div class="creature-line"><span>${kindOf(tad).icon} ${titleOf(tad)}</span><span class="creature-notes">${atp && `<span>${atp}</span>`}</span></div>`;
  // How full it is. If there is only plankton in it, that says it all, and there is no second line.
  // Nor is there one for the selected creature: all that is in it can be seen (hold.js)
  const fill = isMain || isMixed || !(items.plankton || coming.length) ? Object.assign(document.createElement('div'), { className: 'fill', innerHTML: '<b></b>' }) : itemSlot(tad, 'plankton', '');
  const read = () => `${storedIn(tad)}/${storageOf(tad)}`;
  fill.querySelector('b').textContent = read();
  liveNumbers = liveNumbers.filter(({ el }) => !fill.contains(el));
  liveNumbers.push({ el: fill.querySelector('b'), read });
  if (!isMixed && coming.length) fill.classList.add('coming');
  row.querySelector('.creature-notes').append(fill);
  if (isMixed && !isMain) {
    const slots = document.createElement('div');
    slots.className = 'inv-slots';
    for (const id of Object.keys(Landmarks.ITEMS)) if (items[id]) {
      const slot = itemSlot(tad, id, items[id]);
      const active = giving.find(([kind, startedAt]) => kind === id && startedAt);
      if (active) {
        const bar = document.createElement('i');
        bar.className = 'giving';
        bar.style.animation = `giving ${GIVE_TIME}ms linear ${active[1] - Date.now()}ms both`;
        slot.append(bar);
      }
      slots.append(slot);
    }
    for (const [id, n] of coming) slots.append(comingSlot(id, n));
    row.append(slots);
  }
  return row;
}

// n: how many go at once
function dragHint(kind, n) {
  const it = n > 1 && !inStacks(kind) ? 'them' : 'it', all = n > 1 ? `all of ${it}` : 'it';
  return `Drag ${all} ${myTadpoles.length > 1 ? `to another creature to pass ${it} on, or ` : ''}into the water to drop ${it} (click ${it} there to take ${it} back)`;
}

function itemSlot(tad, id, count) {
  const { name } = Landmarks.ITEMS[id], stack = inStacks(id);
  const slot = document.createElement('div');
  slot.className = stack ? 'inv-slot stack' : 'inv-slot';
  slot.dataset.item = id;
  slot.dataset.all = ''; // It stands for all of them
  slot.dataset.hint = dragHint(id, stack ? Infinity : count);
  slot.innerHTML = `<img src="${itemIcon(id)}" alt="${name}" draggable="false"><b>${count}</b><button class="inv-drop" tabindex="-1" aria-label="Drop one ${name}">×</button>`;
  if (stack) liveNumbers.push({ el: slot.querySelector('b'), read: () => `${heldOf(tad, id)}` });
  handleSlots(slot, () => tad);
  return slot;
}

// Lets what lies in there be dragged, and dropped one by one: everything with data-item
function handleSlots(box, ownerOf) {
  const slotAt = (e) => (!isSecondaryWindow && ownerOf() ? e.target.closest('[data-item]') : null); // A second window is only there to look at
  box.addEventListener('click', (e) => {
    if (!e.target.closest('.inv-drop')) return;
    e.stopPropagation();
    if (slotAt(e)) throwItem(ownerOf(), slotAt(e).dataset.item);
  });
  box.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const slot = slotAt(e);
    if (!slot || e.pointerType === 'touch') return; // A finger resting on it is about to drag it
    stopDragging();
    throwItem(ownerOf(), slot.dataset.item);
  });
  box.addEventListener('pointerdown', (e) => {
    const slot = slotAt(e);
    if (e.button === 0 && slot) pressedSlot = { from: ownerOf(), kind: slot.dataset.item, all: slot.dataset.all !== undefined, slot, pointer: e.pointerId, x: e.clientX, y: e.clientY };
  });
}

// Dropped for this creature, but not there yet
function comingSlot(id, n) {
  const slot = document.createElement('div');
  slot.className = `inv-slot coming${inStacks(id) ? ' stack' : ''}`;
  slot.dataset.item = id;
  slot.innerHTML = `<img src="${itemIcon(id)}" alt="${Landmarks.ITEMS[id].name}" draggable="false"><b>${n}</b>`;
  return slot;
}

const iconCache = {};
function itemIcon(kind) {
  if (!iconCache[kind]) {
    const c = document.createElement('canvas');
    c.width = c.height = 48;
    drawItemShape(c.getContext('2d'), kind, 24, 24, 17);
    iconCache[kind] = c.toDataURL();
  }
  return iconCache[kind];
}
// "12 [icon] Plankton + 2 [icon] Lipid" for upgrade buttons; what the creature lacks is marked
function costHtml(tad, price) {
  return itemCost(price).map(([kind, n], i) =>
    `<span${paysFor(tad, kind) < n ? ' class="lack"' : ''} data-item="${kind}">${i ? '+ ' : ''}${n} <img class="cost-icon" src="${itemIcon(kind)}" alt="">${infoOf(kind).name}</span>`).join(' ') || 'Free';
}

// ---------- Drawing ----------
function polygon(g, points) {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}

function drawItemShape(g, kind, x, y, r) {
  const at = (pts) => pts.map(([px, py]) => [x + px * r, y + py * r]);
  const face = (pts, color) => { polygon(g, at(pts)); g.fillStyle = color; g.fill(); };
  g.lineJoin = 'round';
  if (kind === 'plankton') {
    // A few specks, as they drift in the water
    for (const [px, py, size, color] of [[0.42, -0.42, 0.36, 3], [0.55, 0.5, 0.25, 1], [-0.3, 0.12, 0.55, 0]]) paintSpeck(g, x + px * r, y + py * r, size * r, PLANKTON_COLORS[color], 1.8);
  } else if (kind === 'atp') {
    // A bolt in a bead of gold
    const gold = g.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r);
    for (const [at, color] of [[0, '#fffbe0'], [0.45, '#ffd75e'], [1, '#c07a14']]) gold.addColorStop(at, color);
    g.fillStyle = gold;
    g.beginPath(); g.arc(x, y, r * 0.96, 0, Math.PI * 2); g.fill();
    face([[0.22, -0.72], [-0.52, 0.12], [-0.1, 0.12], [-0.24, 0.74], [0.52, -0.14], [0.08, -0.14]], '#5c3000');
  } else if (kind === 'lipid') {
    const fat = g.createRadialGradient(x - r * 0.3, y - r * 0.35, 0, x, y, r);
    fat.addColorStop(0, '#fff3c4');
    fat.addColorStop(0.6, '#f2b84b');
    fat.addColorStop(1, '#b8742a');
    g.fillStyle = fat;
    g.beginPath(); g.arc(x, y, r * 0.85, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255, 235, 180, 0.8)';
    g.lineWidth = r * 0.12;
    g.beginPath(); g.arc(x, y, r * 0.6, 0, Math.PI * 2); g.stroke();
  } else if (kind === 'silica') {
    face([[0, -1], [0.75, -0.3], [0.45, 0.9], [-0.5, 0.8], [-0.75, -0.25]], '#8fd0ee');
    face([[0, -1], [0.1, 0], [-0.5, 0.8], [-0.75, -0.25]], '#d8f3ff');
    face([[0.1, 0], [0.45, 0.9], [-0.5, 0.8]], '#5ea6cc');
  } else if (kind === 'pyrite') {
    face([[-0.8, -0.35], [0, -0.8], [0.8, -0.35], [0, 0.1]], '#ffe9a0');
    face([[-0.8, -0.35], [0, 0.1], [0, 0.95], [-0.8, 0.45]], '#c89a3c');
    face([[0.8, -0.35], [0, 0.1], [0, 0.95], [0.8, 0.45]], '#8f6a24');
  } else if (kind === 'sulfur') {
    face([[-0.15, -1], [0.3, -0.4], [0.2, 0.85], [-0.45, 0.85], [-0.5, -0.3]], '#ffe93b');
    face([[-0.15, -1], [-0.05, -0.2], [-0.1, 0.85], [-0.45, 0.85], [-0.5, -0.3]], '#fff7a8');
    face([[0.55, -0.35], [0.9, 0.1], [0.75, 0.85], [0.2, 0.85], [0.3, 0.05]], '#d6b51c');
    face([[-0.7, 0.1], [-0.45, 0.4], [-0.4, 0.85], [-0.9, 0.85]], '#e0c52a');
  } else if (kind === 'lime') {
    face([[-0.9, 0.35], [-0.65, -0.45], [0, -0.8], [0.7, -0.4], [0.9, 0.4], [0.3, 0.8], [-0.5, 0.75]], '#cfc6a8');
    g.strokeStyle = '#8d8a6a';
    g.lineWidth = r * 0.11;
    for (const k of [0.05, 0.4]) {
      g.beginPath(); g.arc(x, y + r * (k + 0.75), r * 0.95, Math.PI * 1.22, Math.PI * 1.78); g.stroke();
    }
    g.fillStyle = 'rgba(110, 220, 150, 0.8)';
    g.beginPath(); g.ellipse(x - r * 0.1, y - r * 0.58, r * 0.4, r * 0.16, -0.2, 0, Math.PI * 2); g.fill();
  } else if (kind === 'nucleotide') {
    // Phosphate, sugar ring and base
    const ring = (cx, cy, size, sides, turn) => Array.from({ length: sides }, (_, i) => {
      const a = turn + i / sides * Math.PI * 2;
      return [cx + Math.cos(a) * size, cy + Math.sin(a) * size];
    });
    g.strokeStyle = '#d8f6ff';
    g.lineWidth = r * 0.16;
    g.beginPath(); g.moveTo(x - r * 0.65, y - r * 0.5); g.lineTo(x - r * 0.15, y + r * 0.3); g.lineTo(x + r * 0.5, y - r * 0.3); g.stroke();
    face(ring(0.48, -0.32, 0.5, 6, 0), '#1e90ff');
    face(ring(0.48, -0.32, 0.27, 6, 0), '#a8e4ff');
    face(ring(-0.15, 0.42, 0.45, 5, -Math.PI / 2), '#00bfff');
    g.fillStyle = '#e0ffff';
    g.beginPath(); g.arc(x - r * 0.65, y - r * 0.52, r * 0.3, 0, Math.PI * 2); g.fill();
  } else if (kind === 'ribozyme') {
    // A strand folded back on itself, with rungs where it pairs up
    const strand = (side) => Array.from({ length: 13 }, (_, i) => {
      const k = i / 12;
      return [x + Math.sin(k * Math.PI * 2.2) * r * 0.5 * side, y + (k * 2 - 1) * r * 0.95];
    });
    const left = strand(-1), right = strand(1);
    g.lineCap = 'round';
    g.strokeStyle = '#fff0b8';
    g.lineWidth = r * 0.12;
    for (let i = 1; i < 12; i += 2) { g.beginPath(); g.moveTo(...left[i]); g.lineTo(...right[i]); g.stroke(); }
    g.lineWidth = r * 0.24;
    for (const [points, color] of [[left, '#b07bff'], [right, '#e6c8ff']]) {
      g.strokeStyle = color;
      g.beginPath();
      points.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
      g.stroke();
    }
  } else if (kind === 'tendril') {
    // Curled up, with a sticky drop at its tip and suckers along the inside
    const curl = Array.from({ length: 19 }, (_, i) => { const k = i / 18, a = 2.5 - k * 6.4, far = r * (1 - 0.66 * k); return [x - r * 0.04 + Math.cos(a) * far, y + r * 0.06 + Math.sin(a) * far, k]; });
    g.lineCap = 'round';
    for (const [wide, color] of [[0.46, '#33481a'], [0.32, '#a3c257'], [0.1, '#e6f3a8']]) {
      for (let i = 1; i < curl.length; i++) {
        g.strokeStyle = color;
        g.lineWidth = r * wide * (1.12 - curl[i][2] * 0.75);
        g.beginPath(); g.moveTo(curl[i - 1][0], curl[i - 1][1]); g.lineTo(curl[i][0], curl[i][1]); g.stroke();
      }
    }
    const [tx, ty] = curl.at(-1);
    const drop = g.createRadialGradient(tx - r * 0.08, ty - r * 0.1, 0, tx, ty, r * 0.3);
    drop.addColorStop(0, '#fff0dc');
    drop.addColorStop(0.45, '#ff9a62');
    drop.addColorStop(1, '#d8502e');
    g.fillStyle = drop;
    g.beginPath(); g.arc(tx, ty, r * 0.27, 0, Math.PI * 2); g.fill();
  } else if (kind === 'flavin') {
    // Three fused rings, glowing gold, with a short tail
    const hexagon = (cx, size) => Array.from({ length: 6 }, (_, i) => {
      const a = Math.PI / 6 + i * Math.PI / 3;
      return [cx + Math.cos(a) * size, -0.2 + Math.sin(a) * size];
    });
    g.strokeStyle = '#ffb52e';
    g.lineWidth = r * 0.15;
    g.beginPath(); g.moveTo(x, y + r * 0.15); g.lineTo(x + r * 0.22, y + r * 0.5); g.lineTo(x - r * 0.1, y + r * 0.85); g.stroke();
    for (const cx of [-0.62, 0.62, 0]) {
      face(hexagon(cx, 0.42), cx ? '#f0a51c' : '#ffd84a');
      face(hexagon(cx, 0.22), cx ? '#ffe08a' : '#fffbe0');
    }
  } else if (kind === 'barb') {
    // A hollow spike with hooks, on the sac of venom it came out of
    const sac = g.createRadialGradient(x - r * 0.62, y + r * 0.38, 0, x - r * 0.5, y + r * 0.5, r * 0.46);
    for (const [at, color] of [[0, '#ffdbe8'], [0.45, '#ee5f93'], [1, '#8e2250']]) sac.addColorStop(at, color);
    g.fillStyle = sac;
    g.beginPath(); g.arc(x - r * 0.52, y + r * 0.52, r * 0.42, 0, Math.PI * 2); g.fill();
    g.lineCap = 'round';
    g.lineWidth = r * 0.13;
    g.strokeStyle = '#ffc3d8';
    for (const [u, long] of [[-0.02, 0.34], [0.26, 0.29], [0.5, 0.22]]) for (const s of [-1, 1]) { // Along the spike, pointing back
      g.beginPath();
      g.moveTo(x + u * r, y - u * r);
      g.lineTo(x + (u - long * (s > 0 ? 0.25 : 1)) * r, y - (u - long * (s > 0 ? 1 : 0.25)) * r);
      g.stroke();
    }
    const glass = g.createLinearGradient(x - r * 0.4, y + r * 0.4, x + r * 0.9, y - r * 0.9);
    for (const [at, color] of [[0, '#d63a78'], [0.4, '#ffaac6'], [1, '#ffffff']]) glass.addColorStop(at, color);
    face([[-0.5, 0.2], [-0.2, 0.5], [0.95, -0.95]], glass);
    face([[-0.35, 0.35], [-0.2, 0.5], [0.95, -0.95]], 'rgba(150, 30, 84, 0.35)');
  } else if (kind === 'heart') {
    // A muscle with two stumps of vessels, and fire in its seams
    g.save();
    g.translate(x, y); g.rotate(0.22);
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = '#7c1d38'; g.lineWidth = r * 0.34;
    for (const [fx, fy, tx, ty] of [[-0.18, -0.42, -0.36, -0.9], [0.24, -0.46, 0.5, -0.86]]) { g.beginPath(); g.moveTo(fx * r, fy * r); g.lineTo(tx * r, ty * r); g.stroke(); }
    g.strokeStyle = '#d85a78'; g.lineWidth = r * 0.15;
    for (const [fx, fy, tx, ty] of [[-0.18, -0.42, -0.36, -0.9], [0.24, -0.46, 0.5, -0.86]]) { g.beginPath(); g.moveTo(fx * r, fy * r); g.lineTo(tx * r, ty * r); g.stroke(); }
    const flesh = g.createRadialGradient(-r * 0.25, -r * 0.2, 0, 0, r * 0.1, r * 1.05);
    for (const [at, color] of [[0, '#ffb09c'], [0.35, '#f0476a'], [0.75, '#a31f4c'], [1, '#5b0f30']]) flesh.addColorStop(at, color);
    g.fillStyle = flesh;
    g.beginPath(); g.moveTo(-r * 0.1, -r * 0.5); g.bezierCurveTo(-r * 1.1, -r * 0.82, -r * 1.06, r * 0.36, -r * 0.02, r * 0.95); g.bezierCurveTo(r * 0.98, r * 0.5, r * 1.12, -r * 0.62, r * 0.3, -r * 0.56); g.quadraticCurveTo(r * 0.08, -r * 0.55, -r * 0.1, -r * 0.5); g.fill();
    for (const [wide, color] of [[0.17, 'rgba(255, 120, 40, 0.55)'], [0.07, '#ffe38a']]) { g.strokeStyle = color; g.lineWidth = r * wide; g.beginPath(); g.moveTo(-r * 0.06, -r * 0.34); g.quadraticCurveTo(r * 0.12, 0, -r * 0.1, r * 0.3); g.lineTo(r * 0.02, r * 0.62); g.moveTo(r * 0.02, r * 0.02); g.lineTo(r * 0.42, -r * 0.16); g.moveTo(-r * 0.1, r * 0.28); g.lineTo(-r * 0.46, r * 0.08); g.stroke(); }
    g.fillStyle = 'rgba(255, 255, 255, 0.55)'; g.beginPath(); g.ellipse(-r * 0.42, -r * 0.3, r * 0.17, r * 0.09, -0.7, 0, Math.PI * 2); g.fill();
    g.restore();
  } else if (kind === 'lantern') {
    // A drop of light that hangs from a stalk
    g.strokeStyle = '#7fb0c0'; g.lineWidth = r * 0.15; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x + r * 0.72, y - r * 0.94); g.quadraticCurveTo(x + r * 0.02, y - r * 1.06, x - r * 0.04, y - r * 0.5); g.stroke();
    const halo = g.createRadialGradient(x, y + r * 0.2, 0, x, y + r * 0.2, r);
    halo.addColorStop(0, 'rgba(255, 236, 160, 0.9)'); halo.addColorStop(1, 'rgba(255, 214, 110, 0)');
    g.fillStyle = halo; g.beginPath(); g.arc(x, y + r * 0.2, r, 0, Math.PI * 2); g.fill();
    const bulb = g.createRadialGradient(x - r * 0.18, y + r * 0.06, 0, x, y + r * 0.24, r * 0.66);
    for (const [at, color] of [[0, '#ffffff'], [0.4, '#fff0a8'], [0.85, '#ffc04a'], [1, '#b8742a']]) bulb.addColorStop(at, color);
    g.fillStyle = bulb;
    g.beginPath(); g.moveTo(x - r * 0.04, y - r * 0.52); g.bezierCurveTo(x + r * 0.34, y - r * 0.3, x + r * 0.66, y + r * 0.06, x + r * 0.5, y + r * 0.5); g.bezierCurveTo(x + r * 0.3, y + r * 0.96, x - r * 0.36, y + r * 0.96, x - r * 0.54, y + r * 0.5); g.bezierCurveTo(x - r * 0.7, y + r * 0.06, x - r * 0.38, y - r * 0.3, x - r * 0.04, y - r * 0.52); g.fill();
    g.strokeStyle = 'rgba(255, 255, 255, 0.75)'; g.lineWidth = r * 0.08; g.beginPath(); g.arc(x, y + r * 0.28, r * 0.36, 2.4, 3.9); g.stroke();
  } else if (kind === 'ore') {
    // A lump of rust and black stone, in bands
    const lump = [[-0.9, 0.1], [-0.62, -0.62], [0.02, -0.9], [0.66, -0.6], [0.92, 0.06], [0.6, 0.68], [-0.1, 0.88], [-0.66, 0.66]];
    face(lump, '#8c3a20');
    g.save();
    polygon(g, at(lump)); g.clip();
    for (const [py, high, color] of [[-0.74, 0.2, '#d8743c'], [-0.42, 0.18, '#3a262a'], [-0.14, 0.24, '#c45a30'], [0.2, 0.16, '#2e2024'], [0.46, 0.22, '#e08a48'], [0.78, 0.2, '#42292a']]) {
      g.fillStyle = color;
      g.beginPath(); g.moveTo(x - r, y + (py + 0.12) * r); g.quadraticCurveTo(x - r * 0.1, y + (py - 0.16) * r, x + r, y + (py + 0.06) * r); g.lineTo(x + r, y + (py + 0.06 + high) * r); g.quadraticCurveTo(x - r * 0.1, y + (py - 0.16 + high) * r, x - r, y + (py + 0.12 + high) * r); g.fill();
    }
    g.restore();
    face([[-0.62, -0.62], [0.02, -0.9], [0.1, -0.5], [-0.46, -0.3]], 'rgba(255, 226, 190, 0.34)');
    for (const [px, py] of [[0.36, -0.36], [-0.3, 0.3], [0.42, 0.34]]) { g.fillStyle = 'rgba(255, 240, 214, 0.9)'; g.beginPath(); g.arc(x + px * r, y + py * r, r * 0.07, 0, Math.PI * 2); g.fill(); }
  } else if (kind === 'iron') {
    // A bar, cast a moment ago
    face([[-0.95, 0.16], [-0.62, -0.3], [0.72, -0.56], [0.95, -0.1], [0.6, 0.44], [-0.66, 0.66]], '#6e7c94');
    face([[-0.62, -0.3], [0.72, -0.56], [0.95, -0.1], [-0.36, 0.16]], '#dfe8f5');
    face([[-0.95, 0.16], [-0.62, -0.3], [-0.36, 0.16], [-0.66, 0.66]], '#9aa9c0');
    face([[-0.44, -0.24], [0.56, -0.43], [0.66, -0.26], [-0.32, -0.04]], '#ffffff');
    face([[-0.36, 0.16], [0.95, -0.1], [0.84, 0.1], [-0.42, 0.3]], 'rgba(255, 140, 70, 0.45)');
  } else if (kind === 'scale') {
    // Three plates that lie over each other, blue as steel gets in the fire
    for (const [px, py, turn, light, dark] of [[0.34, -0.36, 0.5, '#a9c6ff', '#3c5796'], [-0.4, -0.2, -0.5, '#c0d6ff', '#4a67a8'], [0.02, 0.26, 0, '#eef5ff', '#6284cc']]) {
      g.save();
      g.translate(x + px * r, y + py * r); g.rotate(turn);
      const plate = g.createLinearGradient(-r * 0.4, -r * 0.5, r * 0.3, r * 0.6);
      plate.addColorStop(0, light); plate.addColorStop(1, dark);
      g.fillStyle = plate;
      g.beginPath(); g.moveTo(-r * 0.5, -r * 0.42); g.quadraticCurveTo(0, -r * 0.66, r * 0.5, -r * 0.42); g.quadraticCurveTo(r * 0.6, r * 0.24, 0, r * 0.66); g.quadraticCurveTo(-r * 0.6, r * 0.24, -r * 0.5, -r * 0.42); g.fill();
      g.lineWidth = r * 0.07; g.strokeStyle = 'rgba(18, 32, 70, 0.75)'; g.stroke();
      g.lineWidth = r * 0.06; g.strokeStyle = 'rgba(255, 255, 255, 0.55)'; g.beginPath(); g.moveTo(-r * 0.3, -r * 0.34); g.quadraticCurveTo(0, -r * 0.48, r * 0.3, -r * 0.34); g.stroke();
      g.restore();
    }
  } else if (kind === 'capsid') {
    // The shell of a virus: twenty faces, six corners to be seen, and a leg or two
    const corners = Array.from({ length: 6 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 3; return [Math.cos(a) * 0.92, Math.sin(a) * 0.92]; }), inner = [0, 2, 4].map(i => { const a = -Math.PI / 2 + i * Math.PI / 3; return [Math.cos(a) * 0.5, Math.sin(a) * 0.5]; });
    face(corners, '#c4602e');
    const shades = ['#f7a262', '#ffc48c', '#e88446', '#d4702f', '#f29452', '#ffb273'];
    for (let i = 0; i < 6; i++) { const near = inner[Math.floor(((i + 1) % 6) / 2)]; face([corners[i], corners[(i + 1) % 6], near], shades[i]); }
    face(inner, '#ffd9ae');
    for (let i = 0; i < 3; i++) face([inner[i], inner[(i + 1) % 3], corners[(i * 2 + 1) % 6]], shades[(i * 2 + 2) % 6]);
  } else if (kind === 'pearl') {
    for (const [px, py, pr, dark] of [[-0.42, 0.34, 0.5, '#5b6b9c'], [0.46, 0.4, 0.46, '#6a5b94'], [0.04, -0.28, 0.62, '#5a7396']]) {
      const ball = g.createRadialGradient(x + (px - pr * 0.35) * r, y + (py - pr * 0.4) * r, 0, x + px * r, y + py * r, pr * r);
      ball.addColorStop(0, '#ffffff'); ball.addColorStop(0.3, '#e9efff'); ball.addColorStop(0.72, '#aebfe6'); ball.addColorStop(1, dark);
      g.fillStyle = ball;
      g.beginPath(); g.arc(x + px * r, y + py * r, pr * r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255, 200, 235, 0.55)'; g.lineWidth = r * 0.07;
      g.beginPath(); g.arc(x + px * r, y + py * r, pr * r * 0.78, 0.5, 1.7); g.stroke();
    }
  } else if (kind === 'mitochondrion') {
    // A bean with folds inside
    g.save();
    g.translate(x, y); g.rotate(-0.5);
    const skin = g.createLinearGradient(0, -r * 0.6, 0, r * 0.6);
    skin.addColorStop(0, '#ffb27a'); skin.addColorStop(1, '#d6502c');
    g.fillStyle = skin; g.strokeStyle = '#8c2a16'; g.lineWidth = r * 0.12;
    g.beginPath(); g.ellipse(0, 0, r * 0.98, r * 0.58, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#7d2414';
    g.beginPath(); g.ellipse(0, 0, r * 0.78, r * 0.4, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ffcf9a'; g.lineWidth = r * 0.13; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.moveTo(-r * 0.68, 0);
    for (let i = 0; i <= 10; i++) g.lineTo((-0.6 + i * 0.12) * r, (i % 2 ? 1 : -1) * r * 0.24 * Math.sin((i + 1) / 12 * Math.PI) ** 0.5);
    g.lineTo(r * 0.68, 0); g.stroke();
    g.restore();
  } else {
    // Enzyme: a folded blob with an active site
    g.fillStyle = '#e86fa8';
    g.beginPath();
    g.moveTo(x, y);
    g.arc(x, y, r * 0.85, 0.15, Math.PI * 2 - 0.75);
    g.closePath();
    g.fill();
    g.fillStyle = '#ffb3d3';
    g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.28, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#b04a80';
    g.beginPath(); g.arc(x - r * 0.15, y + r * 0.42, r * 0.2, 0, Math.PI * 2); g.fill();
  }
}

// Dropped plankton drifts as a little cloud, the more the bigger
function drawPlanktonCloud(item, x, y, t, born) {
  const dots = item.n > 18 ? Math.round(18 + 3 * Math.sqrt(item.n - 18)) : item.n; // One sees whether there is much of it
  for (let i = 0; i < dots; i++) {
    const a = i * 2.4 + t * 0.25 + Math.sin(t * 0.9 + i * 1.7) * 0.2, d = item.n > 1 ? 5 * Math.sqrt(i + 0.5) * born : 0;
    drawPlankton({ id: i }, x + Math.cos(a) * d, y + Math.sin(a) * d, 2.3 + (i * 7 % 4) * 0.45);
  }
}

// Several of a kind lie in a heap, the first one on top
function drawPile(kind, n, x, y, r) {
  for (let i = Math.min(9, n) - 1; i > 0; i--) drawItemShape(ctx, kind, x + Math.cos(i * 2.4 + 0.6) * r * 0.85 * Math.sqrt(i), y + Math.sin(i * 2.4 + 0.6) * r * 0.62 * Math.sqrt(i), r * 0.8);
  drawItemShape(ctx, kind, x, y, r);
}

// How far an object jolts just after a hit
function shakeOf(id) {
  const age = Date.now() - (objectShakes[id] || 0);
  return age < 220 ? Math.sin(age / 12) * 4 * (1 - age / 220) : 0;
}

function drawRubble(x, y, radius, seed, color) {
  for (let i = 0; i < 5; i++) {
    const a = seed + i * 2.4, d = radius * (0.2 + (i % 3) * 0.25);
    rockPath(x + Math.cos(a) * d, y + Math.sin(a) * d, Math.max(2.5, radius * 0.16), seed + i, 6);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

const RUBBLE = {
  pumice: 'rgba(150, 150, 155, 0.3)', pyrite: 'rgba(150, 120, 60, 0.35)', meteorite: 'rgba(120, 100, 110, 0.4)',
  ice: 'rgba(190, 225, 245, 0.3)', geode: 'rgba(160, 150, 170, 0.35)', pearls: 'rgba(170, 190, 235, 0.4)', spawner: 'rgba(120, 70, 90, 0.45)', bloomVent: 'rgba(200, 215, 200, 0.4)', sulfur: 'rgba(200, 180, 50, 0.3)', vesicles: 'rgba(240, 190, 90, 0.15)'
};

function drawObjects(t) {
  const range = Math.max(view.width, view.height) / 2 + 100;
  const objects = Landmarks.objectsNear(camera.x, camera.y, range);
  ctx.save();
  for (const o of objects) {
    if (Minerals.draws(o.kind)) { // Stands in the sea already (see minerals.js)
      if (!isBroken(o.id)) drawAir(o, t);
    } else if (o.kind !== 'dome') { // drawReef draws the domes
      if (isBroken(o.id)) drawRubble(o.x, o.y, o.radius, o.seed, RUBBLE[o.kind]);
      else drawObject(o, o.x + shakeOf(o.id), o.y, t);
    }
    drawObjectHealth(o);
  }
  for (const item of Object.values(looseItems)) {
    if (Math.abs(item.x - camera.x) > range || Math.abs(item.y - camera.y) > range) continue;
    const age = Date.now() - (item.bornAt || 0), born = Math.min(1, age / 250);
    const off = item.flight ? Math.max(0, 1 - age / TOSS_TIME) ** 2 : 0; // Share of its way down that is left
    const x = item.x + off * (item.flight?.x || 0), y = item.y + off * (item.flight?.y || 0) + Math.sin(t * 2.2 + item.x) * 2;
    // Blinks and fades over its last 10 seconds
    const left = Math.max(0, (item.goneAt - Date.now()) / FADE_TIME);
    ctx.globalAlpha = left >= 1 ? 1 : (0.25 + 0.75 * left) * (0.65 + 0.35 * Math.cos(t * 9));
    glow(x, y, 20, Landmarks.ITEMS[item.kind].color, 0.35);
    if (item.kind === 'plankton') drawPlanktonCloud(item, x, y, t, born);
    else drawPile(item.kind, item.n, x, y, 9 * born);
    if (item.sealed) { // Under a skin until its guards are dead
      ctx.beginPath();
      ctx.arc(x, y, 16 + Math.sin(t * 2), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(190, 130, 255, 0.18)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(225, 195, 255, 0.8)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  drawHover(objects);
  ctx.restore();
}

// What rises from an object or glints on it, over the solid thing itself
function drawAir(o, t) {
  const R = o.radius;
  if (o.kind === 'bloomVent') {
    const at = Minerals.seenAt(o);
    Hover.add(at.x, at.y, R * 1.3, `${Landmarks.OBJECTS.bloomVent.name}. ${Landmarks.OBJECTS.bloomVent.about}`);
    drawPuffs(o);
  }
  else if (o.kind === 'meteorite') { // Sparks that drift up from the heat
    for (let i = 0; i < 5; i++) {
      const phase = (t * 0.13 + i / 5 + o.seed * 0.01) % 1, a = o.seed + i * 2.4 + Math.floor(t * 0.13 + i / 5 + o.seed * 0.01) * 1.7, { x, y } = Minerals.seenAt(o), far = R * (0.5 + phase * 0.8), rise = 1 + phase * 0.22;
      drawGlow(camera.x + (x - camera.x) * rise + Math.cos(a) * far, camera.y + (y - camera.y) * rise + Math.sin(a) * far, 2.2 + 2.4 * Math.sin(phase * Math.PI), '196, 140, 255', 0.75 * Math.sin(phase * Math.PI) * (0.7 + 0.3 * Math.sin(t * 9 + i * 3)));
    }
  } else if (o.kind === 'pumice') {
    for (let i = 0; i < 4; i++) {
      const phase = (t * 0.22 + i / 4 + o.seed * 0.01) % 1;
      drawBubble(o.x + Math.sin(i * 5 + o.seed + t * 0.9) * R * 0.45, o.y - R * 0.3 - phase * 52, 1.4 + (i % 3) * 0.7 + phase, 0.8 * (1 - phase) * Math.min(1, phase * 6));
    }
  } else if (['pyrite', 'geode', 'ice', 'sulfur'].includes(o.kind)) {
    const beat = t * 0.55 + o.seed, glint = Math.max(0, Math.sin(beat * 2)) ** 24, at = Math.floor(beat * 2 / (Math.PI * 2)) * 2.4;
    if (glint > 0.05) drawGlint(o.x + Math.cos(at) * R * 0.38, o.y - R * 0.12 + Math.sin(at) * R * 0.3, R * 0.42 * glint, glint);
  }
}

// What a bloom vent puffs out: specks that rise from the floor and drift apart
function drawPuffs(o) {
  const { n, since, every } = Minerals.puffOf(o);
  for (let puff = 0; puff < 2; puff++) for (let i = 0; i < 16; i++) {
    const own = (k) => cellRandom(n - puff, i * 7 + k, o.seed), p = (since + puff * every - 0.15 - own(1) * 0.45) / (2.6 + own(2) * 2);
    if (p <= 0 || p >= 1) continue;
    const a = own(3) * Math.PI * 2 + p * 0.7, far = o.radius * (0.25 + (0.7 + own(4) * 2.1) * Math.sqrt(p)), k = 1 / (1 + Sea.LEAN * Math.max(0, 0.86 - p * 1.05)), size = 2.4 + own(5) * 2.6;
    const x = camera.x + (o.x + Math.cos(a) * far - camera.x) * k, y = camera.y + (o.y + Math.sin(a) * far - camera.y) * k, seen = Math.sin(p * Math.PI) ** 0.7;
    drawGlow(x, y, size * 2.6 * k, '120, 255, 190', 0.34 * seen);
    drawGlow(x, y, size * 0.8 * k, '240, 255, 220', 0.95 * seen);
  }
}

function drawBubble(x, y, r, alpha) {
  ctx.strokeStyle = `rgba(215, 240, 255, ${alpha * 0.75})`;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
  ctx.beginPath();
  ctx.arc(x - r * 0.35, y - r * 0.4, r * 0.28, 0, Math.PI * 2);
  ctx.fill();
}

// A short sparkle with four thin rays
function drawGlint(x, y, r, alpha) {
  drawGlow(x, y, r * 1.3, '255, 250, 230', alpha * 0.6);
  ctx.fillStyle = `rgba(255, 255, 250, ${alpha})`;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + 0.2, far = i % 2 ? r * 0.10 : r;
    ctx.lineTo(x + Math.cos(a) * far, y + Math.sin(a) * far);
  }
  ctx.closePath();
  ctx.fill();
}

// A nest of cave pearls. Their light shows from outside that there is something in that rock
function drawPearls(o, x, y, t) {
  const R = o.radius, breath = 0.5 + 0.5 * Math.sin(t * 0.9 + o.seed);
  drawGlow(x, y, 78, '176, 200, 255', 0.2 + 0.1 * breath);
  drawGlow(x, y, 34, '232, 240, 255', 0.3 + 0.15 * breath);
  ctx.fillStyle = 'rgba(16, 26, 48, 0.55)';
  ctx.beginPath(); ctx.ellipse(x, y + R * 0.35, R * 1.15, R * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4 + o.seed, d = i ? R * 0.27 * Math.sqrt(i + 0.6) : 0, r = R * (i ? 0.3 - i * 0.014 : 0.4), px = x + Math.cos(a) * d * 1.35, py = y + Math.sin(a) * d, ball = ctx.createRadialGradient(px - r * 0.35, py - r * 0.4, 0, px, py, r);
    ball.addColorStop(0, '#ffffff'); ball.addColorStop(0.35, '#e4ecff'); ball.addColorStop(0.75, '#9fb3e2'); ball.addColorStop(1, '#4c5f92');
    ctx.fillStyle = ball;
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
  }
  if (myTadpoles.length) Hover.add(x, y, R + 6, 'Cave pearls. Only a tadpole fits through the gap in this rock');
}
function drawObjectHealth(o) {
  const state = objectStates[o.id];
  if (!state || state.broken) return;
  const at = Minerals.seenAt(o), w = 36, y = at.y - o.radius * at.k - 12;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(at.x - w / 2, y, w, 4);
  ctx.fillStyle = '#e8d9a8';
  ctx.fillRect(at.x - w / 2, y, w * state.hp / o.hp, 4);
}

// Pointing at an object names it and what it holds
function drawHover(objects) {
  let hovered = null, overItem = false;
  if (mouseAt) {
    const { x, y } = seaAt(mouseAt);
    const item = looseItemAt(x, y);
    overItem = !!item;
    if (item) {
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'white';
      ctx.fillText(item.n > 1 ? countText(item.kind, item.n) : Landmarks.ITEMS[item.kind].name, item.x, item.y + 30);
    }
    hovered = objects.find(o => { const at = Minerals.seenAt(o); return !o.isLasting && !isBroken(o.id) && Math.hypot(at.x - x, at.y - y) < (o.radius + 8) * at.k; });
  }
  canvas.style.cursor = hovered || overItem ? 'pointer' : '';
  if (!hovered) return;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const at = Minerals.seenAt(hovered), wide = (hovered.radius + 7) * at.k;
  ctx.arc(at.x, at.y, wide, 0, Math.PI * 2);
  ctx.stroke();
  const kinds = Object.keys(hovered.drops);
  const y = at.y + wide + 17;
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'white';
  const name = Landmarks.OBJECTS[hovered.kind].name;
  ctx.fillText(name, at.x, y);
  const left = at.x + ctx.measureText(name).width / 2 + 14;
  kinds.forEach((kind, i) => drawItemShape(ctx, kind, left + i * 18, y, 7));
}

function drawObject(o, x, y, t) {
  const R = o.radius;
  if (o.kind === 'pearls') return drawPearls(o, x, y, t);
  if (o.kind === 'geode') {
    drawGeode(o, x, y, t);
  } else if (o.kind === 'pumice') {
    // A pale, holey stone that bobs, with gas leaking out
    y += Math.sin(t * 0.9 + o.seed) * 3;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    rockPath(x + 5, y + 7, R, o.seed, 12); ctx.fill();
    rockPath(x, y, R, o.seed, 12);
    ctx.fillStyle = '#8f939c'; ctx.fill();
    rockPath(x - R * 0.1, y - R * 0.12, R * 0.78, o.seed + 1, 12);
    ctx.fillStyle = '#b3b7bf'; ctx.fill();
    for (let i = 0; i < 11; i++) {
      const a = o.seed + i * 2.399, d = R * 0.72 * Math.sqrt(i / 11);
      ctx.fillStyle = 'rgba(60, 64, 76, 0.75)';
      ctx.beginPath();
      ctx.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.6 + (i % 3), 1.2 + (i % 2), a, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 3; i++) {
      const phase = (t * 0.25 + i / 3) % 1;
      ctx.strokeStyle = `rgba(220, 235, 255, ${0.5 * (1 - phase)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x + Math.sin(i * 5 + t) * R * 0.4, y - R * 0.6 - phase * 45, 1.5 + i * 0.6, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (o.kind === 'pyrite') {
    // Brassy cubes grown out of dark rock
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    rockPath(x + 4, y + 6, R, o.seed); ctx.fill();
    rockPath(x, y, R, o.seed);
    ctx.fillStyle = '#34323c'; ctx.fill();
    ctx.strokeStyle = 'rgba(120, 110, 120, 0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
    [[-0.35, 0.15, 0.42], [0.35, 0.25, 0.34], [0.05, -0.32, 0.5]].forEach(([dx, dy, s]) => drawItemShape(ctx, 'pyrite', x + dx * R, y + dy * R, s * R));
    const glint = Math.max(0, Math.sin(t * 1.3 + o.seed)) ** 12;
    if (glint > 0.05) glow(x + R * 0.1, y - R * 0.45, 12, '255, 245, 200', glint);
  } else if (o.kind === 'meteorite') {
    // A cratered visitor from space, still faintly glowing in its cracks
    for (let i = 0; i < 11; i++) { // What the blow threw out of its crater
      const a = o.seed + i * 0.571 + Math.sin(i * 7) * 0.2, from = R * 1.7, to = R * (2.3 + (i * 5 % 4) * 0.3), w = 0.05;
      polygon(ctx, [[x + Math.cos(a - w) * from, y + Math.sin(a - w) * from], [x + Math.cos(a) * to, y + Math.sin(a) * to], [x + Math.cos(a + w) * from, y + Math.sin(a + w) * from]]);
      ctx.fillStyle = 'rgba(170, 176, 190, 0.16)'; ctx.fill();
    }
    rockPath(x, y, R * 1.75, o.seed + 3, 17);
    ctx.fillStyle = 'rgba(4, 8, 16, 0.42)'; ctx.fill();
    ctx.strokeStyle = 'rgba(168, 172, 186, 0.34)'; ctx.lineWidth = R * 0.16; ctx.stroke();
    glow(x, y, R * 2.1, '150, 110, 255', 0.24 + Math.sin(t * 1.1 + o.seed) * 0.05);
    rockPath(x, y, R, o.seed, 13);
    ctx.fillStyle = '#2c2630'; ctx.fill();
    ctx.strokeStyle = '#6d5b70'; ctx.lineWidth = 2; ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const a = o.seed + i * 2.399, d = R * 0.55 * Math.sqrt(i / 5);
      const cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d, s = R * (0.12 + (i % 3) * 0.05);
      ctx.fillStyle = '#4a3f4f';
      ctx.beginPath(); ctx.arc(cx, cy, s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1c181f';
      ctx.beginPath(); ctx.arc(cx + s * 0.15, cy + s * 0.18, s * 0.75, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = `rgba(190, 150, 255, ${0.55 + Math.sin(t * 2 + o.seed) * 0.25})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - R * 0.55, y + R * 0.1);
    ctx.lineTo(x - R * 0.15, y + R * 0.3); ctx.lineTo(x + R * 0.1, y + R * 0.05); ctx.lineTo(x + R * 0.5, y + R * 0.35);
    ctx.stroke();
  } else if (o.kind === 'sulfur') {
    // A fan of yellow crystals
    glow(x, y, R * 1.8, '255, 230, 70', 0.14);
    rockPath(x, y + R * 0.35, R * 0.8, o.seed, 8);
    ctx.fillStyle = '#5a4c26'; ctx.fill();
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + (i - 2.5) * 0.42;
      const len = R * (0.75 + 0.45 * Math.abs(Math.sin(o.seed + i * 1.7))), w = R * 0.17;
      const bx = x + (i - 2.5) * R * 0.12, by = y + R * 0.4;
      const tx = bx + Math.cos(a) * len, ty = by + Math.sin(a) * len;
      const nx = -Math.sin(a) * w, ny = Math.cos(a) * w;
      polygon(ctx, [[bx - nx, by - ny], [bx - nx + Math.cos(a) * len * 0.75, by - ny + Math.sin(a) * len * 0.75], [tx, ty], [bx + nx + Math.cos(a) * len * 0.75, by + ny + Math.sin(a) * len * 0.75], [bx + nx, by + ny]]);
      ctx.fillStyle = i % 2 ? '#e9cf2e' : '#fff06a';
      ctx.fill();
      ctx.strokeStyle = 'rgba(140, 110, 10, 0.6)'; ctx.lineWidth = 1; ctx.stroke();
    }
  } else if (o.kind === 'bloomVent') {
    // A flower on the floor that opens for every puff
    const S = R;
    glow(x, y, S * 4.5, '110, 255, 170', 0.13 + Math.sin(t * 1.4 + o.seed) * 0.03);
    const { since, every } = Minerals.puffOf(o), open = since < 0.55 ? since / 0.55 : 1 - (since - 0.55) / (every - 0.55);
    for (const [count, long, wide, color, edge] of [[9, 1.15 + 0.5 * open, 0.42, '#4f9d8c', '#a9ecd2'], [7, 0.75 + 0.45 * open, 0.36, '#86d8bc', '#ffc6cf']]) for (let i = 0; i < count; i++) {
      const a = o.seed + (i + (count === 7 ? 0.5 : 0)) / count * Math.PI * 2, tip = S * long, side = S * wide, at = (far, off) => [x + Math.cos(a) * far - Math.sin(a) * off, y + Math.sin(a) * far + Math.cos(a) * off];
      ctx.beginPath(); ctx.moveTo(...at(0, 0)); ctx.quadraticCurveTo(...at(tip * 0.6, side * 1.5), ...at(tip, 0)); ctx.quadraticCurveTo(...at(tip * 0.6, -side * 1.5), ...at(0, 0));
      ctx.fillStyle = color; ctx.fill();
      ctx.strokeStyle = edge; ctx.lineWidth = 1.4; ctx.stroke();
    }
    glow(x, y, S * (0.7 + 0.5 * open), '214, 255, 150', 0.7 + 0.3 * open);
    for (let i = 0; i < 9; i++) {
      const phase = (t * 0.2 + i / 9) % 1, a = o.seed + i * 2.399 + Math.sin(t * 0.5 + i) * 0.3;
      ctx.fillStyle = `rgba(130, 255, 180, ${0.2 * (1 - phase) * size})`;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * phase * S * 2.6, y + Math.sin(a) * phase * S * 2.6, 4 + phase * 14, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (o.kind === 'ice') {
    // A cluster of clear ice blades
    glow(x, y, R * 1.8, '190, 230, 255', 0.12);
    for (let i = 0; i < 6; i++) {
      const a = o.seed + i * Math.PI / 3, len = R * (0.75 + ((o.seed + i * 7) % 5) * 0.09), wide = R * 0.26;
      const at = (along, across) => [x + Math.cos(a) * along - Math.sin(a) * across, y + Math.sin(a) * along + Math.cos(a) * across];
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(...at(len * 0.6, wide)); ctx.lineTo(...at(len, 0)); ctx.closePath();
      ctx.fillStyle = 'rgba(225, 245, 255, 0.85)'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(...at(len * 0.6, -wide)); ctx.lineTo(...at(len, 0)); ctx.closePath();
      ctx.fillStyle = 'rgba(130, 185, 225, 0.85)'; ctx.fill();
    }
    ctx.fillStyle = `rgba(255, 255, 255, ${0.5 + Math.sin(t * 2 + o.seed) * 0.3})`;
    ctx.beginPath(); ctx.arc(x - R * 0.2, y - R * 0.25, R * 0.09, 0, Math.PI * 2); ctx.fill();
  } else if (o.kind === 'spawner') {
    // A throbbing nest: flesh with egg sacs, a small phage curled up in each
    const throb = 1 + Math.sin(t * 2.2 + o.seed) * 0.05;
    glow(x, y, R * 2.6, '255, 90, 110', 0.16 + Math.sin(t * 2.2 + o.seed) * 0.05);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    rockPath(x + 3, y + 5, R * throb, o.seed, 12); ctx.fill();
    rockPath(x, y, R * throb, o.seed, 12);
    ctx.fillStyle = '#5a2038'; ctx.fill();
    ctx.strokeStyle = '#b04a68'; ctx.lineWidth = 2; ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = o.seed + i * Math.PI * 2 / 5, d = i === 5 ? 0 : R * 0.58;
      const ex = x + Math.cos(a) * d, ey = y + Math.sin(a) * d, r = R * 0.29 * (1 + Math.sin(t * 3 + i * 1.4) * 0.08);
      ctx.fillStyle = '#e58a7a';
      ctx.beginPath(); ctx.arc(ex, ey, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255, 225, 190, 0.5)';
      ctx.beginPath(); ctx.arc(ex - r * 0.3, ey - r * 0.35, r * 0.35, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4d7a2c';
      ctx.beginPath();
      for (let k = 0; k < 6; k++) ctx.lineTo(ex + Math.cos(k / 6 * Math.PI * 2 + t + i) * r * 0.45, ey + Math.sin(k / 6 * Math.PI * 2 + t + i) * r * 0.45);
      ctx.fill();
    }
  } else if (o.kind === 'vesicles') {
    // A froth of fatty bubbles, the first membranes
    for (let i = 0; i < 7; i++) {
      const a = o.seed + i * 2.399, d = R * 0.68 * Math.sqrt(i / 7);
      const r = R * (0.3 + 0.12 * Math.sin(i * 3.1)) * (1 + 0.05 * Math.sin(t * 2 + i));
      const bx = x + Math.cos(a) * d + Math.sin(t * 0.8 + i) * 1.5, by = y + Math.sin(a) * d;
      ctx.fillStyle = 'rgba(250, 200, 100, 0.22)';
      ctx.strokeStyle = 'rgba(255, 220, 140, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.beginPath(); ctx.arc(bx - r * 0.35, by - r * 0.35, r * 0.16, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// Groups: creatures that act together. Orders go to all of them. Without orders they
// stay around the first of them (the head), collect what lies there, and fight back as one.
// One on its own fights back too, and then returns to where it was left. So it does when it
// has fetched what another one passed to it.
// tad.group is the id its group shares, or null. A joined body is in it as a whole.
const ALARM_TIME = 6000;      // How long a hit on one keeps all of them after the attacker
const ALARM_LEASH = 450;      // They let it go once it is this far from home
const PACK_RANGE = 380;       // The others of its pack this close to anyone are fought too
const THREAT_RANGE = 200;     // An angry creature this close counts as an attack
const FALL_BACK = 0.3, RETURN = 0.6; // Health at which one leaves a fight, and comes back
const SAFE_GAP = 300;         // How far such a one keeps from any foe
const alarms = new Map();     // group → foe id → time of its last hit

const unitOf = (tad) => (isCarried(tad) ? anchorOf(tad) : tad); // A joined body acts as one
const headOf = (tad) => unitOf((tad.group && myTadpoles.find(t => t.group === tad.group)) || tad);
const groupOf = (tad) => { const head = headOf(tad); return myTadpoles.filter(t => headOf(t) === head); };
const unitsOf = (tads) => [...new Set(tads.map(unitOf))];
const isGrouped = (tad) => unitsOf(groupOf(tad)).length > 1;

function makeGroup(tads) {
  const id = tads.find(t => t.group)?.group || `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  for (const t of tads.flatMap(groupOf)) t.group = id;
  groupsChanged();
}

function leaveGroup(tads) {
  const leaving = unitsOf(tads);
  for (const t of myTadpoles) if (leaving.includes(unitOf(t))) t.group = null;
  groupsChanged();
}

function groupsChanged() {
  waitingForSupportTarget = false;
  supportSourceId = null;
  syncCreaturesToServer();
  updateSelectionCount();
}

function updateGroups() {
  // Sent to a bite that somebody has eaten by now: that order is done
  const isEaten = (target) => target?.isFoodTarget && target.foodId && !food[target.foodId];
  for (const t of myTadpoles) if (isEaten(t.moveTarget)) t.moveTarget = null;
  if (isEaten(moveTarget)) moveTarget = null;

  // Cells joined to a member are in its group too
  for (const { mates } of bodyMap.values()) {
    const id = mates.find(t => t.group)?.group || null;
    for (const t of mates) t.group = id;
  }
}

// ---------- Who is selected ----------
// Whoever is clicked, or in the box, is picked. What they are joined to comes along, and so does the
// group of one that is clicked. A body only moves as a whole, but the middle of its picked cells is what
// goes where one clicks. Those that are picked come first, and the very first is the one upgraded
const pickedIds = new Set(); // Ids, like selectedTadpoles, which holds all of them
const isPicked = (tad) => pickedIds.has(tad.id);
function selectThose(picked, along = picked.flatMap(matesOf)) {
  pickedIds.clear();
  selectedTadpoles.clear();
  for (const t of picked) pickedIds.add(t.id);
  for (const t of [...picked, ...along]) selectedTadpoles.add(t.id);
}
function selectGroup(tad) { selectThose([tad], groupOf(tad)); }
// With shift one more, or one less. A body stays selected until the last cell that was picked in it is let go
function selectAlso(tad) {
  const mates = matesOf(tad), isIn = mates.length > 1 ? isPicked(tad) : selectedTadpoles.has(tad.id);
  const picked = creaturesOf(pickedIds).filter(t => t !== tad), along = creaturesOf(selectedTadpoles).filter(t => t !== tad);
  if (!isIn) return selectThose([...picked, tad], [...along, ...mates]);
  selectThose(picked, mates.some(t => picked.includes(t)) ? [...along, tad] : along.filter(t => !mates.includes(t)));
}
const creaturesOf = (ids) => [...ids].map(id => myTadpoles.find(t => t.id === id)).filter(Boolean);
// After whatever else has changed it: who is gone is forgotten, and the first one always is picked
function tidySelection() {
  for (const id of pickedIds) if (!selectedTadpoles.has(id)) pickedIds.delete(id);
  const first = selectedCreature();
  if (first) pickedIds.add(first.id);
}
// What is to arrive of each body that is sent somewhere: the middle of its picked cells. Without any it goes by its own
function gripsOf(tads) {
  const grips = new Map();
  for (const t of tads) {
    const mates = bodyOf(t)?.mates || [], held = mates.filter(isPicked);
    if (held.length && held.length < mates.length) grips.set(t.body.id, middleOf(held));
  }
  return grips;
}

// What the button does with the current selection
function groupAction() {
  const picked = myTadpoles.filter(t => selectedTadpoles.has(t.id)), units = unitsOf(picked);
  if (!units.length || unitsOf(myTadpoles).length < 2) return null;
  if (new Set(units.map(headOf)).size > 1) return { text: 'Group', run: () => makeGroup(picked) };
  if (!isGrouped(units[0])) {
    return { text: 'Group', run: () => {
      waitingForSupportTarget = true;
      supportSourceId = picked[0].id;
      updateSelectionCount();
    } };
  }
  const all = units.length === unitsOf(groupOf(units[0])).length;
  return { text: all ? 'Ungroup' : 'Leave group', run: () => leaveGroup(picked) };
}

function updateGroupButton() {
  const action = waitingForSupportTarget ? { text: 'Click who joins' } : groupAction();
  supportBtn.classList.toggle('hidden', !action);
  supportBtn.classList.toggle('active', waitingForSupportTarget);
  if (action) supportBtn.textContent = action.text;
}

function clickGroupButton() {
  if (waitingForSupportTarget) groupsChanged();
  else groupAction()?.run();
}

// While choosing who joins: true if the click was used up
function pickForGroup(tad) {
  if (!waitingForSupportTarget) return false;
  const source = myTadpoles.find(t => t.id === supportSourceId);
  if (!source || headOf(source) === headOf(tad)) groupsChanged();
  else {
    makeGroup([source, tad]);
    selectGroup(source);
    updateSelectionCount();
  }
  return true;
}

// Who acts together, grouped or joined, numbered for the list: 0 is alone
function groupNumbers() {
  const heads = [];
  return new Map(myTadpoles.map(tad => {
    if (groupOf(tad).length < 2) return [tad, 0];
    const head = headOf(tad);
    if (!heads.includes(head)) heads.push(head);
    return [tad, heads.indexOf(head) + 1];
  }));
}

// ---------- Orders ----------
const STEER_KEYS = ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's'];
const isSteered = (tad) => selectedTadpoles.has(tad.id) && STEER_KEYS.some(k => keys[k]);
const isAlive = (foe) => !!foe && !(foe.health <= 0) && !!(npcs[foe.id] || strangers[foe.id] || foe.isObject || myTadpoles.includes(foe));
// Where the player sent it. Stays until all who were sent have arrived
const goalOf = (tad) => tad.moveTarget || (selectedTadpoles.has(tad.id) && moveTarget) || null;
const isOnTheWay = (tad) => !!goalOf(tad) && tad.reachedTarget !== goalOf(tad);
// What it was sent at. What a group went on to by itself is no order: its members fight it
// as they defend each other, so a badly hurt one may back off
function sentAt(tad) {
  const foe = tad.attackTarget || (selectedTadpoles.has(tad.id) && attackTarget);
  return isAlive(foe) && !(wentOnTo.has(foe.id) && isGrouped(tad)) ? npcs[foe.id] || strangers[foe.id] || foe : null;
}
const hasOrders = (tad) => isSteered(tad) || isOnTheWay(tad) || !!sentAt(tad);
const isBusy = (tad) => hasOrders(tad) || tasks.has(tad) || posts.has(tad) || !!dockOf(tad);

// Sent to one place, everyone gets a berth there. They keep their arrangement, only closer
// together, so nobody has to cross anyone's way
const berths = new Map(); // The order's place → creature → { x, y }
const placeKey = (p) => `${Math.round(p.x)},${Math.round(p.y)}`;
function berthOf(tad, order) {
  const key = placeKey(order), now = Date.now();
  let places = berths.get(key);
  const isEaterOut = places?.eater && now - places.at > 500 && !(myTadpoles.includes(places.eater) && canStoreFood(places.eater));
  if (!places?.has(tad) || isEaterOut) {
    const sent = unitsOf(myTadpoles).filter(t => goalOf(t) && placeKey(goalOf(t)) === key && !t.isHibernating);
    if (!sent.includes(tad)) sent.push(tad);
    berths.set(key, places = arrange(sent, order));
    // Sent to a bite: whoever is there first takes it, the others come along
    if (order.isFoodTarget) {
      const eater = [...sent].sort((a, b) => canStoreFood(b) - canStoreFood(a) || timeTo(a, order) - timeTo(b, order))[0];
      const { x, y } = places.get(eater);
      for (const p of places.values()) Object.assign(p, { x: p.x + order.x - x, y: p.y + order.y - y });
      Object.assign(places, { eater, at: now });
    }
    for (const k of berths.keys()) if (k !== key && !myTadpoles.some(t => goalOf(t) && placeKey(goalOf(t)) === k)) berths.delete(k);
  }
  return places.get(tad);
}

function arrange(units, spot) {
  if (units.length < 2) return new Map(units.map(t => [t, { x: spot.x, y: spot.y }]));
  const at = units.map(centreOf), size = units.map(girthOf);
  if (Terrain.distanceAt(spot.x, spot.y) < 10) spot = Terrain.clearSpot(spot.x, spot.y, 20); // All on one side of the rock
  const mid = { x: at.reduce((sum, p) => sum + p.x, 0) / at.length, y: at.reduce((sum, p) => sum + p.y, 0) / at.length };
  const wide = Math.sqrt(size.reduce((sum, r) => sum + (r + 12) ** 2, 0)) * 1.15;
  const farthest = Math.max(1, ...at.map(p => Math.hypot(p.x - mid.x, p.y - mid.y)));
  const shrink = Math.min(1, wide / farthest);
  const places = at.map((p, i) => ({ x: (p.x - mid.x) * shrink + Math.cos(i * 2.4) * 0.5, y: (p.y - mid.y) * shrink + Math.sin(i * 2.4) * 0.5 }));
  for (let round = 0; round < 40; round++) {
    for (let i = 0; i < places.length; i++) for (let j = i + 1; j < places.length; j++) {
      const a = places[i], b = places[j], dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 1;
      const lack = size[i] + size[j] + 18 - dist;
      if (lack <= 0) continue;
      a.x -= dx / dist * lack / 2; a.y -= dy / dist * lack / 2;
      b.x += dx / dist * lack / 2; b.y += dy / dist * lack / 2;
    }
  }
  return new Map(units.map((t, i) => {
    const place = { x: spot.x + places[i].x, y: spot.y + places[i].y };
    // Not into a rock, nor behind one
    if (Terrain.distanceAt(place.x, place.y) >= size[i] && Terrain.sees(spot, place)) return [t, place];
    const near = Terrain.clearSpot(spot.x + places[i].x * 0.4, spot.y + places[i].y * 0.4, Math.min(size[i], 40));
    return [t, near];
  }));
}

// Cells with a slow job would hold up everybody. On the way with their group they are taken in tow by the
// fastest: that costs it speed, but nobody has to crawl. Walls are too heavy for that
const TOW = 0.6;
function takeInTow(units) {
  for (const t of units) t.inTow = 0;
  const lead = units.length > 1 && headOf(units[0]), going = units.filter(t => isOnTheWay(t) || (lead && isOnTheWay(lead) && !hasOrders(t)));
  const fastest = Math.max(0, ...going.map(paceOf)) * TOW;
  const isHeavy = (t) => matesOf(t).every(c => Structures.speedOf(c) < 1 && Structures.towedSpeedOf(c) > Structures.speedOf(c));
  for (const t of going) if (paceOf(t) < fastest && isHeavy(t)) t.inTow = fastest;
}

// Those of a group who are sent somewhere travel at the pace of the slowest, as a share of
// one's own speed. Walls barely move, so nobody waits for those
const MARCHES = 0.1; // Slower than this, as a share of a tadpole's speed, doesn't count
function marchOf(tad) {
  const goal = goalOf(tad);
  if (!goal || !isGrouped(tad)) return 1;
  const mine = paceOf(tad);
  let slowest = mine;
  for (const other of unitsOf(groupOf(tad))) {
    if (other === tad || !canAct(other)) continue;
    const pace = paceOf(other), isComing = isOnTheWay(other) ? placeKey(goalOf(other)) === placeKey(goal) : tad === headOf(tad) && !hasOrders(other);
    if (isComing && pace >= MARCHES) slowest = Math.min(slowest, pace);
  }
  return slowest / mine;
}

// ---------- Foes ----------
function raiseAlarm(victim, foe) {
  if (!foe || !victim) return;
  if (isOfHerd(foe)) Behemoth.fought();
  const key = alarmKey(headOf(victim));
  if (!alarms.has(key)) alarms.set(key, new Map());
  alarms.get(key).set(foe.id, Date.now());
  Alerts.raise(victim, foe);
}
const alarmKey = (head) => head.group || head.id; // Outlives the head
// Other players' creatures that have just hurt one of ours
function strangersAtUs(now = Date.now()) {
  const ids = [...alarms.values()].flatMap(hits => [...hits].filter(([, at]) => now - at < ALARM_TIME).map(([id]) => id));
  return [...new Set(ids)].map(id => strangers[id]).filter(isAlive);
}

// Wild creatures that belong together: a swarm, a band of raiders, the guards of one place
const packOf = (foe) => foe.pool || (['swarm', 'raider'].includes(foe.variant) ? foe.variant : isOfHerd(foe) ? 'behemoth' : null);
const isOfHerd = (foe) => foe.variant === 'behemoth' || foe.variant === 'outrider';
const isOurBusiness = (foe) => !isOfHerd(foe) || Behemoth.isAfterUs(); // An angry Behemoth only goes for those who struck it
const isUpForIt = (foe) => !(foe.pool || isOfHerd(foe)) || !!foe.provoked; // Guards that calmed down are left in peace, and so is a Behemoth
const wentOnTo = new Set();   // Ids of foes that ours turned to by themselves, after the one they were sent at

// Whoever was sent at one of a pack goes on to the next of it, until none is left near
function followUpAttacks() {
  const isOver = (foe) => !isAlive(foe) || (wentOnTo.has(foe.id) && !isUpForIt(npcs[foe.id]));
  const fallen = new Map();
  for (const foe of [attackTarget, ...myTadpoles.map(t => t.attackTarget)]) if (foe && isOver(foe)) fallen.set(foe.id, foe);
  for (const [id, foe] of fallen) {
    wentOnTo.delete(id);
    const isSelection = attackTarget?.id === id;
    const sent = myTadpoles.filter(t => t.attackTarget?.id === id);
    const pack = packOf(foe), around = sent.length ? sent : [foe];
    const gap = (n) => Math.min(...around.map(t => distanceBetween(t, n)));
    const next = pack && Object.values(npcs)
      .filter(n => packOf(n) === pack && isUpForIt(n) && isAlive(n) && gap(n) < ALARM_LEASH)
      .sort((a, b) => gap(a) - gap(b))[0] || null;
    if (next) wentOnTo.add(next.id);
    for (const t of sent) t.attackTarget = next;
    if (isSelection) attackTarget = next;
  }
}

// ---------- Who does what ----------
// A few times a second each group shares out what there is to do: who takes which foe, who
// fetches what, who gets out of the fight. Everyone keeps its task until another is clearly
// better, so nobody dithers.
const PLAN_EVERY = 100;
const OWN_FOE = 240;          // This much further one goes for a foe that nobody is at yet
const tasks = new Map();      // creature → { foe, foes } or { find, isErrand } or { flee: foes }
const camps = new Map();      // head → where its group is at home
const posts = new Map();      // creature that left its place on its own account → that place
const lastOrders = new WeakMap(); // creature → when it last had an order
const stays = new WeakMap();  // creature → how it keeps with its group: { isResting, place }
let planned = { at: 0, orders: '' };

// Farms, unless it has to defend itself
const isAtFarm = (tad) => !!tad.isFarming && !tasks.get(tad)?.foe && !posts.has(tad);
const canAct = (tad) => !tad.isHibernating && !isAtFarm(tad) && !tad.isSplitting && !tad.bornFrom;
const wasJustHit = (tad, now) => now - (tad.lastHit || 0) < ALARM_TIME;
const timeTo = (tad, p) => Math.hypot(tad.x - p.x, tad.y - p.y) / topSpeedOf(tad) * 2.8; // As the way of a tadpole

function planGroups() {
  updateGroups();
  followUpAttacks();
  const units = unitsOf(myTadpoles).filter(t => !Base.isOnDuty(t)), now = Date.now(), groups = new Map(); // Guards and gatherers see to themselves (home.js)
  for (const t of posts.keys()) if (!units.includes(t)) posts.delete(t);
  for (const t of units) {
    if (hasOrders(t)) {
      lastOrders.set(t, now);
      posts.delete(t);
    }
    const head = headOf(t);
    if (!groups.has(head)) groups.set(head, []);
    groups.get(head).push(t);
  }
  for (const head of camps.keys()) if (!groups.has(head)) camps.delete(head);
  for (const [head, members] of groups) moveCamp(head, members);
  for (const members of groups.values()) takeInTow(members);

  const orders = units.map(t => `${t.id}${t.group}${t.attackTarget?.id}${isOnTheWay(t)}`).join() + attackTarget?.id;
  const isStale = now - planned.at > PLAN_EVERY || orders !== planned.orders || [...tasks.values()].some(task => task.foe && !isAlive(task.foe));
  if (!isStale) return;
  planned = { at: now, orders };
  const before = new Map(tasks);
  tasks.clear();
  for (const team of teamsOf(groups)) shareFoes(team, before, now);
  for (const [head, members] of groups) sendOnErrands(head, members, now);
  for (const [head, members] of groups) if (members.length > 1) shareFinds(head, members, before, now);
}

// At home is where the player sent them, or around the head. When the head leaves for a
// fight or a find it stays where it was, and they all come back to it
function moveCamp(head, members) {
  const at = centreOf(head), goal = goalOf(head), camp = camps.get(head);
  if (goal && members.some(t => t !== head && goalOf(t) && placeKey(goalOf(t)) === placeKey(goal))) camps.set(head, { x: goal.x, y: goal.y });
  else if (camp && !hasOrders(head) && (tasks.has(head) || camp.isLeft) && distanceBetween(at, camp) < ALARM_LEASH * 1.5) {
    const flow = Landmarks.currentAt(camp.x, camp.y);
    Object.assign(camp, { x: camp.x + flow.x, y: camp.y + flow.y, isLeft: tasks.has(head) || distanceBetween(at, camp) > 120 });
  } else camps.set(head, at);
}

// Groups, and whoever else was sent at the same foe
function teamsOf(groups) {
  const teams = [];
  for (const [head, units] of groups) {
    const targets = new Set(units.map(sentAt).filter(Boolean).map(foe => packOf(foe) || foe.id));
    const team = { units: [...units], targets, camps: units.length > 1 || !targets.size ? [head] : [] };
    for (const other of teams.filter(o => [...o.targets].some(id => targets.has(id)))) {
      team.units.unshift(...other.units);
      team.camps.unshift(...other.camps);
      other.targets.forEach(id => targets.add(id));
      teams.splice(teams.indexOf(other), 1);
    }
    teams.push(team);
  }
  return teams;
}

// Everyone they have to deal with
function foesOf(team, able, before, now) {
  const foes = new Map(), add = (foe) => isAlive(foe) && foes.set(foe.id, npcs[foe.id] || strangers[foe.id] || foe);
  const isNear = (foe, range) => able.some(t => distanceBetween(t, foe) < range);
  const fought = new Set([...before.values()].map(task => task.foe?.id)); // Followed a little further, or they would run to and fro at the edge
  const isInLeash = (foe, camp) => distanceBetween(foe, camp) < ALARM_LEASH + (fought.has(foe.id) ? 80 : 0);
  for (const t of able) {
    const foe = t.attackTarget;
    if (sentAt(t)) add(sentAt(t));
    else if (foe && isNear(foe, ALARM_LEASH)) add(foe);
  }
  for (const head of team.camps) {
    const camp = camps.get(head), hits = alarms.get(alarmKey(head)) || new Map();
    // One on its own only minds what hit it since it was last steered: whoever escapes doesn't turn back
    const isAlone = !isGrouped(head), since = isAlone ? lastOrders.get(head) || 0 : 0;
    for (const [id, at] of hits) {
      const foe = npcs[id] || strangers[id];
      if (!isAlive(foe) || now - at > ALARM_TIME || at <= since) hits.delete(id);
      else if (isInLeash(foe, camp) || (now - at < 1500 && isNear(foe, 120))) add(foe);
    }
    if (!isAlone) for (const n of Object.values(npcs)) {
      if (n.provoked && (!n.isIdlePlayer || (n.isWild && Base.canFight(n))) && isOurBusiness(n) && isNear(n, THREAT_RANGE) && isInLeash(n, camp)) add(n);
    }
  }
  const packs = new Set([...foes.values()].map(packOf).filter(Boolean));
  if (packs.size) for (const n of Object.values(npcs)) if (packs.has(packOf(n)) && isUpForIt(n) && isNear(n, PACK_RANGE)) add(n);
  return [...foes.values()];
}

// One foe for each of them, as long as there are enough. Then they double up, more on the strong
function shareFoes(team, before, now) {
  const able = team.units.filter(t => (canAct(t) || (isAtFarm(t) && wasJustHit(t, now))) && !isOnTheWay(t) && !isSteered(t));
  const isAlone = team.units.length < 2;
  if (!able.length || (isAlone && sentAt(able[0]) && !bodyOf(able[0]))) return;
  const foes = foesOf(team, able, before, now);
  for (const t of able) {
    const health = t.health / maxHealthOf(t);
    if (!foes.length || isAlone || t.body || health > RETURN || sentAt(t)) t.fallingBack = false; // Alone, nobody else sees to the foes
    else if (health < FALL_BACK) t.fallingBack = true;
    if (t.fallingBack) tasks.set(t, { flee: foes });
  }
  if (!foes.length) return;

  const left = new Set(able.filter(t => !t.fallingBack)), hurt = able.filter(t => t.fallingBack);
  const leads = new Set([...left].map(sentAt).filter(Boolean));
  const costs = new Map();
  for (const t of left) {
    for (const foe of foes) {
      const way = timeTo(t, foe);
      // A wall is no hunter: it takes what comes to it, unless it was sent
      if (topSpeedOf(t) < 0.3 && sentAt(t) !== foe && way > 700) continue;
      if (Home.isRooted(t) && distanceBetween(centreOf(t), foe) > girthOf(t) + reachTo(foe) - 20) continue; // Nor does a Protector leave its circle
      let cost = way + (Terrain.sees(t, foe) ? 0 : 200);
      if (before.get(t)?.foe?.id === foe.id) cost -= 80;
      if (hurt.some(h => distanceBetween(h, foe) < 160)) cost -= 100; // It is after one that can't fight
      costs.set(`${t.id} ${foe.id}`, cost);
    }
  }
  const strength = new Map(foes.map(foe => [foe, Math.max(1, (foe.health || 0) / (3 * ATTACK_DAMAGE))]));
  const at = new Map(foes.map(foe => [foe, 0]));
  while (left.size) {
    let best = null, lowest = Infinity;
    for (const t of left) for (const foe of foes) {
      const cost = costs.get(`${t.id} ${foe.id}`) + OWN_FOE * at.get(foe) / strength.get(foe) - (leads.has(foe) && !at.get(foe) ? 5000 : 0);
      if (cost < lowest) { lowest = cost; best = { t, foe }; }
    }
    if (!best) break;
    left.delete(best.t);
    at.set(best.foe, at.get(best.foe) + 1);
    tasks.set(best.t, { foe: best.foe, foes });
    if ((isAlone || best.t.isFarming) && !hasOrders(best.t)) keepPost(best.t, now);
  }
}

// It comes back to where it is now. If the way back takes too long, it stays where it is
function keepPost(tad, now) {
  if (!posts.has(tad)) posts.set(tad, centreOf(tad));
  posts.get(tad).until = now + 12000;
}

// ---------- Collecting ----------
const FIND_RANGE = 380;
// It fits through on the straight way there, until it touches it
function canGetTo(tad, p) {
  const at = centreOf(tad), girth = girthOf(tad), way = Math.max(0, 1 - girth / (distanceBetween(at, p) || 1));
  return Terrain.sees(at, p) && Terrain.freeLine(at.x, at.y, at.x + (p.x - at.x) * way, at.y + (p.y - at.y) * way, girth < 20 ? 7 : girth);
}

// What one was passed (see items.js) it gets for itself, as soon as it has nobody to fight. An
// order from before that waits. After a newer one it still goes, unless that has led it far away
// (a fight may: from there it comes back anyway)
const ERRAND_RANGE = 700;
function sendOnErrands(head, members, now) {
  for (const t of members) {
    if (tasks.has(t) || !canAct(t) || isSteered(t) || sentAt(t) || dockOf(t)) continue;
    const gap = (p) => distanceBetween(centreOf(t), p.item);
    const mine = passes.filter(p => p.item && !p.item.asked && unitOf(p.to) === t).sort((a, b) => gap(a) - gap(b));
    const ordered = lastOrders.get(t) || 0, home = posts.get(t) || centreOf(head);
    const next = mine.find(p => {
      if (isOnTheWay(t)) return goalOf(t) === p.goal;
      return ordered <= p.at || (now - ordered > 1000 && isSafeFor(members, p.item)(p.item));
    });
    if (!next) continue;
    if (Math.min(gap(next), distanceBetween(home, next.item)) > ERRAND_RANGE) endPass(next);
    else {
      tasks.set(t, { find: { at: next.item, kind: next.kind, worth: 0 }, isErrand: true });
      if (members.length < 2 && !hasOrders(t)) keepPost(t, now);
    }
  }
}
const isOnErrand = (tad) => !!tasks.get(tad)?.isErrand && !isSteered(tad) && !sentAt(tad);

// Tells which places around a spot they can go to by themselves
function isSafeFor(members, spot) {
  const guards = Object.values(npcs).filter(n => n.health > 0 && !n.calm && ['behemoth', 'phage', 'sentinel', 'boss', 'dickinsonia', 'snare', 'burster', 'amoeba', 'amoebaHalf'].includes(n.variant));
  // Wild cells leave those alone who come with a cell
  const hunters = members.some(t => t.type === 'cell') ? [] : Object.values(npcs).filter(n => n.type === 'cell' && !n.variant && !n.isIdlePlayer && n.health > 0);
  const vents = hasTech('thermophily') ? [] : Landmarks.landmarksNear(spot.x, spot.y, FIND_RANGE * 1.4).filter(l => l.kind === 'vent');
  return (p) => !guards.some(n => distanceBetween(n, p) < 380) && !hunters.some(n => distanceBetween(n, p) < 240) &&
    !vents.some(l => distanceBetween(l, p) < Landmarks.KINDS.vent.plume + 15);
}

// What lies around home goes to whoever is there first, one thing each. What a kill or
// a dying creature left behind comes first, and even the head goes for it
function shareFinds(head, members, before, now) {
  const free = members.filter(t => canAct(t) && !isBusy(t) && !Home.isRooted(t) && topSpeedOf(t) > 0.3);
  if (!free.length) return;
  const camp = camps.get(head), course = courseOf(head);
  const kills = spoils.filter(s => s.leaderId === head.id && s.until > now);
  const isSpoil = (f) => kills.some(s => distanceBetween(f, s) < SPOILS_RADIUS);
  const finds = [];
  for (const item of Object.values(looseItems)) {
    if (item.sealed || item.asked || item.pass || item.owner === socket.id || item.isUnwanted || !canPickUp(item.kind)) continue;
    if (distanceBetween(item, camp) < FIND_RANGE * 1.4) finds.push({ at: item, kind: item.kind, worth: 150 });
  }
  for (const f of Object.values(food)) {
    const worth = isSpoil(f) ? 70 : 0;
    if (distanceBetween(f, camp) < FIND_RANGE * (worth ? 1.4 : 1)) finds.push({ at: f, kind: 'plankton', worth });
  }
  if (!finds.length) return;

  const isSafe = isSafeFor(members, camp), pairs = [];
  for (const find of finds) {
    if (!isSafe(find.at)) continue;
    for (const t of free) {
      const { at, kind, worth } = find;
      if (!worth && t === head) continue;
      if (kind === 'plankton' ? !canStoreFood(t) : !roomFor(t, kind)) continue;
      if (kind === 'nucleotide' && t.type === 'bacteria') continue; // It has no use for one
      if (now < (at.sentUntil || 0) && at.wantedBy !== t.id) continue;
      // While the head travels, only what lies close to the way
      if (course?.isLong && !worth && !(distanceBetween(at, t) < 130 && (at.x - t.x) * course.x + (at.y - t.y) * course.y > 0)) continue;
      const cost = timeTo(t, at) - worth - (before.get(t)?.find?.at === at ? 60 : 0) - (kind !== 'plankton' && heldOf(t, kind) ? 60 : 0);
      pairs.push({ t, find, cost });
    }
  }
  const taken = new Set();
  let looks = 80; // Among walls many are out of sight, and looking takes time
  for (const { t, find } of pairs.sort((a, b) => a.cost - b.cost)) {
    if (tasks.has(t) || taken.has(find)) continue;
    if (!looks--) break;
    if (!canGetTo(t, find.at)) continue;
    tasks.set(t, { find });
    taken.add(find);
  }
}

// ---------- Moving together ----------
// Where the head is going, if it is: { x, y } is its direction
function courseOf(head) {
  if (!hasOrders(head)) return null;
  const speed = Math.hypot(head.vx, head.vy), goal = goalOf(head) || sentAt(head);
  if (speed < 0.35) return null;
  return { x: head.vx / speed, y: head.vy / speed, speed, isLong: isSteered(head) || (!!goal && distanceBetween(head, goal) > 160) };
}

// What a member does on its own account: { attack } or { move: where } or { swim: how } or { rest }, or null
function groupDuty(tad) {
  if (isCarried(tad) || tad.isHibernating) return null;
  if (Base.isOnGuard(tad)) return Home.guardDuty(tad);
  if (Base.isGatherer(tad)) return Home.gatherDuty(tad);
  if (Base.isCarrier(tad)) return Home.carryDuty(tad);
  const dock = dockDuty(tad); // On its way to be joined to another
  if (!canAct(tad)) return dock;
  const task = tasks.get(tad);
  if (task?.foe) return isAlive(task.foe) ? { attack: task.foe } : { rest: true };
  if (task?.flee) return wayOut(tad, task.flee);
  if (dock) return dock;
  if (task?.isErrand) return { swim: { to: task.find.at, through: 1 } };
  const post = posts.get(tad);
  if (post) {
    if (distanceBetween(centreOf(tad), post) > 25 && Date.now() < post.until) return { swim: { to: post } };
    posts.delete(tad);
  }
  const members = unitsOf(groupOf(tad));
  if (members.length < 2) return null;
  if (task?.find) return { swim: { to: task.find.at, through: 1 } }; // Through it, on to the next
  return stepAside(tad) || stayNear(tad, members);
}

// Keeps with the group. Anywhere near is fine as long as there is room, so whoever has
// arrived rests until the group has really moved on
function stayNear(tad, members) {
  const head = headOf(tad), camp = camps.get(head), stay = stays.get(tad) || {};
  if (!camp) return null;
  stays.set(tad, stay);
  const at = centreOf(tad), mine = girthOf(tad), isHead = tad === head;
  const isAtSpot = isHead || camp.isLeft || !!goalOf(head); // Around a spot, not around the head
  const hub = isAtSpot ? camp : centreOf(head), course = isAtSpot ? null : courseOf(head);
  const near = isAtSpot ? 0 : girthOf(head) + mine + 14, far = near + 90 + 14 * members.length;
  const dx = at.x - hub.x, dy = at.y - hub.y, dist = Math.hypot(dx, dy) || 1;

  if (course) {
    stay.isResting = false;
    const ahead = dx * course.x + dy * course.y, aside = Math.abs(dy * course.x - dx * course.y);
    if (!course.isLong && dist < far) return { rest: true };
    if (ahead > 0 && aside < far) { // The head comes past anyway
      stay.place = null;
      return { rest: true };
    }
    // It keeps the place it has next to the head, drawn back behind it bit by bit
    stay.place ||= { angle: Math.atan2(dy, dx), gap: dist };
    const off = wrapAngle(stay.place.angle - Math.atan2(course.y, course.x));
    if (Math.abs(off) < 2) stay.place.angle += (off < 0 ? -1 : 1) * 0.02;
    stay.place.gap = Math.min(Math.max(stay.place.gap, near + 10), far - 30);
    // Where it is too narrow for that, right behind the head
    const beside = { x: hub.x + Math.cos(stay.place.angle) * stay.place.gap, y: hub.y + Math.sin(stay.place.angle) * stay.place.gap };
    const behind = { x: hub.x - course.x * (near + 10), y: hub.y - course.y * (near + 10) };
    const to = [beside, behind].find(p => isOpen(hub, p, mine)) || hub;
    return { swim: { to, vx: head.vx, vy: head.vy } };
  }
  stay.place = null;

  // Room to the others: a little more is wanted to stop than to stay
  let pushX = 0, pushY = 0;
  const isAtRest = Home.isKept(tad);
  for (const other of members) {
    if (other === tad || (isAtRest && isBusy(other))) continue; // In its bubble it lets the others pass, and stays
    const p = centreOf(other), ox = at.x - p.x, oy = at.y - p.y, gap = Math.hypot(ox, oy) || 1;
    const lack = mine + girthOf(other) + (stay.isResting ? 3 : 12) - gap;
    if (lack <= 0) continue;
    pushX += ox / gap * (lack + 9);
    pushY += oy / gap * (lack + 9);
  }
  const isFar = dist > (stay.isResting ? far + 40 : far - 25), isClose = dist < (stay.isResting ? near - 10 : near);
  stay.isResting = !isFar && !isClose && !pushX && !pushY;
  if (stay.isResting) return { rest: true };
  const gap = isFar ? far - 45 : isClose ? near + 12 : dist;
  const to = { x: hub.x + dx / dist * gap + pushX, y: hub.y + dy / dist * gap + pushY };
  if (isOpen(hub, to, mine)) return { swim: { to, pace: isFar ? 1 : 0.45 } };
  return isFar ? { swim: { to: hub } } : { rest: true }; // Round the rock, or there is no more room
}

// Is there room for one this wide, without a wall in between?
const isOpen = (from, p, girth) => Terrain.distanceAt(p.x, p.y) >= girth - 3 && Terrain.sees(from, p);

// One of ours wants through here: just far enough to the side
function stepAside(tad) {
  if (Home.isRooted(tad) || Home.isKept(tad)) return null;
  const at = centreOf(tad), mine = girthOf(tad);
  for (const other of unitsOf(myTadpoles)) {
    const speed = Math.hypot(other.vx, other.vy);
    if (other === tad || speed < 0.8 || !isBusy(other)) continue;
    const p = centreOf(other), ux = other.vx / speed, uy = other.vy / speed, dx = at.x - p.x, dy = at.y - p.y;
    const ahead = dx * ux + dy * uy, aside = dy * ux - dx * uy, room = mine + girthOf(other) + 10;
    if (ahead < 0 || ahead > room + speed * 32 || Math.abs(aside) > room) continue;
    const goal = goalOf(other) || tasks.get(other)?.foe || tasks.get(other)?.find?.at;
    if (goal && distanceBetween(goal, p) < ahead - room) continue; // It stops before it gets here
    const side = aside < 0 ? -1 : 1, step = room + 6 - Math.abs(aside);
    return { swim: { to: { x: at.x - uy * side * step, y: at.y + ux * side * step }, through: 1.2 } };
  }
  return null;
}

// Two of ours touch: how much of the way apart does the first one go? Whoever has something to
// do slips past, and the other makes room for it. Only a whole body doesn't budge for a single one
function wayApart(tad, other) {
  if (Home.isFirm(tad)) return 0; // A Protector that protects stays where it is
  if (Home.isFirm(other)) return 1;
  const isGoing = (t) => canAct(unitOf(t)) && isBusy(unitOf(t)), rests = isAtHome(tad), restsToo = isAtHome(other);
  if (rests !== restsToo) return rests ? 0 : 1;
  if (!canAct(tad) || !canAct(other)) return canAct(tad) ? 1 : canAct(other) ? 0 : 0.5;
  if (isGoing(tad) !== isGoing(other)) return isGoing(tad) || (tad.body && !other.body) ? 0 : 1;
  const mine = girthOf(tad), its = girthOf(other);
  return mine < its * 0.6 ? 1 : its < mine * 0.6 ? 0 : 0.5; // The small one round the big one
}
// At rest in the bubble of a Protector: nobody pushes it out of there
const isAtHome = (tad) => !isBusy(unitOf(tad)) && Home.isKept(tad);
// Who won't make room, or not in time: one much slower, a whole body for a single one, one that sleeps or farms
const staysPut = (other, tad) => !canAct(other) || isAtHome(other) || topSpeedOf(other) < topSpeedOf(tad) * 0.6 || (!!other.body && !tad.body);

// Out of a fight: where no foe is near, but not far from home. The others see to the foes
function wayOut(tad, foes) {
  const at = centreOf(tad), camp = camps.get(headOf(tad)) || at, mine = girthOf(tad);
  const threats = foes.filter(foe => isAlive(foe) && distanceBetween(foe, at) < SAFE_GAP + 160);
  if (!threats.length || Math.min(...threats.map(foe => distanceBetween(foe, at))) > SAFE_GAP) return { rest: true };
  const speed = Math.hypot(tad.vx, tad.vy) || 1;
  let to = null, best = -Infinity;
  for (let i = 0; i < 16; i++) {
    const ux = Math.cos(i * Math.PI / 8), uy = Math.sin(i * Math.PI / 8), p = { x: at.x + ux * 140, y: at.y + uy * 140 };
    if (Terrain.distanceAt(p.x, p.y) < mine + 4 || !Terrain.sees(at, p)) continue;
    const gap = Math.min(SAFE_GAP + 60, ...threats.map(foe => distanceBetween(foe, p)));
    const score = gap - Math.max(0, distanceBetween(p, camp) - 260) * 0.6 + (ux * tad.vx + uy * tad.vy) / speed * 30;
    if (score > best) { best = score; to = p; }
  }
  return to ? { swim: { to, through: 9 } } : { rest: true };
}

// ---------- Swimming ----------
// Round one of ours that won't make room in time: along its edge, on the side where it is
// already. If there is rock on both sides, straight on. gx, gy: the direction it wants
function roundOurs(tad, gx, gy, dist) {
  const at = centreOf(tad), mine = girthOf(tad);
  let first = null;
  for (const other of unitsOf(myTadpoles)) {
    if (other === tad || !staysPut(other, tad)) continue;
    const p = centreOf(other), dx = p.x - at.x, dy = p.y - at.y, ahead = dx * gx + dy * gy, aside = dy * gx - dx * gy, room = mine + girthOf(other) + 6;
    if (ahead <= 0 || ahead > Math.min(dist, room + 160) || Math.abs(aside) >= room) continue;
    if (!first || ahead - room < first.ahead - first.room) first = { ahead, aside, room, dx, dy, between: Math.hypot(dx, dy) };
  }
  if (!first) return { gx, gy };
  const { aside, room, dx, dy, between } = first, bow = Math.asin(Math.min(1, room / between));
  for (const side of aside > 0 ? [-1, 1] : [1, -1]) {
    const angle = Math.atan2(dy, dx) + side * bow, ux = Math.cos(angle), uy = Math.sin(angle), far = Math.min(60, between);
    if (isOpen(at, { x: at.x + ux * far, y: at.y + uy * far }, Math.min(mine, 20))) return { gx: ux, gy: uy };
  }
  return { gx, gy };
}

// Towards a place, so as to come to rest there or to keep pace with something. Speeding up
// takes its strength, but it brakes and turns in time instead of shooting past.
// through: how fast it may still be when it gets there. Returns { dx, dy } to swim by
function swim(tad, { to, vx = 0, vy = 0, pace = 1, through = 0, ease = 26 }) {
  const off = offCentre(tad), aim = { x: to.x + off.x, y: to.y + off.y }, via = headRound(tad, aim); // Round any rock in the way
  if (atDeadEnd(tad)) { // There is no way in: it waits as close as it gets
    tad.vx *= 0.95;
    tad.vy *= 0.95;
    return { dx: 0, dy: 0 };
  }
  let gx = via.x - tad.x, gy = via.y - tad.y;
  const dist = Math.hypot(gx, gy) || 1, top = topSpeedOf(tad) * pace;
  gx /= dist; gy /= dist;
  if (tad.type === 'bacteria' && !bodyOf(tad)) return dist > 5 ? { dx: gx, dy: gy } : { dx: 0, dy: 0 };
  ({ gx, gy } = roundOurs(tad, gx, gy, dist));
  // Past the others instead of into them
  const at = centreOf(tad), mine = girthOf(tad);
  let bend = 0, apartX = 0, apartY = 0;
  for (const other of unitsOf(myTadpoles)) {
    if (other === tad) continue;
    const p = centreOf(other), dx = p.x - at.x, dy = p.y - at.y, ahead = dx * gx + dy * gy, aside = dy * gx - dx * gy, room = mine + girthOf(other) + 8;
    const between = Math.hypot(dx, dy) || 1, lack = Math.max(0, 1 - (between - room + 8) / 12);
    apartX -= dx / between * lack;
    apartY -= dy / between * lack;
    if (staysPut(other, tad) || ahead <= 0 || ahead > Math.min(dist, room + 50) || Math.abs(aside) >= room) continue;
    bend += (aside > 0 || (aside === 0 && tad.id < other.id) ? -1 : 1) * (1 - Math.abs(aside) / room);
  }
  if (bend) {
    const turn = Math.max(-1, Math.min(1, bend)) * 0.9, cos = Math.cos(turn), sin = Math.sin(turn);
    [gx, gy] = [gx * cos - gy * sin, gx * sin + gy * cos];
  }
  const speed = via === aim ? Math.min(top, Math.max(through, dist / ease)) : top;
  let wx = vx + gx * speed + apartX, wy = vy + gy * speed + apartY;
  const over = Math.hypot(wx, wy) / top;
  if (over > 1) { wx /= over; wy /= over; }
  const ax = wx / FRICTION - tad.vx, ay = wy / FRICTION - tad.vy, need = Math.hypot(ax, ay);
  if (need < 1e-4) return { dx: 0, dy: 0 };
  const now = Math.hypot(tad.vx, tad.vy), along = now ? (ax * tad.vx + ay * tad.vy) / (need * now) : 1;
  const limit = MOVE_SPEED * paceOf(tad) + now * (0.09 * Math.max(0, -along) + 0.06 * Math.sqrt(Math.max(0, 1 - along * along)));
  const share = Math.min(1, limit / need);
  tad.vx += ax * share;
  tad.vy += ay * share;
  return { dx: 0, dy: 0 };
}

// How a foe moves, in pixels per step. Of others' creatures the server says it (wild ones by its
// own steps, which are twice as long), of things and ours it shows
const motions = new WeakMap();
function motionOf(foe) {
  if (npcs[foe.id] === foe) return { vx: foe.vx * 0.5, vy: foe.vy * 0.5 };
  if (strangers[foe.id]) return { vx: strangers[foe.id].vx || 0, vy: strangers[foe.id].vy || 0 };
  const now = performance.now(), was = motions.get(foe);
  if (!was || now - was.at > 500) {
    motions.set(foe, { x: foe.x, y: foe.y, at: now, vx: 0, vy: 0 });
    return { vx: 0, vy: 0 };
  }
  if ((foe.x !== was.x || foe.y !== was.y || now - was.at > 100) && now > was.at) {
    const steps = (now - was.at) / (1000 / 60), jump = Math.hypot(foe.x - was.x, foe.y - was.y);
    const isJump = jump > 60;
    was.vx += ((isJump ? 0 : (foe.x - was.x) / steps) - was.vx) * 0.25;
    was.vy += ((isJump ? 0 : (foe.y - was.y) / steps) - was.vy) * 0.25;
    Object.assign(was, { x: foe.x, y: foe.y, at: now });
  }
  return was;
}

// Up to a foe by the shortest way, and there it keeps circling it within reach. Several at
// the same foe spread out around it, each from the side it came from
function closeIn(tad, foe) {
  const mine = girthOf(tad), touch = (foe.radius || 0) + mine, reach = reachTo(foe);
  const hold = foe.variant === 'golden' ? touch + 10 : Math.max(touch + 8, Math.min(Math.max(reach * 0.7, touch + 18), reach - 14));
  const motion = motionOf(foe), dist = distanceBetween(tad, foe) || 1;
  const own = Math.atan2(tad.y - foe.y, tad.x - foe.x);
  let side = own;
  for (const [other, task] of tasks) {
    if (other === tad || task.foe?.id !== foe.id || distanceBetween(other, foe) > hold * 2.2) continue;
    const off = wrapAngle(side - Math.atan2(other.y - foe.y, other.x - foe.x)) || (tad.id < other.id ? 1e-3 : -1e-3);
    const room = 2 * Math.asin(Math.min(1, (mine + girthOf(other) + 8) / (2 * hold)));
    if (Math.abs(off) < room) side += Math.sign(off) * (room - Math.abs(off)) / 2;
  }
  // It keeps up with one that swims off, but doesn't dance along with one that comes closer
  const ux = (foe.x - tad.x) / dist, uy = (foe.y - tad.y) / dist, off = Math.max(0, motion.vx * ux + motion.vy * uy), vx = ux * off, vy = uy * off;
  const isThere = dist < Math.min(hold + 12, reach - 2);
  const gap = isThere ? Math.max(Math.min(dist, hold), touch + 5) : hold;
  // Cuts off one that swims away
  const lead = isThere ? 0 : Math.min(45, dist / Math.max(0.5, topSpeedOf(tad)) * 0.7);
  const spin = isThere && topSpeedOf(tad) > 0.3 ? 0.5 * Combat.spinOf(foe) : 0;
  const spots = [side + spin, side, own].map(a => ({ x: foe.x + motion.vx * lead + Math.cos(a) * gap, y: foe.y + motion.vy * lead + Math.sin(a) * gap }));
  const to = spots.find(p => isOpen(foe, p, Math.min(mine, 20))) || foe; // With a wall in between it goes round
  return swim(tad, { to, vx, vy, ease: isThere ? 30 : 14 });
}

// Foes the selected ones have taken on besides the one they were sent at
function otherFoes() {
  if (!attackTarget) return [];
  const foes = new Map();
  for (const [tad, { foe }] of tasks) if (foe && foe.id !== attackTarget.id && selectedTadpoles.has(tad.id) && isAlive(foe)) foes.set(foe.id, npcs[foe.id] || strangers[foe.id] || foe);
  return [...foes.values()];
}

// A joined cell can't steer, but it strikes whichever of their foes is in its own reach
const isInReach = (tad, foe) => isAlive(foe) && distanceBetween(foe, tad) < reachTo(foe) && Terrain.sees(tad, foe);
// Of a foe that is joined with others, the cell it can reach. The one it is after may be on the far side
const partInReach = (tad, foe) => Combat.crewOf(foe).find(part => isInReach(tad, part));
function foeInReach(tad) {
  const main = anchorOf(tad).strikeTarget;
  if (!main || isInReach(tad, main)) return main;
  return partInReach(tad, main) || (tasks.get(anchorOf(tad))?.foes || []).find(foe => isInReach(tad, foe)) || main;
}

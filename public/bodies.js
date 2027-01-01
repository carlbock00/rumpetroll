// Cells joined into one swimming body. Tail cells drive it, stinger cells hit,
// and whatever sits at the front takes the bites. Each cell stays its own creature.
// tad.body = { id, col, row, turn }: the body it belongs to, its slot in there, and which way it
// points in quarters of a circle (see structures.js). Loaded before game.js, sharing its scope.
const BODY_MAX = 30;
const JOIN_RANGE = 520;  // How far apart two cells can be told to join
const BODY_CELL = 29;    // The radius of a joined cell
const QUARTER = Math.PI / 2;
// A cell has eight sides, in radii: four long ones, FLAT away from its middle and reaching EDGE to both
// sides, and short ones between them. Where four cells meet, those leave a small gap
const FLAT = Structures.SLOT / 2 / BODY_CELL, EDGE = 0.425, CORNER = (FLAT + EDGE) / Math.SQRT2; // CORNER: how far away the short ones are
const octagon = (radius, turn = 0) => Array.from({ length: 8 }, (_, i) => {
  const a = turn + (i >> 1) * QUARTER, along = i % 2 ? EDGE : -EDGE;
  return [(Math.cos(a) * FLAT - Math.sin(a) * along) * radius, (Math.sin(a) * FLAT + Math.cos(a) * along) * radius];
});

let bodyMap = new Map();  // body id → { mates, anchor, thrust }, renewed every step
const bodyOf = (tad) => (tad.body ? bodyMap.get(tad.body.id) : null);
const matesOf = (tad) => bodyOf(tad)?.mates || [tad];
const anchorOf = (tad) => bodyOf(tad)?.anchor || tad;
const isCarried = (tad) => anchorOf(tad) !== tad;
const sameBody = (a, b) => !!a.body && a.body.id === b.body?.id;
const slotPlace = ({ col, row }) => ({ x: Structures.SLOT * col, y: Structures.SLOT * row });
const slotsTouch = (a, b) => Structures.stepsApart(a, b) === 1;

// Cells once the colony has Cell Adhesion; tadpoles and bacteria too with Endosymbiosis
const newBodyId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const canStay = (t) => !t.isHibernating && !t.isTransforming && t.health > 0; // Research is only needed to make a join
const canJoin = (t) => hasTech('adhesion') && (t.type === 'cell' || hasTech('endosymbiosis')) && canStay(t);

// ---------- Joining edge to edge ----------
const sideTaken = (tad, side) => Structures.keepsFree(tad).includes(side);
const slotNeighbour = (body, side) => {
  const [dc, dr] = Structures.SIDES[(side + (body.turn || 0)) % 4];
  return { col: body.col + dc, row: body.row + dr };
};
const slotOf = (tad) => tad.body || { col: 0, row: 0, turn: 0 };
const quarters = (n) => ((n % 4) + 4) % 4;
// A step from slot to slot, turned by n quarters of a circle
const turnStep = (col, row, n) => {
  for (; n > 0; n--) [col, row] = [-row, col];
  return { col, row };
};

// The slots `a` and all that's joined to it would take with its side against a side of `b`,
// and why not if they can't. Within one body only `a` itself changes places
function planJoin(a, sideA, b, sideB, range = JOIN_RANGE) {
  const from = slotOf(a), host = slotOf(b), slot = slotNeighbour(host, sideB);
  const spin = quarters(sideB + (host.turn || 0) + 2 - sideA - (from.turn || 0));
  const coming = sameBody(a, b) ? [a] : matesOf(a), staying = matesOf(b).filter(t => !coming.includes(t));
  const places = coming.map(tad => {
    const own = slotOf(tad), step = turnStep(own.col - from.col, own.row - from.row, spin);
    return { tad, body: { col: slot.col + step.col, row: slot.row + step.row, turn: quarters((own.turn || 0) + spin) } };
  });
  const inSlot = ({ col, row }) => staying.find(t => slotOf(t).col === col && slotOf(t).row === row);
  // No stinger or tail may end up inside a neighbour
  const isBlocked = ({ tad, body }) => Structures.SIDES.some((_, side) => {
    const other = inSlot(slotNeighbour(body, side));
    return other && (sideTaken(tad, side) || sideTaken(other, quarters(side + body.turn + 2 - (slotOf(other).turn || 0))));
  });
  const why = !canStay(a) || !canStay(b) ? ([a, b].some(t => t.isHibernating) ? 'One of them is asleep' : 'Not right now')
    : !canJoin(a) || !canJoin(b) ? 'Research Endosymbiosis to join tadpoles and bacteria'
    : places.some(p => inSlot(p.body)) ? 'Taken'
      : places.some(isBlocked) ? 'A stinger or tail is in the way'
        : Math.hypot(a.x - b.x, a.y - b.y) > range ? 'Too far apart'
          : staying.length + coming.length > BODY_MAX ? `A body holds ${BODY_MAX} cells` : '';
  return { why, places };
}

// Makes the bond at once. A click makes them swim there first: see swimToJoin
function joinAt(a, sideA, b, sideB) {
  const { why, places } = planJoin(a, sideA, b, sideB);
  if (why) return why;
  const heading = headingOf(b), joinedAt = Date.now();
  if (!b.body) {
    b.body = { id: newBodyId(), col: 0, row: 0, turn: 0 };
    b.heading = heading;
  }
  for (const { tad, body } of places) Object.assign(tad, { body: { id: b.body.id, ...body }, joinedAt, heading });
  refreshBodies();
  syncCreaturesToServer();
  updateSelectionCount();
  return '';
}

// ---------- Swimming up to each other ----------
// Nothing jumps into its slot. The nimbler of the two is the guest: with all that's joined to it,
// it swims round to the chosen edge of the host. They turn those edges together and join as they touch
// What the player tells the other one to do comes first, and joining goes on during that, or after it. Only
// if the one that was clicked first is sent elsewhere, joining is off
let dockings = [];            // { guest, side, host, hostSide, asked: the one clicked first } and what updateDockings adds
const GATE = 30;              // The guest lines up this far out, then slides in
const DOCK_STUCK = 75;        // Steps without getting closer: then it glides straight to its slot
const DOCK_PATIENCE = 700;    // And after so many it gives up: 12 s for a plain cell
const DOCK_JOURNEY = 2700;    // So long they may take to find each other round the rocks: 45 s
const TIGHT = BODY_CELL - 3;  // A slot this close to rock has no room for a cell

// How fast a creature swims, as a share of a tadpole's speed
function paceOf(tad) {
  if (bodyOf(tad)) return Math.max(bodyOf(tad).thrust, tad.inTow || 0); // inTow: see takeInTow
  if (tad.type === 'tadpole') return 1;
  if (tad.type === 'bacteria') return 0.18; // Always the same, see update()
  const bonus = tad.cellSpeedBonus || 0;
  const swim = tad.hasCellTail ? 1.3 * (1 + bonus) * (hasPerk(tad, 'twin') ? 1.15 : 1) : 0.4 * (1 + bonus);
  return Math.max(swim * Structures.speedOf(tad), tad.inTow || 0); // A wall barely moves
}
const nimbleness = (tad) => paceOf(tad) / matesOf(tad).length;
// What a creature is busy with: going to someone comes before waiting for someone
const dockOf = (tad) => dockings.find(d => anchorOf(d.guest) === tad) || dockings.find(d => anchorOf(d.host) === tad);

function castRoles(dock) {
  const { guest, side, host, hostSide } = dock;
  if (nimbleness(host) > nimbleness(guest) * 1.2) Object.assign(dock, { guest: host, side: hostSide, host: guest, hostSide: side, best: Infinity });
  return dock;
}

function swimToJoin(a, sideA, b, sideB) {
  const { why } = planJoin(a, sideA, b, sideB);
  if (why) return why;
  if (sameBody(a, b)) { // To another edge of its own body: it lets go first
    a.body = null;
    refreshBodies();
    syncCreaturesToServer();
  }
  // A new choice replaces an older one for the same two, or for the same edge
  const uses = (d, tad, side) => (d.guest === tad && d.side === side) || (d.host === tad && d.hostSide === side);
  dockings = dockings.filter(d => !uses(d, a, sideA) && !uses(d, b, sideB) && ![[a, b], [b, a]].some(([p, q]) => d.guest === p && d.host === q));
  dockings.push(castRoles({ asked: a, guest: a, side: sideA, host: b, hostSide: sideB, held: new Map(), facing: null, best: Infinity }));
  for (const t of [...matesOf(a), ...matesOf(b)]) Object.assign(t, { moveTarget: null, attackTarget: null, reachedTarget: null });
  moveTarget = attackTarget = null;
  return '';
}

// Where a creature swims to be joined. Asked every step, unless the player sent it elsewhere
function dockDuty(tad) {
  const dock = dockOf(tad);
  if (!dock) return null;
  const isGuest = anchorOf(dock.guest) === tad;
  dock[isGuest ? 'guestFree' : 'hostFree'] = true;
  return isGuest && dock.isGliding ? { rest: true } : { move: (isGuest ? dock.goal : dock.meet) || null };
}

// Own creatures bump into each other, unless they are one body or sliding together to become one
const slidesPast = (a, b) => sameBody(a, b) || isLeaving(a, b) || isLeaving(b, a) || dockings.some(d => (d.lined || d.isGliding) &&
  [[d.guest, d.host], [d.host, d.guest]].some(([p, q]) => anchorOf(p) === anchorOf(a) && anchorOf(q) === anchorOf(b)));

// From where a guest can slide into its slots: the free side closest to where it comes from, best one in open
// water, or right over the others if there is none. And how far out it has room to turn. As seen by the host.
// isWater(angle, gap): is there room for it?
function slideInto(places, staying, girth, bearing, isWater) {
  const isFree = ([dc, dr]) => !places.some(({ body }) => staying.some(t => {
    const { col, row } = slotOf(t), steps = Structures.stepsApart({ col, row }, body);
    return col - body.col === dc * steps && row - body.row === dr * steps;
  }));
  const middle = middleOf(places), spots = staying.map(t => ({ ...slotPlace(slotOf(t)), room: girth + t.radius + 4 }));
  const gapAt = (angle) => {
    let gap = GATE;
    while (gap < 500 && spots.some(p => Math.hypot(middle.x + Math.cos(angle) * gap - p.x, middle.y + Math.sin(angle) * gap - p.y) < p.room)) gap += 10;
    return { angle, gap, isWater: isWater(angle, gap) };
  };
  const sides = Structures.SIDES.map((step, n) => ({ at: n * QUARTER, free: isFree(step) })).filter(s => s.free).map(s => gapAt(s.at));
  return sides.sort((a, b) => b.isWater - a.isWater || Math.abs(wrapAngle(a.angle - bearing)) - Math.abs(wrapAngle(b.angle - bearing)))[0] || gapAt(bearing);
}

// The way to a spot past the cells of a body: straight if it can, or else around all of it, on the side
// without rock. left: how far it still is. null if there is rock on both
function wayPast(from, to, middle, cells, girth) {
  const far = Math.hypot(to.x - from.x, to.y - from.y) || 1, ux = (to.x - from.x) / far, uy = (to.y - from.y) / far;
  const isClear = cells.every(t => {
    const along = Math.max(0, Math.min(far, (t.x - from.x) * ux + (t.y - from.y) * uy));
    return Math.hypot(from.x + ux * along - t.x, from.y + uy * along - t.y) > girth + t.radius;
  });
  if (isClear) return { x: to.x, y: to.y, left: far };
  const bearing = (p) => Math.atan2(p.y - middle.y, p.x - middle.x), start = bearing(from), turn = wrapAngle(bearing(to) - start);
  const room = girth + Math.max(...cells.map(t => Math.hypot(t.x - middle.x, t.y - middle.y) + t.radius)) + 10;
  const at = (angle) => ({ x: middle.x + Math.cos(angle) * room, y: middle.y + Math.sin(angle) * room });
  const isWater = (all) => { // All along the arc
    for (let a = 0.35; a < Math.abs(all); a += 0.35) { const p = at(start + Math.sign(all) * a); if (Terrain.distanceAt(p.x, p.y) < Math.min(girth, 55) * 0.8) return false; }
    return true;
  };
  const way = [turn, turn - Math.sign(turn || 1) * Math.PI * 2].find(isWater);
  return way === undefined ? null : { ...at(start + Math.sign(way) * Math.min(Math.abs(way), 0.5)), left: Math.abs(way) * room };
}

// Turns a single creature a bit, instead of letting it face the way it drifts
function turnInPlace(tad, dock, off) {
  const most = 0.015 + 0.06 * Math.min(1, paceOf(tad));
  tad.angle = wrapAngle((tad.angle || 0) + Math.max(-most, Math.min(most, off * 0.07)));
  dock.held.set(tad, tad.angle);
  if (tad.type === 'tadpole') updateTail(tad, Date.now() / 1000, true);
  else if (tad.hasCellTail) updateCellTail(tad, Date.now() / 1000, true);
}

function updateDockings() {
  for (const dock of dockings) {
    const { guest, side, host, hostSide, held } = dock;
    const end = (why) => {
      dockings = dockings.filter(d => d !== dock);
      if (why) spawnDamageText(guest.x, guest.y - 14, 0, why);
    };
    if (!myTadpoles.includes(guest) || !myTadpoles.includes(host) || sameBody(guest, host)) return end();
    const { places, why } = dock.plan = planJoin(guest, side, host, hostSide, JOIN_RANGE * 2);
    if (why) return end(why);
    const lead = anchorOf(guest), waiter = anchorOf(host), { guestFree, hostFree } = dock;
    if (hasOrders(dock.asked === guest ? lead : waiter) && !hasOrders(dock.asked === guest ? waiter : lead)) return end('Joining is off');
    dock.guestFree = dock.hostFree = false;
    for (const [tad, angle] of held) tad.angle = angle;
    held.clear();
    dock.facing = null;

    // The berth is where the middle of the guest's body comes to lie
    const heading = headingOf(host), girth = girthOf(guest), from = centreOf(guest), at = centreOf(host), staying = matesOf(host), inHost = middleOf(staying.map(t => ({ body: slotOf(t) })));
    const out = placeAt(middleOf(places), inHost, heading), berth = { x: at.x + out.x, y: at.y + out.y };
    const away = { x: from.x - berth.x, y: from.y - berth.y }, dist = dock.dist = Math.hypot(away.x, away.y);

    // A single cell comes to meet the guest, then turns the edge towards it. A body stays as it is, and so
    // does a tail that is on its way
    const bearing = (p) => Math.atan2(p.y - at.y, p.x - at.x), helps = !host.body && (hostFree || !host.hasCellTail);
    const hold = Math.max(Math.hypot(out.x, out.y) + GATE, girth + host.radius + 10), apart = Math.hypot(from.x - at.x, from.y - at.y);
    const swing = helps ? wrapAngle(bearing(from) - Math.atan2(out.y, out.x)) : 0; // What it still has to turn
    // With rock between them they swim towards each other. Is there rock where the guest is to lie? Then they
    // first get away from it, if they can
    const isApart = !Terrain.freeLine(from.x, from.y, at.x, at.y, 20) && apart > hold + 20;
    const spots = places.map(({ body }) => placeAt(slotPlace(body), inHost, heading + swing)).map(p => ({ x: at.x + p.x, y: at.y + p.y })).map(p => ({ ...p, room: Terrain.distanceAt(p.x, p.y) }));
    const tightest = spots.reduce((a, b) => (b.room < a.room ? b : a)), isTight = tightest.room < TIGHT + (dock.isTight ? 10 : 0);
    dock.isTight = isTight;
    dock.turnTo = isTight && !isApart && host.body && hostFree ? roomyHeading(at, [...staying.map(slotOf), ...places.map(p => p.body)].map(slot => placeAt(slotPlace(slot), inHost, 0)), heading) : null;
    if (!isTight || isApart || dock.turnTo !== null) dock.refuge = null;
    else if (!dock.refuge || Math.hypot(dock.refuge.x - at.x, dock.refuge.y - at.y) < 12) dock.refuge = roomNear(at, girthOf(host) + Structures.SLOT + 12);
    dock.meet = !hostFree || host.isFarming ? null : isApart || (helps && !isTight && apart > hold + 50) ? from : dock.refuge;
    if (hostFree && !dock.meet) { waiter.vx *= 0.92; waiter.vy *= 0.92; }
    if (helps && !(dock.meet && !isTight)) turnInPlace(host, dock, swing);

    // Told to do something else first, in a fight, or joining someone else before this
    if (!guestFree || dockOf(lead) !== dock || lead.strikeTarget) {
      Object.assign(dock, { goal: null, lined: false, isGliding: false, best: Infinity, stalled: 0 });
      continue;
    }

    // It lines up in front of the berth, and slides in once both lie right
    const off = wrapAngle(heading + swing + places.find(p => p.tad === guest).body.turn * QUARTER - (guest.angle || 0));
    const isGoing = !hostFree && Math.hypot(waiter.vx, waiter.vy) > 0.3; // The player moves the host
    let gate, isInLine = false, way;
    if (isApart) way = gate = { ...at, left: apart };
    else if (helps || isGoing) { // Straight to the side of it that is closest
      const far = helps ? hold : girth + girthOf(host) + 12;
      gate = { x: at.x + Math.cos(bearing(from)) * far, y: at.y + Math.sin(bearing(from)) * far };
      isInLine = helps && Math.abs(swing) < 0.2 && apart < hold + 15;
      way = { ...gate, left: Math.max(0, apart - far) + Math.abs(swing) * 40 };
    } else {
      const isWater = (angle, gap) => { const x = berth.x + Math.cos(heading + angle) * gap, y = berth.y + Math.sin(heading + angle) * gap; return Terrain.distanceAt(x, y) > Math.min(girth, 60) * 0.85 && Terrain.freeLine(berth.x, berth.y, x, y, 20); };
      const slide = slideInto(places, staying, girth, Math.atan2(away.y, away.x) - heading, isWater), ux = Math.cos(heading + slide.angle), uy = Math.sin(heading + slide.angle);
      gate = { x: berth.x + ux * slide.gap, y: berth.y + uy * slide.gap };
      const along = away.x * ux + away.y * uy;
      isInLine = along > -10 && along < slide.gap + 15 && Math.abs(away.x * uy - away.y * ux) < (dock.lined ? 25 : 10);
      way = slide.isWater ? wayPast(from, gate, at, staying, girth) : null;
      if (way) way.left += slide.gap;
    }
    dock.lined = isInLine && Math.abs(off) < (dock.lined ? 0.6 : 0.3);

    // How long it hasn't come any closer. What stands or swims in the way of the last bit doesn't matter then
    const togo = (dock.lined ? dist : way ? way.left + GATE : apart) + Math.abs(off) * 30, slowness = Math.max(1, 0.4 / Math.max(paceOf(guest), dock.meet ? paceOf(host) : 0));
    dock.travels = isApart ? (dock.travels || 0) + 1 : 0;
    if (dock.travels > DOCK_JOURNEY * slowness) return end("Can't get there");
    if (isApart) Object.assign(dock, { best: Infinity, stalled: 0 });
    else if (togo < dock.best - 2) Object.assign(dock, { best: togo, stalled: 0 });
    else if (isGoing) Object.assign(dock, { best: togo, stalled: (dock.stalled || 0) + 1 });
    else if (++dock.stalled > DOCK_PATIENCE * slowness) return end(isTight ? 'Rock is in the way' : "Can't get there");
    const isNear = !isApart && apart < girth + girthOf(host) + 90 && !isTight && Terrain.freeLine(from.x, from.y, berth.x, berth.y, 9);
    dock.isGliding = isNear && (dock.isGliding || !way || (!dock.lined && dock.stalled > (isGoing ? 20 : DOCK_STUCK)) || (dock.lined && dock.stalled > DOCK_STUCK * 2));

    if (dock.isGliding || dock.lined || Math.hypot(gate.x - from.x, gate.y - from.y) < 60) {
      if (guest.body) dock.facing = headingOf(lead) + off;
      else turnInPlace(guest, dock, off);
    }
    const pace = Math.min(1, paceOf(guest)), shift = (x, y) => { for (const [i, j] of [['x', 'y'], ['renderX', 'renderY']]) { lead[i] += x; lead[j] += y; } };
    if (dock.isGliding) {
      // As if the host stood still, wherever it goes: only the way that is left gets shorter. Not all of it until it has turned
      const was = dock.away || away, far = Math.hypot(was.x, was.y) || 1, least = Math.abs(off) + Math.abs(swing) > 0.5 ? GATE : 0;
      const now = Math.max(Math.min(far, least), far - Math.min(0.5 + 0.9 * pace, 0.15 + far * 0.06)) / far, dx = berth.x + was.x * now - from.x, dy = berth.y + was.y * now - from.y, step = Math.hypot(dx, dy), most = Math.min(1, 6 / (step || 1));
      shift(dx * most, dy * most);
      dock.away = { x: from.x + dx * most - berth.x, y: from.y + dy * most - berth.y };
      Object.assign(lead, { vx: waiter.vx, vy: waiter.vy });
      dock.goal = null;
    } else {
      dock.away = null;
      dock.goal = dock.lined ? berth : way || gate;
      if (dock.lined || Math.hypot(gate.x - from.x, gate.y - from.y) < 60) {
        // Skins this close pull at each other
        const dx = dock.goal.x - from.x, dy = dock.goal.y - from.y, left = Math.hypot(dx, dy) || 1, pull = Math.min(left * 0.05, 0.15 + 0.6 * pace) / left;
        shift(dx * pull, dy * pull);
      }
    }
    // They hold their breath, so nothing jerks when they become one shape
    if (dock.lined || dock.isGliding) for (const t of [guest, host]) t.calm = Math.min(1, (t.calm || 0) + 0.06);

    if ((dock.lined || dock.isGliding) && dist < 2.5 && Math.abs(off) + Math.abs(swing) < 0.06) {
      end(joinAt(guest, side, host, hostSide));
      dockings.forEach(castRoles);
      return;
    }
  }
}
// A place in the slots of a body, seen from its middle, once turned
function placeAt(p, middle, heading) {
  const dx = p.x - middle.x, dy = p.y - middle.y;
  return { x: dx * Math.cos(heading) - dy * Math.sin(heading), y: dx * Math.sin(heading) + dy * Math.cos(heading) };
}
// A place close by with that much water around it, or as much as there is, and that it can swim to in a
// straight line. null if it is no better anywhere
function roomNear({ x, y }, need) {
  const roomAt = (p) => Math.min(need, Terrain.distanceAt(p.x, p.y));
  let best = null, most = roomAt({ x, y }) + 6;
  for (let far = 30; far <= 330; far += 30) for (let i = 0; i < 16; i++) {
    const a = i / 8 * Math.PI, p = { x: x + Math.cos(a) * far, y: y + Math.sin(a) * far }, room = roomAt(p) - far * 0.05;
    if (room > most && Terrain.freeLine(x, y, p.x, p.y, 20)) [best, most] = [p, room];
  }
  return best;
}
// How a body has to lie for all of these places to have room, seen from its middle: the least it has to turn. null if there is no way
function roomyHeading(at, places, heading) {
  for (let i = 1; i <= 8; i++) for (const way of [i, -i]) {
    const turned = heading + way * Math.PI / 8;
    if (places.every(p => { const q = placeAt(p, { x: 0, y: 0 }, turned); return Terrain.distanceAt(at.x + q.x, at.y + q.y) > TIGHT + 10; })) return turned;
  }
  return null;
}

let joining = null; // While joining: { cell, side } once the first edge is picked

// The edge of an own cell closest to a point in the world
function edgeAt(x, y) {
  const cell = myTadpoles.filter(t => canJoin(t) && Math.hypot(t.x - x, t.y - y) < Math.max(t.radius, 22) + 16)
    .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  if (!cell) return null;
  return { cell, side: quarters(Math.round((Math.atan2(y - cell.y, x - cell.x) - (cell.angle || 0)) / QUARTER)) };
}

function startJoining() {
  stopLining();
  waitingForSupportTarget = false;
  moveTarget = null;
  joining = {};
  updateJoinButton();
}
function stopJoining() {
  if (!joining) return false;
  joining = null;
  updateJoinButton();
  return true;
}

// A click while joining: first the edge to snap, then the edge it goes against. That
// ends it, unless `more` are to follow (Shift)
function joinClick(x, y, more) {
  if (!joining) return false;
  const edge = edgeAt(x, y);
  if (!edge) joining = {};
  else if (!joining.cell || joining.cell === edge.cell) {
    if (sideTaken(edge.cell, edge.side)) spawnDamageText(x, y, 0, `Its ${edge.side ? 'tail' : 'stinger'} is there`);
    else joining = edge;
  } else {
    const why = swimToJoin(joining.cell, joining.side, edge.cell, edge.side);
    if (why) spawnDamageText(x, y, 0, why);
    else joining = more ? {} : null;
  }
  updateJoinButton();
  return true;
}

// No stinger or tail into a neighbour: the cell turns in its place until it points out of the body
function pointOut(tad, mates) {
  const turn = Structures.wayOut(tad, mates);
  if (turn === null || turn === (tad.body.turn || 0)) return false;
  tad.body = { ...tad.body, turn };
  return true;
}
// What stands in the way of growing one, if anything: another cell on each side
function noWayOut(tad, { flag }) {
  if (!bodyOf(tad) || !['hasSword', 'hasCellTail'].includes(flag)) return '';
  return Structures.wayOut({ ...tad, [flag]: true }, matesOf(tad)) === null ? 'Needs a side without a neighbour' : '';
}

// Where a cell that divides can keep the new one: { side, slot }. In the water rather than in rock, then where
// it touches most of the others, then behind it. Only that side, if one is given. null if there is no room
function roomBeside(cell, only) {
  const mates = matesOf(cell), at = slotOf(cell);
  const isIt = (slot) => ({ col, row }) => col === slot.col && row === slot.row;
  const isFree = (slot) => !mates.some(t => isIt(slot)(slotOf(t)) || Structures.keepsFree(t).some(side => isIt(slot)(slotNeighbour(slotOf(t), side))));
  const inWater = (side) => {
    const a = (cell.angle || 0) + side * QUARTER;
    return Terrain.distanceAt(cell.x + Math.cos(a) * Structures.SLOT, cell.y + Math.sin(a) * Structures.SLOT) > BODY_CELL - 4;
  };
  const worth = ({ side, slot }) => 10 * inWater(side) + mates.filter(t => slotsTouch(slotOf(t), slot)).length;
  const rooms = (only === undefined ? [2, 1, 3, 0] : [only]).map(side => ({ side, slot: slotNeighbour(at, side) })).filter(({ slot }) => isFree(slot));
  return mates.length < BODY_MAX && rooms.length ? rooms.reduce((a, b) => (worth(b) > worth(a) ? b : a)) : null;
}

// Cells that hang together, each lot by itself
function partsOf(cells) {
  const parts = [];
  for (let left = [...cells]; left.length;) {
    const part = [left.shift()];
    for (const t of part) {
      part.push(...left.filter(o => slotsTouch(o.body, t.body)));
      left = left.filter(o => !part.includes(o));
    }
    parts.push(part);
  }
  return parts;
}

// The picked cells of each body can leave the others. Of one that is picked as a whole it is the one on the card
function leavers() {
  const shown = activeCreature();
  return [...bodyMap.values()].map(({ mates }) => {
    const some = mates.filter(isPicked);
    return some.length < mates.length ? some : some.filter(t => t === shown);
  }).filter(some => some.length);
}
// They let go of the others. Whatever still hangs together stays in one piece, on both sides
function splitOff(leaving) {
  const staying = matesOf(leaving[0]).filter(t => !leaving.includes(t)), [main, ...rest] = partsOf(staying).sort((a, b) => b.length - a.length), now = Date.now();
  const middle = middleOf(main), heading = headingOf(leaving[0]);
  // Out by the side with the fewest others in the way, best away from their middle. If they are all around, right past them
  const plans = [...partsOf(leaving), ...rest].map((part) => {
    const at = middleOf(part), others = [...leaving, ...staying].filter(t => !part.includes(t));
    const inWay = ([dc, dr]) => part.reduce((n, { body: a }) => n + others.filter(({ body: b }) => (dc ? b.row === a.row && (b.col - a.col) * dc > 0 : b.col === a.col && (b.row - a.row) * dr > 0)).length, 0);
    const ways = Structures.SIDES.map((step, side) => ({ side, n: inWay(step), out: step[0] * (at.x - middle.x) + step[1] * (at.y - middle.y) })).sort((a, b) => a.n - b.n || b.out - a.out);
    return { part, others, ...ways[0] };
  });
  for (const { part, others, side, n } of plans) {
    const way = heading + side * QUARTER, id = part.length > 1 ? newBodyId() : null;
    for (const t of part) {
      Object.assign(t, { attackTarget: null, reachedTarget: null, moveTarget: null, vx: Math.cos(way) * 1.8, vy: Math.sin(way) * 1.8 });
      if (n) { // It swims there
        const far = (n + 1) * Structures.SLOT + 20;
        t.moveTarget = { x: t.x + Math.cos(way) * far, y: t.y + Math.sin(way) * far };
        t.leaves = { ids: new Set(others.map(o => o.id)), until: now + 6000 };
      }
    }
    for (const t of part) t.body = id && { ...t.body, id };
  }
  moveTarget = attackTarget = null;
  refreshBodies();
  syncCreaturesToServer();
}
// On its way out past the others
const isLeaving = (tad, other) => !!tad.leaves?.ids.has(other.id);
function updateLeavers() {
  for (const t of myTadpoles) {
    if (t.leaves && (Date.now() > t.leaves.until || !myTadpoles.some(o => isLeaving(t, o) && Math.hypot(o.x - t.x, o.y - t.y) < o.radius + t.radius))) t.leaves = null;
  }
}

function refreshBodies() {
  const groups = new Map();
  let anyLeft = false; // Out of its body because of what happened to it or to another cell
  for (const tad of myTadpoles) {
    tad.seams = null;
    if (!tad.body) continue;
    if (!canStay(tad)) { tad.body = null; anyLeft = true; continue; }
    if (!groups.has(tad.body.id)) groups.set(tad.body.id, []);
    groups.get(tad.body.id).push(tad);
  }
  bodyMap = new Map();
  for (const [id, mates] of groups) {
    // A cell that lost its link when another died swims off by itself
    const best = partsOf(mates).reduce((a, b) => (b.length > a.length ? b : a));
    for (const t of mates) if (!best.includes(t) || best.length < 2) { t.body = null; anyLeft = true; }
    if (best.length < 2) continue;
    // The cell closest to the middle steers, though never one still on its way in
    const middle = middleOf(best), now = Date.now();
    const off = (t) => { const p = slotPlace(t.body); return Math.hypot(p.x - middle.x, p.y - middle.y); };
    const settled = best.filter(t => now - (t.joinedAt || 0) > SETTLE);
    const anchor = (settled.length ? settled : best).reduce((a, b) => (off(b) < off(a) - 0.01 ? b : a));
    findSeams(best);
    for (const t of best) if (Structures.keepsFree(t).some(side => t.seams[side]) && pointOut(t, best)) findSeams(best);
    // Tails push the way they point, so opposite ones cancel out
    const sum = (weight) => best.reduce((v, t) => {
      const w = weight(t), dir = (t.body.turn || 0) * QUARTER;
      return { x: v.x + Math.cos(dir) * w, y: v.y + Math.sin(dir) * w };
    }, { x: 0, y: 0 });
    const push = sum(t => (t.hasCellTail ? (hasPerk(t, 'twin') ? 2 : 1) * (1 + (t.cellSpeedBonus || 0)) : t.type === 'tadpole' ? 0.5 : 0));
    // Slow jobs weigh a body down, though tails make up for most of that. Only ten walls and two tails crawl
    const weight = best.length / best.reduce((n, t) => n + 1 / Structures.towedSpeedOf(t), 0);
    const sting = sum(t => (t.hasSword ? 1 : 0));
    const drive = Math.hypot(push.x, push.y), bite = Math.hypot(sting.x, sting.y);
    const forward = drive > 0.1 ? Math.atan2(push.y, push.x) : bite > 0.1 ? Math.atan2(sting.y, sting.x) : 0;
    bodyMap.set(id, {
      mates: best, anchor, middle, forward, // Which way it swims, and which way it fights
      strike: bite > 0.1 ? Math.atan2(sting.y, sting.x) : forward,
      // The larger it is, the heavier it is by itself, and the less each tail can do. Better ones make up for much of that
      thrust: (0.4 * best.length ** -0.15 + 0.9 * Math.min(1.3, 1.35 * drive / best.length ** 1.1)) * weight
    });
  }
  if (!anyLeft) return;
  updateSelectionCount(); // Nothing left to split off
  syncCreaturesToServer();
}

// Close enough for one of its cells to strike
function bodyInReach(tad, foe) {
  const body = bodyOf(tad);
  if (!body) return false;
  const stingers = body.mates.filter(t => t.hasSword);
  return (stingers.length ? stingers : body.mates).some(t => Math.hypot(t.x - foe.x, t.y - foe.y) < reachTo(foe) * 0.9 && Terrain.sees(t, foe));
}

// How far a creature reaches from its middle
function girthOf(tad) {
  const body = bodyOf(tad);
  if (!body) return tad.radius;
  return Math.min(110, Math.max(...body.mates.map(t => { const p = slotPlace(t.body); return Math.hypot(p.x - body.middle.x, p.y - body.middle.y); })) + BODY_CELL);
}

// Round any rock in the way. A body goes by its middle, and a long one can also slip through lengthwise
const pilots = new Map(); // body id → where its middle is; terrain.js remembers its way by this
function headRound(tad, goal) {
  const body = bodyOf(tad), girth = girthOf(tad);
  goal = Journeys.legOf(tad, goal) || goal; // Of a long way only the next part
  if (!body) return Terrain.headFor(tad, goal, girth);
  const off = offCentre(tad), { id } = tad.body, across = body.forward + Math.PI / 2;
  if (!pilots.has(id)) pilots.set(id, {});
  const pilot = Object.assign(pilots.get(id), { x: tad.x - off.x, y: tad.y - off.y }), aim = { x: goal.x - off.x, y: goal.y - off.y };
  const width = Math.max(...body.mates.map(t => { const p = slotPlace(t.body); return Math.abs((p.x - body.middle.x) * Math.cos(across) + (p.y - body.middle.y) * Math.sin(across)); }));
  const via = Terrain.headFor(pilot, aim, girth, undefined, Date.now(), Math.min(girth, width + BODY_CELL));
  return via === aim ? goal : { x: via.x + off.x, y: via.y + off.y };
}
// There is no way in, and it is as close as it can get
const atDeadEnd = (tad) => Terrain.atDeadEnd(tad.body && pilots.get(tad.body.id) || tad);

// Rock that stops one cell stops the whole body
function keepOutOfRock(mates, anchor, middle, heading, centre) {
  for (let turn = 0; turn < 3; turn++) {
    let moved = false;
    for (const t of mates) {
      const place = placeIn(t, middle, heading);
      const x = centre.x + place.x, y = centre.y + place.y, at = { x, y, vx: anchor.vx, vy: anchor.vy };
      if (!Terrain.collide(at, BODY_CELL - 2)) continue;
      centre.x += at.x - x;
      centre.y += at.y - y;
      anchor.vx = at.vx;
      anchor.vy = at.vy;
      moved = true;
    }
    if (!moved) return;
  }
}

// ---------- One shape ----------
// A body is rigid: it turns around its middle, and breathes and lunges as a whole
const SETTLE = 800;         // How long a cell takes to swim into its slot

function middleOf(mates) {
  const places = mates.map(t => slotPlace(t.body));
  return { x: places.reduce((s, p) => s + p.x, 0) / mates.length, y: places.reduce((s, p) => s + p.y, 0) / mates.length };
}

// Which of a cell's four long sides are shared with a neighbour
function findSeams(mates) {
  const taken = new Set(mates.map(t => `${t.body.col},${t.body.row}`));
  for (const t of mates) t.seams = Structures.SIDES.map((_, side) => {
    const n = slotNeighbour(t.body, side);
    return taken.has(`${n.col},${n.row}`);
  });
  for (const t of mates) t.knots = Structures.SIDES.map((_, side) => { // Where four of them meet
    const { col, row } = t.body, n = slotNeighbour(t.body, side), o = slotNeighbour(t.body, (side + 1) % 4);
    return t.seams[side] && t.seams[(side + 1) % 4] && taken.has(`${n.col + o.col - col},${n.row + o.row - row}`);
  });
}

// The slow rocking and swelling of a creature; joined cells all share their body's
function breathOf(entity) {
  let phase = entity.wiggleOffset || 0;
  if (entity.seams) phase = [...entity.body.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 6283, 7) / 1000;
  const swim = Date.now() / 1000 * 2 + phase, deep = 1 - (entity.calm || 0); // Calm: about to be joined
  return { sway: Math.sin(swim) * (entity.seams ? 0.025 : 0.08 * deep), swell: 1 + Math.sin(swim * 1.5) * (entity.seams ? 0.02 : 0.03 * deep) };
}

// From the middle of a body to one of its cells, once turned
function placeIn(tad, middle, heading, swell = 1) {
  const p = slotPlace(tad.body), dx = (p.x - middle.x) * swell, dy = (p.y - middle.y) * swell;
  return { x: dx * Math.cos(heading) - dy * Math.sin(heading), y: dx * Math.sin(heading) + dy * Math.cos(heading) };
}

const headingOf = (tad) => (tad.body && tad.heading) ?? (tad.angle || 0) - (tad.body?.turn || 0) * QUARTER;

// How far the steering cell sits from the middle: it aims this much off, so the middle arrives. Or from
// any other place in the body, like the middle of the picked cells
function offCentre(tad, place) {
  const body = bodyOf(tad);
  return body ? placeIn(tad, place || body.middle, headingOf(tad)) : { x: 0, y: 0 };
}
// Where a creature is, or the middle of the body it belongs to
function centreOf(tad) {
  const { anchor } = bodyOf(tad) || { anchor: tad }, off = offCentre(anchor);
  return { x: anchor.x - off.x, y: anchor.y - off.y };
}

// Puts every cell in its place, after they all had their step
function updateBodies() {
  refreshBodies();
  updateDockings();
  updateLeavers();
  updateLines();
  for (const t of myTadpoles) if (t.calm) t.calm = Math.max(0, t.calm - 0.02);
  const now = Date.now(), time = now / 1000;
  for (const id of pilots.keys()) if (!bodyMap.has(id)) pilots.delete(id);
  for (const [id, { mates, anchor, middle, forward, strike }] of bodyMap) {
    if (mates.some(t => selectedTadpoles.has(t.id)) && !mates.every(t => selectedTadpoles.has(t.id))) {
      mates.forEach(t => selectedTadpoles.add(t.id));
      updateSelectionCount();
    }
    // Face the way it has to lie to be joined, or the enemy when close, or where it swims
    const centre = centreOf(anchor), foe = anchor.strikeTarget, dock = dockOf(anchor);
    const turnTo = (dock && (anchorOf(dock.guest) === anchor ? dock.facing : dock.turnTo)) ?? null, isDocking = turnTo !== null;
    const facing = isDocking ? turnTo : foe && Math.hypot(foe.x - centre.x, foe.y - centre.y) < 380 ? Math.atan2(foe.y - centre.y, foe.x - centre.x) - strike
      : Math.hypot(anchor.vx, anchor.vy) > 0.15 && !mates.some(Away.isIdle) && !anchor.sidles ? Math.atan2(anchor.vy, anchor.vx) - forward : null;
    let heading = headingOf(anchor);
    if (facing !== null) {
      const turn = ((facing - heading + Math.PI * 3) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      const most = (isDocking ? 2.5 : 8) / girthOf(anchor); // Slow enough for its outer cells, in pixels per step
      heading += Math.max(-most, Math.min(most, turn * 0.07));
    }
    keepOutOfRock(mates, anchor, middle, heading, centre);
    const lunge = Combat.lungeOf(mates);
    for (const t of mates) {
      t.heading = heading;
      t.angle = heading + (t.body.turn || 0) * QUARTER;
      const place = placeIn(t, middle, heading);
      const ease = t === anchor ? 1 : Math.min(1, 0.08 + (now - (t.joinedAt || 0)) / (SETTLE - 100));
      t.x += (centre.x + place.x - t.x) * ease;
      t.y += (centre.y + place.y - t.y) * ease;
      const { sway, swell } = breathOf(t), shown = placeIn(t, middle, heading + sway, swell);
      const along = Math.min(1, (now - (t.joinedAt || 0)) / SETTLE); // A newcomer falls in with the breathing
      t.renderX = t.x + (shown.x - place.x) * along + lunge.x;
      t.renderY = t.y + (shown.y - place.y) * along + lunge.y;
      if (t !== anchor) {
        t.vx = anchor.vx;
        t.vy = anchor.vy;
        t.reachedTarget = anchor.reachedTarget;
        if (anchor.reachedTarget && !anchor.moveTarget) t.moveTarget = null; // They are there
        if (t.dash) { // Or the body that dashes
          anchor.dash ||= t.dash;
          t.dash = null;
        }
      }
      // Tails hang from where the cell is drawn, so they come last
      if (t.type === 'tadpole') updateTail(t, time, true);
      else if (t.hasCellTail) updateCellTail(t, time, true);
    }
  }
}

// Bodies we only hear about (other players', sleeping ones): their cells arrive one by one,
// each slightly late, so the shape is laid over them as a whole
function poseBodies(creatures) {
  const groups = new Map();
  for (const c of creatures) {
    c.seams = null;
    if (!c.body || c.health <= 0) continue;
    if (!groups.has(c.body.id)) groups.set(c.body.id, []);
    groups.get(c.body.id).push(c);
  }
  for (const mates of groups.values()) {
    if (mates.length < 2) continue;
    const middle = middleOf(mates), at = (c) => ({ x: c.easedX ?? c.renderX ?? c.x, y: c.easedY ?? c.renderY ?? c.y });
    const cx = mates.reduce((s, c) => s + at(c).x, 0) / mates.length, cy = mates.reduce((s, c) => s + at(c).y, 0) / mates.length;
    let cos = 0, sin = 0;
    for (const c of mates) {
      const p = slotPlace(c.body), dx = p.x - middle.x, dy = p.y - middle.y, x = at(c).x - cx, y = at(c).y - cy;
      cos += dx * x + dy * y;
      sin += dx * y - dy * x;
    }
    const heading = Math.atan2(sin, cos);
    const strayed = mates.some(c => {
      const p = placeIn(c, middle, heading);
      return Math.hypot(at(c).x - cx - p.x, at(c).y - cy - p.y) > 45;
    });
    if (strayed) continue; // One is still swimming into place
    findSeams(mates);
    const lunge = Combat.lungeOf(mates);
    for (const c of mates) {
      const { sway, swell } = breathOf(c), p = placeIn(c, middle, heading + sway, swell);
      c.renderX = cx + p.x + lunge.x;
      c.renderY = cy + p.y + lunge.y;
      c.angle = heading + (c.body.turn || 0) * QUARTER;
    }
  }
}

function updateJoinButton() {
  const joinBtn = document.getElementById('joinBtn');
  const picked = myTadpoles.find(t => selectedTadpoles.has(t.id));
  if (joining?.cell && !myTadpoles.includes(joining.cell)) joining = {};
  joinBtn.classList.toggle('hidden', !joining && !(picked && canJoin(picked) && myTadpoles.filter(canJoin).length > 1));
  joinBtn.classList.toggle('active', !!joining);
  const isFinger = matchMedia('(pointer: coarse)').matches;
  joinBtn.textContent = !joining ? 'Join cells' : joining.cell ? `${isFinger ? 'Tap' : 'Click'} the edge to join` : isFinger ? 'Tap an edge (here: cancel)' : 'Click an edge (Esc: cancel)';
  const leaving = joining ? 0 : leavers().flat().length, splitOffBtn = document.getElementById('splitOffBtn');
  splitOffBtn.classList.toggle('hidden', !leaving);
  splitOffBtn.textContent = leaving > 1 ? `Split off ${leaving}` : 'Split off';
}

// The body as it lies in the water, over a creature's upgrades: which cell they are for.
// A click on another one turns to that
function renderBodyPlan(tad) {
  const box = document.getElementById('bodyPlan'), mates = tad?.body ? matesOf(tad) : [];
  box.classList.toggle('hidden', mates.length < 2 || upgradeMenu.dataset.page === 'colony');
  const key = JSON.stringify(mates.map(t => [t.id, titleOf(t), kindOf(t).icon, t === tad]));
  if (box.dataset.key === key) return; // Rebuilding would swallow a click in progress
  box.dataset.key = key;
  if (mates.length < 2) return box.replaceChildren();
  const xs = mates.map(t => t.x), ys = mates.map(t => t.y), left = Math.min(...xs) - 32, top = Math.min(...ys) - 32;
  const width = Math.max(...xs) + 32 - left, height = Math.max(...ys) + 32 - top, scale = Math.min(1.4, 100 / height, 620 / width);
  const cells = [...mates].sort((a, b) => (a === tad) - (b === tad)).map(t => { // The chosen one last, so its border lies on top
    const corners = octagon(BODY_CELL * 0.95, t.angle || 0).map(at => at.map(v => v.toFixed(1)).join());
    return `<g data-id="${t.id}" class="${t === tad ? 'chosen' : ''}" transform="translate(${(t.x - left).toFixed(1)} ${(t.y - top).toFixed(1)})"><title>${titleOf(t)}</title><polygon points="${corners.join(' ')}"/>${kindOf(t).name === 'Cell' ? '' : `<text y="-5">${kindOf(t).icon}</text>`}<text y="${kindOf(t).name === 'Cell' ? 1 : 14}" class="plan-number">#${myTadpoles.indexOf(t) + 1}</text></g>`;
  });
  box.innerHTML = `<svg viewBox="0 0 ${width.toFixed(1)} ${height.toFixed(1)}" width="${Math.round(width * scale)}" height="${Math.round(height * scale)}">${cells.join('')}</svg>`;
}

// Turns to another of the selected ones, which stay selected
function turnTo(tad) {
  const others = creaturesOf(pickedIds).filter(t => t !== tad && (isPicked(tad) || !sameBody(t, tad)));
  selectThose([tad, ...others], creaturesOf(selectedTadpoles));
  updateSelectionCount();
  updateStatsDisplay();
  updateUpgradeMenu();
}

// Outlines of cells the way they'd sit against the host
function drawGhosts(places, host, rgb, alpha) {
  const heading = headingOf(host), at = slotPlace(slotOf(host));
  for (const { tad, body } of places) {
    const off = placeIn({ body }, at, heading), R = tad.radius;
    ctx.save();
    ctx.translate((host.renderX ?? host.x) + off.x, (host.renderY ?? host.y) + off.y);
    ctx.rotate(heading + body.turn * QUARTER);
    octagonPath(R);
    ctx.fillStyle = `rgba(${rgb}, ${0.2 * alpha})`;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(${rgb}, ${0.9 * alpha})`;
    ctx.stroke();
    ctx.beginPath();
    if (tad.hasSword) { ctx.moveTo(R * 0.86, -R * 0.17); ctx.lineTo(R * 1.66, 0); ctx.lineTo(R * 0.86, R * 0.17); }
    if (tad.hasCellTail) { ctx.moveTo(-R * 0.86, 0); ctx.quadraticCurveTo(-R * 1.4, -R * 0.5, -R * 2.1, 0); }
    ctx.stroke();
    ctx.restore();
  }
}

// The edges to choose from, and where the cell would end up
function drawJoining() {
  // Those on their way: their place shows until they are there
  for (const { plan, host, dist } of dockings) if (plan) drawGhosts(plan.places, host, '200, 235, 255', Math.max(0, Math.min(0.4, (dist - 8) / 120)));
  if (!joining || !mouseAt) return;
  const { x, y } = seaAt(mouseAt);
  const mark = ({ cell, side }, rgb) => {
    const a = (cell.angle || 0) + side * QUARTER, d = cell.radius * FLAT, half = cell.radius * EDGE * 0.95;
    const mx = cell.x + Math.cos(a) * d, my = cell.y + Math.sin(a) * d;
    ctx.beginPath();
    ctx.moveTo(mx - Math.sin(a) * half, my + Math.cos(a) * half);
    ctx.lineTo(mx + Math.sin(a) * half, my - Math.cos(a) * half);
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = `rgba(${rgb}, 0.95)`;
    ctx.stroke();
  };
  ctx.save();
  const { cell } = joining, edge = edgeAt(x, y);
  if (cell) mark(joining, '255, 214, 74');
  if (edge && edge.cell !== cell) {
    const plan = cell ? planJoin(cell, joining.side, edge.cell, edge.side) : { why: sideTaken(edge.cell, edge.side) ? 'taken' : '' };
    const rgb = plan.why ? '255, 120, 110' : '140, 255, 190';
    mark(edge, rgb);
    if (cell) drawGhosts(plan.places, edge.cell, rgb, 1);
  } else if (!cell && edge) mark(edge, sideTaken(edge.cell, edge.side) ? '255, 120, 110' : '140, 255, 190');
  else if (cell) {
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 214, 74, 0.7)';
    ctx.beginPath(); ctx.moveTo(cell.x, cell.y); ctx.lineTo(x, y); ctx.stroke();
  }
  ctx.restore();
}

// ---------- Nanotubes ----------
// Between any two creatures. Both ends carry the tube's id in tad.lines, and the one it starts from in tad.outs as well, so it
// survives saving and logging off. What goes through them is up to structures.js
const TUBE_REACH = 440;   // How far apart two creatures can be when one is set up
const TUBE_SNAPS = 620;   // Stretched further than this, it breaks
let lining = null;        // The creature a new tube starts from, while choosing the other end
const tubeLimits = new Map(); // id → how far it stretches. Those from before there was a limit are as long as they were

const lineBetween = (a, b) => (a.lines || []).find(id => b.lines?.includes(id));
const drop = (list, id) => (list || []).filter(l => l !== id);
function cutLine(id) {
  for (const t of myTadpoles) if (t.lines?.includes(id)) { t.lines = drop(t.lines, id); t.outs = drop(t.outs, id); if (t.filters?.length) t.filters = t.filters.filter(line => !line.startsWith(`${id} `)); }
  tubeLimits.delete(id);
}
const tubeOf = (id) => Structures.tubesOf(myTadpoles.filter(t => t.lines?.includes(id)))[0] || null;
function turnTube(id) {
  const tube = tubeOf(id);
  if (!tube) return;
  tube.from.outs = drop(tube.from.outs, id);
  tube.to.outs = [...drop(tube.to.outs, id), id];
  Sound.play('take');
  syncCreaturesToServer();
}
// One from Vacuole to Vacuole can be for one thing only: then a store can be sorted. kind: null for anything
function setFilter(id, kind) {
  const tube = tubeOf(id);
  if (!tube) return;
  tube.from.filters = [...(tube.from.filters || []).filter(line => !line.startsWith(`${id} `)), ...(kind ? [`${id} ${kind}`] : [])];
  choosingFor = null;
  Sound.play('take');
  syncCreaturesToServer();
}
function removeTube(id) {
  cutLine(id);
  Sound.play('slip');
  syncCreaturesToServer();
}

// Joined into one body or linked by lines, directly or through others
function isConnected(a, b) {
  if (a === b) return false;
  const seen = new Set([a]);
  for (const t of seen) {
    for (const o of myTadpoles) if (!seen.has(o) && (sameBody(t, o) || lineBetween(t, o))) seen.add(o);
  }
  return seen.has(b);
}

function updateLines() {
  for (const a of myTadpoles) for (const id of a.lines || []) {
    const b = myTadpoles.find(t => t !== a && t.lines?.includes(id)), long = b && Math.hypot(a.x - b.x, a.y - b.y);
    if (b && !tubeLimits.has(id)) tubeLimits.set(id, Math.max(TUBE_SNAPS, long + 60));
    if (b && long <= tubeLimits.get(id)) continue;
    if (b) spawnDamageText(a.x, a.y - 14, 0, 'Nanotube snapped');
    cutLine(id);
  }
}

function stopLining() {
  if (!lining) return false;
  lining = null;
  updateLineButton();
  return true;
}

// While choosing: sets up a tube that leads to this creature. If there is one already that leads the other way, it turns round
function lineTo(tad) {
  if (!lining) return false;
  const from = lining, old = lineBetween(from, tad);
  if (tad === from || !myTadpoles.includes(from)) return stopLining();
  if (old) {
    if (tubeOf(old)?.to === from) turnTube(old);
    else spawnDamageText(tad.x, tad.y - 14, 0, 'Linked already');
  } else if (Math.hypot(from.x - tad.x, from.y - tad.y) > TUBE_REACH) {
    spawnDamageText(tad.x, tad.y - 14, 0, 'Too far for a nanotube');
    return true;
  } else {
    const id = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    for (const t of [from, tad]) t.lines = [...(t.lines || []), id];
    from.outs = [...(from.outs || []), id];
    Sound.play('bubble', { x: from.x });
  }
  syncCreaturesToServer();
  return stopLining();
}

function lineClick(x, y) {
  if (!lining) return false;
  const tad = myTadpoles.filter(t => Math.hypot(t.x - x, t.y - y) < t.radius + 16)
    .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  return tad ? lineTo(tad) : stopLining();
}

function updateLineButton() {
  const button = document.getElementById('lineBtn');
  if (lining && !myTadpoles.includes(lining)) lining = null;
  button.classList.toggle('hidden', !lining && !(hasTech('nanotubes') && myTadpoles.length > 1 && selectedTadpoles.size > 0));
  button.classList.toggle('active', !!lining);
  button.textContent = lining ? 'Click where it leads' : 'Nanotube';
  button.title = 'From this creature to another one, and that is the way things go. Select one of the two to turn it round or to remove it';
}

// A tube sways between its ends: where the middle of the curve is drawn to, and a point of it
function bendOf(ax, ay, bx, by) {
  const from = ax < bx || (ax === bx && ay < by) ? ax : bx, down = ax < bx || (ax === bx && ay < by) ? by - ay : ay - by; // The same from either end
  const sag = Math.min(40, Math.hypot(bx - ax, by - ay) * 0.12) * Math.sin(performance.now() / 1400 + from * 0.01);
  return { x: (ax + bx) / 2 - down / 400 * sag, y: (ay + by) / 2 + sag };
}
function tubePoint(ax, ay, bx, by, s) {
  const m = bendOf(ax, ay, bx, by), a = (1 - s) ** 2, b = 2 * s * (1 - s), c = s * s;
  return { x: a * ax + b * m.x + c * bx, y: a * ay + b * m.y + c * by };
}
function drawTubeSkin(ax, ay, bx, by, alpha, wide = 1) {
  const m = bendOf(ax, ay, bx, by);
  ctx.lineCap = 'round';
  for (const [width, style] of [[11, `rgba(150, 206, 232, ${0.34 * alpha})`], [7.6, `rgba(9, 30, 48, ${0.62 * alpha})`]]) {
    ctx.lineWidth = width * wide;
    ctx.strokeStyle = style;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(m.x, m.y, bx, by);
    ctx.stroke();
  }
}
// Little arrows on their way along it show which way it leads
function drawTubeWay(a, b, alpha) {
  const [ax, ay, bx, by] = [a, b].flatMap(c => [c.x, c.y]), long = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(long / 62)), go = performance.now() / 2600 % 1;
  ctx.strokeStyle = `rgba(190, 232, 250, ${0.75 * alpha})`;
  ctx.lineWidth = 1.8;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const s = (i + go) / n, p = tubePoint(ax, ay, bx, by, s), q = tubePoint(ax, ay, bx, by, Math.min(1, s + 0.02)), way = Math.atan2(q.y - p.y, q.x - p.x);
    ctx.globalAlpha = Math.min(1, Math.sin(s * Math.PI) * 2.2);
    ctx.beginPath();
    for (const side of [-1, 1]) { ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - Math.cos(way + side * 0.62) * 6, p.y - Math.sin(way + side * 0.62) * 6); }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
// Those of whoever is selected can be turned round, and taken away
function drawTubeKnobs(tube, a, b) {
  // Halfway, or further along where somebody lies over it
  const isFree = (p) => !myTadpoles.some(c => Math.hypot((c.renderX ?? c.x) - p.x, (c.renderY ?? c.y) - p.y) < c.radius + 14);
  const spots = [0.5, 0.38, 0.62, 0.28, 0.72].map(s => tubePoint(a.x, a.y, b.x, b.y, s)), at = spots.find(isFree) || spots[0], way = Math.atan2(b.y - a.y, b.x - a.x), flat = Math.abs(Math.cos(way)) > 0.7, dx = flat ? 13 : 0, dy = flat ? 0 : 13;
  const only = Structures.onlyFor(tube), canSort = tube.from.job === 'storage' && tube.to.job === 'storage', nameOf = (kind) => Landmarks.ITEMS[kind].name;
  const knob = (x, y, r, rim) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = 'rgba(8, 26, 42, 0.94)'; ctx.fill(); ctx.strokeStyle = rim; ctx.lineWidth = 1.6; ctx.stroke(); };
  const picture = (kind, x, y) => {
    if (kind) return Works.picture(kind, x, y, 14);
    for (const [i, color] of ['#7fe9c6', '#ffd75e', '#c9b6ff'].entries()) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x + (i - 1) * 5, y, 1.9, 0, Math.PI * 2); ctx.fill(); } // Anything
  };
  if (canSort) {
    const isOpen = choosingFor === tube.id, kinds = isOpen ? [null, ...Object.keys(Landmarks.ITEMS).filter(kind => kind !== only && heldOf(tube.from, kind) >= 1)].slice(0, 12) : [];
    knob(at.x, at.y, 11.5, 'rgb(255, 224, 140)');
    picture(only, at.x, at.y);
    Hover.add(at.x, at.y, 11.5, only ? `Only ${nameOf(only)}` : 'Carries anything. Click to choose one thing', () => { choosingFor = isOpen ? null : tube.id; });
    kinds.forEach((kind, i) => {
      const x = at.x + (i % 6 - (Math.min(6, kinds.length) - 1) / 2) * 27, y = at.y - 32 - Math.floor(i / 6) * 27;
      knob(x, y, 12, kind === (only || null) ? 'rgb(255, 224, 140)' : 'rgb(150, 222, 250)');
      picture(kind, x, y);
      Hover.add(x, y, 12, kind ? `Only ${nameOf(kind)}` : 'Anything', () => setFilter(tube.id, kind));
    });
  }
  const wide = canSort ? 1.9 : 1;
  for (const [side, mark, text, click] of [[-1, 'turn', 'Turn it round', () => turnTube(tube.id)], [1, 'cut', 'Remove this nanotube', () => removeTube(tube.id)]]) {
    const x = at.x + dx * side * wide, y = at.y + dy * side * wide;
    ctx.beginPath(); ctx.arc(x, y, 10.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8, 26, 42, 0.94)'; ctx.fill();
    ctx.strokeStyle = mark === 'cut' ? 'rgb(255, 140, 122)' : 'rgb(150, 222, 250)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath();
    if (mark === 'cut') { ctx.moveTo(x - 3.6, y - 3.6); ctx.lineTo(x + 3.6, y + 3.6); ctx.moveTo(x + 3.6, y - 3.6); ctx.lineTo(x - 3.6, y + 3.6); }
    else for (const s of [-1, 1]) { ctx.moveTo(x - 4.6 * s, y - 2.6 * s); ctx.lineTo(x + 4.6 * s, y - 2.6 * s); ctx.lineTo(x + 1.8 * s, y - 5.2 * s); }
    ctx.stroke();
    Hover.add(x, y, 10.5, text, click);
  }
}
let tubeKnobs = [], choosingFor = null; // The tube for which one is choosing what it carries
function drawLines() {
  const placed = (c) => ({ x: c.easedX ?? c.renderX ?? c.x, y: c.easedY ?? c.renderY ?? c.y });
  tubeKnobs = [];
  const draw = (creatures) => {
    for (const tube of Structures.tubesOf(creatures)) {
      const { from, to } = tube, isMine = creatures === myTadpoles, a = placed(from), b = placed(to), isInside = from.seams && to.seams && sameBody(from, to);
      if (isMine && (isPicked(from) || isPicked(to)) && selectedTadpoles.size) tubeKnobs.push([tube, a, b]);
      if (isInside) continue; // Inside of a joined creature it runs over the cells, see Works.draw()
      drawTubeSkin(a.x, a.y, b.x, b.y, 1, 1.45);
      if (isMine ? !Works.drawTube(from, to) : !Works.drawCargo(tube, a, b)) drawTubeWay(a, b, isMine ? 1 : 0.6); // What is in it (works.js)
    }
  };
  draw(myTadpoles);
  for (const p of Object.values(players)) if (p.creatures?.length > 1) draw(p.creatures);
  const asleep = Object.values(npcs).filter(n => n.isIdlePlayer && n.lines?.length);
  if (asleep.length > 1) draw(asleep);
  if (!lining) return;
  // So far one can go from here
  const from = placed(lining);
  ctx.setLineDash([5, 10]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(150, 222, 250, 0.45)';
  ctx.beginPath(); ctx.arc(from.x, from.y, TUBE_REACH, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  if (!mouseAt) return;
  const to = seaAt(mouseAt), long = Math.hypot(to.x - from.x, to.y - from.y), s = Math.min(1, TUBE_REACH / (long || 1)), end = { x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s };
  drawTubeSkin(from.x, from.y, end.x, end.y, 0.6);
  drawTubeWay(from, end, 0.7);
}
const drawKnobs = () => { ctx.save(); for (const knob of tubeKnobs) drawTubeKnobs(...knob); ctx.restore(); }; // Over everything else

function initBodies() {
  document.getElementById('joinBtn').addEventListener('click', () => { if (!stopJoining()) startJoining(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { stopJoining(); stopLining(); } });
  document.getElementById('lineBtn').addEventListener('click', () => {
    if (stopLining()) return;
    stopJoining();
    waitingForSupportTarget = false;
    lining = activeCreature();
    updateLineButton();
  });
  document.getElementById('bodyPlan').addEventListener('click', (e) => {
    const tad = myTadpoles.find(t => t.id === e.target.closest('g')?.dataset.id);
    if (tad) turnTo(tad);
  });
  document.getElementById('splitOffBtn').addEventListener('click', () => {
    const leaving = leavers();
    leaving.forEach(splitOff);
    selectThose(leaving.flat());
    updateSelectionCount();
  });
}

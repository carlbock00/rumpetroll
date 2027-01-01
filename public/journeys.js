// Across the sea: whoever is sent far away finds the whole way by itself, past all rock, while its player does something
// else. A click on the large map sends the selected ones (map.js). One sees on the maps where they are going and how long
// it takes, and hears when they arrive. After a reload they go on. The ways are found in terrain.js. Loaded before game.js,
// sharing its scope.
const Journeys = (() => {
  const { hypot, round, max, ceil } = Math;
  const FAR = 1300;              // To anything closer it just swims
  const AGAIN = 5000;            // If it gets no closer for so long it looks for another way, in ms
  const plans = new WeakMap();   // Who steers → { x, y: the goal, corners: still ahead, or null, madeAt, best, closerAt }

  const leadOf = (tad) => anchorOf(tad);
  // The next corner on a long way, or null if it can head for the goal itself
  function legOf(tad, goal) {
    const lead = leadOf(tad), at = centreOf(lead), far = hypot(goal.x - at.x, goal.y - at.y), now = Date.now();
    let plan = plans.get(lead);
    if (plan && hypot(plan.x - goal.x, plan.y - goal.y) > 260) { // Somewhere else by now
      if (now - plan.madeAt < 1500) return plan.corners?.[0] || null;
      plans.delete(lead);
      plan = null;
    }
    if (!plan && far < FAR) return null;
    if (!plan || (now - plan.closerAt > AGAIN && far > 200)) {
      plan = { x: goal.x, y: goal.y, madeAt: now, closerAt: now, best: Infinity, corners: Terrain.journeyTo(at.x, at.y, goal.x, goal.y, girthOf(lead)) };
      plans.set(lead, plan);
    }
    const { corners } = plan;
    while (corners?.length && (hypot(corners[0].x - at.x, corners[0].y - at.y) < 70 + girthOf(lead) * 0.5 ||
      (corners[1] && hypot(corners[0].x - at.x, corners[0].y - at.y) < 500 && Terrain.freeLine(at.x, at.y, corners[1].x, corners[1].y, girthOf(lead) + 6)))) { corners.shift(); plan.best = Infinity; }
    const next = corners?.[0] || goal, left = hypot(next.x - at.x, next.y - at.y);
    if (left < plan.best - 15) Object.assign(plan, { best: left, closerAt: now });
    if (!corners?.length && far < FAR * 0.5) plans.delete(lead);
    return corners?.[0] || null;
  }

  // ---------- Who is on a journey ----------
  // All that is still ahead of it: { points: from where it is to the goal, far: in pixels, left: in seconds }, or null
  function tripOf(tad) {
    const lead = leadOf(tad), goal = isOnTheWay(lead) && goalOf(lead);
    if (!goal || goal.isFoodTarget) return null;
    const at = centreOf(lead), points = [at, ...(plans.get(lead)?.corners || []), { x: goal.x, y: goal.y }];
    const far = points.reduce((sum, p, i) => sum + (i ? hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) : 0), 0);
    return { points, far, left: far / (topSpeedOf(lead) * 60 * 0.92) };
  }
  const inTime = (seconds) => (seconds < 55 ? `${max(5, ceil(seconds / 5) * 5)} s` : `${ceil(seconds / 60)} min`);

  // ---------- Once in a while ----------
  const trips = new Map();       // Who steers → { goal, long }: those who have a long way, to say when they are there
  function step() {
    if (isDead || isSecondaryWindow) return;
    for (const tad of myTadpoles) { // For the time after a reload
      const goal = isOnTheWay(tad) && tad.moveTarget, isFar = goal && !goal.isFoodTarget && hypot(goal.x - tad.x, goal.y - tad.y) > 300, goes = isFar ? [round(goal.x), round(goal.y)] : null;
      if (String(tad.goes || '') !== String(goes || '')) tad.goes = goes;
    }
    for (const lead of unitsOf(myTadpoles).map(leadOf)) {
      const trip = tripOf(lead), was = trips.get(lead), goal = trip && goalOf(lead);
      if (trip && trip.far > FAR) trips.set(lead, { x: goal.x, y: goal.y });
      else if (was && !trip) {
        trips.delete(lead);
        const at = centreOf(lead);
        if (hypot(was.x - at.x, was.y - at.y) < 160 + girthOf(lead)) Alerts.tell(lead, 'has arrived');
      }
    }
    for (const lead of trips.keys()) if (!myTadpoles.includes(lead)) trips.delete(lead);
  }
  // The colony has just been loaded
  function goOn() {
    const goals = new Map();
    for (const tad of myTadpoles) {
      if (!tad.goes || tad.moveTarget) continue;
      const key = String(tad.goes);
      if (!goals.has(key)) goals.set(key, { x: tad.goes[0], y: tad.goes[1] });
      tad.moveTarget = goals.get(key);
      tad.reachedTarget = null;
    }
  }

  // ---------- Sending them off ----------
  const movers = () => myTadpoles.filter(t => selectedTadpoles.has(t.id)).filter(takesOrders);
  // Whoever a click on the map would send: 'Cell', 'Body of 6', '3 creatures'. '' if there is nobody
  function whoGoes() {
    const units = unitsOf(movers());
    if (!units.length) return '';
    if (units.length > 1) return `${units.length} creatures`;
    const mates = matesOf(units[0]);
    return mates.length > 1 ? `Body of ${mates.length}` : kindOf(units[0]).name;
  }
  function sendTo({ x, y }) {
    if (!movers().length || isDead || isSecondaryWindow) return false;
    const spot = Terrain.clearSpot(x, y, 34);
    sendSelected(spot.x, spot.y);
    return true;
  }

  const init = () => setInterval(step, 500);
  return { init, legOf, tripOf, inTime, goOn, whoGoes, sendTo, FAR };
})();

// The rules of a fight, the same in the browser and on the server. A strike takes its time:
// the creature coils up, darts and goes back. It takes aim while it coils, but from the lock
// on its way is fixed, so whoever sees it coming can get out of it. Who misses is open for a
// moment. Loaded before game.js.
(function (root) {
  const { sin, cos, abs, random } = Math;
  const LOCK = 0.55;                          // Share of the coiling after which it no longer aims
  const HOLD = 45;                            // How long it sticks to what it hit
  const CRIT = { chance: 0.1, times: 1.7 };
  const LUCK = 0.2;                           // Other hits are up to this much weaker or stronger
  const OPEN_TIMES = 1.5;                     // What hurts someone who is open
  const DODGE_REST = 1500;                    // From one dodge of a wild creature to the next
  const SPACE_REST = 4000;                    // And of one of ours: one can't get out of every strike
  const DODGE_TIME = 260;                     // How long one is hard to hit

  // coil, dart, back, rest: the rhythm, in ms. wide: how far to its side it still hits.
  // open: how long after a miss. dodge: how often it gets out of a strike by itself.
  // lead: how much of its prey's way it aims ahead. sweep: hits everyone on its way.
  // leap: how far its dart carries it after prey that gets away
  const STYLES = {
    // Creatures of players
    tadpole: { coil: 200, dart: 90, back: 170, rest: [180, 440], wide: 9, open: 620, dodge: 0.28, lead: 1 },
    cell: { coil: 290, dart: 110, back: 230, rest: [180, 440], wide: 15, open: 760, dodge: 0.12, lead: 1 },
    bacteria: { coil: 320, dart: 110, back: 260, rest: [260, 560], wide: 8, open: 800, dodge: 0.04, lead: 1 },
    body: { coil: 290, dart: 115, back: 210, rest: [60, 200], wide: 18, open: 760, dodge: 0.08, lead: 1 },
    // Wild ones give more warning, the big ones most of all
    wildTadpole: { coil: 290, dart: 100, back: 180, rest: [200, 480], wide: 9, open: 680, dodge: 0.24, lead: 0.75, leap: 20 },
    wildCell: { coil: 360, dart: 120, back: 250, rest: [160, 460], wide: 15, open: 820, dodge: 0.07, lead: 0.6, leap: 35 },
    swarm: { coil: 220, dart: 80, back: 150, rest: [220, 520], wide: 7, open: 500, dodge: 0.15, lead: 0.7, leap: 14 },
    raider: { coil: 290, dart: 100, back: 190, rest: [260, 560], wide: 9, open: 640, dodge: 0.2, lead: 0.75, leap: 20 },
    phage: { coil: 260, dart: 80, back: 190, rest: [250, 600], wide: 8, open: 560, dodge: 0.16, lead: 0.7 },
    sentinel: { coil: 540, dart: 150, back: 330, rest: [260, 620], wide: 20, open: 900, dodge: 0, lead: 0.5 },
    dickinsonia: { coil: 500, dart: 150, back: 320, rest: [200, 460], wide: 24, open: 900, dodge: 0, lead: 0.5, sweep: true },
    // Animals (wildlife.js). The hunter is off again soon after its bite
    hunter: { coil: 430, dart: 100, back: 150, rest: [0, 0], wide: 10, open: 780, dodge: 0.2, lead: 0.4, leap: 118 },
    amoeba: { coil: 720, dart: 210, back: 380, rest: [700, 1300], wide: 22, open: 950, dodge: 0, lead: 0.5 },
    amoebaHalf: { coil: 580, dart: 180, back: 320, rest: [350, 750], wide: 18, open: 850, dodge: 0, lead: 0.5 },
    amoebaQuarter: { coil: 440, dart: 150, back: 260, rest: [300, 620], wide: 13, open: 750, dodge: 0.08, lead: 0.6, leap: 14 },
    behemoth: { coil: 760, dart: 190, back: 420, rest: [500, 1100], wide: 34, open: 900, dodge: 0, lead: 0.5, sweep: true },
    outrider: { coil: 300, dart: 90, back: 170, rest: [200, 500], wide: 9, open: 620, dodge: 0.3, lead: 0.7, leap: 16 },
    boss: { coil: 680, dart: 170, back: 380, rest: [420, 900], wide: 26, open: 1100, dodge: 0, lead: 0.5, sweep: true }
  };
  function styleOf(creature, isWild) {
    if (creature.variant) return STYLES[creature.variant] || STYLES.wildTadpole;
    if (isWild && !creature.isIdlePlayer) return creature.type === 'cell' ? STYLES.wildCell : STYLES.wildTadpole;
    return STYLES[creature.body ? 'body' : creature.type] || STYLES.tadpole;
  }

  const between = ([from, to]) => from + random() * (to - from);
  const impactOf = (style) => style.coil + style.dart;            // From its start until it lands
  const lengthOf = (style) => impactOf(style) + HOLD + style.back;
  function luck() {
    const crit = random() < CRIT.chance;
    return { crit, times: (1 - LUCK + 2 * LUCK * random()) * (crit ? CRIT.times : 1) };
  }

  // Is someone in the way of a strike from `from`? One in the middle of a dodge hardly is
  function isInWay(from, angle, reach, style, at, isDodging) {
    const dx = at.x - from.x, dy = at.y - from.y, r = at.radius || 9;
    const along = dx * cos(angle) + dy * sin(angle), aside = abs(dx * sin(angle) - dy * cos(angle));
    return along > -r && along < reach && aside < style.wide + r * (isDodging ? 0.35 : 0.75);
  }

  const api = { LOCK, HOLD, CRIT, OPEN_TIMES, DODGE_REST, SPACE_REST, DODGE_TIME, STYLES, styleOf, between, impactOf, lengthOf, luck, isInWay };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Strikes = api;
})(typeof window !== 'undefined' ? window : globalThis);

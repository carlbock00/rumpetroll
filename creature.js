// A creature as the server keeps it. Browsers report their own creatures; this is the only
// place that takes those reports in: known fields only, each within what the game allows.
const Structures = require('./public/structures');
const Landmarks = require('./public/landmarks');

const TYPES = {
  tadpole: { radius: 9, health: 70, room: 12 }, // room: how many things it holds, plankton and items alike
  cell: { radius: 30, health: 120, room: 30 },
  bacteria: { radius: 18, health: 60, room: 30 }
};
// As in the browser (game.js); test/rules.test.js compares them
const HEALTH = [25, 55, 95, 145, 200], STRENGTH = [8, 18, 32, 50, 75], CAPACITY = [6, 12, 18];
const BACTERIA_HEALTH = [20, 45, 75], BACTERIA_CAPACITY = [10, 20, 35];
const CELL_HEALTH = [30, 60, 90], CELL_STRENGTH = [15, 30, 50, 75], CELL_CAPACITY = [15, 30, 50], CELL_SPEED = [0.15, 0.25, 0.4];
const BASE_DAMAGE = 14, SWORD_DAMAGE = 25;
const MOST_CREATURES = 80;
const EDGE = 1e6; // Nobody gets this far out

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const number = (lo, hi) => (v) => (Number.isFinite(v) ? clamp(v, lo, hi) : undefined);
const whole = (hi) => (v) => (Number.isFinite(v) ? clamp(Math.floor(v), 0, hi) : undefined);
const flag = (v) => !!v;
const word = (v, longest = 60) => (typeof v === 'string' && v.length > 0 && v.length <= longest ? v : null);
const name = (v) => (word(v) && !(v in {}) ? v : null); // An id. Not one like '__proto__', which every object has already

function items(v) {
  const out = {};
  if (v && typeof v === 'object') {
    for (const kind of Object.keys(Landmarks.ITEMS)) {
      const n = Object.hasOwn(v, kind) && Number.isFinite(v[kind]) ? clamp(Math.floor(v[kind]), 0, kind === 'lipid' || Landmarks.ITEMS[kind].goods ? Structures.STORAGE.room : 60) : 0;
      if (n && kind !== 'plankton') out[kind] = n;
    }
  }
  return out;
}
const words = (most) => (v) => (Array.isArray(v) ? [...new Set(v.filter(w => word(w)))].slice(0, most) : undefined);
const perks = (v) => words(40)(v)?.filter(p => /^[a-zA-Z]{1,24}$/.test(p));
// Its place in a body, see structures.js. Saved ones can still be of the old kind
function body(v) {
  if (!v || typeof v !== 'object' || !name(v.id)) return null;
  const n = (x) => (Number.isFinite(x) ? Math.round(clamp(x, -100, 100)) : 0);
  return Number.isFinite(v.q) ? { id: v.id, q: n(v.q), r: n(v.r), turn: Math.abs(n(v.turn)) % 6 } : { id: v.id, col: n(v.col), row: n(v.row), turn: Math.abs(n(v.turn)) % 4 };
}
// What it is just doing, for others to see: [kind, how far (0 to 1), how long (ms), ...details].
// Other browsers draw by these numbers, so nothing else gets through
const about = (lo, hi) => (v) => (Number.isFinite(v) ? clamp(v, lo, hi) : lo);
const direction = (v) => (Number.isFinite(v) ? clamp(v, -1000, 1000) : 0);
const ACTS = { sleep: [about(0, 1), about(1, 2)], split: [direction, name, about(0, 1)], turn: [], birth: [direction, about(1, 4), about(1, 45)], grown: [] };
function act(v) {
  if (!Array.isArray(v) || !Object.hasOwn(ACTS, v[0])) return null;
  return [v[0], about(0, 1)(v[1]), about(100, 1e6)(v[2]), ...ACTS[v[0]].map((as, i) => as(v[i + 3]))];
}

const FIELDS = {
  type: (v) => (Object.hasOwn(TYPES, v) ? v : undefined),
  x: number(-EDGE, EDGE), y: number(-EDGE, EDGE), vx: number(-60, 60), vy: number(-60, 60), angle: number(-1000, 1000),
  radius: number(5, 45), // Grows while it turns into a cell
  health: number(-1e5, 1e5), food: number(0, 1e5), atp: number(0, Structures.STORAGE.atp),
  ebb: number(0, 1), circle: whole(300), span: whole(400), // Of a Protector: how much of its circle is gone, how wide that is right now, and the part over a great vent
  goes: (v) => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? v.map(at => clamp(Math.round(at), -EDGE, EDGE)) : null), // Where it is going, if that is far
  route: (v) => (typeof v === 'string' && v.split(' ').length === 2 && v.split(' ').every(name) ? v : null), // Of a carrier: the ids of two creatures that stand for the bases it goes between
  guards: (v) => word(v), gathers: (v) => word(v), // The id of the Protector it swims round, or brings plankton to
  bare: flag,                             // It has just attacked another player, so no circle protects it
  act, perks, body, items, lines: words(12), outs: words(12), group: (v) => word(v), // lines: its nanotubes, outs: those that start at it
  cargo: (v) => (Array.isArray(v) ? v.filter(line => typeof line === 'string' && line.length < 500 && line.split(' ').slice(1).every(kind => Object.hasOwn(Landmarks.ITEMS, kind))).slice(0, 12) : undefined), // What is in those
  filters: (v) => (Array.isArray(v) ? v.filter(line => typeof line === 'string' && line.length < 100 && Object.hasOwn(Landmarks.ITEMS, line.split(' ')[1])).slice(0, 12) : undefined), // 'id kind': one of them is only for this
  job: (v) => (typeof v === 'string' && Object.hasOwn(Structures.JOBS, v) ? v : null),
  healthLevel: whole(HEALTH.length), strengthLevel: whole(STRENGTH.length), capacityLevel: whole(CAPACITY.length),
  cellHealthLevel: whole(CELL_HEALTH.length), cellStrengthLevel: whole(CELL_STRENGTH.length),
  cellCapacityLevel: whole(CELL_CAPACITY.length), cellSpeedLevel: whole(CELL_SPEED.length), jobLevel: whole(3),
  hasProtector: flag, hasSword: flag, hasCellTail: flag, canHibernate: flag, isFarming: flag
};
const PASSING = ['vx', 'vy', 'act', 'circle', 'span', 'bare']; // Of the moment, not worth saving

const bonus = (table, level) => (level > 0 ? table[Math.min(level, table.length) - 1] : 0);
const has = (c, perk) => !!c.perks?.includes(perk);

function maxHealth(c) {
  if (c.type === 'cell') return Math.round((TYPES.cell.health + Math.max(bonus(CELL_HEALTH, c.cellHealthLevel), Structures.TOUGHER * Structures.stepsOf(c))) * Structures.healthTimes(c));
  if (c.type === 'bacteria') return TYPES.bacteria.health + bonus(BACTERIA_HEALTH, c.healthLevel) + (has(c, 'capsule') ? 60 : 0);
  return TYPES.tadpole.health + bonus(HEALTH, c.healthLevel);
}
// How many things it can hold. Every item takes as much room as one plankton
function roomOf(c) {
  if (c.job === 'storage') return Structures.grown(c, 'room');
  return TYPES[c.type].room + (c.type === 'cell' ? bonus(CELL_CAPACITY, c.cellCapacityLevel) : bonus(c.type === 'tadpole' ? CAPACITY : BACTERIA_CAPACITY, c.capacityLevel));
}
const roomForFood = (c) => Math.max(0, roomOf(c) - Structures.itemsIn(c));
function damage(c) {
  const own = BASE_DAMAGE + bonus(STRENGTH, c.strengthLevel);
  return c.type === 'cell' ? (own + bonus(CELL_STRENGTH, c.cellStrengthLevel) + (c.hasSword ? SWORD_DAMAGE : 0)) * 1.5 * Structures.biteOf(c) : own;
}
const speedBonus = (c) => bonus(CELL_SPEED, c.cellSpeedLevel);

// Takes a report in. before: what is known of this creature, when the report only says what
// changed. isSaved: it comes from us. Once they could hold more, and nobody loses what they have
function clean(report, before, isSaved) {
  if (!report || typeof report !== 'object') return null;
  const out = before ? { ...before } : { id: name(report.id), type: 'tadpole', x: NaN, y: NaN, angle: 0, food: 0 };
  if (!out.id) return null;
  for (const key in FIELDS) {
    if (!Object.hasOwn(report, key)) continue;
    const value = FIELDS[key](report[key]);
    if (value !== undefined) out[key] = value;
  }
  if (!isSaved && out.body && !Number.isFinite(out.body.col)) out.body = before?.body || null; // From a page that hasn't noticed yet that they changed
  if (!Number.isFinite(out.x) || !Number.isFinite(out.y)) return null;
  if (!out.type) out.type = 'tadpole';
  out.radius ||= TYPES[out.type].radius;
  out.maxHealth = maxHealth(out);
  out.health = Math.min(out.maxHealth, Number.isFinite(out.health) ? out.health : out.maxHealth);
  if (!isSaved && Structures.itemsIn(out) > Math.max(roomOf(out), before ? Structures.itemsIn(before) : 0)) out.items = before?.items || {};
  out.food = Math.min(out.food || 0, Math.max(roomForFood(out), isSaved ? Structures.STORAGE.room : before?.food || 0));
  return out;
}

// A list of creatures that were saved, in whatever version of the game
function cleanAll(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return Structures.toSquares(list.slice(0, MOST_CREATURES).map((c, i) => {
    if (!c || typeof c !== 'object') return null;
    const id = name(c.id) && !seen.has(c.id) ? c.id : `s${Date.now().toString(36)}${i}`;
    seen.add(id);
    const out = clean({ ...c, id }, null, true);
    if (out && c.nucleotides > 0) out.items = { ...out.items, nucleotide: 1 }; // Once a field of its own
    if (out && !(out.health > 0)) out.health = out.maxHealth;
    return out;
  }).filter(Boolean));
}

// What it was in the middle of when its player left (see `act`): a tadpole turning into a cell
// is one now; a cell that was dividing or giving birth gets back what it paid for that
const SPLIT_PRICE = { plankton: 25, lipid: 2 };
function settle(creature) {
  const c = { ...creature }, doing = c.act?.[0];
  if (doing === 'turn') return { ...c, type: 'cell', radius: TYPES.cell.radius, health: TYPES.cell.health };
  if (doing === 'sleep') return { ...c, items: { ...c.items, nucleotide: 1 } };
  if (doing !== 'split') return c;
  const items = { ...c.items, nucleotide: 1, lipid: (c.items?.lipid || 0) + SPLIT_PRICE.lipid }, whole = { ...c, items };
  return { ...whole, food: Math.max(c.food || 0, Math.min(roomForFood(whole), (c.food || 0) + SPLIT_PRICE.plankton)) };
}

// Without what only matters at the moment
function forSaving(creature) {
  const c = settle(creature), out = { id: c.id, x: 0, y: 0 };
  // A Protector without its bubble is frail. That is for now: it is kept as if it had one
  if (c.hasProtector && c.circle === 0) c.health *= Structures.PROTECTOR.health / Structures.PROTECTOR.frail;
  for (const key in FIELDS) {
    const value = c[key];
    if (value && !PASSING.includes(key) && !(typeof value === 'object' && !Object.keys(value).length)) out[key] = typeof value === 'number' ? Math.round(value * 100) / 100 : value;
  }
  return out;
}

module.exports = { TYPES, FIELDS, MOST_CREATURES, clean, cleanAll, forSaving, maxHealth, roomOf, roomForFood, damage, speedBonus, tables: { HEALTH, STRENGTH, CAPACITY, BACTERIA_HEALTH, BACTERIA_CAPACITY, CELL_HEALTH, CELL_STRENGTH, CELL_CAPACITY, CELL_SPEED } };

// What happened to a colony while its owner was away, kept as a short story for when they are
// back: who came and when, whether their Protector held, who fell. Noted by colonies.js, told by
// public/farewell.js.
const Creature = require('./creature');
const Structures = require('./public/structures');
const { lookOf, looksOf } = require('./looks');

const ONE_ATTACK = 5 * 60000; // Blows of the same attacker within this time belong together, in ms
const MOST_CHAPTERS = 80;
const MOST_SHOWN = 30;        // Of those who fell. Joined ones all of them

// story: chapters { at, until, who, held, broke, fallen: [kinds] }, or { at, faded } for a Protector
// that ran out of ATP. held: they struck at some in its circle. broke: they destroyed it. who: a player's name, or nothing for wild raiders. fallen: what they looked like
const newAbsence = () => ({ made: {}, story: [], fallen: [] });

function write(away, chapter) {
  away.story.push(chapter);
  if (away.story.length > MOST_CHAPTERS) away.story.splice(1, 1);
  return chapter;
}
// Somebody is at them. Returns the chapter about that attack
function attack(away, at, who = '') {
  const same = away.story.findLast(c => !c.faded && c.who === who && at - c.until < ONE_ATTACK);
  if (!same) return write(away, { at, until: at, who });
  same.until = at;
  return same;
}
const held = (away, at, who) => { attack(away, at, who).held = true; };
const broke = (away, at, who) => { attack(away, at, who).broke = true; };
const faded = (away, at) => write(away, { at, faded: true });

function fell(away, at, cell, who) {
  (attack(away, at, who).fallen ||= []).push(Structures.kindOf(cell));
  if (away.fallen.length < Creature.MOST_CREATURES) away.fallen.push({ ...lookOf(cell), id: cell.id });
}

// The same again is told only once, with how often it was: raiders come every hour
const outcome = (c) => (c.faded ? 'faded' : c.broke ? '' : c.fallen ? 'lost' : c.held ? 'held' : 'came');
function shorten(story) {
  const short = [];
  for (const c of story) {
    const last = short.at(-1);
    if (!last || last.faded || last.who !== c.who || !outcome(c) || outcome(last) !== outcome(c)) short.push({ ...c, times: 1 });
    else Object.assign(last, { until: c.until, times: last.times + 1, ...(c.fallen && { fallen: [...last.fallen, ...c.fallen] }) });
  }
  return short;
}

// What the owner's browser gets to hear, or null if there is nothing to tell but what was made
function reportOf(away) {
  const made = Object.entries(away.made).filter(([, n]) => n >= 1).map(([what, n]) => [what, Math.floor(n)]);
  return { since: away.since, hours: away.hours, story: shorten(away.story), lost: away.fallen.length, fallen: looksOf(away.fallen, MOST_SHOWN), made };
}

module.exports = { newAbsence, attack, held, broke, faded, fell, reportOf };

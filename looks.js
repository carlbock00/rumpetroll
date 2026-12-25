// What creatures look like, for pictures of them elsewhere: the ranks, profiles, those that were
// lost. Not where they are or what they carry.
const { TYPES } = require('./creature');

const LOOKS = ['type', 'job', 'healthLevel', 'strengthLevel', 'hasSword', 'hasCellTail', 'hasProtector', 'cellStrengthLevel', 'cellSpeedLevel', 'isFarming', 'perks', 'body'];
function lookOf(c) {
  const look = { radius: TYPES[c.type].radius };
  for (const key of LOOKS) if (c[key] && !(Array.isArray(c[key]) && !c[key].length)) look[key] = c[key];
  return look;
}
// At most so many of them, the finest first. Joined ones stay together, even if they are more
function looksOf(creatures, most) {
  const groups = new Map();
  creatures.forEach((c, i) => {
    if (!Object.hasOwn(TYPES, c.type)) return;
    const key = c.body?.id || c.id || i;
    groups.set(key, [...(groups.get(key) || []), c]);
  });
  const worth = (group) => group.reduce((sum, c) => sum + TYPES[c.type].radius * (1 + ((c.healthLevel || 0) + (c.strengthLevel || 0)) / 10), 0);
  const shown = [];
  for (const group of [...groups.values()].sort((a, b) => worth(b) - worth(a))) {
    if (!shown.length || shown.length + group.length <= most) shown.push(...group);
  }
  return shown.map(lookOf);
}

module.exports = { lookOf, looksOf };

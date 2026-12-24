// How far everybody has come: the list of all colonies that have an account, and what others
// may know about one. The window in the game asks for both (public/ranks.js); the page of a
// profile (pages.js) shows the same.
const { looksOf } = require('./looks');
const { accounts, saves, stats } = require('./db');

const MOST_ROWS = 100;
const PODIUM = 3;                         // The first ones are shown with their creatures...
const ON_PODIUM = 5, IN_PROFILE = 30;     // ...so many of them, more only where they are joined
const FRESH_FOR = 3000;                   // One look into the database serves everybody who asks meanwhile

const count = (n) => Number(n).toLocaleString('en');
const month = (date) => date.toLocaleDateString('en', { month: 'long', year: 'numeric' });
function duration(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return minutes < 600 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${count(Math.round(minutes / 60))} h`;
}
function ago(at) {
  const minutes = Math.floor((Date.now() - at) / 60000), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  const some = (n, what) => `${n} ${what}${n === 1 ? '' : 's'} ago`;
  if (minutes < 2) return 'just now';
  return minutes < 60 ? some(minutes, 'minute') : hours < 24 ? some(hours, 'hour') : days < 60 ? some(days, 'day') : `in ${month(new Date(at))}`;
}
const BY = { level: count, kills: count, creatures: count, seconds: duration }; // What a list can go by, and how it is written

module.exports = function createRanks({ people, levelOf, badgesOf }) {
  function creaturesOf(name) {
    const playing = people.playerOf(name);
    return playing && !playing.isDead ? playing.creatures : saves.get('colony', name)?.creatures || [];
  }

  // ---------- The list ----------
  const lists = new Map(); // by → { at, rows }
  function top(by) {
    const known = lists.get(by);
    if (known && Date.now() - known.at < FRESH_FOR) return known.rows;
    const rows = stats.top(by, MOST_ROWS).map((row, i) => ({
      name: row.name, value: BY[by](row[by]), isHere: people.isHere(row.name),
      ...(i < PODIUM && { creatures: looksOf(creaturesOf(row.name), ON_PODIUM) })
    }));
    lists.set(by, { at: Date.now(), rows });
    return rows;
  }
  // me: who asks, and gets its own place as well
  function list(by, me) {
    if (!Object.hasOwn(BY, by)) by = 'level';
    if (me.userId) people.countNow(me.name);
    const place = me.userId ? stats.place(me.userId, by) : 0;
    return { by, rows: top(by), mine: place ? { place, value: BY[by](stats.get(me.userId)[by]) } : null };
  }

  // ---------- One colony ----------
  function profile(name) {
    const owner = typeof name === 'string' && accounts.byName(name);
    if (!owner || accounts.isBanned(owner)) return null;
    const { id, username } = owner, isHere = people.isHere(username);
    people.countNow(username);
    const n = stats.get(id), level = levelOf(username);
    return {
      id, name: username, isHere, creatures: creaturesOf(username), badges: badgesOf(username),
      seen: isHere ? 'Playing now' : n.seen_at ? `Last played ${ago(n.seen_at)}` : 'Has not played yet',
      since: `joined in ${month(new Date(`${owner.created_at}Z`))}`,
      numbers: [
        ['Level', count(level), n.level > level && `best ${count(n.level)}`], ['Rank', n.seen_at ? `#${count(stats.place(id, 'level'))}` : '–'],
        ['Kills', count(n.kills)], ['Leviathans', count(n.leviathans)], ['Largest colony', count(n.creatures)],
        ['Plankton eaten', count(n.eaten)], ['Creatures lost', count(n.deaths)], ['Time played', duration(n.seconds)]
      ]
    };
  }
  function forWindow(name) {
    const { id, ...known } = profile(name) || {};
    return known.name ? { ...known, creatures: looksOf(known.creatures, IN_PROFILE) } : null;
  }

  function register(socket) {
    socket.on('ranks', (by, reply) => { if (typeof reply === 'function') reply(list(by, socket.data.me)); });
    socket.on('profile', (name, reply) => { if (typeof reply === 'function') reply(forWindow(name)); });
  }

  return { register, profile };
};

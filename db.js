// The database: accounts, what every colony has saved, and players' numbers.
const Database = require('better-sqlite3');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');

const file = path.join(config.dataDir, 'rumpetroll.db'); // The game's first name. Under another one it would start with an empty sea
const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');

// ---------- Tables ----------
const VERSION = 1;
function upgrade() {
  const was = db.pragma('user_version', { simple: true });
  if (was >= VERSION) return;
  const hasUsers = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  if (hasUsers) {
    // A copy from before, in case anything about the change was wrong
    const copy = path.join(config.dataDir, `rumpetroll.before-v${VERSION}.db`);
    if (!fs.existsSync(copy)) db.prepare('VACUUM INTO ?').run(copy);
  }
  db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        username TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_login DATETIME
      );
      -- From before colonies were saved by name (below); still read once for old accounts
      CREATE TABLE IF NOT EXISTS player_progress (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        creature_data TEXT,
        total_food_collected INTEGER DEFAULT 0,
        total_kills INTEGER DEFAULT 0,
        total_deaths INTEGER DEFAULT 0,
        play_time_seconds INTEGER DEFAULT 0,
        highest_evolution TEXT DEFAULT 'tadpole',
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      -- What belongs to a name (an account's or a guest's): its creatures, tree, map...
      CREATE TABLE saves (
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        data TEXT NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (kind, name)
      ) WITHOUT ROWID;
      CREATE TABLE stats (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        kills INTEGER NOT NULL DEFAULT 0,
        deaths INTEGER NOT NULL DEFAULT 0,
        eaten INTEGER NOT NULL DEFAULT 0,
        seconds INTEGER NOT NULL DEFAULT 0,
        leviathans INTEGER NOT NULL DEFAULT 0,
        level INTEGER NOT NULL DEFAULT 1,
        creatures INTEGER NOT NULL DEFAULT 1,
        seen_at INTEGER NOT NULL DEFAULT 0
      );
      -- Links to set a new password. Only a hash is kept, so reading this table opens nothing
      CREATE TABLE resets (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires INTEGER NOT NULL
      );
      ALTER TABLE users ADD COLUMN epoch INTEGER NOT NULL DEFAULT 0; -- Raised to log out everywhere
      ALTER TABLE users ADD COLUMN banned_until INTEGER NOT NULL DEFAULT 0;
    `);
    // Names were not unique before. The oldest account keeps the name, the others get a number
    const taken = new Set();
    for (const user of db.prepare('SELECT id, username FROM users ORDER BY id').all()) {
      let name = user.username.replace(/^guest /i, 'guest_'); // Only guests are called that
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${user.username.slice(0, 17)}_${n}`;
      taken.add(name.toLowerCase());
      if (name !== user.username) db.prepare('UPDATE users SET username = ? WHERE id = ?').run(name, user.id);
    }
    db.exec('CREATE UNIQUE INDEX users_by_name ON users(lower(username))');
    // Play time was never counted, the rest began again with every visit: better than nothing
    db.exec(`INSERT INTO stats (user_id, kills, deaths, eaten)
      SELECT user_id, max(total_kills), max(total_deaths), max(total_food_collected) FROM player_progress
      WHERE user_id IN (SELECT id FROM users) GROUP BY user_id`);
    db.pragma(`user_version = ${VERSION}`);
  })();
}
upgrade();

// ---------- Accounts ----------
const LETTERS = /^[A-Za-z0-9_-]{3,20}$/;
const RESERVED = /^(guest|player|admin\w*|moderator|mod|staff|support|system|server|everyone|nobody|null|undefined|edicaria|rumpetroll|lifeforms)[\d_-]*$/i;
const COST = 10;
const NOBODY = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), COST); // Compared with when there is no such account, so both take as long

const problem = (field, error) => ({ field, error });
function nameProblem(name) {
  if (typeof name !== 'string' || !LETTERS.test(name)) return 'A name has 3 to 20 letters, digits, - or _';
  if (RESERVED.test(name) || name in {}) return 'This name is not available';
  return '';
}
const cleanEmail = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');
// Nobody proves that an address is theirs, so those of admins can't be taken by signing up:
// whoever runs the game signs up first, and is made an admin (ADMIN_EMAILS) afterwards
const isAdminsEmail = (email) => config.admins.includes(email);
const isEmail = (email) => email.length <= 200 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(email);
function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 8) return 'A password needs at least 8 characters';
  return Buffer.byteLength(password) > 72 ? 'A password can have at most 72 characters' : '';
}

const find = {
  id: db.prepare('SELECT * FROM users WHERE id = ?'),
  name: db.prepare('SELECT * FROM users WHERE lower(username) = lower(?)'),
  email: db.prepare('SELECT * FROM users WHERE lower(email) = lower(?) ORDER BY email = ? DESC, id LIMIT 1')
};
const byId = (id) => find.id.get(id) || null;
const byName = (name) => (typeof name === 'string' && find.name.get(name)) || null;
const byEmail = (email) => find.email.get(email, email) || null;

const accounts = {
  byId, byName, byEmail,
  isBanned: (user) => user.banned_until > Date.now(),
  isAdmin: (user) => !!user && config.admins.includes(user.email.toLowerCase()),

  // The account a session belongs to, unless it was logged out from elsewhere since
  ofSession(session) {
    const user = session?.userId && byId(session.userId);
    return user && user.epoch === (session.epoch || 0) && !accounts.isBanned(user) ? user : null;
  },

  async create({ username, email, password }) {
    email = cleanEmail(email);
    const wrong = nameProblem(username);
    if (wrong) return problem('username', wrong);
    if (!isEmail(email)) return problem('email', 'This is not an email address');
    if (passwordProblem(password)) return problem('password', passwordProblem(password));
    if (byName(username)) return problem('username', 'This name is taken');
    if (byEmail(email) || isAdminsEmail(email)) return problem('email', 'There is already an account with this email');
    const hash = await bcrypt.hash(password, COST);
    try {
      const { lastInsertRowid } = db.prepare('INSERT INTO users (email, password_hash, username, last_login) VALUES (?, ?, ?, CURRENT_TIMESTAMP)').run(email, hash, username);
      return { user: byId(lastInsertRowid) };
    } catch (error) {
      if (!/UNIQUE/.test(error.message)) throw error;
      return problem('username', 'This name or email has just been taken');
    }
  },

  // By email or name. Never says which of the two was wrong
  async check(who, password) {
    if (typeof who !== 'string' || typeof password !== 'string') return null;
    const user = who.includes('@') ? byEmail(who.trim()) : byName(who.trim());
    const isRight = await bcrypt.compare(password.slice(0, 200), user ? user.password_hash : NOBODY);
    if (!user || !isRight) return null;
    db.prepare('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?').run(user.id);
    return user;
  },

  setName(user, name) {
    const wrong = nameProblem(name);
    if (wrong) return problem('username', wrong);
    const other = byName(name);
    if (other && other.id !== user.id) return problem('username', 'This name is taken');
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(name, user.id);
    return { user: byId(user.id) };
  },
  setEmail(user, email) {
    email = cleanEmail(email);
    if (!isEmail(email)) return problem('email', 'This is not an email address');
    const other = byEmail(email);
    if (other ? other.id !== user.id : isAdminsEmail(email)) return problem('email', 'There is already an account with this email');
    db.prepare('UPDATE users SET email = ? WHERE id = ?').run(email, user.id);
    db.prepare('DELETE FROM resets WHERE user_id = ?').run(user.id);
    return { user: byId(user.id) };
  },
  async setPassword(user, password) {
    if (passwordProblem(password)) return problem('password', passwordProblem(password));
    const hash = await bcrypt.hash(password, COST);
    db.prepare('UPDATE users SET password_hash = ?, epoch = epoch + 1 WHERE id = ?').run(hash, user.id);
    db.prepare('DELETE FROM resets WHERE user_id = ?').run(user.id);
    return { user: byId(user.id) };
  },
  logOutEverywhere(user) {
    db.prepare('UPDATE users SET epoch = epoch + 1 WHERE id = ?').run(user.id);
    return byId(user.id);
  },
  ban: (user, until) => db.prepare('UPDATE users SET banned_until = ? WHERE id = ?').run(until, user.id),
  remove: (user) => db.prepare('DELETE FROM users WHERE id = ?').run(user.id), // Takes numbers and links along

  startReset(user) {
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM resets WHERE user_id = ? OR expires < ?').run(user.id, Date.now());
    db.prepare('INSERT INTO resets VALUES (?, ?, ?)').run(hashOf(token), user.id, Date.now() + 3600000);
    return token;
  },
  resetUser(token) {
    const row = typeof token === 'string' && db.prepare('SELECT user_id FROM resets WHERE token_hash = ? AND expires > ?').get(hashOf(token), Date.now());
    return row ? byId(row.user_id) : null;
  }
};
const hashOf = (token) => crypto.createHash('sha256').update(token).digest('hex');

// ---------- What belongs to a name ----------
// Kinds: colony (its creatures), tree (what it has researched), map (what it has seen of the sea).
// Besides, under names nobody can have: work (see colonies.js) and meta
const saveRow = db.prepare(`INSERT INTO saves VALUES (?, ?, ?, ?)
  ON CONFLICT (kind, name) DO UPDATE SET data = excluded.data, at = excluded.at WHERE data <> excluded.data`);
const parse = (row) => {
  try { return row ? JSON.parse(row.data) : null; } catch { return null; }
};
const saves = {
  get: (kind, name) => parse(db.prepare('SELECT data FROM saves WHERE kind = ? AND name = ?').get(kind, name)),
  has: (name) => !!db.prepare('SELECT 1 FROM saves WHERE name = ? LIMIT 1').get(name),
  all: (kind) => new Map(db.prepare('SELECT name, data FROM saves WHERE kind = ?').all(kind).map(row => [row.name, parse(row)]).filter(([, value]) => value)),
  put: (kind, name, value) => saveRow.run(kind, name, JSON.stringify(value), Date.now()),
  drop: (kind, name) => db.prepare('DELETE FROM saves WHERE kind = ? AND name = ?').run(kind, name),
  dropAll: (name) => db.prepare('DELETE FROM saves WHERE name = ?').run(name),
  rename: db.transaction((from, to) => {
    db.prepare('DELETE FROM saves WHERE name = ?').run(to);
    db.prepare('UPDATE saves SET name = ? WHERE name = ?').run(to, from);
  }),
  together: (work) => db.transaction(work)(),
  // Guests who never came back
  oldGuests: (before) => db.prepare("SELECT name FROM saves WHERE name LIKE 'Guest %' GROUP BY name HAVING max(at) < ?").all(before).map(row => row.name)
};

// ---------- Numbers ----------
const COUNTED = ['kills', 'deaths', 'eaten', 'seconds', 'leviathans'];
// What the ranks can go by, and what decides between equals: last of all, who was here first
const ORDER = { level: ['level', 'kills', '-user_id'], kills: ['kills', 'level', '-user_id'], creatures: ['stats.creatures', 'level', '-user_id'], seconds: ['seconds', 'level', '-user_id'] };
const stats = {
  get: (userId) => db.prepare('SELECT * FROM stats WHERE user_id = ?').get(userId) || { kills: 0, deaths: 0, eaten: 0, seconds: 0, leviathans: 0, level: 1, creatures: 1, seen_at: 0 },
  // more: how much to add; level and creatures: the most so far
  add(userId, more, { level = 1, creatures = 1 } = {}) {
    db.prepare(`INSERT INTO stats (user_id, ${COUNTED.join(', ')}, level, creatures, seen_at) VALUES (?, ${COUNTED.map(() => '?').join(', ')}, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET ${COUNTED.map(k => `${k} = ${k} + excluded.${k}`).join(', ')},
        level = max(level, excluded.level), creatures = max(creatures, excluded.creatures), seen_at = excluded.seen_at`)
      .run(userId, ...COUNTED.map(k => Math.round(more[k] || 0)), level, creatures, Date.now());
  },
  // The first `most` accounts by one of the numbers in ORDER
  top: (by, most) => db.prepare(`SELECT username AS name, stats.* FROM stats JOIN users ON users.id = user_id
    WHERE banned_until < ? ORDER BY ${ORDER[by].map(key => `${key} DESC`).join(', ')} LIMIT ?`).all(Date.now(), most),
  // An account's place in that list, counted from 1. 0 if it has no numbers yet
  place: (userId, by) => db.prepare(`SELECT count(*) AS place FROM stats JOIN users ON users.id = user_id
    WHERE banned_until < ? AND (${ORDER[by]}) >= (SELECT ${ORDER[by]} FROM stats WHERE user_id = ?)`).get(Date.now(), userId).place
};

// What an account had saved before colonies were saved by name
const oldCreatures = (userId) => {
  try { return JSON.parse(db.prepare('SELECT creature_data FROM player_progress WHERE user_id = ? AND creature_data IS NOT NULL ORDER BY id LIMIT 1').get(userId)?.creature_data || 'null'); } catch { return null; }
};
const forgetOldCreatures = (userId) => db.prepare('UPDATE player_progress SET creature_data = NULL WHERE user_id = ?').run(userId);

// ---------- Backups ----------
// A copy a day, kept for a week. To go back to one, stop the server and put it in the place of rumpetroll.db
const KEPT_FOR = 7 * 86400000;
const OLD_FILES = ['players.json', 'user_positions.json', 'idle_npcs.json', 'colonies.json', 'bases.json', 'bases.json.converted', 'colony_work.json']; // See oldsaves.js
async function backUp() {
  const dir = path.join(config.dataDir, 'backups'), today = `${new Date().toISOString().slice(0, 10)}.db`;
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) {
    if (/^\d{4}-\d\d-\d\d\.db$/.test(name) && Date.now() - Date.parse(name.slice(0, 10)) > KEPT_FOR) fs.unlinkSync(path.join(dir, name));
  }
  // What older versions left behind goes after a week, too: a deleted account is to be gone (see the privacy page)
  if (config.online && Date.now() - (saves.get('meta', 'imported')?.at || Infinity) > KEPT_FOR) {
    for (const name of [`rumpetroll.before-v${VERSION}.db`, ...OLD_FILES]) fs.rmSync(path.join(config.dataDir, name), { force: true });
  }
  if (fs.existsSync(path.join(dir, today))) return;
  await db.backup(path.join(dir, 'unfinished.db'));
  fs.renameSync(path.join(dir, 'unfinished.db'), path.join(dir, today));
}

module.exports = { db, backUp, accounts, saves, stats, oldCreatures, forgetOldCreatures };

// Who is logged in, remembered by a cookie. Guests have one too, so a reload keeps their colony.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const session = require('express-session');
const SqliteStore = require('better-sqlite3-session-store')(session);
const config = require('./config');

function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(config.dataDir, '.session_secret');
  try { return fs.readFileSync(file, 'utf8').trim(); } catch { /* the first start */ }
  const fresh = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, fresh, { mode: 0o600 });
  return fresh;
}

const SECRET = secret();
module.exports = () => session({
  name: 'connect.sid',
  store: new SqliteStore({ client: new Database(path.join(config.dataDir, 'sessions.db')), expired: { clear: true, intervalMs: 900000 } }),
  secret: SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true, // Counted from the last visit
  cookie: { httpOnly: true, sameSite: 'lax', secure: config.online, maxAge: 30 * 24 * 3600000 }
});
module.exports.SECRET = SECRET;

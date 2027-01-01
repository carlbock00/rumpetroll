// The door. Every message and request from outside passes here first: unknown, malformed and
// too many ones go nowhere, and a mistake in a handler can't take the whole server down.
const config = require('./config');

// Messages a browser may send: how many a second for long, and how many at once
const MESSAGES = {
  colonySync: [2, 10], colonyLoad: [1, 10], chat: [0.6, 5],
  touched: [0.5, 5], clock: [2, 15], move: [40, 80], report: [40, 90], playerInactive: [2, 10], playerActive: [2, 10], startAgain: [0.5, 4], syncExploredRegions: [1, 5],
  strike: [80, 250], dodge: [40, 120], missed: [80, 250], attackNPC: [80, 250], attackPlayer: [40, 120], areaAttack: [25, 80], glandShoot: [40, 150], hitObject: [60, 200],
  eatFood: [50, 250], takeItem: [30, 100], dropItems: [15, 60], getItems: [0.5, 5], ranks: [2, 10], profile: [2, 10], creatureDied: [10, 80], playerDied: [1, 5],
  spawnEvent: [1, 5], raidMe: [1, 5], testMode: [2, 10], resetWorld: [0.2, 3]
};
const FLOOD = 4000; // Messages refused before the line is cut
const WINDOWS_PER_ADDRESS = 60;

// Lets `rate` through a second, and up to `most` at once
function bucket(rate, most) {
  let left = most, at = Date.now();
  return (n = 1) => {
    const now = Date.now();
    left = Math.min(most, left + (now - at) / 1000 * rate);
    at = now;
    if (left < n) return false;
    left -= n;
    return true;
  };
}

// Render's proxy says who is asking. Elsewhere that header could be made up, so it doesn't count there
const addressOf = (request) => (process.env.RENDER && request.headers['cf-connecting-ip']) || request.ip || (config.online && request.headers['x-forwarded-for']?.split(',').pop().trim()) || request.socket.remoteAddress;

const complaints = new Map(); // One line per kind of mistake and minute, not thousands
function complain(where, error) {
  const now = Date.now(), key = `${where} ${error?.message}`;
  if (now - (complaints.get(key) || 0) < 60000) return;
  if (complaints.size > 500) complaints.clear();
  complaints.set(key, now);
  console.error(`Error in ${where}:`, error);
}

const open = new Map(); // address → open windows
function letIn(socket, next) {
  const address = addressOf(socket.request), n = open.get(address) || 0;
  if (config.online && n >= WINDOWS_PER_ADDRESS) return next(new Error('Too many windows'));
  open.set(address, n + 1);
  socket.on('disconnect', () => (open.get(address) > 1 ? open.set(address, open.get(address) - 1) : open.delete(address)));

  const buckets = {};
  let refused = 0;
  socket.use(([event], pass) => {
    if (!Object.hasOwn(MESSAGES, event)) {
      if (!config.online) console.warn(`Not let in: ${event} (is it missing in MESSAGES, gate.js?)`);
      return;
    }
    buckets[event] ||= bucket(...MESSAGES[event]);
    if (buckets[event]()) return pass();
    if (++refused > FLOOD) socket.disconnect(true);
  });
  const on = socket.on.bind(socket);
  socket.on = (event, handler) => on(event, (...args) => {
    try { return handler(...args); } catch (error) { complain(event, error); }
  });
  next();
}

// For requests: at most `most` in `minutes` from one address (or whatever keyOf says)
function limit(most, minutes, keyOf = addressOf) {
  const buckets = new Map();
  setInterval(() => buckets.clear(), Math.max(60, minutes * 4) * 60000).unref();
  return (req, res, next) => {
    const key = keyOf(req);
    if (!buckets.has(key)) buckets.set(key, bucket(most / minutes / 60, most));
    if (buckets.get(key)()) return next();
    res.status(429).json({ success: false, error: 'Too many tries. Please wait a few minutes.' });
  };
}

// Only pages of this site may ask for changes or open a connection
function isFromHere(request) {
  const { origin, host } = request.headers;
  if (!origin) return true; // Not a browser, or a plain page load
  try { return new URL(origin).host === host; } catch { return false; }
}

const POLICY = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "connect-src 'self' ws: wss:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"
].join('; ');
function headers(req, res, next) {
  res.set({
    'Content-Security-Policy': POLICY,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...(config.online ? { 'Strict-Transport-Security': 'max-age=31536000' } : {})
  });
  if (!['GET', 'HEAD'].includes(req.method) && !isFromHere(req)) return res.status(403).json({ success: false, error: 'Not from this site' });
  next();
}

module.exports = { MESSAGES, bucket, letIn, limit, isFromHere, headers, complain, addressOf };

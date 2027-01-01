// A password in front of the game, for as long as it isn't meant for everybody. It is a setting (GAME_PASSWORD) and not in
// the code, which anybody can read. Without one the game is open. Who has entered it is remembered by a cookie, until the
// password changes. Only the game itself is behind it: the pages around it, the link preview and /healthz stay open.
const crypto = require('crypto');
const express = require('express');
const config = require('./config');
const gate = require('./gate');
const html = require('./html');

const NAME = 'door', KEPT = 365 * 24 * 3600000;
const TRIES = 8, EVERY = 20;               // So many at once from one address, and then one in so many seconds

module.exports = function createDoor({ secret }) {
  const proofOf = (password) => crypto.createHmac('sha256', secret).update(`door ${password}`).digest('hex').slice(0, 40);
  const PROOF = config.password && proofOf(config.password), isSame = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const cookieOf = (request) => /(?:^|;\s*)door=([0-9a-f]{40})(?:;|$)/.exec(request.headers.cookie || '')?.[1] || '';
  // For pages and for the line to the game (socket.request)
  const isOpenTo = (request) => !PROOF || isSame(cookieOf(request), PROOF);

  // says: what went wrong, if anything did. It is there for programs that make a preview of a link, too
  const page = (says = '') => String(html`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${config.siteName}</title>
  <meta name="robots" content="noindex">
  <meta name="theme-color" content="#071521">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${config.siteUrl}/">
  <meta property="og:title" content="${config.siteName}">
  <meta property="og:description" content="Grow a colony in a prehistoric sea, together with everybody else.">
  <meta property="og:image" content="${config.siteUrl}/preview.jpg?edicaria">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/icon.svg">
  <link rel="stylesheet" href="/site.css">
</head>
<body class="door">
  <main>
    <img src="/preview.jpg?edicaria" width="1200" height="630" alt="${config.siteName}">
    <form method="post" action="/enter">
      <label for="password">Password</label>
      <input id="password" name="password" type="text" required autofocus autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="60" ${/^\d+$/.test(config.password) && html`inputmode="numeric"`}>
      <button>Dive in</button>
      <p role="alert">${says}</p>
    </form>
  </main>
</body>
</html>`);
  const send = (res, status, says) => res.status(status).set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }).type('html').send(page(says));

  const router = express.Router(), tries = new Map(); // address → how many it has left
  setInterval(() => tries.clear(), 3600000).unref();
  router.get('/', (req, res, next) => (isOpenTo(req) ? next() : send(res, 200)));
  router.post('/enter', express.urlencoded({ extended: false, limit: '1kb' }), (req, res) => {
    const address = gate.addressOf(req), said = String(req.body?.password || '').trim();
    if (!tries.has(address)) tries.set(address, gate.bucket(1 / EVERY, TRIES));
    if (PROOF && !isOpenTo(req)) {
      if (!tries.get(address)()) return send(res, 429, 'Too many tries. Please wait a minute.');
      if (!isSame(proofOf(said), PROOF)) return send(res, 200, 'That isn\'t it. Try again.');
      res.cookie(NAME, PROOF, { httpOnly: true, sameSite: 'lax', secure: config.online, maxAge: KEPT });
    }
    res.redirect(303, '/');
  });
  return { isOpenTo, router };
};

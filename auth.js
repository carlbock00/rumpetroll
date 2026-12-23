// Accounts, as the pages and the game use them: /api/auth/...
const express = require('express');
const config = require('./config');
const mail = require('./mail');
const { limit, complain } = require('./gate');
const { accounts, saves, stats } = require('./db');

module.exports = function createAuth({ people, levelOf }) {
  const router = express.Router();
  const guestOf = (session) => (session.guest ? `Guest ${session.guest}` : '');
  const forOwner = (user) => ({ id: user.id, username: user.username, email: user.email, since: user.created_at, isAdmin: accounts.isAdmin(user) });
  const fail = (res, status, error, field) => res.status(status).json({ success: false, error, field });
  const refuse = (res, { error, field }) => fail(res, 400, error, field);

  // Handlers may be async, and may count on having what the browser sent
  const post = (path, ...steps) => {
    const handler = steps.pop();
    router.post(`/auth/${path}`, ...steps, async (req, res, next) => {
      try { await handler(req, res, req.body && typeof req.body === 'object' ? req.body : {}); } catch (error) { next(error); }
    });
  };
  const member = (req, res, next) => ((req.user = accounts.ofSession(req.session)) ? next() : fail(res, 401, 'Please log in again'));
  // A new session, so that one from before the login can't be used to look over the shoulder
  const signIn = (req, user) => new Promise((resolve, reject) => req.session.regenerate((error) => {
    if (error) return reject(error);
    Object.assign(req.session, { userId: user.id, epoch: user.epoch });
    resolve();
  }));
  const notify = (to, subject, text) => mail.send(to, `${config.siteName}: ${subject}`, `${text}\n\n${config.siteUrl}`).catch(error => complain('mail', error));

  const perAccount = (req) => String(req.body?.email || req.body?.who || '').trim().toLowerCase().slice(0, 200);
  const tries = [limit(30, 10), limit(12, 10, perAccount)];

  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  router.get('/auth/session', (req, res) => {
    const user = accounts.ofSession(req.session);
    if (!user) {
      delete req.session.userId; // Logged out from elsewhere
      req.session.guest ||= people.newGuestNumber();
    }
    res.json({ loggedIn: !!user, user: user ? forOwner(user) : null, name: user ? user.username : guestOf(req.session) });
  });

  // A guest's colony becomes the new account's
  post('register', limit(20, 60), async (req, res, body) => {
    if (accounts.ofSession(req.session)) return fail(res, 400, 'You already have an account');
    const guest = guestOf(req.session), result = await accounts.create(body);
    if (!result.user) return refuse(res, result);
    await signIn(req, result.user);
    if (guest) people.rename(guest, result.user.username, people.identify(req.session));
    res.json({ success: true, user: forOwner(result.user) });
  });

  post('login', ...tries, async (req, res, body) => {
    const user = await accounts.check(body.email ?? body.who, body.password);
    if (!user) return fail(res, 401, 'The name or the password is wrong');
    if (accounts.isBanned(user)) return fail(res, 403, `This account is closed until ${new Date(user.banned_until).toLocaleDateString('en', { dateStyle: 'long' })}`);
    const guest = guestOf(req.session);
    await signIn(req, user);
    if (guest) people.forget(guest, 'loggedIn');
    res.json({ success: true, user: forOwner(user) });
  });

  // Also in the other windows of this browser
  post('logout', (req, res) => {
    const user = accounts.ofSession(req.session), { sessionID } = req;
    req.session.destroy(() => {
      if (user) people.dismiss(user.username, 'loggedOut', (socket) => socket.request.sessionID === sessionID);
      res.clearCookie('connect.sid').json({ success: true });
    });
  });

  // ---------- Forgotten password ----------
  post('forgot', limit(8, 60), limit(3, 60, perAccount), async (req, res, body) => {
    if (!mail.isReady) return fail(res, 503, `New passwords can't be sent by mail here yet.${config.contactEmail ? ` Please write to ${config.contactEmail}` : ''}`);
    const user = typeof body.email === 'string' && accounts.byEmail(body.email.trim());
    // The answer is the same either way: who has an account here is nobody's business
    if (user) notify(user.email, 'a new password', `Hello ${user.username},\n\nset a new password here, within an hour:\n${config.siteUrl}/reset#${accounts.startReset(user)}\n\nIf you didn't ask for this, nothing has changed and you can ignore this mail.`);
    res.json({ success: true });
  });
  post('reset', limit(20, 60), async (req, res, body) => {
    const user = accounts.resetUser(body.token);
    if (!user) return fail(res, 400, 'This link is no longer valid. Please ask for a new one.');
    const result = await accounts.setPassword(user, body.password);
    if (!result.user) return refuse(res, result);
    people.dismiss(user.username, 'loggedOut');
    await signIn(req, result.user);
    notify(user.email, 'your password has changed', `Hello ${user.username},\n\nyour password was just changed with a link from a mail. If that wasn't you, ask for a new one at once.`);
    res.json({ success: true, user: forOwner(result.user) });
  });

  // ---------- Changes ----------
  const knowsPassword = async (req, res) => (await accounts.check(req.user.username, String(req.body?.password ?? ''))) || fail(res, 403, 'The password is wrong', 'password') && null;

  post('name', member, limit(5, 24 * 60), (req, res, body) => {
    const before = req.user.username, result = accounts.setName(req.user, body.username);
    if (!result.user) return refuse(res, result);
    people.rename(before, result.user.username, people.identify(req.session));
    res.json({ success: true, user: forOwner(result.user) });
  });
  post('email', member, ...tries, async (req, res, body) => {
    if (!await knowsPassword(req, res)) return;
    const before = req.user.email, result = accounts.setEmail(req.user, body.newEmail);
    if (!result.user) return refuse(res, result);
    if (before !== result.user.email) notify(before, 'your email address has changed', `Hello ${req.user.username},\n\nyour account now uses another email address. If that wasn't you, please write to us${config.contactEmail ? ` at ${config.contactEmail}` : ''}.`);
    res.json({ success: true, user: forOwner(result.user) });
  });
  post('password', member, ...tries, async (req, res, body) => {
    if (!await knowsPassword(req, res)) return;
    const result = await accounts.setPassword(req.user, body.newPassword);
    if (!result.user) return refuse(res, { ...result, field: 'newPassword' });
    await signIn(req, result.user);
    people.dismiss(req.user.username, 'loggedOut');
    res.json({ success: true });
  });
  post('logout-everywhere', member, async (req, res) => {
    await signIn(req, accounts.logOutEverywhere(req.user));
    people.dismiss(req.user.username, 'loggedOut');
    res.json({ success: true });
  });
  post('delete', member, ...tries, async (req, res) => {
    if (!await knowsPassword(req, res)) return;
    people.forget(req.user.username);
    accounts.remove(req.user);
    req.session.destroy(() => res.clearCookie('connect.sid').json({ success: true }));
  });

  // Everything that is kept about somebody, to take along
  router.get('/auth/export', member, (req, res) => {
    const { username } = req.user;
    const kept = Object.fromEntries(['colony', 'tree', 'map'].map(kind => [kind, saves.get(kind, username)]));
    res.attachment(`${username}.json`).json({ account: forOwner(req.user), level: levelOf(username), numbers: stats.get(req.user.id), ...kept });
  });

  return router;
};

// The pages around the game: accounts and profiles. They are made here;
// public/account.js only sends their forms.
const express = require('express');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const html = require('./html');
const portrait = require('./portrait');
const { accounts } = require('./db');
const { BADGES, metalOf, tiers } = require('./public/goals');

const profile = (name) => `/u/${encodeURIComponent(name)}`; // Old names may hold anything

const page = ({ title, user, script, about }, body) => html`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} – ${config.siteName}</title>
  ${about && html`<meta name="description" content="${about}">`}
  <meta name="theme-color" content="#071521">
  <link rel="icon" href="/icon.svg">
  <link rel="stylesheet" href="/site.css">
  <link rel="stylesheet" href="/medal.css">
</head>
<body>
  <header>
    <a class="home" href="/"><img src="/icon.svg" alt="" width="30" height="30">${config.siteName}</a>
    <nav>
      <a href="/#ranks">Ranks</a>
      <a href="/account">${user ? user.username : 'Log in'}</a>
      <a class="button" href="/">Play</a>
    </nav>
  </header>
  <main>
${body}
  </main>
  <footer><a href="/privacy">Privacy</a></footer>
  ${script && html`<script src="/account.js"></script>`}
</body>
</html>`;

// ---------- Forms ----------
const field = (label, name, type, more = '') => html`
        <label>${label}<input name="${name}" type="${type}" required ${more}></label>`;
const NAME = html`autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="20" pattern="[A-Za-z0-9_\\-]+" title="Letters, digits, - and _"`;
const NEW = html`autocomplete="new-password" minlength="8"`, OLD = html`autocomplete="current-password"`, EMAIL = html`autocomplete="email"`;
// done: what to show once it worked, or where to go (starting with /)
const form = ({ action, button, done, ask, danger }, ...fields) => html`
      <form data-action="${action}" data-done="${done}" ${ask && html`data-ask="${ask}"`}>${fields}
        <p class="answer" role="status"></p>
        <button class="${danger ? 'danger' : ''}">${button}</button>
      </form>`;

module.exports = function createPages({ ranks, sessions, version }) {
  const router = express.Router();
  const send = (res, options, body) => res.type('html').send(String(page({ user: res.locals.user, ...options }, body)));

  // The game itself. It is read again when it has changed: its scripts are new at once, too, and the old page doesn't know them
  const gameFile = path.join(__dirname, 'public', 'index.html');
  let game, changedAt;
  const readGame = () => {
    const { mtimeMs } = fs.statSync(gameFile);
    if (mtimeMs === changedAt) return game;
    game = fs.readFileSync(gameFile, 'utf8').replaceAll('Edicaria', () => String(html`${config.siteName}`)).replaceAll('SITE_URL', config.siteUrl);
    // Online, browsers keep its files until there is a new version (see server.js)
    if (config.online) game = game.replace(/(src|href)="([\w-]+\.(?:js|css))"/g, `$1="$2?v=${version}"`);
    changedAt = mtimeMs;
    return game;
  };
  router.get('/', (req, res) => res.set('Cache-Control', 'no-store').type('html').send(readGame())); // A phone would start a kept one again without asking

  const notFound = (res) => send(res.status(404), { title: 'Not found' }, html`
    <section class="narrow"><h1>Nothing swims here</h1><p>There is no such page.</p></section>`);
  router.use((req, res, next) => { res.sendPage = () => notFound(res); next(); });

  // The other pages know who is looking
  const look = [sessions, (req, res, next) => {
    res.locals.user = accounts.ofSession(req.session);
    res.set('Cache-Control', 'no-store');
    next();
  }];

  router.get('/account', look, (req, res) => {
    const { user } = res.locals;
    if (!user) {
      return send(res, { title: 'Log in', script: true }, html`
    <div class="columns">
      <section>
        <h1>Log in</h1>${form({ action: 'login', button: 'Log in', done: '/account' },
          field('Email or name', 'who', 'text', html`autocomplete="username" autocapitalize="none" spellcheck="false"`), field('Password', 'password', 'password', OLD))}
        <details><summary>Forgot your password?</summary>${form({ action: 'forgot', button: 'Send me a link', done: 'If this email has an account, a link is on its way.' }, field('The email of your account', 'email', 'email', EMAIL))}
        </details>
      </section>
      <section>
        <h1>Sign up</h1>${form({ action: 'register', button: 'Create account', done: '/account' },
          field('Name', 'username', 'text', NAME), field('Email', 'email', 'email', EMAIL), field('Password', 'password', 'password', NEW))}
        <p class="note">What you have played so far in this browser comes along. The email is only for a lost password.</p>
      </section>
    </div>`);
    }
    send(res, { title: 'Your account', script: true }, html`
    <div class="title"><h1>${user.username}</h1><a class="button" href="${profile(user.username)}">Your profile</a></div>
    <div class="columns">
      <section><h2>Name</h2>${form({ action: 'name', button: 'Change name', done: '/account' }, field('New name', 'username', 'text', html`${NAME} value="${user.username}"`))}</section>
      <section><h2>Email</h2>${form({ action: 'email', button: 'Change email', done: 'Changed.' }, field('New email', 'newEmail', 'email', html`${EMAIL} value="${user.email}"`), field('Password', 'password', 'password', OLD))}</section>
      <section><h2>Password</h2>${form({ action: 'password', button: 'Change password', done: 'Changed. Other devices have been logged out.' }, field('Old password', 'password', 'password', OLD), field('New password', 'newPassword', 'password', NEW))}</section>
      <section>
        <h2>This account</h2>
        <div class="actions">
          <a class="button" href="/api/auth/export">Download your data</a>${form({ action: 'logout', button: 'Log out', done: '/account' })}${form({ action: 'logout-everywhere', button: 'Log out other devices', done: 'All other devices have been logged out.' })}
        </div>
        <details><summary>Delete account</summary>
        <p class="note">Your account, your colony and your numbers are deleted for good.</p>${form({ action: 'delete', button: 'Delete account', done: '/', ask: `Delete ${user.username} and everything that belongs to it? This can't be undone.`, danger: true }, field('Password', 'password', 'password', OLD))}
        </details>
      </section>
    </div>`);
  });

  // The link in the mail has its secret behind the #, which browsers never send along
  router.get('/reset', look, (req, res) => send(res, { title: 'New password', script: true }, html`
    <section class="narrow">
      <h1>New password</h1>${form({ action: 'reset', button: 'Set password', done: '/account' }, field('New password', 'password', 'password', NEW))}
    </section>`));

  // ---------- Profiles ----------
  router.get('/u/:name', look, (req, res) => {
    const owner = ranks.profile(req.params.name);
    if (!owner) return notFound(res);
    const { name, numbers, creatures, badges } = owner, isMine = res.locals.user?.id === owner.id;
    if (name !== req.params.name) return res.redirect(301, profile(name));
    const [[, level], , [, kills]] = numbers;
    send(res, { title: name, about: `${name}'s colony in ${config.siteName}: level ${level}, ${kills} kills` }, html`
    <div class="title">
      <h1>${name}</h1>
      ${isMine && html`<a class="button" href="/account">Your account</a>`}
    </div>
    <p class="seen">${owner.isHere ? html`<b class="here">${owner.seen}</b>` : owner.seen} · ${owner.since}</p>
    <figure>${portrait(creatures) || html`<p class="more">No creatures at the moment</p>`}</figure>
    ${badges.length > 0 && html`<ul class="badges">${badges.map(({ id, tier }) => ({ badge: BADGES[id], metal: metalOf(BADGES[id], tier) })).map(({ badge, metal }) => html`
      <li><span class="medal ${metal}"><i>${badge.icon}</i></span>${badge.name}${tiers(badge) > 1 && html`<small>${metal}</small>`}</li>`)}
    </ul>`}
    <dl>${numbers.map(([what, value, note]) => html`
      <div><dt>${what}</dt><dd>${value}${note && html` <small>${note}</small>`}</dd></div>`)}
    </dl>`);
  });

  // The ranks are a window in the game (public/ranks.js)
  router.get('/leaderboard', (req, res) => res.redirect('/#ranks'));

  router.get('/privacy', look, (req, res) => send(res, { title: 'Privacy' }, html`
    <article class="narrow">
      <h1>Privacy</h1>
      <h2>What is kept</h2>
      <p>For an account: your name, your email address, a scrambled form of your password that can't be turned back into it, and when you signed up, last logged in and last played. For the game: your creatures, what your colony has researched, the parts of the sea you have seen, and numbers such as your kills.</p>
      <p>Your email address is only used to send you a link when you have lost your password, and to tell you when your account changes. It is never shown to others.</p>
      <h2>What others can see</h2>
      <p>Your name, your creatures, your numbers, whether you are playing, and when you last played. What you write in the chat reaches everybody who is playing at that moment and is not kept.</p>
      <h2>Guests</h2>
      <p>Without an account you play as a guest. A guest's colony is deleted eight days after the last visit.</p>
      <h2>Cookies</h2>
      <p>${config.password ? 'There are two cookies. One remembers that you have entered the password of the game, the other' : 'There is one cookie. It'} remembers who you are for 30 days after your last visit. There is no advertising, and nothing here follows you to other sites.</p>
      <h2>Where</h2>
      <p>The game runs on servers of <a href="https://render.com/privacy" rel="noreferrer">Render</a>, which, like every web server, sees the internet address you connect from.${config.mailKey && html` Mails are sent by <a href="https://resend.com/legal/privacy-policy" rel="noreferrer">Resend</a>.`}</p>
      <h2>Your data is yours</h2>
      <p>On <a href="/account">your account page</a> you can download everything that is kept about you, and delete it for good. Backups made before that are gone after a week.${config.contactEmail && html` Questions? Write to <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>.`}</p>
    </article>`));

  return router;
};

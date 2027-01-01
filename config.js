// Settings. All of them come from the environment, so nothing secret is ever in the code.
// The README lists what each one does.
const fs = require('fs');
const path = require('path');
const Base = require('./public/base');

const env = process.env;
const online = env.NODE_ENV === 'production' || !!env.RENDER;
const port = env.PORT || 3000;
const dataDir = path.resolve(env.DATA_DIR || (fs.existsSync('/data') ? '/data' : __dirname));
const list = (text) => (text || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

module.exports = {
  online,                               // On a real server, not on somebody's own computer
  port,
  dataDir,                              // Accounts, colonies and sessions are kept here
  keepsData: !online || dataDir !== __dirname, // Without a disk, a restart online wipes everything
  siteName: env.SITE_NAME || 'Edicaria',
  siteUrl: (env.SITE_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
  password: (env.GAME_PASSWORD || '').trim(), // Whoever wants to play has to know it, see door.js. Without one the game is open
  contactEmail: env.CONTACT_EMAIL || '', // Shown on the privacy page
  admins: list(env.ADMIN_EMAILS),       // Accounts that may ban, mute and cheat
  cheats: env.CHEATS ? env.CHEATS === 'on' : !online, // For everybody; admins always can
  beginnerTime: Number(env.BEGINNER_MINUTES || Base.BEGINNER_HOURS * 60) * 60000, // Nobody can attack a new colony for so long
  mailKey: env.RESEND_API_KEY || '',    // Sends the password mails (resend.com)
  mailFrom: env.MAIL_FROM || ''
};

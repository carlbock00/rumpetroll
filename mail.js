// The few mails the game sends (a link to set a new password, a word when an account changes).
// Online through resend.com, with RESEND_API_KEY and MAIL_FROM. Without them they are only
// written to the log, and only on your own computer.
const config = require('./config');

const canSend = !!(config.mailKey && config.mailFrom);

async function send(to, subject, text) {
  if (!canSend) {
    if (!config.online) console.log(`\n--- Mail to ${to}: ${subject}\n${text}\n---\n`);
    return !config.online;
  }
  const answer = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.mailKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: config.mailFrom, to: [to], subject, text }),
    signal: AbortSignal.timeout(10000)
  });
  if (!answer.ok) throw new Error(`The mail was refused: ${answer.status} ${(await answer.text()).slice(0, 200)}`);
  return true;
}

module.exports = { send, isReady: canSend || !config.online };

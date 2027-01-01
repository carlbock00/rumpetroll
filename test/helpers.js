// Starts a server of its own, with an empty data folder, and talks to it as browsers do
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const Motion = require('../public/motion');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, what = 'it', ms = 6000) {
  for (const end = Date.now() + ms; ;) {
    const value = await test();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Waited in vain for ${what}`);
    await sleep(25);
  }
}

// prepare: gets the data folder before the server starts
async function startServer({ env = {}, prepare } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rumpetroll-test-'));
  prepare?.(dataDir);
  let log = '', child, port = 0; // 0: any that is free
  async function start() {
    child = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: port, DATA_DIR: dataDir, CHEATS: 'off', BEGINNER_MINUTES: '0', ...env } });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => { log += text; });
    child.gone = new Promise(resolve => child.on('exit', resolve));
    const from = log.length;
    const line = await until(() => /runs on .*\b(\d+)\)?$/m.exec(log.slice(from)) || (child.exitCode !== null && Promise.reject(new Error(log))), 'the server', 60000)
      .catch((error) => { child.kill(); throw error; });
    port = line[1];
  }
  const holdUp = async (ms) => { child.kill('SIGSTOP'); await sleep(ms); child.kill('SIGCONT'); }; // As a busy computer does now and then
  const halt = async () => { child.kill('SIGTERM'); return child.gone; };
  await start();
  const url = `http://localhost:${port}`;
  return {
    url, dataDir, log: () => log, browser: () => new Browser(url), holdUp,
    restart: async (settings, meanwhile) => { await halt(); Object.assign(env, settings); meanwhile?.(dataDir); await start(); },
    stop: async () => { await halt(); fs.rmSync(dataDir, { recursive: true, force: true }); }
  };
}

class Browser {
  constructor(url) { this.url = url; this.cookies = new Map(); }
  get cookie() { return [...this.cookies].map(pair => pair.join('=')).join('; '); }
  async fetch(where, options = {}) {
    const answer = await fetch(this.url + where, { redirect: 'manual', ...options, headers: { cookie: this.cookie, ...options.headers } });
    for (const line of answer.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
      value ? this.cookies.set(name, value) : this.cookies.delete(name);
    }
    return answer;
  }
  async page(where) { const answer = await this.fetch(where); return { status: answer.status, text: await answer.text() }; }
  async ask(action) { return (await this.fetch(`/api/auth/${action}`)).json(); }
  async post(action, body = {}, headers = {}) {
    const answer = await this.fetch(`/api/auth/${action}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
    return { status: answer.status, ...await answer.json() };
  }
  // Opens the game. The answer to `init` is in .me
  open(auth = {}) { return new Window(this, auth); }
  // isByHand: a person, who presses something. Programs that look at every page don't
  async play(auth, { isByHand = true } = {}) {
    const window = this.open(auth);
    window.me = await window.next('init');
    if (isByHand) window.say('touched');
    return window;
  }
}

// One window with the game: the few parts of socket.io's protocol that are needed
class Window {
  constructor(browser, auth) {
    Object.assign(this, { heard: [], replies: new Map(), asked: 0, inSight: new Map(), isOpen: true, clock: Motion.createClock() });
    // What it sees swims on between two pieces of news, as in a browser
    const swim = setInterval(() => { const now = this.clock.now(); for (const thing of this.inSight.values()) Motion.follow(thing, now, thing.kind === 0 ? Motion.STEP : Motion.PICTURE); }, 30);
    this.ws = new WebSocket(`${browser.url.replace('http', 'ws')}/socket.io/?EIO=4&transport=websocket`, { headers: { cookie: browser.cookie } });
    this.ws.on('close', () => { this.isOpen = false; clearInterval(swim); });
    this.ws.on('message', (data) => {
      const text = String(data);
      if (text[0] === '0') return this.ws.send(`40${JSON.stringify(auth)}`);
      if (text === '2') return this.ws.send('3');
      const [, kind, id, body] = /^(4\d)(\d*)(.*)$/s.exec(text) || [];
      if (kind === '43') return this.replies.get(Number(id))?.(...JSON.parse(body));
      if (kind !== '42') return;
      const [event, message] = JSON.parse(body);
      if (event === 'stillThere') return this.ws.send(`43${id}[]`);
      if (event === 'sight') this.look(message);
      this.heard.push({ event, message });
    });
  }
  say(...message) { this.ws.send(`42${JSON.stringify(message)}`); }
  ask(...message) {
    return new Promise(resolve => {
      this.replies.set(this.asked, resolve);
      this.ws.send(`42${this.asked++}${JSON.stringify(message)}`);
    });
  }
  // The next message of this kind (that passes the test), also one that has come already
  async next(event, test = () => true, ms = 6000) {
    const isIt = (h) => h.event === event && test(h.message);
    await until(() => this.heard.some(isIt), `"${event}"`, ms);
    return this.heard.splice(this.heard.findIndex(isIt), 1)[0].message;
  }
  look({ s, r, a = [], m = [], t = [], c = [], g = [] }) {
    this.clock.heard(s);
    const now = this.clock.now();
    const hearOf = (n, x, y, vx, vy, ax, ay, step) => { const thing = this.inSight.get(n); if (thing) Motion.tell(thing, Motion.lineOf(x, y, vx, vy, ax, ay, s, step), now); };
    if (r) this.inSight.clear();
    for (const n of g) this.inSight.delete(n);
    for (const [n, kind, record] of a) {
      this.inSight.set(n, { kind, ...record });
      if (record.x !== undefined) hearOf(n, record.x, record.y, record.vx, record.vy, record.ax, record.ay, kind === 0 ? Motion.STEP : Motion.PICTURE);
    }
    for (let i = 0; i < m.length; i += 7) hearOf(...m.slice(i, i + 7), Motion.STEP);
    for (let i = 0; i < t.length; i += 8) hearOf(...t.slice(i, i + 7), Motion.PICTURE);
    for (const [n, news, dropped = []] of c) {
      const thing = Object.assign(this.inSight.get(n) || {}, news);
      for (const key of dropped) delete thing[key];
    }
  }
  sees(test) { return [...this.inSight.values()].find(test); }
  // Puts its first creature somewhere, and tells more about it
  put(x, y, more = {}) {
    this.say('report', { c: [{ id: this.me.creatures[0].id, x, y, ...more }] });
    this.say('move', { x, y, vx: 0, vy: 0 });
  }
  async close() { this.ws.close(); await until(() => !this.isOpen, 'the window to close'); await sleep(60); }
}

module.exports = { startServer, sleep, until };

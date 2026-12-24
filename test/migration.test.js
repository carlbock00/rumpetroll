// Opening the data of the version before accounts and colonies moved into one database
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const bcrypt = require('bcrypt');
const { execFileSync } = require('node:child_process');
const { startServer } = require('./helpers');

const PASSWORD = 'old password';
function oldData(dir) {
  const db = new Database(path.join(dir, 'rumpetroll.db'));
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, username TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, last_login DATETIME);
    CREATE TABLE player_progress (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, creature_data TEXT, total_food_collected INTEGER DEFAULT 0, total_kills INTEGER DEFAULT 0, total_deaths INTEGER DEFAULT 0,
      play_time_seconds INTEGER DEFAULT 0, highest_evolution TEXT DEFAULT 'tadpole', updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);`);
  const hash = bcrypt.hashSync(PASSWORD, 4), add = (email, name) => db.prepare('INSERT INTO users (email, password_hash, username) VALUES (?, ?, ?)').run(email, hash, name).lastInsertRowid;
  const mira = add('mira@example.com', 'Mira');
  add('Second@example.com', 'mira'); // The same name twice was possible
  const sleeper = add('sleeper@example.com', 'Sleeper');
  add('seven@example.com', 'Player7'); // As guests were called, but it is an account
  db.prepare('INSERT INTO player_progress (user_id, creature_data, total_kills) VALUES (?, ?, 12)').run(mira, JSON.stringify([{ id: 'm1', type: 'cell', x: 10, y: 20, food: 30, nucleotides: 1 }]));
  db.prepare('INSERT INTO player_progress (user_id, creature_data) VALUES (?, ?)').run(sleeper, 'not json');
  db.close();
  const write = (name, value) => fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  write('idle_npcs.json', { a: { id: 'a', originalCreatureId: 's1', type: 'tadpole', x: 500, y: 600, health: 50, ownerName: 'Sleeper', isIdlePlayer: true, items: { lime: 1 } }, b: { type: 'cell', x: 1, y: 1, health: 9, ownerName: 'Player' } });
  write('user_positions.json', { Sleeper: { x: 1, y: 2, type: 'tadpole', exploredRegions: ['1,1', '1,2'] }, Player7: { x: 70, y: 7, type: 'tadpole', food: 4 }, Player8: { x: 80, y: 8, type: 'tadpole' } });
  write('colonies.json', { Sleeper: { level: 7, xp: 3, picks: 1, tech: ['endocytosis'], mutations: {}, found: [] } });
  write('colony_work.json', '{ broken');
}

test('nobody loses anything', async () => {
  const server = await startServer({ prepare: oldData });
  try {
    const enter = async (who) => {
      const browser = server.browser(), { success } = await browser.post('login', { who, password: PASSWORD });
      assert.equal(success, true, who);
      return browser.play();
    };
    const mira = await enter('Mira');
    assert.deepEqual([mira.me.you.name, mira.me.creatures[0].type, mira.me.creatures[0].food, mira.me.creatures[0].items.nucleotide], ['Mira', 'cell', 30, 1]);
    const second = await enter('second@example.com');
    assert.equal(second.me.you.name, 'mira_2');
    const sleeper = await enter('Sleeper');
    const [asleep] = sleeper.me.creatures;
    assert.ok(Math.abs(asleep.x - 500) < 60, `it sleeps at ${asleep.x}`); // A wild one may have nudged it
    assert.equal(asleep.items.lime, 1);
    assert.equal((await sleeper.ask('colonyLoad')).colony.level, 7);
    assert.deepEqual((await sleeper.next('restoreExploredRegions')).regions, ['1,1', '1,2']);
    assert.equal((await enter('Player7')).me.creatures[0].food, 4);
    assert.ok(fs.existsSync(path.join(server.dataDir, 'rumpetroll.before-v1.db')));
    assert.match((await server.browser().page('/u/Mira')).text, /<dt>Kills<\/dt><dd>12</);
  } finally {
    await server.stop();
  }
});

test('online, what older versions left behind goes after a week', async () => {
  const server = await startServer({ prepare: oldData }), old = ['rumpetroll.before-v1.db', 'user_positions.json', 'idle_npcs.json', 'colonies.json'];
  try {
    const tidy = (days) => {
      execFileSync(process.execPath, ['-e', `const { saves, backUp, db } = require('./db'); saves.put('meta', 'imported', { at: Date.now() - ${days} * 86400000 }); backUp().then(() => db.close())`],
        { cwd: path.join(__dirname, '..'), env: { ...process.env, NODE_ENV: 'production', DATA_DIR: server.dataDir } });
      return old.filter(name => fs.existsSync(path.join(server.dataDir, name)));
    };
    assert.deepEqual(tidy(6), old);
    assert.deepEqual(tidy(8), []);
    assert.ok(fs.existsSync(path.join(server.dataDir, 'rumpetroll.db')));
    assert.equal(fs.readdirSync(path.join(server.dataDir, 'backups')).length, 1);
  } finally {
    await server.stop();
  }
});

// Writes what a colony has into a file, to keep it, or to show it to somebody: its creatures, its
// research, its map and its badges. Nothing about the account: no password, no email address.
//   node tools/colony.js <name> [file]
// Without a file it goes to the desktop. The game may go on running meanwhile.
const Database = require('better-sqlite3'), fs = require('fs'), os = require('os'), path = require('path');
const [name, file] = process.argv.slice(2), KINDS = ['colony', 'tree', 'map', 'badges'];
if (!name) {
  console.log('Which colony? node tools/colony.js <name>');
  process.exit(1);
}
const db = new Database(path.join(process.env.DATA_DIR || path.join(__dirname, '..'), 'rumpetroll.db'), { readonly: true, fileMustExist: true });
const rows = db.prepare(`SELECT kind, name, data FROM saves WHERE name = ? COLLATE NOCASE AND kind IN (${KINDS.map(() => '?')})`).all(name, ...KINDS);
if (!rows.length) {
  const known = db.prepare("SELECT name FROM saves WHERE kind = 'colony' AND name NOT LIKE 'Guest %'").all().map(r => r.name);
  console.log(`There is no colony called ${name}. There are: ${known.join(', ') || 'none'}`);
  process.exit(1);
}
const desktop = path.join(os.homedir(), 'Desktop'), to = path.resolve(file || path.join(fs.existsSync(desktop) ? desktop : '.', `${name}.json`));
const saved = Object.fromEntries(rows.map(r => [r.kind, JSON.parse(r.data)]));
fs.writeFileSync(to, JSON.stringify({ name: rows[0].name, at: new Date().toISOString(), ...saved }));
console.log(`${rows[0].name}: ${saved.colony?.creatures?.length || 0} creatures, level ${saved.tree?.level || 1}. Saved as ${to}`);

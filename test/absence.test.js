// The story of what happened to a colony while its owner was away
const test = require('node:test');
const assert = require('node:assert/strict');
const Absence = require('../absence');

const MINUTE = 60000, HOUR = 60 * MINUTE;
const cell = (more) => ({ id: 'c', type: 'cell', x: 5, y: 5, food: 20, items: { lipid: 2 }, perks: [], ...more });

test('a night in few words: the same again is told once, and what changed the night on its own', () => {
  const away = Absence.newAbsence();
  for (let h = 1; h <= 4; h++) for (let bite = 0; bite < 20; bite++) Absence.held(away, h * HOUR + bite * 1000); // Raiders, every hour
  Absence.held(away, 5 * HOUR, 'Nora');
  Absence.broke(away, 5 * HOUR + MINUTE, 'Nora');
  Absence.attack(away, 5 * HOUR + 90000); // Raiders in between
  Absence.fell(away, 5 * HOUR + 2 * MINUTE, cell({ job: 'storage' }), 'Nora');
  Absence.fell(away, 5 * HOUR + 3 * MINUTE, cell({ hasSword: true }), 'Nora');
  const { story, lost, fallen } = Absence.reportOf(away);
  assert.deepEqual(story, [
    { at: HOUR, until: 4 * HOUR + 19000, who: '', held: true, times: 4 },
    { at: 5 * HOUR, until: 5 * HOUR + 3 * MINUTE, who: 'Nora', held: true, broke: true, fallen: ['storage', 'sword'], times: 1 },
    { at: 5 * HOUR + 90000, until: 5 * HOUR + 90000, who: '', times: 1 }
  ]);
  assert.equal(lost, 2);
  assert.deepEqual(fallen, [{ radius: 30, type: 'cell', job: 'storage' }, { radius: 30, type: 'cell', hasSword: true }]); // Not what they carried or where they were
});

test('a shield that ran dry is a chapter of its own, between those before and after it', () => {
  const away = Absence.newAbsence();
  Absence.held(away, HOUR);
  Absence.faded(away, 2 * HOUR);
  Absence.fell(away, 3 * HOUR, cell());
  Absence.fell(away, 4 * HOUR, cell({ type: 'tadpole' }));
  assert.deepEqual(Absence.reportOf(away).story.map(c => (c.faded ? 'faded' : c.fallen || 'held')), ['held', 'faded', ['cell', 'tadpole']]);
});

test('it stays short, however long and hard the time was', () => {
  const away = Absence.newAbsence();
  for (let i = 0; i < 500; i++) { Absence.attack(away, i * 10 * MINUTE, `N${i}`); Absence.fell(away, i * 10 * MINUTE, cell({ id: `c${i}` }), `N${i}`); }
  const report = Absence.reportOf(away);
  assert.ok(report.story.length <= 80 && report.fallen.length === 30);
  assert.equal(report.story.at(-1).who, 'N499');
  assert.ok(JSON.stringify(report).length < 12000);
});

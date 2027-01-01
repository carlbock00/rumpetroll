// The ore fields and the wild colonies on them, as one sees them: what they are called, how strong they are, whether a
// field is free, and what comes over to us when the last Protector of one is broken. The server looks after them
// (wild.js), the places are in ores.js, and how the ore looks in orefields.js. Loaded before game.js, sharing its scope.
const Wild = (() => {
  const { PI, hypot, max, ceil, round, sin } = Math, TAU = PI * 2;
  const TONES = { wild: '255, 138, 104', mine: '128, 240, 224', theirs: '255, 196, 112', free: '238, 232, 255' };
  let states = {};                       // field id → what the server says: { by, left }, and when. Nothing: a wild colony lives there

  function init() {
    socket.on('connect', () => { states = {}; });
    socket.on('oreFields', (news) => {
      for (const id in news) {
        if (news[id]) states[id] = { ...news[id], at: performance.now() };
        else delete states[id];
      }
    });
    socket.on('wildNews', ({ id, by }) => {
      const f = Ores.byId(id);
      if (f && by && by !== me.name) announce(`${by} has beaten the ${f.name}`, 'found');
    });
    socket.on('wildFell', ({ id, xp, creatures }) => {
      const f = Ores.byId(id);
      if (!f || isDead || isSecondaryWindow) return;
      gainXp(xp);
      adopt(creatures);
      announce(`The ${f.name} is beaten. +${xp} XP`, 'level');
      if (creatures.length) announce(`${creatures.length} of its workers are yours now. They need a Protector of yours`, 'found');
      Combat.shake(6, 0);
    });
  }
  // They were theirs, and now they are ours
  function adopt(creatures) {
    for (const record of creatures) {
      if (myTadpoles.length >= 80 || myTadpoles.some(t => t.id === record.id)) continue;
      const tad = { ...plain(), ...record, name: me.name, color: LOOKS[record.type], vx: 0, vy: 0, renderX: record.x, renderY: record.y, wiggleOffset: Math.random() * TAU, lastHit: 0, lastAttack: 0 };
      myTadpoles.push(tad);
      for (let a = 0; a < TAU; a += TAU / 9) Dust.splash(tad.x + Math.cos(a) * 26, tad.y + sin(a) * 26, a, 0.5, { light: [150, 255, 225], body: [60, 170, 160] });
    }
    refreshBodies();
    updateSelectionCount();
    syncCreaturesToServer();
  }

  const levelOf = (name, near) => { const f = near && Ores.near(near.x, near.y, 1400).find(o => name?.startsWith(o.name)); return f ? f.level : 0; };
  const minutes = (s) => max(1, ceil((s.left - (performance.now() - s.at)) / 60000));
  // Who has it, in a few words
  function about(f) {
    const s = states[f.id];
    if (!s) return { whose: 'wild', title: f.name, text: `Level ${f.level}. Break ${f.level > 3 ? 'all its Protectors' : 'its Protector'}, and the ore is yours` };
    if (s.by === me.name) return { whose: 'mine', title: 'Iron ore', text: 'Yours, as long as your Protector stays' };
    if (s.by) return { whose: 'theirs', title: 'Iron ore', text: `Held by ${s.by}` };
    return { whose: 'free', title: 'Iron ore', text: `Free: settle a Protector here within ${minutes(s)} min, or others will` };
  }

  // Over the sea: a name for the field, in the colour of whoever has it
  function draw() {
    for (const f of Ores.near(camera.x, camera.y, hypot(view.width, view.height) / 2 + 420)) {
      const { whose, title, text } = about(f), tone = TONES[whose];
      if (whose === 'mine' || whose === 'theirs') continue; // There is a name above the bubble
      const cells = whose === 'wild' ? Object.values(npcs).filter(n => n.isWild && n.wildOf === f.id) : [], top = cells.filter(c => c.circle > 0).reduce((y, c) => Math.min(y, c.y - c.circle), f.y - Ores.WIDE);
      if (whose === 'wild' && !cells.length) continue; // Not in sight yet
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.lineJoin = 'round';
      for (const [words, font, color, dy] of [[title, `700 17px ${LOOK_FONT}`, `rgb(${tone})`, -26], [text, `500 12.5px ${LOOK_FONT}`, 'rgba(232, 240, 248, 0.94)', -9]]) {
        ctx.font = font;
        ctx.strokeStyle = 'rgba(3, 12, 22, 0.75)'; ctx.lineWidth = 3.5;
        ctx.strokeText(words, f.x, top + dy);
        ctx.fillStyle = color;
        ctx.fillText(words, f.x, top + dy);
      }
      ctx.restore();
    }
  }

  // The closest field where there is something to win: its direction shows until one is there
  function lead() {
    const from = activeCreature() || myTadpoles[0];
    if (!from) return false;
    const all = Ores.near(from.x, from.y, 16000), worth = (f) => hypot(f.x - from.x, f.y - from.y) + (states[f.id] ? 0 : max(0, f.level - 3) * 2200), f = all.filter(f => !states[f.id]?.by).sort((a, b) => worth(a) - worth(b))[0];
    if (f) SeaMap.seek({ x: f.x, y: f.y, name: states[f.id] ? 'Iron ore' : `${f.name}, level ${f.level}` });
    return !!f;
  }
  const isFree = (f) => !!states[f.id] && !states[f.id].by;
  return { init, draw, about, lead, isFree, levelOf, TONES };
})();

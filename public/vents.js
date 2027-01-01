// The great vents, as one sees them: the ring in which a Protector has to settle, whose it is, and when it gives
// something. The rules are in greatvents.js, and the server says who holds them. Loaded before game.js, sharing its scope.
const Vents = (() => {
  const { PI, cos, sin, max, min, ceil } = Math, TAU = PI * 2, { REACH, TAKES } = GreatVents;
  const TONES = { mine: '128, 240, 224', theirs: '255, 168, 112', free: '238, 232, 255' };
  let states = {};                       // id → what the server says: { holder, rivals, gives, claim }, and when it was told

  function init() {
    socket.on('connect', () => { states = {}; });
    socket.on('greatVents', (news) => {
      for (const id in news) {
        if (news[id]) states[id] = { ...news[id], at: performance.now() };
        else delete states[id];
      }
    });
    socket.on('ventNews', ({ id, what, name, kind }) => {
      const l = GreatVents.byId(id), isMe = name === me.name;
      if (!l) return;
      const where = `the great vent in ${Biomes.BIOMES[Biomes.idAt(l.x, l.y)].name.replace(/^The /, 'the ')}`;
      if (what === 'gift') return announce(`The great vent has given you a ${Landmarks.ITEMS[kind].name}`, 'found');
      if (what === 'taken') return announce(isMe ? 'The great vent is yours. Raiders want it, too' : `${name} now holds ${where}`, isMe ? 'level' : 'found');
      announce(isMe ? 'You have lost the great vent' : `${where[0].toUpperCase()}${where.slice(1)} is free again`, 'found');
    });
  }

  const secondsLeft = (s) => max(0, ceil(s.claim.left - (s.claim.isStuck ? 0 : (performance.now() - s.at) / 1000)));
  // Whose it is, in a few words. Also for the maps
  function about(l) {
    const s = states[l.id];
    if (!s) {
      const isThere = myTadpoles.some(t => GreatVents.isHolding(l, t));
      return { whose: 'free', text: !isThere ? 'Free: settle a Protector beside it' : isKeeper(me.name) ? 'Free, but you hold another one' : Safety.isSafe() ? 'Free. You can hold it once your safe hour is over' : 'Free' };
    }
    if (!s.holder) {
      const isMine = s.claim.by === me.name;
      if (s.claim.isStuck) return { whose: isMine ? 'mine' : 'theirs', text: 'Two want it: only one can stay' };
      return { whose: isMine ? 'mine' : 'theirs', text: isMine ? `Yours in ${secondsLeft(s)} s` : `${s.claim.by} is taking it`, share: 1 - secondsLeft(s) / TAKES };
    }
    const isMine = s.holder === me.name, minutes = s.gives ? max(1, ceil((s.gives - (performance.now() - s.at) / 1000) / 60)) : 0;
    if (s.rivals?.length) return { whose: isMine ? 'mine' : 'theirs', text: isMine ? `${s.rivals[0]} wants it. It gives nothing until they are gone` : `Held by ${s.holder}, and ${s.rivals[0]} wants it` };
    return { whose: isMine ? 'mine' : 'theirs', text: isMine ? `Yours. Something rare in ${minutes} min` : `Held by ${s.holder}. Break their Protector to take it` };
  }
  // The great vent that this Protector of ours holds, if it does. Of several beside it the closest one
  function heldBy(p) {
    const l = p.circle > 40 && GreatVents.near(p.x, p.y, REACH)[0], far = (o) => Math.hypot(o.x - l.x, o.y - l.y);
    return l && states[l.id]?.holder === me.name && !myTadpoles.some(o => o !== p && GreatVents.isHolding(l, o) && far(o) < far(p)) ? l : null;
  }
  const isKeeper = (name) => Object.values(states).some(s => s.holder === name);

  // A little crown, for the maps and above the vent
  function crown(g, x, y, r, color) {
    g.beginPath();
    for (const [i, j] of [[-1, 0.62], [-1.12, -0.52], [-0.5, 0.02], [0, -0.86], [0.5, 0.02], [1.12, -0.52], [1, 0.62]]) g.lineTo(x + i * r, y + j * r);
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = r * 0.5; g.strokeStyle = 'rgba(3, 12, 24, 0.9)'; g.stroke();
    g.fillStyle = color; g.fill();
  }

  // Under the creatures: the ring, how far it is taken, and the words above the vent
  function draw() {
    const t = performance.now() / 1000;
    for (const l of GreatVents.near(camera.x, camera.y, Math.hypot(view.width, view.height) / 2 + REACH + 40)) {
      const { whose, text, share } = about(l), tone = TONES[whose];
      ctx.save();
      const band = ctx.createRadialGradient(l.x, l.y, REACH - 46, l.x, l.y, REACH);
      band.addColorStop(0, `rgba(${tone}, 0)`); band.addColorStop(1, `rgba(${tone}, 0.10)`);
      ctx.fillStyle = band;
      ctx.beginPath(); ctx.arc(l.x, l.y, REACH, 0, TAU); ctx.arc(l.x, l.y, REACH - 46, 0, TAU, true); ctx.fill();
      if (!states[l.id]?.holder || share > 0) { // Later a bubble lies over all of it
        ctx.strokeStyle = `rgba(${tone}, 0.42)`;
        ctx.lineWidth = 2;
        ctx.setLineDash([16, 12]);
        ctx.lineDashOffset = -t * 5;
        ctx.beginPath(); ctx.arc(l.x, l.y, REACH, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
      }
      if (share > 0) { ctx.lineCap = 'round'; ctx.lineWidth = 5; ctx.strokeStyle = `rgba(${tone}, 0.85)`; ctx.beginPath(); ctx.arc(l.x, l.y, REACH, -PI / 2, -PI / 2 + TAU * share); ctx.stroke(); }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.strokeStyle = 'rgba(3, 12, 22, 0.7)';
      ctx.lineWidth = 3.5;
      const y = l.y - 104;
      crown(ctx, l.x, y - 34, 9 + 0.6 * sin(t * 1.6), `rgb(${tone})`);
      ctx.strokeStyle = 'rgba(3, 12, 22, 0.7)';
      ctx.lineWidth = 3.5;
      for (const [words, font, color, dy] of [['Great vent', `700 16px ${LOOK_FONT}`, `rgb(${tone})`, -8], [text, `500 12.5px ${LOOK_FONT}`, 'rgba(226, 238, 248, 0.92)', 9]]) {
        ctx.font = font;
        ctx.strokeText(words, l.x, y + dy);
        ctx.fillStyle = color;
        ctx.fillText(words, l.x, y + dy);
      }
      ctx.restore();
    }
  }

  // The closest one that nobody holds, else the closest that isn't ours: its direction shows until one is there
  function lead() {
    const from = activeCreature() || myTadpoles[0];
    if (!from) return false;
    const all = GreatVents.near(from.x, from.y, 26000), l = all.find(l => !states[l.id]) || all.find(l => states[l.id].holder !== me.name);
    if (l) SeaMap.seek({ x: l.x, y: l.y, name: 'Great vent' });
    return !!l;
  }
  return { init, draw, about, crown, isKeeper, heldBy, lead, TONES };
})();

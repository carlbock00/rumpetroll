// The look shared by everything that is drawn: soft glows, see-through bodies,
// tapered tails, bars and name tags. Loaded before game.js, sharing its scope.
const LOOK_FONT = "ui-rounded, 'SF Pro Rounded', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const PLANKTON_COLORS = ['150, 255, 225', '165, 225, 255', '150, 255, 225', '215, 255, 170'];

// ---------- Glows: drawn once per colour, then stamped ----------
const lookSprites = new Map();
function lookSprite(key, size, paint) {
  let sprite = lookSprites.get(key);
  if (!sprite) {
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = size;
    paint(sprite.getContext('2d'), size / 2);
    lookSprites.set(key, sprite);
  }
  return sprite;
}

function drawGlow(x, y, radius, rgb, alpha) {
  const sprite = lookSprite('glow' + rgb, 64, (g, c) => {
    const fade = g.createRadialGradient(c, c, 0, c, c, c);
    fade.addColorStop(0, `rgba(${rgb}, 1)`);
    fade.addColorStop(0.35, `rgba(${rgb}, 0.42)`);
    fade.addColorStop(0.7, `rgba(${rgb}, 0.1)`);
    fade.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = fade;
    g.fillRect(0, 0, c * 2, c * 2);
  });
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * alpha;
  ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = before;
}

// The soft shade under a creature, which lifts it off the ground below
function drawShade(entity, x, y) {
  if (entity.body) return; // Bodies are shaded as a whole
  const size = entity.radius * (entity.type === 'cell' ? 1.75 : 2.3);
  drawGlow(x + (x - camera.x) * 0.012 + 3, y + (y - camera.y) * 0.012 + 5, size, '3, 12, 22', 0.62);
  const among = Anemones.thicknessAt(x, y); // Tentacles are right below: there it is wider, so you still find yourself
  if (among > 0.05) drawGlow(x, y, entity.radius * 1.6 + 46, '5, 6, 24', among);
}

// Halo (so many times as wide as the body), clear body with a rim, bright heart
function paintSpeck(g, x, y, body, color, spread = 3) {
  const reach = body * spread;
  const halo = g.createRadialGradient(x, y, body * 0.6, x, y, reach);
  halo.addColorStop(0, `rgba(${color}, 0.5)`);
  halo.addColorStop(0.35, `rgba(${color}, 0.2)`);
  halo.addColorStop(0.7, `rgba(${color}, 0.05)`);
  halo.addColorStop(1, `rgba(${color}, 0)`);
  g.fillStyle = halo;
  g.fillRect(x - reach, y - reach, reach * 2, reach * 2);
  const inside = g.createRadialGradient(x - body * 0.25, y - body * 0.3, 0, x, y, body);
  inside.addColorStop(0, 'rgba(255, 255, 255, 1)');
  inside.addColorStop(0.45, `rgba(${color}, 0.95)`);
  inside.addColorStop(1, `rgba(${color}, 0.55)`);
  g.fillStyle = inside;
  g.beginPath(); g.arc(x, y, body, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  g.lineWidth = 1;
  g.stroke();
}

// A drifting speck of plankton
function drawPlankton(item, x, y, radius, alpha = 1) {
  const id = String(item.id);
  const color = PLANKTON_COLORS[id.charCodeAt(id.length - 1) % PLANKTON_COLORS.length];
  const sprite = lookSprite('plankton' + color, 64, (g, c) => paintSpeck(g, c, c, c / 3, color));
  const size = (radius + 0.5) * 6.6;
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * alpha;
  ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
  ctx.globalAlpha = before;
}

// ---------- Bodies ----------
function lookRgb(color) {
  if (color[0] === '#') return [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  return color.match(/\d+/g).slice(0, 3).map(Number);
}
const mixRgb = (a, b, share) => a.map((v, i) => Math.round(v + (b[i] - v) * share));
const LIGHT = [255, 255, 255], DEEP = [24, 74, 108];
// Plain grey creatures get the blue of the water in them
const inWater = (rgb) => rgb[0] === rgb[1] && rgb[1] === rgb[2] && rgb[0] < 200 ? mixRgb(rgb, [110, 150, 175], 0.45) : rgb;

// Jelly for the current path: lit from above, clearer in the middle of the
// lower half, with a bright skin. `angle` is how far the canvas is turned.
function fillJelly(radius, color, angle = 0) {
  const rgb = inWater(lookRgb(color));
  const up = -Math.PI * 0.6 - angle;
  const lx = Math.cos(up) * radius * 0.45, ly = Math.sin(up) * radius * 0.45;
  const jelly = ctx.createRadialGradient(lx, ly, radius * 0.05, 0, 0, radius * 1.25);
  jelly.addColorStop(0, `rgba(${mixRgb(rgb, LIGHT, 0.6)}, 0.98)`);
  jelly.addColorStop(0.5, `rgba(${rgb}, 0.92)`);
  jelly.addColorStop(1, `rgba(${mixRgb(rgb, DEEP, 0.55)}, 0.88)`);
  ctx.fillStyle = jelly;
  ctx.fill();
  ctx.strokeStyle = `rgba(${mixRgb(rgb, LIGHT, 0.65)}, 0.75)`;
  ctx.lineWidth = Math.max(1, radius * 0.07);
  ctx.stroke();
}

// A tail that narrows to a tip, inside a wider see-through fin
function drawTaperedTail(points, from, width, color, alpha = 1, isSelected = false) {
  if (points.length < 2) return;
  const line = [from, ...points];
  const rgb = inWater(lookRgb(color));
  const normals = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  });
  const last = line.length - 1;
  const outline = (half) => {
    const left = line.map((p, i) => ({ x: p.x + normals[i].x * half(i / last), y: p.y + normals[i].y * half(i / last) }));
    const right = line.map((p, i) => ({ x: p.x - normals[i].x * half(i / last), y: p.y - normals[i].y * half(i / last) })).reverse();
    const all = [...left, ...right];
    ctx.beginPath();
    ctx.moveTo(all[0].x, all[0].y);
    for (let i = 1; i < all.length - 1; i++) ctx.quadraticCurveTo(all[i].x, all[i].y, (all[i].x + all[i + 1].x) / 2, (all[i].y + all[i + 1].y) / 2);
    ctx.lineTo(all[all.length - 1].x, all[all.length - 1].y);
    ctx.closePath();
  };
  outline(t => width * (0.5 * (1 - t) + 0.26 * Math.sin(Math.PI * t) + 0.04));
  ctx.fillStyle = `rgba(${mixRgb(rgb, LIGHT, 0.2)}, ${0.26 * alpha})`;
  ctx.fill();
  if (isSelected) {
    ctx.strokeStyle = 'rgba(255, 213, 74, 0.9)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  outline(t => width * 0.5 * (1 - t * 0.85));
  const tip = line[last];
  const fade = ctx.createLinearGradient(from.x, from.y, tip.x + 0.01, tip.y);
  fade.addColorStop(0, `rgba(${rgb}, ${0.95 * alpha})`);
  fade.addColorStop(1, `rgba(${mixRgb(rgb, DEEP, 0.35)}, ${0.6 * alpha})`);
  ctx.fillStyle = fade;
  ctx.fill();
}

// A cell's outline with soft corners: a long side to the front (where a stinger grows) and one to the back
function octagonPath(radius, corner = radius * 0.2) {
  const at = octagon(radius);
  ctx.beginPath();
  ctx.moveTo((at[0][0] + at[7][0]) / 2, (at[0][1] + at[7][1]) / 2);
  for (let i = 0; i < 8; i++) ctx.arcTo(...at[i], ...at[(i + 1) % 8], corner);
  ctx.closePath();
}

// What a creature has eaten, glowing inside it
function drawMeal(x, y, radius) {
  drawGlow(x, y, radius * 2.6, '190, 255, 200', 0.55);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(225, 255, 225, 0.85)';
  ctx.fill();
}

// Outline of the current path: gold when chosen, pale for the rest of your colony
function strokeOwn(isSelected) {
  ctx.strokeStyle = isSelected ? 'rgba(255, 213, 74, 1)' : 'rgba(255, 255, 255, 0.5)';
  ctx.lineWidth = isSelected ? 2.6 : 1.2;
  ctx.lineCap = 'round';
  ctx.stroke();
}

// ---------- Bars, names, markers ----------
// before: how full it was a moment ago. What has just gone is still shown, in white
function drawBar(x, y, width, share, rgb, before = share) {
  const height = 4;
  ctx.fillStyle = 'rgba(4, 12, 22, 0.6)';
  ctx.beginPath(); ctx.roundRect(x - width / 2 - 1, y - 1, width + 2, height + 2, height); ctx.fill();
  for (const [part, style] of [[before > share + 0.005 ? before : 0, 'rgba(255, 244, 232, 0.9)'], [share, `rgb(${rgb})`]]) {
    const filled = width * Math.max(0, Math.min(1, part));
    if (filled < 0.5) continue;
    ctx.fillStyle = style;
    ctx.beginPath(); ctx.roundRect(x - width / 2, y, Math.max(filled, height), height, height / 2); ctx.fill();
  }
}
const healthRgb = (share) => share > 0.6 ? '110, 225, 160' : share > 0.3 ? '255, 200, 95' : '255, 105, 105';

// Whose creature it is. Every creature says where its name goes; they are written over all of them
let nameTags = [];
function drawNameTag(entity, x, y, isMe) {
  if (entity.isPicture) return; // In the ranks window
  const name = isMe ? me.name : entity.ownerName || entity.name;
  if (entity.pose && !entity.seams) { x -= entity.pose.x; y -= entity.pose.y; } // It stays put while its creature strikes
  if (name) nameTags.push({ name, x, y, body: entity.seams && entity.body?.id, color: isMe ? '#8ff0cf' : entity.isWild ? '#ff9a7a' : entity.isIdlePlayer ? '#9a9ab0' : '#e4f0ff' });
}
function drawNames() {
  // Joined cells are one creature: they share a name, above the topmost of them
  const creatures = new Map(), bubbles = Home.labels();
  for (const tag of nameTags) if (!Home.isBehindFilm(tag.x, tag.y)) creatures.set(tag.body || tag, [...(creatures.get(tag.body) || []), tag]);
  for (const { x, y, name, isMine } of bubbles) if (name) creatures.set({}, [{ name, x, y: y - 14, color: isMine ? '#8ff0cf' : '#e4f0ff' }]); // Whose bubble it is, once for all in it
  nameTags = [];
  ctx.font = `600 12px ${LOOK_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(3, 12, 22, 0.55)';
  ctx.lineWidth = 3;
  for (const tags of creatures.values()) {
    const { name, color } = tags[0], x = tags.reduce((sum, t) => sum + t.x, 0) / tags.length, y = Math.min(...tags.map(t => t.y));
    ctx.strokeText(name, x, y);
    ctx.fillStyle = color;
    ctx.fillText(name, x, y);
  }
}

// Where you are heading: a slow ripple around a small light
function drawMoveMarker(x, y) {
  const t = Date.now() / 1400;
  drawGlow(x, y, 9, '140, 255, 200', 0.8);
  for (const phase of [t % 1, (t + 0.5) % 1]) {
    ctx.beginPath();
    ctx.arc(x, y, 4 + phase * 12, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(140, 255, 200, ${0.75 * (1 - phase)})`;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

// Three arcs turning around something you are after
function drawTargetRing(x, y, radius, rgb) {
  const turn = performance.now() / 700; // Not Date.now(): an arc at billions of radians is not drawn
  ctx.strokeStyle = `rgba(${rgb}, 0.85)`;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(x, y, radius, turn + i * Math.PI * 2 / 3, turn + i * Math.PI * 2 / 3 + 1.35);
    ctx.stroke();
  }
}

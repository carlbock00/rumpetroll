// A picture of a colony for its page: its creatures side by side, the largest in the middle
const html = require('./html');

const MOST_SHOWN = 30;
const JOB_COLORS = { collector: '#4ebea8', storage: '#6eaad7', wall: '#5ca8b0', spikes: '#c46e7a', power: '#e88c4e', ribo: '#9e7ae0', gland: '#84be4c', drill: '#b07c60', smelter: '#ec7036', press: '#ceb058', forge: '#708ece' }; // As in public/jobs.js
const SIZES = { cell: 30, bacteria: 17, tadpole: 13 };
const n = (value) => Math.round(value * 10) / 10;

function cell(c, r, turn) {
  const at = (d, a) => ({ x: n(Math.cos(a) * d * r), y: n(Math.sin(a) * d * r) });
  const core = at(0.12, turn), spots = [1.4, 2.9, 4.6].map(a => ({ ...at(0.62, turn + a), turn: n((turn + a) * 57) }));
  return html`
    ${c.hasCellTail && html`<path d="M${n(-r)} 0q${n(-r * 0.4)} ${n(-r * 0.4)} ${n(-r * 0.75)} 0t${n(-r * 0.75)} 0" fill="none" stroke="#bfe8fb" stroke-opacity=".7" stroke-width="4" stroke-linecap="round"/>`}
    ${c.hasSword && html`<path d="M${n(r * 0.95)} -5L${n(r * 1.6)} 0L${n(r * 0.95)} 5z" fill="#e9f7ff" fill-opacity=".85"/>`}
    <circle r="${r}" fill="${JOB_COLORS[c.job] || '#3f8fc4'}" fill-opacity=".55"/>
    <circle r="${r}" fill="url(#skin)" stroke="#d0f4ff" stroke-opacity=".75" stroke-width="${c.hasProtector ? 4 : 1.6}"/>
    ${spots.map(s => html`<ellipse cx="${s.x}" cy="${s.y}" rx="${n(r * 0.17)}" ry="${n(r * 0.09)}" transform="rotate(${s.turn} ${s.x} ${s.y})" fill="#bfe8fb" fill-opacity=".45"/>`)}
    <circle cx="${core.x}" cy="${core.y}" r="${n(r * 0.33)}" fill="url(#core)"/>
    <ellipse cx="${n(-r * 0.36)}" cy="${n(-r * 0.5)}" rx="${n(r * 0.3)}" ry="${n(r * 0.13)}" transform="rotate(-36 ${n(-r * 0.36)} ${n(-r * 0.5)})" fill="#fff" fill-opacity=".4"/>`;
}
const tadpole = (c, r) => html`
    <path d="M${n(-r * 0.7)} 0C${n(-r * 1.6)} ${n(-r * 0.9)} ${n(-r * 2)} ${n(r * 0.9)} ${n(-r * 3)} 0" fill="none" stroke="#cfe9f7" stroke-opacity=".6" stroke-width="${n(r * 0.42)}" stroke-linecap="round"/>
    <ellipse rx="${r}" ry="${n(r * 0.84)}" fill="#e9f7ff"/>
    <circle cx="${n(r * 0.4)}" cy="${n(-r * 0.34)}" r="${n(r * 0.2)}" fill="#0b1626"/><circle cx="${n(r * 0.4)}" cy="${n(r * 0.34)}" r="${n(r * 0.2)}" fill="#0b1626"/>`;
const bacteria = (c, r) => html`
    <path d="M${n(-r)} 0q${n(-r * 0.35)} -6 ${n(-r * 0.7)} 0t${n(-r * 0.7)} 0" fill="none" stroke="#c3efb4" stroke-opacity=".7" stroke-width="2" stroke-linecap="round"/>
    <rect x="${n(-r)}" y="${n(-r * 0.52)}" width="${n(r * 2)}" height="${n(r * 1.04)}" rx="${n(r * 0.52)}" fill="#5f9f6b" fill-opacity=".8" stroke="#d8ffd0" stroke-opacity=".7" stroke-width="1.5"/>
    <path d="M${n(-r * 0.45)} 0q${n(r * 0.2)} -5 ${n(r * 0.45)} 0t${n(r * 0.45)} 0" fill="none" stroke="#e8ffe0" stroke-opacity=".6" stroke-width="2"/>`;
const DRAW = { cell, tadpole, bacteria };

module.exports = function portrait(creatures) {
  const shown = [...creatures].sort((a, b) => (SIZES[b.type] || 0) - (SIZES[a.type] || 0)).slice(0, MOST_SHOWN);
  if (!shown.length) return '';
  // Each takes the free place closest to the middle
  const placed = [];
  for (const [i, c] of shown.entries()) {
    const r = SIZES[c.type] || SIZES.tadpole, room = c.type === 'cell' ? r + 5 : r * 1.9;
    for (let step = i ? 1 : 0; ; step++) {
      const a = i * 0.7 + step * 2.39996, d = 4 * Math.sqrt(step), x = Math.cos(a) * d * 1.9, y = Math.sin(a) * d * 0.8;
      if (placed.every(p => Math.hypot(p.x - x, p.y - y) > p.room + room)) { placed.push({ c, r, room, x, y }); break; }
    }
  }
  const left = Math.min(...placed.map(p => p.x - p.room)) - 24, right = Math.max(...placed.map(p => p.x + p.room)) + 24;
  const top = Math.min(...placed.map(p => p.y - p.room)) - 12, bottom = Math.max(...placed.map(p => p.y + p.room)) + 12;
  const width = Math.max(right - left, 320), height = Math.max(bottom - top, 110), middle = (left + right) / 2, centre = (top + bottom) / 2;
  return html`<svg class="portrait" viewBox="${n(middle - width / 2)} ${n(centre - height / 2)} ${n(width)} ${n(height)}" role="img" aria-label="Its creatures">
  <defs>
    <radialGradient id="skin"><stop offset="0" stop-color="#0a2a52" stop-opacity=".5"/><stop offset=".72" stop-color="#3082b6" stop-opacity=".18"/><stop offset="1" stop-color="#d0f4ff" stop-opacity=".62"/></radialGradient>
    <radialGradient id="core" cx=".4" cy=".35"><stop offset="0" stop-color="#cdb4ff"/><stop offset=".6" stop-color="#9c70f0" stop-opacity=".85"/><stop offset="1" stop-color="#9c70f0" stop-opacity=".25"/></radialGradient>
  </defs>${placed.map(({ c, r, x, y }, i) => html`
  <g transform="translate(${n(x)} ${n(y)}) rotate(${c.type === 'cell' ? 0 : n(((i * 67) % 50) - 25)})">${DRAW[c.type](c, r, i * 1.9)}
  </g>`)}
</svg>${creatures.length > MOST_SHOWN && html`<p class="more">and ${creatures.length - MOST_SHOWN} more</p>`}`;
};

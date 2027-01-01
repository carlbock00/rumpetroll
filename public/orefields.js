// How the ore fields look (ores.js says where they are): low mounds of banded iron in the floor, rust and ochre
// between black stone, with crystals that glint. Dust rises where a drill is at work. Loaded after seafloor.js.
(() => {
  const { PI, sin, cos, max } = Math, TAU = PI * 2;
  const { DEPTH } = Minerals, { put, spots, puff } = Scenery.tools, { shadeOf, solid } = Scenery.seafloor;
  const HIGH = 30;                         // Pixels above the floor at most

  const ORE = `
float rough(vec2 q) { return textureLod(uNoise, q / 310. + uThing.w, level(310.)).r - .5; }
// How much the ore has to say there: 1 on a mound, 0 far from any
float aroundAt(vec2 q) {
  float near = 9.;
  for (int i = 0; i < uParts; i++) near = min(near, length(q - uPart[i].xy) / uPart[i].z);
  return (1. - smoothstep(.75, 1.75, near + rough(q * .9 + 20.) * .9)) * (1. - smoothstep(uThing.z * 1.05, uThing.z * 1.38, length(q)));
}
// How high it rises there
float highAt(vec2 q) {
  float h = 0., bump = rough(q) * .62;
  for (int i = 0; i < uParts; i++) { vec4 s = uPart[i]; h = max(h, s.w * (1. - smoothstep(.30, 1.02, length(q - s.xy) / s.z + bump))); }
  h *= .84 + .5 * rough(q * 2.7 + 40.);
  // Lumps that have rolled off, the fewer the further away
  vec2 c = floor(q / 21.), at = fract(q / 21.) - .5;
  float luck = dice(dot(c, vec2(7.1, 113.5))), size = .18 + .26 * dice(dot(c, vec2(31.7, 5.3))), far = aroundAt((c + .5) * 21.);
  vec2 off = (vec2(dice(dot(c, vec2(3.3, 71.9))), dice(dot(c, vec2(57.1, 9.7)))) - .5) * .5;
  if (luck < .55 * far) h = max(h, 21. * size * (1. - pow(length((at - off) * vec2(1., 1.2)) / size, 2.)));
  return h;
}
float map(vec3 p) {
  float z = p.z + DEPTH;
  if (z > uFace.x + 4.) return z - uFace.x;
  float h = highAt(p.xy);
  return (z - h + mix(14., 3., min(1., h))) * .62; // All that is lower than this is the floor itself. Away from the ore so far below it that no pixel brushes past it
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  float z = p.z + DEPTH, deep = deepOf(p), open = openAt(p, n), light = sunAt(p + n);
  vec4 grain = textureLod(uNoise, p.xy / 120. + uThing.w, level(120.)), fine = textureLod(uNoise, p.xy / 34., level(34.));
  // Layer upon layer, folded a little, and cut open wherever the ground slopes
  float fold = rough(p.xy * .55 + 90.) * 13. + grain.r * 3.2, layer = (z + fold + dot(p.xy, uMore[0].xy) * .085) / 6.4, band = fract(layer), which = floor(layer), luck = dice(which * 3.7 + 2.);
  vec3 rust = mix(vec3(.50, .17, .08), vec3(.70, .35, .15), luck), black = vec3(.10, .085, .10);
  float dark = smoothstep(.0, .10, band) * (1. - smoothstep(.36, .50, band));
  vec3 tone = mix(rust, black, dark * (.55 + .45 * luck));
  tone = mix(tone, vec3(.86, .62, .36), smoothstep(.86, .95, band) * .5);
  tone *= .80 + .42 * fine.r;
  float edge = smoothstep(1.5, 7., z);
  tone = mix(tone * vec3(.62, .56, .58), tone, edge);
  tone *= mix(.42, 1., smoothstep(.10, .70, open));
  n = normalize(n + vec3((fine.gb - .5) * .7, 0.));
  // Crystals: each has its own way to face, and catches the light now and then
  vec2 cell = floor(p.xy / 8.5), off = fract(p.xy / 8.5) - .5;
  float seed2 = dice(dot(cell, vec2(12.7, 31.1)) + uThing.w), glint = step(.90, seed2) * smoothstep(.34, .06, length(off)) * edge, beat = pow(.5 + .5 * sin(uTime * (.6 + seed2) + seed2 * 90.), 6.);
  shine = vec3(1., .72, .42) * glint * (.10 + .55 * beat);
  float gleam = pow(max(0., dot(reflect(ray, n), SUN)), mix(9., 26., dark));
  return inSea(p, n, tone * 2.2 + vec3(.5, .36, .26) * glint, shine, open, light) + vec3(1., .86, .74) * gleam * light * (.07 + .22 * dark) * (.35 + .65 * sun);
}
`;
  // Rust in the sand around it, and the shadows of the mounds
  const RUST = shadeOf(ORE.slice(0, ORE.indexOf('vec3 colorAt('))).replace('  if (dark < .01) discard;\n', `
  vec2 w = uThing.xy + q;
  float near = aroundAt(q);
  dark *= smoothstep(0., .4, near);
  float stain = near * (.35 + .9 * textureLod(uNoise, q / 150. + .3, level(150.)).r) * .62, grain = textureLod(uNoise, q / 40., level(40.)).r;
  if (max(dark, stain) < .01) discard;
  vec3 rust = mix(vec3(.15, .055, .03), vec3(.42, .17, .07), grain) * (.36 + .8 * sun) + lights(w, 1.6) * vec3(.34, .14, .06);
  rust = veil(rust, vec3(0.), here, water, sun) * (1. - dark);
`);
  Minerals.learn({ ore: solid('ore', ORE).ore, oreShade: RUST.replace('result = vec4(0., 0., 0., dark * (1. - fog * .5));', 'float cover = 1. - (1. - stain * (1. - fog * .6)) * (1. - dark * (1. - fog * .5));\n  result = vec4(rust * stain * (1. - fog * .6), cover);') });

  const kinds = {
    ore: {
      make(thing, roll) {
        const field = Ores.byId(thing.field || `${Math.floor(thing.x / Ores.STRETCH)},${Math.floor(thing.y / Ores.STRETCH)}`), a = roll(0, TAU);
        const parts = field.spots.map(s => [s.x - field.x, s.y - field.y, s.r * 1.12, HIGH * roll(0.62, 1)]);
        return { R: Ores.WIDE, reach: Ores.WIDE * 1.5, field, top: -DEPTH + HIGH * 1.1, values: { uHow: [0, 0, 0, -DEPTH + HIGH * 1.1], uFace: [HIGH * 1.1, 0, 0, 0], uPart: spots(parts), uMore: spots([[cos(a), sin(a), 0, 0]]), uParts: parts.length } };
      },
      floor(thing) { put('oreShade', thing, [-DEPTH, thing.R * 1.5, -DEPTH, thing.R * 1.5], thing.values); },
      body(thing) { put('ore', thing, [thing.top, thing.R * 1.45, -DEPTH, thing.R * 1.45], thing.values); },
      // Dust where somebody digs
      live(thing, t) {
        if (t < (thing.next || 0)) return;
        thing.next = t + 0.22;
        for (const c of [...myTadpoles, ...Object.values(npcs), ...Object.values(strangers)]) {
          if (c.job !== 'drill' || !(c.jobBusy || npcs[c.id] || strangers[c.id]) || Math.abs(c.x - thing.x) > thing.R + 40 || Math.abs(c.y - thing.y) > thing.R + 40 || Math.random() > 0.4) continue;
          const w = Math.random() * TAU;
          puff(c.x + cos(w) * 26, c.y + sin(w) * 26, 0.62, 15, [0.95, 0.55, 0.34]);
        }
      }
    }
  };
  Scenery.learn({
    kinds, room: { ore: Ores.WIDE }, madeOf: { ore: ['oreShade', 'ore'] }, called: {},
    net: { size: Ores.STRETCH, lives: { open: {} }, placeOf: (cx, cy) => { const f = Ores.byId(`${cx},${cy}`); return f && { kind: 'ore', x: f.x, y: f.y, seed: Math.floor(f.seed * 1e5), biome: f.biome }; } }
  });
})();

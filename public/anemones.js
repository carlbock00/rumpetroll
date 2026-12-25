// The anemone forest: tentacles as far as you can see, soft and round. Each anemone holds a thick
// bunch of them, close together. They grow outwards from its disc, then bend the way the water
// goes, and wind a little. How they bend, wind and sway depends on the place alone, so those side by
// side do the same, and none ever jumps in front of another (see POTENTIAL). Waves go through the whole forest, and
// up through every tentacle. They give way to whoever swims through and swing back behind them, and the tips of the tall ones reach
// over the swimmers. Where each one stands is worked out from the place alone, so everyone sees the same forest.
// Drawn into the sea with the parts of minerals.js; scenery.js says who swims by.
// Loaded before game.js.
const Anemones = (() => {
  const { PI, sin, cos, min, max, abs, exp, sqrt, floor, hypot, atan2 } = Math, TAU = PI * 2;
  const { DEPTH, EYE } = Minerals;
  const ROW = 98, PLOT = ROW * 4;     // From one anemone to the next, and the squares the forest is planted in
  const CLOSE = 9.4;                   // From one tentacle of an anemone to the next
  const FLOATS = 20, DISC_FLOATS = 8;  // Per tentacle and per anemone, as the graphics card gets them
  const STEPS = 9, CORNERS = 2 * STEPS + 8; // Pieces and corners of a tentacle
  const SPLAY = 1.05;                  // How far outwards they grow first, as a share of how far from the middle of the disc they stand
  const ARCH = 1.40;                   // How much sooner they get high than far: 1 is a slanting line, 2 would be hooks
  const seenAt = (z) => EYE / (EYE - z), RISE = seenAt(115 - DEPTH) - seenAt(22 - DEPTH); // How much larger a tip is seen than its foot, which moves it away from the middle
  const BENT = 40 * 1700 / 1.25;       // How far the water bends them, by how steep `slope` is
  // The waves in the forest: how far they move a tip, how fast, and along which way (its length: how close they follow each other)
  const WAVES = [[28, 0.80, 0.00483, 0.00301], [9, 1.45, 0.0123, 0.0092], [19, 0.47, -0.00275, 0.00441]].map(([far, fast, x, y]) => ({ far, fast, x, y, k: hypot(x, y) }));
  // POTENTIAL: where a tip is seen from its foot is the way down a hill at that place, as steep as it is far. The perspective,
  // the water, the waves, the room in a bunch and whoever pushes them aside each add to that hill. So of any two that
  // cross on the picture, the one further up leans over the other: it is in front, all along. When the picture
  // moves, two change places just when neither leans over the other, but both stand side by side
  const FIRM = 26, CALMING = 3.6;      // How hard they swing back, and how soon they come to rest
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v)), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };

  // ---------- Shaders ----------
  // Foot, middle and tip of a tentacle, and what lights up in it when someone brushes along
  const SKINS = [
    [[0.36, 0.12, 0.36], [0.90, 0.68, 0.64], [0.78, 0.50, 0.96], [0.62, 0.26, 1.00]], // Rose with violet tips
    [[0.20, 0.10, 0.40], [0.40, 0.54, 0.88], [0.62, 0.94, 0.98], [0.20, 0.80, 1.00]], // Blue
    [[0.40, 0.07, 0.36], [0.90, 0.42, 0.40], [1.00, 0.82, 0.70], [1.00, 0.56, 0.24]], // Coral with peach tips, on a purple foot: the common one
    [[0.30, 0.10, 0.28], [0.54, 0.68, 0.42], [0.98, 0.64, 0.84], [0.90, 0.40, 0.80]]  // Sage with pink tips
  ];
  const listOf = (part) => `vec3[${SKINS.length}](${SKINS.map(s => `vec3(${s[part].map(v => v.toFixed(3)).join()})`).join()})`;
  const COLOURS = `const vec3 FOOT[${SKINS.length}] = ${listOf(0)}, SKIN[${SKINS.length}] = ${listOf(1)}, TIP[${SKINS.length}] = ${listOf(2)}, GLOW[${SKINS.length}] = ${listOf(3)};
`;
  // What the light and the water do is worked out at the joints: that is close enough, and there
  // are far fewer of them than pixels. (`veil` asks for its pixel only to hide banding)
  const VERTEX = Sea.SHARED.replace(/gl_FragCoord/g, 'vec4(0.)').replace('precision highp float;', 'precision highp float;\nprecision mediump int;') + COLOURS + `
layout(location = 0) in vec4 aRoot;    // Where it grows, how high above the floor, a number of its own
layout(location = 1) in vec4 aForm;    // How far the water bends its tip away from there, how high it reaches, half its width
layout(location = 2) in vec4 aBend;    // How far it is pushed aside, how much it shines, its colours
layout(location = 3) in vec4 aPlace;   // Where in its bunch it grows, from the middle; half as wide as that is; how much whoever pushes it aside adds to the hill
layout(location = 4) in vec4 aOut;     // How far outwards it grows; how much of its line it has got: some end sooner; how high up it stands (see slope)
uniform vec4 uFace;                    // The share of them that is drawn, how high up the middle of the picture is
out vec4 vSkin;                        // Across from -1 to 1, along from 0 to 1 (its tip: both from the middle), how deep, half its width in pixels
out vec4 vWay;                         // Which way it runs on the screen, how steeply it rises, how long it is
out vec4 vLight;                       // Daylight, nets of light, open water around it, fog
out vec3 vTone, vWater, vVeil, vOver, vLamps;
flat out vec4 vWho;                    // 1 for its tip, else from where on it is drawn; how much it shines, a number of its own, is there rock around
flat out vec4 vGlow;                   // Its light, and how far along this is
const float DEPTH = ${DEPTH.toFixed(1)}, EYE = DEPTH / LEAN;
const int LAST = ${2 * STEPS + 1};
const float BENT = ${BENT.toFixed(1)}, RISE = ${RISE.toFixed(4)};
const vec4 WAVES[${WAVES.length}] = vec4[${WAVES.length}](${WAVES.map(w => `vec4(${[w.far, w.fast, w.x, w.y].join()})`).join()}); // As above

// Its line from foot to tip. The same as in \`along\` below. First how it grows: outwards from its disc, then the way
// of the water. Then the waves: a long swell and shorter ones press it down the way it leans, let it rise, and
// swing it a little aside. moved: by them, and how far down that is
float windy = 1.; // Less for those that point at the eye: of these one sees little more than the tip
vec3 moved = vec3(0.);
void sea() {
  for (int i = 0; i < ${WAVES.length}; i++) {
    float now = WAVES[i].x * cos(uTime * WAVES[i].y - dot(WAVES[i].zw, aRoot.xy));
    moved += vec3(normalize(WAVES[i].zw) * now, i < 2 ? now : 0.);
  }
}
vec3 spine(float s) {
  s *= aOut.z;
  float id = aRoot.w, sway = s * s, turn = aRoot.x * .017 + aRoot.y * .014 + sin(aRoot.y * .009 - aRoot.x * .006) * 1.4;
  vec2 ahead = aForm.xy / (length(aForm.xy) + .01), over = vec2(-ahead.y, ahead.x);
  float winds = ((sin(s * 3.3 + turn) - sin(turn)) * 8. + sin(s * 5.4 - uTime * 1.2 + turn * 1.6) * 3.4) * s * windy + sin(uTime * 1.3 + id * 40. - s * 2.) * 1.6 * sway;
  vec2 at = aRoot.xy + aOut.xy * s * (2. - s) + aForm.xy * pow(s, 1.7) + over * winds + (aBend.xy + moved.xy) * sway;
  return vec3(at, aRoot.z - DEPTH + aForm.z * (1. - .0022 * length(aBend.xy) - .0045 * moved.z) * (1. - pow(1. - s, ${ARCH.toFixed(2)})));
}
vec2 onScreen(vec3 p) { return (p.xy - uCam) * EYE / (EYE - p.z); }

void main() {
  // Two corners per joint, then a disc for its tip. In between a corner comes twice, to get there unseen
  int i = min(gl_VertexID, LAST), c = clamp(gl_VertexID - LAST - 3, 0, 3), sort = int(aBend.w);
  bool isTip = gl_VertexID > LAST + 1;
  // Not those left out, nor any outside the picture: most of the work is still to come
  vec2 foot = onScreen(vec3(aRoot.xy, aRoot.z - DEPTH)), end = onScreen(vec3(aRoot.xy + aOut.xy + aForm.xy + aBend.xy, aRoot.z - DEPTH + aForm.z)), border = uView * .5 + 56.;
  if (fract(float(gl_InstanceID) * .6180339) > uFace.x || any(greaterThan(min(foot, end), border)) || any(lessThan(max(foot, end), -border))) {
    gl_Position = vec4(2., 2., 0., 1.);
    return;
  }
  windy = mix(.2, 1., smoothstep(8., 56., length(end - foot)));
  sea();
  // Those that stand on the side it leans away from, or that one looks from, hide its lower part. How far is it to the edge there?
  vec2 from = normalize(foot - end + .001);
  float beside = dot(aPlace.xy, from), room = sqrt(max(0., beside * beside + aPlace.z * aPlace.z - dot(aPlace.xy, aPlace.xy))) - beside;
  float first = .34 * smoothstep(16., 36., room), s = isTip ? 1. : mix(first, 1., float(i >> 1) / ${STEPS}.);
  vec3 p = spine(s), before = spine(max(0., s - .05)), after = spine(min(1., s + .05)), axis = normalize(after - before);
  float q = EYE / (EYE - p.z), wide = aForm.w * (1.14 - .50 * s + .20 * smoothstep(.70, 1., s)) * q, px = wide * uPixels, rim = 1. + .8 / px;
  vec2 here = onScreen(p), way = onScreen(after) - onScreen(before);
  way = length(way) > .01 ? normalize(way) : vec2(1., 0.);
  float deep = clamp(-p.z / DEPTH, 0., 1.);
  vec2 corner = isTip ? vec2(c & 1, c >> 1) * 2. - 1. : vec2(float(i & 1) * 2. - 1., 0.);
  vSkin = vec4(isTip ? corner * rim : vec2(corner.x * rim, s), deep, px);
  vWay = vec4(way, axis.z, length(aForm.xyz));

  vec2 top = uCam + here, wander = wandering(top);
  vec4 w = land(top + wander, 0.);
  float sun = land(top + wander, 3.).a, stone = field(p.xy).r;
  vWater = waterOf(w, drifting(top));
  vOver = veil(vec3(0.), vec3(0.), here, vWater, sun);
  vVeil = veil(vec3(1.), vec3(.62), here, vWater, sun) - vOver;
  // Down between them it is dark
  float open = mix(.13, 1., smoothstep(.80, .04, deep)) * mix(.55, 1., smoothstep(8., 60., stone));
  vLight = vec4(open * open * (.62 + .38 * sun), caustics(p.xy + deep * 80.) * sun, open, w.a);
  vLamps = lights(p.xy, 1.6);
  float own = fract(aBend.w);
  vTone = mix(FOOT[sort], SKIN[sort], smoothstep(.06, .62, s)) * (.90 + .18 * own);
  vTone = mix(vTone, TIP[sort], smoothstep(.45, .92, s) * (.80 + .20 * own)) * (.78 + .34 * smoothstep(.2, 1., s));
  vGlow = vec4(GLOW[sort], s);
  vWho = vec4(isTip ? 1. : first, aBend.z, aRoot.w, stone < 88. || field(top).r < 88. ? 1. : 0.);
  gl_Position = vec4((here + (isTip ? corner : vec2(-way.y, way.x) * corner.x) * wide * rim) / uView * vec2(2., -2.), 0., 1.);
  // The hill, see POTENTIAL. The further up, the further in front
  vec2 aside = aRoot.xy - uCam;
  float hill = (aOut.w - uFace.y) * BENT - dot(aside, aside) * .5 * RISE - dot(aOut.xy, aPlace.xy) * .5 - aPlace.w;
  for (int i = 0; i < ${WAVES.length}; i++) hill += WAVES[i].x / length(WAVES[i].zw) * sin(uTime * WAVES[i].y - dot(WAVES[i].zw, aRoot.xy));
  // Not quite the same all along: so two that change places slide past each other from one end to the other. By less than
  // one stands behind the next, or those that lean over others would end halfway
  hill += (aRoot.w - .5) * length(end - foot) * 9. * s;
  gl_Position.z = clamp(-hill / 4e5, -1., 1.);
}`;
  const TENTACLE = `
in vec4 vSkin, vWay, vLight;
in vec3 vTone, vWater, vVeil, vOver, vLamps;
flat in vec4 vWho, vGlow;
void main() {
  float deep = vSkin.z, open = vLight.z, along = vWho.x > .5 ? vGlow.w : vSkin.y, edge = vWho.x > .5 ? length(vSkin.xy) : abs(vSkin.x);
  float cover = clamp((1. - edge) * vSkin.w + .5, 0., 1.) * (vWho.x > .5 ? 1. : smoothstep(vWho.x, vWho.x + .16, along)); // Out of the dark at its foot
  if (cover < .04) discard;
  if (vWho.w > .5) {
    here = vec2(gl_FragCoord.x, -gl_FragCoord.y) / uPixels + vec2(-.5, .5) * uView;
    if (behindRock(deep)) discard;
  }
  vec2 way = normalize(vWay.xy), side = vec2(-way.y, way.x), at = vWho.x > .5 ? vec2(dot(vSkin.xy, way), dot(vSkin.xy, side)) : vec2(0., vSkin.x);
  float up = vWay.z;
  vec3 tone = vTone;
  if (vWho.x > .5) {
    up = 0.;
  } else {
    at.x = min(at.x, 0.);
    tone *= 1. - .42 * smoothstep(.45, 1., edge) * (1.15 - along); // They stand close together, and little light gets in between
  }
  vec3 n = vec3(way * at.x + side * at.y, 0.) + sqrt(max(0., 1. - dot(at, at))) * vec3(-way * up, sqrt(max(0., 1. - up * up)));
  float light = max(0., dot(n, SUN)) * vLight.x;
  vec3 color = tone * ((.19 + .14 * n.z) * open + .82 * light + vLight.y * light * .55) * (1. - deep * .30);
  color += tone * (vWater * 1.6 + .10) * max(0., dot(n, vec3(.62, .55, -.10))) * (.2 + .8 * open) * .75;
  color += tone * vLamps * open;
  color += vTone * vec3(1., .80, .84) * (pow(1. - n.z, 2.) * .55 + .16) * open * (.10 + .30 * vLight.x) * smoothstep(.35, 1., along); // Light comes through its tip
  color += vec3(.95, .97, 1.) * pow(max(0., dot(reflect(vec3(0., 0., -1.), n), SUN)), 18.) * vLight.x * .20; // Wet and smooth
  color += vGlow.rgb * vWho.y * (smoothstep(.45, 1., along) * .55 + .10) * (.35 + .65 * n.z);
  color = mix(color * .80, vWater, deep * (.34 + vLight.w * .60)); // Not so bright that nobody finds anything among them
  result = vec4(color * vVeil + vOver, 1.) * cover;
}`;

  // The anemone itself: a stout stem, on it the disc its tentacles grow from, and the dark around it
  const DISC_VERTEX = `#version 300 es
layout(location = 0) in vec4 aDisc;    // Where it is, its radius, a number of its own
layout(location = 1) in vec4 aKind;    // How high it is, its colours, is there rock around
uniform highp vec2 uView, uCam;
flat out highp vec4 vDisc, vKind;
out highp vec4 vFrom;                  // From its middle to here: on the floor, and as high as its disc
void main() {
  vDisc = aDisc; vKind = aKind;
  highp float lean = ${Sea.LEAN.toFixed(2)}, high = 1. - aKind.x / ${DEPTH.toFixed(1)};
  highp vec2 mid = aDisc.xy - uCam, foot = mid / (1. + lean), face = mid / (1. + lean * high);
  highp vec2 s = (foot + face) / 2. + (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * (aDisc.z * 1.6 + 6. + length(face - foot) / 2.);
  vFrom = vec4(s * (1. + lean), s * (1. + lean * high)) - mid.xyxy;
  gl_Position = vec4(s / uView * vec2(2., -2.), 0., 1.);
}`;
  const DISC = COLOURS + `
flat in vec4 vDisc, vKind;
in vec4 vFrom;
void main() {
  float R = vDisc.z, id = vDisc.w, high = 1. - vKind.x / DEPTH, cover = 0., deeper = 0.;
  int sort = int(vKind.y);
  vec2 ground = vFrom.xy, face = vFrom.zw, down = ground - face;
  vec3 n = vec3(0.), tone = vec3(0.);
  float dark = .74 * exp(-3. * pow(max(0., length(ground - vec2(5., 8.)) / R - .55), 2.)), beside = length(face + down * clamp(-dot(face, down) / max(1., dot(down, down)), 0., 1.));
  if (beside > R * 1.1) { // Only its shadow
    if (dark < .012) discard;
    result = vec4(0., 0., 0., dark);
    if (vKind.z < .5) return;
    here = vec2(gl_FragCoord.x, -gl_FragCoord.y) / uPixels + vec2(-.5, .5) * uView;
    if (behindRock(1.)) discard;
    return;
  }
  // The disc, its rays and its mouth
  float a = atan(face.y, face.x), far = length(face) / R, rim = 1. + .05 * sin(a * 6. + id * 20.) + .035 * sin(a * 11. + id * 9.);
  float part = clamp((rim - far) * R * uPixels + .5, 0., 1.);
  if (part > 0.) {
    vec4 grain = textureLod(uNoise, (vDisc.xy + face) / 70., level(70.));
    float rays = sin(a * 24. + id * 30.) * smoothstep(.15, .5, far), mouth = length(face * mat2(cos(id * 6.), sin(id * 6.), -sin(id * 6.), cos(id * 6.)) / vec2(1., .45)) / R;
    n = normalize(vec3(face / R * (far * .9 - .2) + vec2(-sin(a), cos(a)) * rays * .20 + (grain.gb - .5) * .3, 1.)) * part;
    tone = mix(mix(SKIN[sort], TIP[sort], .36 + .20 * rays) * (1. + .35 * grain.r), vec3(.10, .04, .12), smoothstep(.20, .12, mouth)) * part;
    deeper = high * part;
    cover = part;
  }
  // Below it the stem, down into the dark
  for (int i = 1; i <= 8 && cover < .98; i++) {
    float k = float(i) / 8., deep = mix(high, 1., k), wide = R * (.72 + .22 * pow(1. - k, 3.) + .10 * k * k);
    vec2 v = face + down * k;
    part = clamp((wide - length(v)) * uPixels + .5, 0., 1.) * smoothstep(1.05, .35, k) * (1. - cover);
    if (part < .02) continue;
    float wart = textureLod(uCells, vec2(atan(v.y, v.x) * .5 + id, deep * 1.4), 1.).b;
    n += normalize(vec3(v, R * .35)) * part;
    tone += mix(mix(SKIN[sort], vec3(.66, .58, .64), .5), vec3(1., .97, .94), wart) * (1.35 - .5 * k) * part;
    deeper += deep * part;
    cover += part;
  }
  lookAround();
  if (vKind.z > .5 && behindRock(1.)) discard;
  result = vec4(0., 0., 0., dark);
  if (cover < .02) return;
  deeper /= cover;
  result = seen(inSea(vec3(uCam + here * (1. + LEAN * deeper), -DEPTH * deeper), normalize(n), tone / cover, vec3(0.), .82, .58), vec3(0.), cover) + result * (1. - cover);
}`;
  Minerals.learn({ tentacles: { vertex: VERTEX, fragment: TENTACLE }, anemones: { vertex: DISC_VERTEX, fragment: DISC } });
  const isReady = () => Sea.on && !!Minerals.programs.tentacles && !!Minerals.programs.anemones;
  // Fewer where the computer can't keep up: each of a plot has a number, and those above the share are left out
  const shareDrawn = () => (Sea.quality >= 1 ? 1 : Sea.quality >= 0.8 ? 0.75 : 0.5);

  // Which way the water bends them: down a gentle slope that winds a little. So it is clear everywhere who stands further
  // upstream, and leans over the other
  const slope = (x, y) => Terrain.noise(x / 1700, y / 1700, 75) * 0.42 - (x * 1.06 + y * 0.66) / 1700;
  const leanAt = (x, y) => [(slope(x - 40, y) - slope(x + 40, y)) * BENT / 80, (slope(x, y - 40) - slope(x, y + 40)) * BENT / 80];

  // How far along a tentacle gets as high as the swimmers, from 0 to 1. Short ones never do: 1. ends: see aOut
  const levelAt = (high, tall, ends) => (tall > DEPTH - high ? min(1, (1 - (1 - (DEPTH - high) / tall) ** (1 / ARCH)) / ends) : 1);

  // How far outwards one grows: hardly at all against the water, and never into the next anemone. px, py: where it stands,
  // from the middle. sides: [which way the next one is, the share of the way to the border that is left to it]
  function outwards(px, py, lx, ly, sides) {
    const back = max(0, -(px * lx + py * ly) / (lx * lx + ly * ly + 0.01)) * 0.75;
    let x = px + (px + lx * back) * SPLAY, y = py + (py + ly * back) * SPLAY;
    for (const [nx, ny, share] of sides) { // All that go there are drawn together, so they keep their order
      const far = x * nx + y * ny;
      if (far > 0) { x -= nx * far * (1 - share); y -= ny * far * (1 - share); }
    }
    return [x - px, y - py];
  }

  // ---------- Where they grow ----------
  // Trails wind through the forest, and here and there it opens up: from 0 in the open to 1 in the thick of it
  const growth = (x, y) => min(smooth(0.016, 0.045, abs(Terrain.noise(x / 640, y / 640, 71) - 0.5)), smooth(0.84, 0.76, Terrain.noise(x / 460, y / 460, 72)));
  const thickness = (x, y) => { const share = Biomes.mixAt(x, y).anemones || 0; return share > 0.3 ? growth(x, y) * smooth(0.3, 0.62, share) : 0; };

  // { x, y: its middle, tufts: its anemones, data: its tentacles, pace: how fast each one swings, over: how far it lies across a swimmer }
  function plant(px, py) {
    const mx = (px + 0.5) * PLOT, my = (py + 0.5) * PLOT, plot = { x: mx, y: my, up: slope(mx, my), tufts: [], isMoving: false, isNew: true };
    const sides = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => Biomes.mixAt(mx + i * PLOT / 2, my + j * PLOT / 2).anemones || 0);
    if (max(...sides) < 0.3) return plot;
    // What needs room for itself
    const taken = [
      ...Landmarks.landmarksNear(mx, my, 0).filter(l => l.kind !== 'current').map(l => ({ x: l.x, y: l.y, r: (l.radius || 200) + 14 })),
      ...Landmarks.objectsNear(mx, my, PLOT).filter(o => !o.bornAt).map(o => ({ x: o.x, y: o.y, r: o.radius + 8 })),
      ...Terrain.heartsNear(mx, my, PLOT).map(h => ({ x: h.x, y: h.y, r: 74 }))
    ];
    for (let i = floor((mx - PLOT) / Scenery.CELL); i <= floor((mx + PLOT) / Scenery.CELL); i++) for (let j = floor((my - PLOT) / Scenery.CELL); j <= floor((my + PLOT) / Scenery.CELL); j++) {
      const thing = Scenery.at(i, j);
      if (thing) taken.push({ x: thing.x, y: thing.y, r: (thing.R || 100) + 20 });
    }
    // The anemone at a place of the grid, if there is one
    const found = new Map();
    function tuftAt(i, j) {
      const key = i * 4096 + j;
      if (found.has(key)) return found.get(key);
      found.set(key, null);
      const r = (n) => cellRandom(i, j, 5600 + n);
      const x = (i + 0.5 + (j & 1 ? 0.25 : -0.25) + (r(1) - 0.5) * 0.5) * ROW, y = (j + 0.5 + (r(2) - 0.5) * 0.5) * ROW;
      const thick = thickness(x, y);
      if (thick < 0.10 + r(3) * 0.4) return null;
      const big = clamp(Terrain.noise(x / 330, y / 330, 73) * 1.2 - 0.15 + r(4) * 0.5) * mix(0.5, 1, thick), R = mix(28, 52, big);
      if (Terrain.distanceAt(x, y) < R + 12 || taken.some(t => hypot(t.x - x, t.y - y) < t.r + R)) return null;
      const tuft = { i, j, x, y, R, big, r };
      found.set(key, tuft);
      return tuft;
    }
    const tentacles = [];
    for (let i = px * 4; i < px * 4 + 4; i++) for (let j = py * 4; j < py * 4 + 4; j++) {
      const at = tuftAt(i, j);
      if (!at) continue;
      const { x, y, R, big, r } = at;
      // Drifts of one colour, with strays in between
      const drift = Terrain.noise(x / 820, y / 820, 74), sort = r(5) < 0.06 ? 3 : drift < 0.30 ? 1 : drift < 0.52 ? 0 : 2;
      const high = mix(16, 32, big), turn = r(6) * TAU, pull = Landmarks.currentAt(x, y);
      // The whole neighbourhood leans one way, and along with a current
      const [leanX, leanY] = leanAt(x, y);
      const stout = mix(0.88, 1.24, r(9)); // Some have few thick ones, others many thin ones
      const lx = leanX + pull.x * 40, ly = leanY + pull.y * 40;
      const isClose = Terrain.distanceAt(x, y) < 220;
      const tuft = { x, y, R, high, sort, isClose, id: r(7), mine: [], reach: 0, top: -DEPTH, isMoving: false };
      // Up to the border with the next ones there is room for its tips
      const sides = [], wide = R * (1 + SPLAY);
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
        const next = (a || b) && tuftAt(i + a, j + b), far = next ? hypot(next.x - x, next.y - y) : Infinity, border = next ? far * R / (R + next.R) + 7 : Infinity; // They may touch
        if (border < wide) sides.push([(next.x - x) / far, (next.y - y) / far, border / wide]);
      }
      // As the seeds of a sunflower stand, and together a cushion: the higher the closer to the middle
      const count = Math.round((R / CLOSE / stout) ** 2 * 3.5);
      for (let n = 0; n < count; n++) {
        const roll = (m) => cellRandom(i * 256 + n, j, 5620 + m);
        const a = turn + n * 2.39996 + (roll(1) - 0.5) * 0.12, out = sqrt((n + 0.5) / count);
        const tall = mix(92, 128, big) * (1 - 0.46 * out * out), ends = mix(0.72, 1, roll(4) ** 0.7);
        const vx = cos(a) * R * out, vy = sin(a) * R * out, fx = x + vx, fy = y + vy, [wx, wy] = outwards(vx, vy, lx, ly, sides);
        let tx = lx, ty = ly;
        // Not through rock: it reaches less far there, or isn't there at all
        const isFree = (k) => Terrain.distanceAt(fx + wx * k * (2 - k) + tx * k, fy + wy * k * (2 - k) + ty * k) > 14;
        for (let n = 0; n < 3 && isClose && !(isFree(1) && isFree(0.6)); n++) { tx *= 0.55; ty *= 0.55; }
        if (isClose && !isFree(1)) continue;
        tentacles.push({ tuft, all: [fx, fy, high - 3 * out, roll(6), tx, ty, tall, mix(5.2, 6.2, big) * stout * mix(0.86, 1.12, roll(7)), 0, 0, 0, sort + 0.02 + roll(8) * 0.95, vx, vy, R, 0, wx, wy, ends, slope(fx, fy)] });
        tuft.reach = max(tuft.reach, hypot(vx + wx, vy + wy) + hypot(tx, ty) + 14);
        tuft.top = max(tuft.top, high + tall * (1 - (1 - ends) ** ARCH) - DEPTH);
      }
      plot.tufts.push(tuft);
    }
    // Those first that others lean over: the edge of each blends with what is there already
    tentacles.sort((a, b) => a.all[19] - b.all[19]).forEach(({ tuft }, i) => tuft.mine.push(i));
    plot.data = new Float32Array(tentacles.flatMap(t => t.all));
    plot.pace = new Float32Array(tentacles.length * 2);
    plot.level = Float32Array.from(tentacles, t => levelAt(t.all[2], t.all[6], t.all[18]));
    plot.over = new Float32Array(tentacles.length);
    return plot;
  }

  // ---------- Moving through ----------
  // Whoever swims through opens a lane, and it closes behind them, swinging. Around those who
  // rest they close in: they only give way where they touch
  function stir(plot, swimmers, passed) {
    const close = swimmers.filter(s => abs(s.x - plot.x) < PLOT / 2 + 240 && abs(s.y - plot.y) < PLOT / 2 + 240);
    if (!close.length && !plot.isMoving) return;
    const { data, pace, level } = plot, step = min(0.05, passed);
    plot.isMoving = false;
    for (const tuft of plot.tufts) {
      const here = close.filter(s => hypot(s.x - tuft.x, s.y - tuft.y) < tuft.reach + s.r + 60);
      if (!here.length && !tuft.isMoving) continue;
      let most = 0;
      for (const i of tuft.mine) {
        const o = i * FLOATS, tall = clamp((data[o + 2] + data[o + 6] - 20) / 80); // Short ones hardly notice
        let ox = data[o + 8], oy = data[o + 9], vx = pace[i * 2], vy = pace[i * 2 + 1], lit = data[o + 10] - passed * 0.7;
        const [rx, ry, k] = restOf(data, o, level[i]), mx = rx + ox * k * k, my = ry + oy * k * k; // Where it meets them
        let ax = -ox * FIRM - vx * CALMING, ay = -oy * FIRM - vy * CALMING, hill = -(ox * ox + oy * oy) / 2;
        for (const s of here) {
          const dx = mx - s.x, dy = my - s.y, far = hypot(dx, dy) || 1, wake = clamp(1 - far / (s.r + 62)) * tall;
          if (!wake) continue;
          const speed = min(1, s.speed / 130), push = clamp(1 - far / (s.r + 22)) * tall * 4200 + wake * speed * 2300;
          ax += dx / far * push + s.vx * 9 * wake;
          ay += dy / far * push + s.vy * 9 * wake;
          hill -= (max(0, s.r + 22 - far) ** 2 / (s.r + 22) * 2100 + max(0, s.r + 62 - far) ** 2 / (s.r + 62) * 1150 * speed) * tall / FIRM; // So the way down leads where they are pushed
          lit = max(lit, wake * speed * 1.4);
        }
        vx += ax * step; vy += ay * step;
        ox = clamp(ox + vx * step, -84, 84); oy = clamp(oy + vy * step, -84, 84);
        pace[i * 2] = vx; pace[i * 2 + 1] = vy;
        data[o + 8] = ox; data[o + 9] = oy; data[o + 10] = clamp(lit); data[o + 15] = hill;
        most = max(most, abs(ox) + abs(oy), (abs(vx) + abs(vy)) * 0.3, lit * 20);
      }
      tuft.isMoving = most > 0.25;
      if (!tuft.isMoving) for (const i of tuft.mine) { data.fill(0, i * FLOATS + 8, i * FLOATS + 11); data[i * FLOATS + 15] = 0; }
      plot.isMoving ||= tuft.isMoving;
      plot.isNew = true;
    }
  }

  // ---------- Drawing ----------
  let gl = null, shown = [], clock = 0;
  const plots = new Map();             // "column,row" → what grows there

  function buffersOf(plot) {
    if (plot.life === Sea.life) return;
    const made = (floats, size) => {
      const shape = gl.createVertexArray(), buffer = gl.createBuffer();
      gl.bindVertexArray(shape);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, floats, gl.DYNAMIC_DRAW);
      for (let i = 0; i < size / 4; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 4, gl.FLOAT, false, size * 4, i * 16);
        gl.vertexAttribDivisor(i, 1);
      }
      gl.bindVertexArray(null);
      return { shape, buffer, count: floats.length / size };
    };
    plot.tentacles = made(plot.data, FLOATS);
    plot.discs = made(new Float32Array(plot.tufts.flatMap(t => [t.x, t.y, t.R, t.id, t.high, t.sort + 0.5, t.isClose ? 1 : 0, 0])), DISC_FLOATS);
    plot.life = Sea.life;
    plot.isNew = false;
  }
  function forget(plot) {
    if (plot.life !== Sea.life) return;
    for (const { shape, buffer } of [plot.tentacles, plot.discs]) { gl.deleteVertexArray(shape); gl.deleteBuffer(buffer); }
  }

  function drawDiscs() {
    const at = Minerals.use('anemones');
    gl.uniform4f(at.uThing, 0, 0, 1, 0);
    gl.uniform4f(at.uHow, 0, 0, 0, 0);
    for (const plot of shown) {
      buffersOf(plot);
      gl.bindVertexArray(plot.discs.shape);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, plot.discs.count);
    }
    gl.bindVertexArray(null);
  }
  // Which one is in front is told pixel by pixel. Their edges blend with what is behind them, and
  // mostly that is there by then (see plant)
  function drawTentacles() {
    const at = Minerals.use('tentacles'), share = shareDrawn();
    gl.uniform4f(at.uHow, 0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL); // So its tip lies over the rest of it
    gl.clear(gl.DEPTH_BUFFER_BIT);
    for (const plot of shown) {
      buffersOf(plot);
      if (!plot.isNew) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, plot.tentacles.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, plot.data);
      plot.isNew = false;
    }
    gl.uniform4f(at.uFace, share, slope(camera.x, camera.y), 0, 0);
    for (const { tentacles } of shown) {
      gl.bindVertexArray(tentacles.shape);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, CORNERS, tentacles.count);
    }
    gl.depthFunc(gl.LESS);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
  }

  // Asks for what draws them, if any grow around here. Says whether it is there
  const range = () => [view.width, view.height].map(size => size / 2 * (1 + Sea.LEAN) + 130), PARTS = ['anemones', 'tentacles'];
  function foresee() {
    if (isReady()) return true;
    const [w, h] = range(), sides = [-1, 0, 1];
    if (sides.some(i => sides.some(j => Biomes.mixAt(camera.x + i * w, camera.y + j * h).anemones > 0.3))) PARTS.forEach(name => Minerals.ask(name));
    return false;
  }

  // What can be seen now. Called once per frame, while the sea is drawn
  function near(passed, context, swimmers) {
    gl = context;
    clock = passed;
    shown = [];
    if (!foresee()) return shown;
    const [w, h] = range(), missing = [];
    const each = (margin, look) => {
      for (let i = floor((camera.x - w - margin) / PLOT); i <= floor((camera.x + w + margin) / PLOT); i++) {
        for (let j = floor((camera.y - h - margin) / PLOT); j <= floor((camera.y + h + margin) / PLOT); j++) look(i, j, i + ',' + j);
      }
    };
    each(0, (i, j, key) => {
      const plot = plots.get(key);
      if (!plot) return missing.push([i, j, key, 0]);
      if (!plot.tufts.length) return;
      stir(plot, swimmers, passed);
      shown.push(plot);
    });
    // All that is in view at once, so that nothing appears bit by bit. Those about to be in view one per frame
    if (!missing.length) each(PLOT, (i, j, key) => { if (!plots.has(key) && !missing.some(m => m[2] === key)) missing.push([i, j, key, 1]); });
    const away = ([i, j, , later]) => later * 1e5 + hypot((i + 0.5) * PLOT - camera.x, (j + 0.5) * PLOT - camera.y);
    for (const [i, j, key, later] of missing.sort((a, b) => away(a) - away(b)).slice(0, missing[0]?.[3] ? 1 : missing.length)) {
      const plot = plant(i, j);
      plots.set(key, plot);
      if (later || !plot.tufts.length) continue;
      stir(plot, swimmers, passed);
      shown.push(plot);
    }
    for (const [key, plot] of plots) {
      if (plots.size < 220) break;
      if (abs(plot.x - camera.x) < w + PLOT * 2 && abs(plot.y - camera.y) < h + PLOT * 2) continue;
      forget(plot);
      plots.delete(key);
    }
    shown.sort((a, b) => a.up - b.up); // Those first that others lean over
    return shown.length ? [{ far: -1, floor: drawDiscs, body: drawTentacles }] : []; // In front of all that stands on the floor
  }

  // ---------- Over the swimmers ----------
  // How one grows, before the waves move it: where it is, and how far along its line that is. s: as in the shader, from its
  // foot to where it ends
  function restOf(d, o, s) {
    s *= d[o + 18];
    const out = s * (2 - s), bow = s ** 1.7;
    return [d[o] + d[o + 16] * out + d[o + 4] * bow, d[o + 1] + d[o + 17] * out + d[o + 5] * bow, s];
  }
  // How much it winds, as in the shader
  function windy(d, o) {
    const q = seenAt(d[o + 2] - DEPTH), p = seenAt(d[o + 2] - DEPTH + d[o + 6]), x = d[o] - camera.x, y = d[o + 1] - camera.y;
    return mix(0.2, 1, smooth(8, 56, hypot((x + d[o + 16] + d[o + 4] + d[o + 8]) * p - x * q, (y + d[o + 17] + d[o + 5] + d[o + 9]) * p - y * q)));
  }
  // A point of a tentacle, as in `spine` above, in screen pixels from the middle of the view: [x, y, half its width, how high]
  function along(d, o, s, t) {
    const rx = d[o], ry = d[o + 1], id = d[o + 3], fx = d[o + 4], fy = d[o + 5], len = hypot(fx, fy) + 0.01, ax = fx / len, ay = fy / len, [gx, gy, k] = restOf(d, o, s), sway = k * k, turn = rx * 0.017 + ry * 0.014 + sin(ry * 0.009 - rx * 0.006) * 1.4;
    let mx = d[o + 8], my = d[o + 9], on = 0;
    WAVES.forEach((w, i) => { const now = w.far * cos(t * w.fast - w.x * rx - w.y * ry); mx += w.x / w.k * now; my += w.y / w.k * now; if (i < 2) on += now; });
    const winds = ((sin(k * 3.3 + turn) - sin(turn)) * 8 + sin(k * 5.4 - t * 1.2 + turn * 1.6) * 3.4) * k * windy(d, o) + sin(t * 1.3 + id * 40 - k * 2) * 1.6 * sway;
    const x = gx + mx * sway - ay * winds, y = gy + my * sway + ax * winds;
    const z = d[o + 2] - DEPTH + d[o + 6] * (1 - 0.0022 * hypot(d[o + 8], d[o + 9]) - 0.0045 * on) * (1 - (1 - k) ** ARCH), q = EYE / (EYE - z);
    return [(x - camera.x) * q, (y - camera.y) * q, d[o + 7] * (1.14 - 0.50 * s + 0.20 * smooth(0.70, 1, s)) * q, z];
  }

  // What reaches higher than the swimmers is in the sea already, under them. That part of the
  // picture is laid over them once more, cut out along its outlines. Joined creatures are too
  // large to be reached over: they lie on top, and press down what is under them
  function drawAbove(swimmers) {
    if (!shown.length || !isReady() || Sea.quality < 0.8) return; // The picture has to be copied for it: not where the computer can't keep up
    const t = performance.now() / 1000 % 20000, path = new Path2D(), ease = 1 - exp(-clock * 9), share = shareDrawn(), midX = view.width / 2, midY = view.height / 2, covered = new Set();
    for (const plot of shown) for (const tuft of plot.tufts) {
      if (tuft.top < 4) continue;
      const under = swimmers.filter(s => !s.body && hypot(s.x - tuft.x, s.y - tuft.y) < tuft.reach + s.r + 30);
      if (!under.length) continue;
      const { data, over } = plot;
      for (const i of tuft.mine) {
        if (i * 0.6180339 % 1 > share) continue;
        const o = i * FLOATS, stays = over[i] > 0.5 ? 5 : 0, from = levelAt(data[o + 2] - 3, data[o + 6] * (1 - 0.0022 * hypot(data[o + 8], data[o + 9])), data[o + 18]);
        let who = null;
        if (from < 1) {
          const [ax, ay] = along(data, o, from, t), [bx, by, wide] = along(data, o, 1, t);
          who = under.find(s => {
            if (data[o + 3] > (s.isMine ? 0.1 + s.r / 130 : 0.6)) return false; // Your own you should still see
            const cx = s.x - camera.x, cy = s.y - camera.y, k = clamp(((cx - ax) * (bx - ax) + (cy - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1));
            // It has to come from beside them, and doesn't reach all the way across
            return hypot(ax - cx, ay - cy) > s.r * 0.92 - stays && hypot(bx - cx, by - cy) > s.r * 0.2 - stays && hypot(ax + (bx - ax) * k - cx, ay + (by - ay) * k - cy) < s.r + wide + 2 + stays;
          });
        }
        over[i] += ((who ? 1 : 0) - over[i]) * ease;
        if (over[i] < 0.03 || from >= 0.995) continue;
        const to = from + (1 - from) * over[i], left = [], right = [], line = Array.from({ length: 9 }, (_, k) => along(data, o, mix(from, to, k / 8), t));
        line.forEach(([x, y, wide], k) => {
          const a = line[max(0, k - 1)], b = line[min(8, k + 1)], len = hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len * wide, ny = (b[0] - a[0]) / len * wide;
          left.push([x + nx, y + ny]);
          right.unshift([x - nx, y - ny]);
        });
        const [ex, ey, wide] = line[8], way = atan2(ey - line[7][1], ex - line[7][0]);
        left.forEach(([x, y], k) => (k ? path.lineTo(midX + x, midY + y) : path.moveTo(midX + x, midY + y)));
        path.arc(midX + ex, midY + ey, wide, way + PI / 2, way - PI / 2, true);
        right.forEach(([x, y]) => path.lineTo(midX + x, midY + y));
        path.closePath();
        covered.add(who);
      }
    }
    if (!covered.size) return;
    ctx.save();
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    // Its shade on whoever is under it
    ctx.save();
    ctx.beginPath();
    for (const s of covered) if (s) { ctx.moveTo(midX + s.x - camera.x + s.r, midY + s.y - camera.y); ctx.arc(midX + s.x - camera.x, midY + s.y - camera.y, s.r, 0, TAU); }
    ctx.clip();
    ctx.translate(2.5, 4);
    ctx.fillStyle = 'rgba(6, 8, 30, 0.34)';
    ctx.fill(path);
    ctx.restore();
    ctx.clip(path);
    ctx.drawImage(Sea.board, 0, 0, view.width, view.height);
    ctx.restore();
  }

  // How thick they grow at a place, if they can be seen at all
  const thicknessAt = (x, y) => (shown.length ? thickness(x, y) : 0);

  return { near, foresee, drawAbove, thicknessAt, plant, get shown() { return shown; } };
})();

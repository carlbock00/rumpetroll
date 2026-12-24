// The anemone forest: tentacles as far as you can see, growing in rings of six, twelve and
// eighteen from the discs of anemones, as those of real ones do. They lean with the water,
// give way to whoever swims through and swing back behind them, and the tall ones reach over
// the swimmers. Where each one stands is worked out from the place alone, so everyone sees the
// same forest. Drawn into the sea with the parts of minerals.js; scenery.js says who swims by.
// Loaded before game.js.
const Anemones = (() => {
  const { PI, sin, cos, min, max, abs, exp, sqrt, floor, hypot, atan2 } = Math, TAU = PI * 2;
  const { DEPTH, EYE } = Minerals;
  const ROW = 120, PLOT = ROW * 4;     // From one anemone to the next, and the squares the forest is planted in
  const FLOATS = 12, DISC_FLOATS = 8;  // Per tentacle and per anemone, as the graphics card gets them
  const STEPS = 11, CORNERS = 2 * STEPS + 20; // Pieces and corners of a tentacle
  const FIRM = 26, CALMING = 3.6;      // How hard they swing back, and how soon they come to rest
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v)), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };

  // ---------- Shaders ----------
  // Foot, middle and tip of a tentacle, and what lights up in it when someone brushes along
  const SKINS = [
    [[0.27, 0.20, 0.30], [0.80, 0.68, 0.66], [0.60, 0.26, 0.90], [0.62, 0.26, 1.00]], // Beige with violet tips: the common one
    [[0.12, 0.14, 0.32], [0.44, 0.54, 0.82], [0.52, 0.92, 0.96], [0.20, 0.80, 1.00]], // Slate blue
    [[0.28, 0.15, 0.14], [0.78, 0.53, 0.30], [1.00, 0.88, 0.62], [1.00, 0.62, 0.20]], // Amber
    [[0.13, 0.19, 0.16], [0.50, 0.64, 0.42], [0.92, 0.54, 0.80], [0.90, 0.40, 0.80]]  // Sage with pink tips
  ];
  const listOf = (part) => `vec3[${SKINS.length}](${SKINS.map(s => `vec3(${s[part].map(v => v.toFixed(3)).join()})`).join()})`;
  const COLOURS = `const vec3 FOOT[${SKINS.length}] = ${listOf(0)}, SKIN[${SKINS.length}] = ${listOf(1)}, TIP[${SKINS.length}] = ${listOf(2)}, GLOW[${SKINS.length}] = ${listOf(3)};
`;
  // What the light and the water do is worked out at the joints: that is close enough, and there
  // are far fewer of them than pixels. (`veil` asks for its pixel only to hide banding)
  const VERTEX = Sea.SHARED.replace(/gl_FragCoord/g, 'vec4(0.)').replace('precision highp float;', 'precision highp float;\nprecision mediump int;') + COLOURS + `
layout(location = 0) in vec4 aRoot;    // Where it grows, how high above the floor, a number of its own
layout(location = 1) in vec4 aForm;    // How far away its tip is from there, how high it reaches, half its width
layout(location = 2) in vec4 aBend;    // How far it is pushed aside, how much it shines, its colours
uniform vec4 uFace;                    // The share of them that is drawn. y: 0 = all but their edges, 1 = only those, 2 = all at once
out vec4 vSkin;                        // Across from -1 to 1, along from 0 to 1 (round parts: both from the middle), how deep, half its width in pixels
out vec4 vWay;                         // Which way it runs on the screen, how steeply it rises, how long it is
out vec4 vLight;                       // Daylight, nets of light, open water around it, fog
out vec3 vTone, vWater, vVeil, vOver, vLamps;
flat out vec4 vWho;                    // 1 = foot or elbow, 2 = tip; how much it shines, a number of its own, is there rock around
flat out vec4 vGlow;                   // Its light, and how far along this is
const float DEPTH = ${DEPTH.toFixed(1)}, EYE = DEPTH / LEAN;
const int LAST = ${2 * STEPS + 1};

// Its line from foot to tip. The same as in \`along\` below
vec3 spine(float s) {
  float id = aRoot.w, sway = s * s, swell = sin(uTime * .72 - aRoot.x * .0042 - aRoot.y * .003);
  vec2 over = vec2(-aForm.y, aForm.x) / (length(aForm.xy) + 24.);
  vec2 at = aRoot.xy + aForm.xy * pow(s, 1.4) + over * sin(s * 3.6 + id * 40.) * s * 17.
    + (aBend.xy + vec2(swell * 16. + sin(uTime * 1.3 + id * 40. - s * 2.6) * 6., swell * 10. + cos(uTime * 1.1 + id * 30. - s * 2.3) * 6.)) * sway;
  return vec3(at, aRoot.z - DEPTH + aForm.z * (1. - .0022 * length(aBend.xy)) * (1. - pow(1. - s, 1.7)));
}
vec2 onScreen(vec3 p) { return (p.xy - uCam) * EYE / (EYE - p.z); }

void main() {
  // A disc for its foot, two corners per joint, a disc for its tip and one for its elbow. In
  // between a corner comes twice, to get from one to the next unseen
  int v = gl_VertexID - 6, i = clamp(v, 0, LAST), sort = int(aBend.w);
  bool isFoot = v < -1, isElbow = v > LAST + 7, isTip = v > LAST + 1 && !isElbow, isRound = isFoot || isTip || isElbow;
  int c = isFoot ? min(gl_VertexID, 3) : clamp(v - LAST - (isElbow ? 9 : 3), 0, 3);
  // Not those left out, nor any outside the picture: most of the work is still to come
  vec2 foot = onScreen(spine(0.)), mid = onScreen(spine(.5)), tip = onScreen(spine(1.)), edge = uView * .5 + 24.;
  if (fract(float(gl_InstanceID) * .6180339) > uFace.x || any(greaterThan(min(foot, min(mid, tip)), edge)) || any(lessThan(max(foot, max(mid, tip)), -edge))) {
    gl_Position = vec4(2., 2., 0., 1.);
    return;
  }
  float s = isTip ? 1. : isFoot ? 0. : float(i >> 1) / ${STEPS}.;
  if (isElbow) { // Where it comes straight at you and then bends over, its left becomes its right. That gets covered
    vec2 a = foot, b = onScreen(spine(1. / ${STEPS}.));
    float least = .4;
    s = 0.;
    for (int k = 2; k <= ${STEPS}; k++) {
      vec2 next = onScreen(spine(float(k) / ${STEPS}.));
      float turn = dot(normalize(b - a + .0001), normalize(next - b + .0001));
      if (turn < least) { least = turn; s = float(k - 1) / ${STEPS}.; }
      a = b; b = next;
    }
    if (s == 0.) { gl_Position = vec4(2., 2., 0., 1.); return; }
  }
  vec3 p = spine(s), before = spine(max(0., s - .05)), after = spine(min(1., s + .05)), axis = normalize(after - before);
  float q = EYE / (EYE - p.z), wide = aForm.w * (1. - .58 * s) * (1. + .30 * exp(-s * 9.)) * q, px = wide * uPixels, rim = 1. + .8 / px;
  vec2 here = onScreen(p), way = onScreen(isElbow ? spine(s + .1) : after) - (isElbow ? here : onScreen(before));
  way = length(way) > .01 ? normalize(way) : vec2(1., 0.);
  float deep = clamp(-p.z / DEPTH, 0., 1.);
  vec2 corner = isRound ? vec2(c & 1, c >> 1) * 2. - 1. : vec2(float(i & 1) * 2. - 1., 0.);
  vSkin = vec4(isRound ? corner * rim : vec2(corner.x * rim, s), deep, px);
  vWay = vec4(way, axis.z * (isElbow ? .5 : 1.), length(aForm.xyz));

  vec2 top = uCam + here, wander = wandering(top);
  vec4 w = land(top + wander, 0.);
  float sun = land(top + wander, 3.).a, stone = field(p.xy).r;
  vWater = waterOf(w, drifting(top));
  vOver = veil(vec3(0.), vec3(0.), here, vWater, sun);
  vVeil = veil(vec3(1.), vec3(.62), here, vWater, sun) - vOver;
  // Down between them it is dark
  float open = mix(.24, 1., smoothstep(.86, .10, deep)) * mix(.55, 1., smoothstep(8., 60., stone));
  vLight = vec4(open * open * (.62 + .38 * sun), caustics(p.xy + deep * 80.) * sun, open, w.a);
  vLamps = lights(p.xy, 1.6);
  float own = fract(aBend.w);
  vTone = mix(FOOT[sort], SKIN[sort], smoothstep(.0, .50, s)) * (.80 + .34 * own);
  vTone = mix(vTone, TIP[sort], smoothstep(.60, 1., s) * (.70 + .30 * own));
  vGlow = vec4(GLOW[sort], s);
  vWho = vec4(isTip ? 2. : isRound ? 1. : 0., aBend.z, aRoot.w, stone < 88. || field(top).r < 88. ? 1. : 0.);
  gl_Position = vec4((here + (isRound ? corner : vec2(-way.y, way.x) * corner.x) * wide * rim) / uView * vec2(2., -2.), -(p.z + (isElbow ? 6. : 0.)) / 240., 1.);
}`;
  const TENTACLE = `
in vec4 vSkin, vWay, vLight;
in vec3 vTone, vWater, vVeil, vOver, vLamps;
flat in vec4 vWho, vGlow;
void main() {
  float deep = vSkin.z, open = vLight.z, along = vWho.x > .5 ? vGlow.w : vSkin.y, edge = vWho.x > .5 ? length(vSkin.xy) : abs(vSkin.x);
  float cover = clamp((1. - edge) * vSkin.w + .5, 0., 1.);
  if (uFace.y < .5 ? cover < .97 : uFace.y < 1.5 ? cover >= .97 || cover < .03 : cover < .5) discard;
  if (vWho.w > .5) {
    here = vec2(gl_FragCoord.x, -gl_FragCoord.y) / uPixels + vec2(-.5, .5) * uView;
    if (behindRock(deep)) discard;
  }
  // They are round, so where two cross one slips under the other instead of being cut off
  gl_FragDepth = gl_FragCoord.z - vSkin.w / uPixels * sqrt(max(0., 1. - edge * edge)) / 480.;
  vec2 way = normalize(vWay.xy), side = vec2(-way.y, way.x), at = vWho.x > .5 ? vec2(dot(vSkin.xy, way), dot(vSkin.xy, side)) : vec2(0., vSkin.x);
  float up = vWay.z;
  vec3 tone = vTone;
  if (vWho.x > 1.5) {
    up = 0.;
    tone *= mix(.62, 1.12, smoothstep(.10, .85, edge)); // A darker spot in the middle
  } else {
    at.x = min(at.x, 0.);
    tone *= 1. + .035 * sin(along * vWay.w * 1.3 + vWho.z * 9.) * smoothstep(.15, .5, along); // Fine rings
  }
  vec3 n = vec3(way * at.x + side * at.y, 0.) + sqrt(max(0., 1. - dot(at, at))) * vec3(-way * up, sqrt(max(0., 1. - up * up)));
  float light = max(0., dot(n, SUN)) * vLight.x;
  vec3 color = tone * ((.19 + .14 * n.z) * open + .82 * light + vLight.y * light * .55) * (1. - deep * .30);
  color += tone * (vWater * 1.6 + .10) * max(0., dot(n, vec3(.62, .55, -.10))) * (.2 + .8 * open) * .75;
  color += tone * vLamps * open;
  color += vTone * vec3(1., .82, .92) * pow(1. - n.z, 2.) * open * (.10 + .22 * vLight.x);     // Light comes through its edges
  color += vec3(.95, .97, 1.) * pow(max(0., dot(reflect(vec3(0., 0., -1.), n), SUN)), 18.) * vLight.x * .20; // Wet and smooth
  color += vGlow.rgb * vWho.y * (smoothstep(.45, 1., along) * .55 + .10) * (.35 + .65 * n.z);
  color = mix(color, vWater, deep * (.34 + vLight.w * .60));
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

  // How far along a tentacle gets as high as the swimmers, from 0 to 1. Short ones never do: 1
  const levelAt = (high, tall) => (tall > DEPTH - high ? 1 - (1 - (DEPTH - high) / tall) ** (1 / 1.7) : 1);

  // ---------- Where they grow ----------
  // Trails wind through the forest, and here and there it opens up: from 0 in the open to 1 in the thick of it
  const growth = (x, y) => min(smooth(0.03, 0.065, abs(Terrain.noise(x / 640, y / 640, 71) - 0.5)), smooth(0.76, 0.68, Terrain.noise(x / 460, y / 460, 72)));
  const thickness = (x, y) => { const share = Biomes.mixAt(x, y).anemones || 0; return share > 0.3 ? growth(x, y) * smooth(0.3, 0.62, share) : 0; };

  // { x, y: its middle, tufts: its anemones, data: its tentacles, pace: how fast each one swings, over: how far it lies across a swimmer }
  function plant(px, py) {
    const mx = (px + 0.5) * PLOT, my = (py + 0.5) * PLOT, plot = { x: mx, y: my, tufts: [], isMoving: false, isNew: true };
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
    const tentacles = [];
    for (let i = px * 4; i < px * 4 + 4; i++) for (let j = py * 4; j < py * 4 + 4; j++) {
      const r = (n) => cellRandom(i, j, 5600 + n);
      const x = (i + 0.5 + (j & 1 ? 0.25 : -0.25) + (r(1) - 0.5) * 0.5) * ROW, y = (j + 0.5 + (r(2) - 0.5) * 0.5) * ROW;
      const thick = thickness(x, y);
      if (thick < 0.12 + r(3) * 0.5) continue;
      const big = clamp(Terrain.noise(x / 330, y / 330, 73) * 1.3 - 0.3 + r(4) * 0.45) * mix(0.45, 1, thick), R = mix(23, 46, big);
      if (Terrain.distanceAt(x, y) < R + 12 || taken.some(t => hypot(t.x - x, t.y - y) < t.r + R)) continue;
      // Drifts of one colour, with strays in between
      const drift = Terrain.noise(x / 820, y / 820, 74), sort = r(5) < 0.07 ? 3 : drift < 0.35 ? 1 : drift > 0.67 ? 2 : 0;
      const high = mix(15, 30, big), turn = r(6) * TAU, pull = Landmarks.currentAt(x, y);
      // The whole neighbourhood leans one way, and along with a current
      const lx = (Terrain.noise(x / 1300, y / 1300, 75) - 0.5) * 84 + pull.x * 46, ly = (Terrain.noise(x / 1300, y / 1300, 76) - 0.5) * 84 + pull.y * 46;
      const isClose = Terrain.distanceAt(x, y) < 220;
      const tuft = { x, y, R, high, sort, isClose, id: r(7), mine: [], reach: 0, top: -DEPTH, isMoving: false };
      const rings = big > 0.5 ? 3 : 2;
      for (let k = 1; k <= rings; k++) for (let n = 0; n < 6 * k; n++) {
        const roll = (m) => cellRandom(i * 64 + k * 20 + n, j, 5620 + m);
        const a = turn + (n + k % 2 / 2 + (roll(1) - 0.5) * 0.6) / (6 * k) * TAU, out = (k - 0.42) / rings, way = a + (roll(2) - 0.5) * 0.9;
        const far = mix(10, 84, out) * mix(0.8, 1.3, big) * mix(0.75, 1.25, roll(3)), tall = mix(118, 78, out) * mix(0.72, 1.1, big) * mix(0.82, 1.14, roll(4)) + (roll(9) < 0.45 ? 30 * big : 0);
        let tx = cos(way) * far + lx * (0.3 + 0.8 * roll(5)), ty = sin(way) * far + ly * (0.3 + 0.8 * roll(5));
        const fx = x + cos(a) * R * out, fy = y + sin(a) * R * out;
        // Not through rock: it reaches less far there, or isn't there at all
        const isFree = (k) => Terrain.distanceAt(fx + tx * k, fy + ty * k) > 10;
        for (let n = 0; n < 3 && isClose && !(isFree(1) && isFree(0.6)); n++) { tx *= 0.55; ty *= 0.55; }
        if (isClose && !isFree(1)) continue;
        tentacles.push({ tuft, all: [fx, fy, high - 3 * out, roll(6), tx, ty, tall, mix(5, 7, big) * mix(0.84, 1.16, roll(7)), 0, 0, 0, sort + 0.02 + roll(8) * 0.95] });
        tuft.reach = max(tuft.reach, R * out + hypot(tx, ty));
        tuft.top = max(tuft.top, high + tall - DEPTH);
      }
      plot.tufts.push(tuft);
    }
    // The low ones first: the edge of each blends with what is there already
    tentacles.sort((a, b) => a.all[2] + a.all[6] - b.all[2] - b.all[6]).forEach(({ tuft }, i) => tuft.mine.push(i));
    plot.data = new Float32Array(tentacles.flatMap(t => t.all));
    plot.pace = new Float32Array(tentacles.length * 2);
    plot.level = Float32Array.from(tentacles, t => levelAt(t.all[2], t.all[6]));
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
        const bow = level[i] ** 1.4, sway = level[i] ** 2; // Where it meets them
        const mx = data[o] + data[o + 4] * bow + ox * sway, my = data[o + 1] + data[o + 5] * bow + oy * sway;
        let ax = -ox * FIRM - vx * CALMING, ay = -oy * FIRM - vy * CALMING;
        for (const s of here) {
          const dx = mx - s.x, dy = my - s.y, far = hypot(dx, dy) || 1, wake = clamp(1 - far / (s.r + 62)) * tall;
          if (!wake) continue;
          const speed = min(1, s.speed / 130), push = clamp(1 - far / (s.r + 22)) * tall * 4200 + wake * speed * 2300;
          ax += dx / far * push + s.vx * 9 * wake;
          ay += dy / far * push + s.vy * 9 * wake;
          lit = max(lit, wake * speed * 1.4);
        }
        vx += ax * step; vy += ay * step;
        ox = clamp(ox + vx * step, -84, 84); oy = clamp(oy + vy * step, -84, 84);
        pace[i * 2] = vx; pace[i * 2 + 1] = vy;
        data[o + 8] = ox; data[o + 9] = oy; data[o + 10] = clamp(lit);
        most = max(most, abs(ox) + abs(oy), (abs(vx) + abs(vy)) * 0.3, lit * 20);
      }
      tuft.isMoving = most > 0.25;
      if (!tuft.isMoving) for (const i of tuft.mine) data.fill(0, i * FLOATS + 8, i * FLOATS + 11);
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
  // They are all tangled up, so which one is in front is told pixel by pixel. Their edges come
  // last: they blend with what is behind them, and that has to be there by then
  function drawTentacles() {
    const at = Minerals.use('tentacles'), share = shareDrawn();
    gl.uniform4f(at.uHow, 0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    for (const plot of shown) {
      buffersOf(plot);
      if (!plot.isNew) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, plot.tentacles.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, plot.data);
      plot.isNew = false;
    }
    for (const part of Sea.quality >= 1 ? [0, 1] : [2]) {
      gl.uniform4f(at.uFace, share, part, 0, 0);
      gl.depthMask(part !== 1);
      for (const { tentacles } of shown) {
        gl.bindVertexArray(tentacles.shape);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, CORNERS, tentacles.count);
      }
    }
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
  }

  // What can be seen now. Called once per frame, while the sea is drawn
  function near(passed, context, swimmers) {
    gl = context;
    clock = passed;
    shown = [];
    if (!isReady()) return shown;
    const half = (size) => size / 2 * (1 + Sea.LEAN) + 130, w = half(view.width), h = half(view.height), missing = [];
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
    // A few new ones per frame, those in view first, then those about to be
    if (missing.length < 3) each(PLOT, (i, j, key) => { if (!plots.has(key) && !missing.some(m => m[2] === key)) missing.push([i, j, key, 1]); });
    const away = ([i, j, , later]) => later * 1e5 + hypot((i + 0.5) * PLOT - camera.x, (j + 0.5) * PLOT - camera.y);
    missing.sort((a, b) => away(a) - away(b)).slice(0, missing[0]?.[3] ? 1 : 4).forEach(([i, j, key]) => plots.set(key, plant(i, j)));
    for (const [key, plot] of plots) {
      if (plots.size < 220) break;
      if (abs(plot.x - camera.x) < w + PLOT * 2 && abs(plot.y - camera.y) < h + PLOT * 2) continue;
      forget(plot);
      plots.delete(key);
    }
    return shown.length ? [{ far: -1, floor: drawDiscs, body: drawTentacles }] : []; // In front of all that stands on the floor
  }

  // ---------- Over the swimmers ----------
  // A point of a tentacle, as in `spine` above, in screen pixels from the middle of the view: [x, y, half its width, how high]
  function along(d, o, s, t) {
    const id = d[o + 3], fx = d[o + 4], fy = d[o + 5], sway = s * s, swell = sin(t * 0.72 - d[o] * 0.0042 - d[o + 1] * 0.003), len = hypot(fx, fy) + 24;
    const bow = s ** 1.4, curl = sin(s * 3.6 + id * 40) * s * 17 / len;
    const x = d[o] + fx * bow - fy * curl + (d[o + 8] + swell * 16 + sin(t * 1.3 + id * 40 - s * 2.6) * 6) * sway;
    const y = d[o + 1] + fy * bow + fx * curl + (d[o + 9] + swell * 10 + cos(t * 1.1 + id * 30 - s * 2.3) * 6) * sway;
    const z = d[o + 2] - DEPTH + d[o + 6] * (1 - 0.0022 * hypot(d[o + 8], d[o + 9])) * (1 - (1 - s) ** 1.7), q = EYE / (EYE - z);
    return [(x - camera.x) * q, (y - camera.y) * q, d[o + 7] * (1 - 0.58 * s) * (1 + 0.3 * exp(-s * 9)) * q, z];
  }

  // What reaches higher than the swimmers is in the sea already, under them. That part of the
  // picture is laid over them once more, cut out along its outlines
  function drawAbove(swimmers) {
    if (!shown.length || !isReady() || Sea.quality < 0.8) return; // The picture has to be copied for it: not where the computer can't keep up
    const t = performance.now() / 1000 % 20000, path = new Path2D(), ease = 1 - exp(-clock * 9), share = shareDrawn(), midX = view.width / 2, midY = view.height / 2, covered = new Set();
    for (const plot of shown) for (const tuft of plot.tufts) {
      if (tuft.top < 4) continue;
      const under = swimmers.filter(s => hypot(s.x - tuft.x, s.y - tuft.y) < tuft.reach + s.r + 30);
      if (!under.length) continue;
      const { data, over } = plot;
      for (const i of tuft.mine) {
        if (i * 0.6180339 % 1 > share) continue;
        const o = i * FLOATS, stays = over[i] > 0.5 ? 5 : 0, from = levelAt(data[o + 2] - 3, data[o + 6] * (1 - 0.0022 * hypot(data[o + 8], data[o + 9])));
        let who = null;
        if (from < 1) {
          const [ax, ay] = along(data, o, from, t), [bx, by, wide] = along(data, o, 1, t);
          who = under.find(s => {
            if (data[o + 3] > (s.isMine ? 0.3 + s.r / 90 : 1)) return false; // Your own you should still see
            const cx = s.x - camera.x, cy = s.y - camera.y, k = clamp(((cx - ax) * (bx - ax) + (cy - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1));
            return hypot(ax - cx, ay - cy) > s.r * 0.92 - stays && hypot(ax + (bx - ax) * k - cx, ay + (by - ay) * k - cy) < s.r + wide + 2 + stays; // It has to come from beside them
          });
        }
        over[i] += ((who ? 1 : 0) - over[i]) * ease;
        if (over[i] < 0.03 || from >= 0.995) continue;
        const to = from + (1 - from) * over[i], left = [], right = [], line = Array.from({ length: 7 }, (_, k) => along(data, o, mix(from, to, k / 6), t));
        line.forEach(([x, y, wide], k) => {
          const a = line[max(0, k - 1)], b = line[min(6, k + 1)], len = hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len * wide, ny = (b[0] - a[0]) / len * wide;
          left.push([x + nx, y + ny]);
          right.unshift([x - nx, y - ny]);
        });
        const [ex, ey, wide] = line[6], way = atan2(ey - line[5][1], ex - line[5][0]);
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

  return { near, drawAbove, thicknessAt, plant, get shown() { return shown; } };
})();

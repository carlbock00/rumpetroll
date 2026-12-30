// The sea itself, drawn with WebGL on a canvas under the game: the floor deep
// below, rock with walls that lean away from the middle of the view, light and
// lava. What is where comes from biomes.js and terrain.js. Without WebGL the old
// flat water is drawn instead. Loaded before game.js, sharing its scope.
const Sea = (() => {
  const FIELD = 1024;          // Samples of rock kept on the graphics card, each way: 16 pieces of terrain
  const LAND = 64, LAND_TILE = 160; // Colours of the biomes, one sample per tile
  const LEAN = 0.3, SLOPE = 17;            // The floor looks this much smaller than what swims above it
  const MAX_LIGHTS = 12, MAX_FALLS = 6;
  const QUALITY = [1.5, 1.25, 1, 0.8, 0.6]; // Canvas pixels per screen pixel. Slow machines go down the list

  // Per biome: the floor in shade and in light, sand ripples, cracked ground, sunlight,
  // how much water veils the floor, and what glows in the cracks. The water's colour is in biomes.js
  const LOOK = {
    open: { low: [18, 58, 82], high: [112, 148, 142], ripple: 0.62, crack: 0.05, sun: 0.62, fog: 0.54, glow: [0, 0, 0] },
    shallows: { low: [40, 104, 98], high: [206, 198, 146], ripple: 0.75, crack: 0, sun: 0.9, fog: 0.4, glow: [0, 0, 0] },
    rift: { low: [24, 18, 22], high: [88, 66, 60], ripple: 0, crack: 1, sun: 0.08, fog: 0.4, glow: [255, 92, 26] },
    ice: { low: [46, 88, 118], high: [160, 192, 210], ripple: 0.5, crack: 0.22, sun: 0.5, fog: 0.5, glow: [0, 0, 0] },
    abyss: { low: [14, 10, 28], high: [58, 46, 92], ripple: 0.35, crack: 0.35, sun: 0, fog: 0.6, glow: [70, 70, 255] },
    lostcity: { low: [40, 66, 72], high: [176, 190, 176], ripple: 0.4, crack: 0.4, sun: 0.35, fog: 0.46, glow: [60, 150, 120] },
    gardens: { low: [54, 32, 66], high: [140, 98, 136], ripple: 0.6, crack: 0, sun: 0.72, fog: 0.44, glow: [0, 0, 0] },
    iron: { low: [66, 44, 28], high: [170, 112, 66], ripple: 0.8, crack: 0.12, sun: 0.38, fog: 0.48, glow: [0, 0, 0] },
    anemones: { low: [44, 46, 84], high: [198, 170, 156], ripple: 0.6, crack: 0, sun: 0.78, fog: 0.42, glow: [0, 0, 0] }
  };

  const VERTEX = `#version 300 es
in vec2 at;
void main() { gl_Position = vec4(at, 0., 1.); }`;

  // Two seamless textures of noise, made once
  const NOISE = `#version 300 es
precision highp float;
uniform float uWhich;
out vec4 result;
float hash(vec2 p, float period, float seed) {
  p = mod(p, period);
  return fract(sin(dot(p, vec2(127.1, 311.7)) + seed * 17.3) * 43758.5453);
}
float value(vec2 p, float period, float seed) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i, period, seed), hash(i + vec2(1, 0), period, seed), f.x), mix(hash(i + vec2(0, 1), period, seed), hash(i + vec2(1, 1), period, seed), f.x), f.y);
}
float push(vec2 i, vec2 f, float period, float seed) { float a = hash(i, period, seed) * 6.2831853; return dot(vec2(cos(a), sin(a)), f); }
float hills(vec2 p, float period, float seed) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return .5 + .72 * mix(mix(push(i, f, period, seed), push(i + vec2(1, 0), f - vec2(1, 0), period, seed), u.x),
    mix(push(i + vec2(0, 1), f - vec2(0, 1), period, seed), push(i + vec2(1, 1), f - vec2(1, 1), period, seed), u.x), u.y);
}
float cloud(vec2 uv, float period, float seed) {
  float sum = 0., share = .5;
  for (int i = 0; i < 5; i++) { sum += hills(uv * period + float(i) * .37, period, seed + float(i)) * share; period *= 2.; share *= .5; }
  return sum / .97;
}
// Distance to the border between cells, and a random value per cell
vec3 cells(vec2 uv, float period, float seed) {
  vec2 p = uv * period, i = floor(p), f = fract(p);
  float first = 9., second = 9., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), o = .15 + .7 * vec2(hash(i + g, period, seed), hash(i + g, period, seed + 5.));
    float d = length(g + o - f);
    if (d < first) { second = first; first = d; id = hash(i + g, period, seed + 9.); } else if (d < second) second = d;
  }
  return vec3(second - first, id, first);
}
void main() {
  vec2 uv = gl_FragCoord.xy / 512.;
  if (uWhich < .5) {
    float e = 1. / 512., h = cloud(uv, 6., 1.);
    vec2 slope = vec2(cloud(uv + vec2(e, 0), 6., 1.) - cloud(uv - vec2(e, 0), 6., 1.), cloud(uv + vec2(0, e), 6., 1.) - cloud(uv - vec2(0, e), 6., 1.));
    result = vec4(clamp((h - .5) * 1.5 + .5, 0., 1.), .5 + slope * 8., value(uv * 170., 170., 3.) * .6 + value(uv * 83., 83., 4.) * .4);
  } else {
    vec2 bend = vec2(cloud(uv, 7., 21.), cloud(uv, 7., 22.)) - .5;
    vec3 big = cells(uv + bend * .07, 7., 31.), small = cells(uv + bend * .06, 23., 41.);
    result = vec4(big.x, big.y, small.y < .2 ? smoothstep(.16 + small.y * 1.4, .04, small.z) : 0., cloud(uv, 5., 51.));
  }
}`;

  // What everything drawn in the sea shares: where the light comes from, what the
  // water does to it, and rock. Also used by minerals.js
  const SHARED = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform vec2 uView, uCam;
uniform float uPixels, uTime, uDark;
uniform sampler2D uField, uKind, uNoise, uCells;
uniform sampler2DArray uLand;
uniform vec4 uLights[${MAX_LIGHTS}], uFrames[4];
uniform vec3 uTints[${MAX_LIGHTS}];
uniform int uLit;

const float LEAN = ${LEAN}, SLOPE = ${SLOPE.toFixed(1)};
const vec3 SUN = normalize(vec3(-.52, -.68, .62));

// Which size of a noise texture suits one that repeats every so many pixels
float level(float period) { return max(0., 9. - log2(period * uPixels)); }

vec2 field(vec2 p) { return texture(uField, (p / 10. + .5) / ${FIELD}.).rg; }
int kindAt(vec2 p) { return int(texture(uKind, (p / 10. + .5) / ${FIELD}.).r * 255. + .5) - 1; }
vec4 land(vec2 p, float layer) { return texture(uLand, vec3(p / ${LAND * LAND_TILE}., layer)); }
vec2 slopeAt(vec2 p) {
  vec2 e = vec2(5., 0.);
  return vec2(field(p + e.xy).r - field(p - e.xy).r, field(p + e.yx).r - field(p - e.yx).r) / 10.;
}

// The biomes blend into each other along wandering lines, and the water drifts
vec2 wandering(vec2 p) { return (textureLod(uNoise, p / 2300., level(2300.)).gb - .5) * 900.; }
float drifting(vec2 p) { return textureLod(uCells, p / 2600. + uTime * vec2(.0011, .0007), level(2600.)).a; }
vec3 waterOf(vec4 w, float drift) { return w.rgb * (.74 + .56 * drift); }

// Nets of light: the waves above bend the light, and where its rays fold over
// each other it gets bright
float caustics(vec2 p) {
  p += (textureLod(uNoise, p / 1900. + uTime * .0012, 4.5).gb - .5) * 420.;
  float xx = 1., yy = 1., xy = 0.;
  const vec4 waves[7] = vec4[7](vec4(.955, .296, .0262, .62), vec4(.315, .949, .0331, -.74), vec4(-.589, .808, .0236, .55), vec4(-.971, .239, .0449, .93), vec4(.697, .717, .0571, -1.1), vec4(-.323, .946, .0524, 1.02), vec4(.878, -.479, .0383, .81));
  for (int i = 0; i < 7; i++) {
    vec2 k = waves[i].xy;
    float bend = (i < 3 ? .80 : .38) * sin(dot(p, k) * waves[i].z + uTime * waves[i].w);
    xx += k.x * k.x * bend; yy += k.y * k.y * bend; xy += k.x * k.y * bend;
  }
  float fold = abs(xx * yy - xy * xy);
  float web = max(0., 1. - fold * 1.35);
  return web * web * web * .95 + .16 * smoothstep(1.3, .2, fold);
}

// Lines of a hexagonal pavement: distance to the border and a random value per column
vec2 columns(vec2 p) {
  float best = 1e9;
  vec4 frame = vec4(0., 0., 1., 0.);
  for (int i = 0; i < 4; i++) { float d = distance(p, uFrames[i].xy); if (d < best) { best = d; frame = uFrames[i]; } }
  p -= frame.xy;
  p = vec2(p.x * frame.z + p.y * frame.w, -p.x * frame.w + p.y * frame.z) / 56.;
  const vec2 step = vec2(1., 1.7320508);
  vec2 a = mod(p, step) - step * .5, b = mod(p - step * .5, step) - step * .5;
  vec2 g = dot(a, a) < dot(b, b) ? a : b, id = p - g;
  vec2 q = abs(g);
  return vec2(.5 - max(q.x, dot(q, vec2(.5, .8660254))), fract(sin(dot(floor(id * 2. + .5), vec2(12.9898, 78.233))) * 43758.5453));
}

// The colour of rock. deep: from 0 at the top of a wall to 1 at its foot; inside: how far from the edge, on top
void rock(int kind, vec2 p, float deep, float inside, vec2 out2, out vec3 tone, out vec3 shine, out vec2 bumps) {
  vec4 n = textureLod(uNoise, p / 760., level(760.)), m = textureLod(uNoise, p / 210. + .31, level(210.));
  bumps = (n.gb - .5) * .8 + (m.gb - .5) * .75;
  shine = vec3(0.);
  float mix1 = n.r * .6 + m.r * .4, grain = m.a;
  float layer = deep * 7. + n.r * 3. + inside * .02;
  if (kind == 1) { // Coral limestone, algae on top
    tone = mix(vec3(.40, .42, .30), vec3(.86, .78, .56), smoothstep(.32, .68, mix1));
    vec4 c = textureLod(uCells, p / 330., level(330.));
    float polyps = smoothstep(.02, .16, c.r);
    tone *= .78 + .26 * polyps;
    float weed = smoothstep(.5, .62, n.r + (m.r - .5) * .5) * (1. - deep * .8);
    tone = mix(tone, vec3(.16, .46, .34) * (.7 + .6 * m.r), weed * .75);
    tone = mix(tone, vec3(.86, .46, .42), smoothstep(.72, .78, c.g) * polyps * .5 * (1. - weed));
    bumps += (textureLod(uCells, p / 330. + vec2(.004, 0), level(330.)).r - c.r) * vec2(1.6, .8);
  } else if (kind == 2) { // Basalt columns
    vec2 c = columns(p);
    float border = smoothstep(.02, .075, c.x);
    tone = mix(vec3(.17, .16, .19), vec3(.40, .375, .39), c.y) * (.75 + .4 * mix1);
    tone *= mix(.42, 1., border);
    tone += vec3(.10, .09, .10) * smoothstep(.14, .075, c.x) * border;
    if (deep > 0.) tone *= .72 + .3 * step(.5, fract(deep * 5. + c.y * 3.));
    bumps = bumps * .35 + (c.y - .5) * .35;
  } else if (kind == 3) { // Ice
    float crack = textureLod(uCells, p / 420., level(420.)).r, fine = textureLod(uCells, p / 170. + .2, level(170.)).r;
    tone = mix(vec3(.30, .56, .72), vec3(.80, .93, .98), smoothstep(.3, .75, mix1));
    tone = mix(tone, vec3(.96, 1., 1.), smoothstep(.05, .0, crack) * .7 + smoothstep(.03, .0, fine) * .25);
    tone = mix(tone, vec3(.93, .97, 1.), smoothstep(22., 0., inside) * .45 * (1. - deep));
    tone = mix(tone, vec3(.10, .42, .62), deep * .7);
    shine = vec3(.05, .16, .22) * (1. - deep * .5);
    bumps *= .6;
  } else if (kind == 4) { // Black glass with veins of light
    tone = mix(vec3(.07, .06, .13), vec3(.27, .22, .42), smoothstep(.35, .75, mix1));
    float seam = textureLod(uCells, p / 520. + .13, level(520.)).r, pulse = .55 + .45 * sin(uTime * .8 - length(p) * .006 + n.r * 9.);
    vec3 light = mix(vec3(.15, .75, 1.), vec3(.75, .30, 1.), smoothstep(.4, .6, textureLod(uNoise, p / 1900., level(1900.)).r));
    shine = light * (smoothstep(.035, .0, seam) * .9 + smoothstep(.15, .0, seam) * .14) * pulse * (1. - deep * .6);
    shine += light * smoothstep(5., 0., inside) * .16 * (1. - step(.001, deep));
  } else if (kind == 5) { // White chalk in terraces
    float terrace = fract(inside / 17. + n.r * 3.);
    tone = mix(vec3(.58, .66, .62), vec3(.95, .95, .87), smoothstep(.25, .75, mix1));
    if (deep <= 0.) tone *= .86 + .2 * smoothstep(0., .35, terrace) - .16 * smoothstep(.85, 1., terrace);
    tone *= .9 + .16 * smoothstep(.35, .65, sin(layer * 6.) * .5 + .5);
    tone = mix(tone, vec3(.44, .72, .60), smoothstep(.62, .72, textureLod(uNoise, p / 380. + .6, level(380.)).r) * .45);
    shine = vec3(.02, .06, .05) * (1. - deep);
  } else if (kind == 6) { // Layered domes under purple mats
    float ring = sin(inside * .42 + m.r * 7.) * .5 + .5;
    tone = mix(vec3(.38, .30, .32), vec3(.70, .56, .54), ring * .7 + .3 * grain);
    float mat = smoothstep(4., 30., inside + (m.r - .5) * 30.) * (1. - step(.001, deep));
    tone = mix(tone, mix(vec3(.42, .16, .46), vec3(.72, .30, .60), m.r), mat * .78);
    tone = mix(tone, vec3(.28, .58, .42), smoothstep(.6, .7, n.r) * mat * .6);
    if (deep > 0.) tone *= .75 + .4 * smoothstep(.3, .7, sin(layer * 9.) * .5 + .5);
  } else if (kind == 7) { // Banded iron: rust and grey steel
    float bands = sin((deep > 0. ? layer * 5. : inside * .23 + n.r * 11.)) * .5 + .5;
    tone = mix(vec3(.62, .24, .12), vec3(.33, .33, .37), smoothstep(.42, .58, bands));
    tone = mix(tone, vec3(.82, .50, .22), smoothstep(.82, .95, bands) * .35 + smoothstep(.6, .75, m.r) * .18);
    tone *= .78 + .4 * mix1;
  } else if (kind == 8) { // The skin of a giant anemone: warts down its trunks, a violet spot on top
    if (deep > 0.) {
      float wart = max(textureLod(uCells, p / 300., level(300.)).b, textureLod(uCells, p.yx / 260. + .4, level(260.)).b);
      tone = mix(vec3(.72, .56, .60), vec3(.44, .32, .46), deep) * (.80 + .34 * smoothstep(.3, .7, sin(layer * 3.) * .5 + .5));
      tone = mix(tone, vec3(.98, .95, .90), wart * .75);
    } else {
      tone = mix(vec3(.90, .62, .60), vec3(1.18, .92, .72), smoothstep(0., 12., inside)) * (.96 + .05 * sin(inside * 1.9 + n.r * 4.));
      tone = mix(tone, vec3(.68, .31, .95), smoothstep(8., 25., inside + (m.r - .5) * 7.) * .9) * (1. - .30 * smoothstep(27., 38., inside));
      bumps = bumps * .35 + out2 * smoothstep(34., 0., inside) * 1.3;
      shine = vec3(.09, .03, .14) * smoothstep(12., 28., inside);
    }
  } else { // Grey-brown rubble of a crater
    tone = mix(vec3(.30, .28, .29), vec3(.64, .57, .49), smoothstep(.3, .72, mix1));
    float stone = textureLod(uCells, p / 280., level(280.)).g;
    tone *= .82 + .3 * stone;
    tone *= .9 + .14 * smoothstep(.3, .7, sin(layer * 7.) * .5 + .5);
    tone = mix(tone, vec3(.22, .17, .20), smoothstep(.62, .7, textureLod(uNoise, p / 300. + .5, level(300.)).r) * .5);
  }
  tone *= .88 + .24 * grain;
}

vec3 lights(vec2 p, float power) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < uLit; i++) {
    float f = max(0., 1. - distance(p, uLights[i].xy) / uLights[i].z);
    sum += uTints[i] * uLights[i].w * pow(f, power);
  }
  return sum;
}

// What lies between it and you: shafts of sunlight that stand still while you pass, the
// dark, kept off by whatever gives light, and the water closing in towards the edges
vec3 veil(vec3 color, vec3 glowing, vec2 s, vec3 water, float sun) {
  vec2 top = uCam + s;
  if (sun > .02) {
    float across = dot(top, vec2(.905, -.425)), downwards = dot(top, vec2(.425, .905));
    float beam = textureLod(uNoise, vec2(across / 2100. + uTime * .0011, downwards / 30000. + uTime * .0016), level(2100.)).r * .62 + textureLod(uNoise, vec2(across / 760. - uTime * .0016, .4 + downwards / 16000.), level(760.)).r * .38;
    float gate = smoothstep(.46, .66, textureLod(uNoise, top / 5200. + .23, level(5200.)).r + .08);
    beam = smoothstep(.50, .86, beam) * gate;
    color += (water * 1.3 + vec3(.05, .085, .075)) * beam * sun * .62;
  }
  if (uDark > .02) {
    float seen = 0.;
    for (int i = 0; i < uLit; i++) seen = max(seen, smoothstep(1.3, .4, distance(top, uLights[i].xy) / uLights[i].z) * min(1., uLights[i].w * 2.2));
    float hidden = uDark * (1. - seen);
    color = mix(color, vec3(.010, .007, .034) + glowing * .72, hidden);
  }
  float off = length(s / uView * vec2(1.0, .92)) * 1.42;
  color = mix(color, water * .34, smoothstep(.52, 1.18, off) * .74);
  return color + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
}
`;

  const PICTURE = SHARED + `
uniform vec4 uFalls[${MAX_FALLS}], uGiant, uGait; // Where sand runs over an edge, which way it falls, how wide. The giant: where, its heading; how long, its clock, how clear it is, which kind
uniform vec3 uGlow; // Its lights
uniform int uFalling;
out vec4 result;

// Sand running over the edge of a rock. rim: the closest point of the edge. x: how much of it there is, y: where along the edge
vec2 pouring(vec2 rim) {
  vec2 best = vec2(0.);
  for (int i = 0; i < uFalling; i++) {
    vec2 v = rim - uFalls[i].xy;
    float along = v.x * -sin(uFalls[i].z) + v.y * cos(uFalls[i].z), much = smoothstep(uFalls[i].w, uFalls[i].w * .55, abs(along)) * smoothstep(uFalls[i].w * 1.5, uFalls[i].w, length(v));
    if (much > best.x) best = vec2(much, along + uFalls[i].x);
  }
  return best;
}
// A curtain of it, tearing into threads further down. deep: how far it has fallen. x: how much covers the wall, y: grain
vec2 curtain(float much, float along, float deep) {
  float t = uTime * .42, down = sqrt(deep), broad = textureLod(uNoise, vec2(along / 260., t * .05), 1.).r, thread = textureLod(uNoise, vec2(along / 84. + .2, .3 + t * .03 + deep * .02), 0.).r, slim = textureLod(uNoise, vec2(along / 31., .7 + deep * .05 - t * .10), 0.).r;
  float run = textureLod(uNoise, vec2(along / 120., down * .36 - t * .62), 0.).r, fine = textureLod(uNoise, vec2(along / 44. + .5, down * .30 - t * .90), 0.).r;
  float shape = smoothstep(.0, .55, much * 1.25 + (broad - .5) * 1.1 + (thread - .5) * .8 - .34 - .16 * deep);
  float gaps = smoothstep(.40, .60, thread * .40 + slim * .35 + run * .25 + .12 * (1. - deep) * (1. - deep) - .10 * deep + (much - .7) * .12);
  return vec2(shape * mix(gaps, 1., .55 * (1. - down)) * (1. - .35 * deep), .50 + .75 * (run * .55 + fine * .75 + slim * .4 - .42));
}
vec3 sandOf(vec3 ground) { return mix(ground, vec3(1., .84, .58) * (.35 + .75 * dot(ground, vec3(.33))), .55) * 1.25; }

${Giants.SHAPES}
// Something huge, far below. x: how dark it makes the floor, y: its own lights, for where it is dark anyway
vec2 giant(vec2 q) {
  vec2 p = q - uGiant.xy;
  return giantOf(int(uGait.w), vec2(dot(p, uGiant.zw), dot(p, vec2(-uGiant.w, uGiant.z))) / uGait.x, uGait.y);
}

vec3 lava(vec2 p, float hot) {
  vec2 flow = vec2(uTime * .012, uTime * .005), bend = (textureLod(uNoise, p / 700. - flow * .6, level(700.)).gb - .5) * .16;
  float seam = textureLod(uCells, p / 520. + bend + flow, level(520.)).r, cloud = textureLod(uNoise, p / 330. + flow * 1.7, level(330.)).r;
  float crust = smoothstep(.03, .24, seam) * smoothstep(.28, .62, cloud);
  vec3 melt = mix(vec3(1., .30, .04), vec3(1., .82, .34), smoothstep(.35, .8, cloud) * smoothstep(.7, .95, hot));
  return mix(melt * 1.25, vec3(.20, .045, .02), crust * .86);
}

void main() {
  vec2 px = gl_FragCoord.xy / uPixels;
  px.y = uView.y - px.y;
  vec2 s = px - uView * .5, top = uCam + s, wander = wandering(top);
  vec4 w = land(top + wander, 0.), low = land(top + wander, 1.), high = land(top + wander, 2.), ember = land(top + wander, 3.);
  float sun = ember.a, drift = drifting(top);
  vec3 water = waterOf(w, drift);

  float d = field(top).r, solid = clamp(.5 - d * uPixels * .75, 0., 1.);
  vec3 color = vec3(0.), glowing = vec3(0.); // What shines by itself shows in the dark too

  if (solid < 1.) {
    // Look down along the walls until something is in the way
    float deep = 0., reach = length(s) * LEAN + SLOPE, gap = 1.;
    vec2 q = top;
    bool wall = false;
    if (field(uCam + s * (1. + LEAN * .5)).r < 88. || d < 88. || field(uCam + s * (1. + LEAN)).r < 88.) {
      for (int i = 0; i < 18; i++) {
        q = uCam + s * (1. + LEAN * deep);
        gap = field(q).r + (solid > 0. && i == 0 ? 1.5 : 0.) - deep * SLOPE;
        if (gap < .5 && deep > 0.) { wall = true; break; }
        deep += max(gap, 1.4) / reach;
        if (deep >= 1.) break;
      }
    }
    if (wall) {
      vec2 out2 = slopeAt(q), hotHere = field(q);
      vec3 tone, shine;
      vec2 bumps;
      rock(kindAt(q), q + vec2(deep * 90., deep * 260.), deep, 0., out2, tone, shine, bumps);
      vec3 n = normalize(vec3(out2 * 1.25 + bumps * .5, .34));
      float light = max(0., dot(n, SUN));
      tone *= mix(vec3(1.), water * 2.6 + .2, .35 + deep * .3);
      color = tone * (.26 + .86 * light) * (1. - deep * .42) + shine;
      glowing = shine;
      color += tone * lights(q, 1.6) * (1. - deep * .5);
      color += tone * caustics(q + deep * 80.) * sun * .5 * light * (1. - deep);
      color += vec3(1., .34, .07) * hotHere.g * hotHere.g * (.25 + .9 * deep) * (.4 + tone);
      if (uFalling > 0) {
        vec2 fall = pouring(q - out2 * deep * SLOPE);
        if (fall.x > .01) {
          vec2 sheet = curtain(fall.x, fall.y, deep);
          vec3 grains = sandOf(high.rgb), sand = grains * sheet.y * (.55 + .60 * light + .30 * sun) + grains * lights(q, 1.6);
          color = mix(color, sand, sheet.x * .95);
          float cloud = smoothstep(.45, 1., deep) * fall.x * smoothstep(.34, .66, textureLod(uNoise, q / 300. + vec2(0., -uTime * .012), 1.5).r);
          color = mix(color, grains * (.55 + .45 * sun), cloud * .6);
        }
      }
      color = mix(color, water, deep * (.30 + w.a * .55));
    } else {
      q = uCam + s * (1. + LEAN);
      vec2 f = field(q);
      vec4 a = textureLod(uNoise, q / 2700., 4.3), b = textureLod(uNoise, q / 900. + .37, 3.4), c = textureLod(uCells, q / 1100., level(1100.));
      float height = a.r * .68 + b.r * .32;
      vec2 slope = (a.gb - .5) * 5.2 + (b.gb - .5) * 1.7 + (textureLod(uNoise, q / 430. + .37, level(430.)).gb - .5) * .9 * high.a;
      // Sand in ripples, thinning out in places
      float along = dot(q, vec2(.83, .56)) * .19 + a.r * 30. + b.r * 5.;
      float sand = low.a * smoothstep(.40, .62, a.r + (c.a - .5) * .5);
      slope += vec2(.83, .56) * cos(along) * .15 * sand;
      vec3 ground = mix(low.rgb, high.rgb, smoothstep(.28, .74, height + (textureLod(uNoise, q / 900., level(900.)).a - .5) * .06));
      ground *= .94 + .09 * sin(along) * sand + .16 * (c.g - .5) * high.a;
      // Bare rock, cracked
      float patches = smoothstep(.45, .62, textureLod(uNoise, q / 1300. + .7, level(1300.)).r);
      float crack = smoothstep(.0, .055, c.r), fine = smoothstep(.0, .06, textureLod(uCells, q / 430. + .6, level(430.)).r);
      ground *= mix(1., (.42 + .58 * crack) * (.72 + .28 * fine), high.a);
      slope += (c.g - .5) * .5 * high.a;
      // Pebbles, with a little shade beside them
      float pebble = textureLod(uCells, q / 1250. + .2, level(1250.)).b * patches, shade = textureLod(uCells, (q + vec2(-6., -8.)) / 1250. + .2, level(1250.)).b * patches;
      ground = mix(ground * (1. - .38 * shade * (1. - pebble)), high.rgb * (.62 + .4 * b.r), pebble * .55);
      slope -= vec2(dFdx(pebble), -dFdy(pebble)) * uPixels * 2.2;

      // A cone of sand where some runs down, and dust above it
      float dust = 0.;
      if (uFalling > 0 && f.r < 86.) {
        vec2 out2 = slopeAt(q), fall = pouring(q - out2 * f.r);
        if (fall.x > .01) {
          float far = (f.r - SLOPE) / 58., heap = fall.x * smoothstep(1., .1, far + (b.r - .5) * .5);
          ground = mix(ground, sandOf(high.rgb) * (.88 + .08 * sin(f.r * .5 + a.r * 20.)), heap * .9);
          slope -= out2 * heap * (.50 + .25 * smoothstep(.0, .5, far));
          dust = fall.x * smoothstep(1.15, 0., far) * smoothstep(.30, .70, textureLod(uNoise, vec2(fall.y, f.r) / 330. - uTime * vec2(.004, .055), 1.5).r);
        }
      }

      float light = max(0., dot(normalize(vec3(slope * 1.5, 1.)), SUN)) * 1.5;
      // Rock keeps the light away
      float shadow = 1.;
      if (f.r < 89.) {
        float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(41.37, 289.1))) * 15731.743);
        for (int i = 0; i < 8; i++) {
          float far = (float(i) + .35 + jitter * .8) * 17.;
          shadow = min(shadow, clamp((field(q + normalize(SUN.xy) * far).r - SLOPE * (1. - far / 150.)) / (8. + far * .26) + .4, 0., 1.));
        }
        shadow = mix(shadow, 1., smoothstep(46., 88., f.r));
      }
      float nook = mix(.42, 1., smoothstep(SLOPE - 4., 84., f.r));
      vec3 lit = ground * (.42 + light * (.30 + .52 * sun) * mix(.45, 1., shadow)) * nook;
      lit += (ground * .9 + .05) * caustics(q) * sun * .78 * shadow * nook;
      lit += ground * lights(q, 1.7) * 1.9;
      // Embers in the cracks, here and there
      float live = smoothstep(.50, .72, textureLod(uNoise, q / 2600. + .11, level(2600.)).r + .10 * sin(uTime * .35 + q.x * .002)) * high.a;
      vec3 seams = ember.rgb * ((1. - smoothstep(.0, .05, c.r)) * 1.25 + (1. - smoothstep(.0, .24, c.r)) * .22) * live;
      lit += seams;
      glowing = seams * .6;
      lit = mix(lit, sandOf(high.rgb) * (.55 + .40 * sun), dust * .75);
      vec2 beast = uGait.z > 0. ? giant(q) * uGait.z : vec2(0.);
      float hidden = beast.x;
      if (hidden > 0.) {
        lit *= 1. - .66 * hidden;
        glowing *= 1. - .8 * hidden;
        w.a *= 1. - .30 * hidden;
      }
      color = mix(lit, water, clamp(w.a * (.82 + .36 * drift) - .25 * live * (1. - crack), 0., 1.));
      color *= 1. - .34 * hidden;
      vec3 lamps = uGlow * beast.y * smoothstep(.45, .05, sun) * .55;
      color += lamps;
      glowing += lamps;
      if (f.g > .01) {
        float edge = smoothstep(.62, .71, f.g);
        color += vec3(1., .33, .06) * f.g * f.g * .85 * (.25 + ground * 1.6);
        vec3 melt = lava(q, f.g);
        color = mix(color, melt, edge);
        glowing = mix(glowing, melt, edge);
      }
    }
    // Something of the glow hangs in the water
    float haze = field(top).g;
    color += vec3(1., .32, .08) * haze * haze * .10 + lights(top, 2.6) * .10;
  }

  if (solid > 0.) { // The top of the rock, level with the swimmers
    float inside = max(0., -d);
    vec3 tone, shine;
    vec2 bumps, out2 = slopeAt(top);
    rock(kindAt(top), top, 0., inside, out2, tone, shine, bumps);
    float bevel = exp(-inside / 9.);
    vec3 n = normalize(vec3(out2 * bevel * 1.5 + bumps * .85, 1.));
    float light = max(0., dot(n, SUN));
    tone = mix(tone, tone * (water * 3.2 + .25), .42);
    vec3 face = tone * (.30 + .72 * light) + shine;
    face += tone * caustics(top) * sun * .34;
    face += tone * lights(top, 1.6) * 1.1;
    face += (tone * .55 + .05) * smoothstep(3.6, .6, inside) * .55; // Its rim catches the light
    face *= mix(1., .86, smoothstep(20., 90., inside));
    if (uFalling > 0 && inside < 60.) { // Sand on its way to the edge
      vec2 fall = pouring(top + out2 * inside);
      float far = inside / 54., sheet = smoothstep(.0, .55, fall.x * 1.15 - far * .85 + (textureLod(uNoise, top / 330., 2.6).r - .5) * .9 - .06);
      if (sheet > .01) {
        float ripple = .92 + .10 * sin(inside * .62 + uTime * 2.2 + textureLod(uNoise, top / 260., level(260.)).r * 16.), run = textureLod(uNoise, vec2(fall.y / 120., inside * .011 + uTime * .10), 0.).r;
        face = mix(face, sandOf(high.rgb) * ripple * (.72 + .45 * run) * (.50 + .60 * light + .25 * sun), sheet * .9);
      }
    }
    color = mix(color, face, solid);
    glowing = mix(glowing, shine, solid);
  }

  result = vec4(veil(color, glowing, s, water, sun), 1.);
}`;

  let gl = null, board = null, program = null, at = {}, textures = {}, quality = 0;
  let starting = null; // Programs the graphics card is still working on: { maker, picture }
  // isReady: all there is to see at the start can be drawn, or nothing ever will be
  // lacks: something that is in view isn't there yet, so it is still missing in the picture
  const api = { get lacks() { return api.on && Minerals.lacks; }, get isReady() { return !starting && (!api.on || !Minerals.isBusy()); }, on: false, life: 0, LEAN, SLOPE, SHARED, MAX_FALLS, prepare, draw, init, resize, get quality() { return QUALITY[quality]; }, get board() { return board; } };

  // The graphics card builds them in the background. Asking how it went would make everything wait
  function build(fragment) {
    const p = gl.createProgram();
    p.parts = [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]].map(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(p, shader);
      return shader;
    });
    gl.linkProgram(p);
    return p;
  }
  function isBuilt(p) {
    const sooner = gl.getExtension('KHR_parallel_shader_compile');
    return !sooner || gl.getProgramParameter(p, sooner.COMPLETION_STATUS_KHR);
  }
  function check(p) {
    if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
    throw new Error(gl.getProgramInfoLog(p) || p.parts.map(s => gl.getShaderInfoLog(s)).join(' ') || 'program');
  }

  // Where a program takes in what all of them share, and handing it over each frame
  function socketsOf(p) {
    const at = {};
    gl.useProgram(p);
    for (const name of ['uView', 'uCam', 'uPixels', 'uTime', 'uDark', 'uLights', 'uTints', 'uFrames', 'uLit']) at[name] = gl.getUniformLocation(p, name);
    ['uField', 'uKind', 'uNoise', 'uCells', 'uLand'].forEach((name, i) => gl.uniform1i(gl.getUniformLocation(p, name), i));
    return at;
  }
  function share(p, at) {
    gl.useProgram(p);
    gl.uniform2f(at.uView, view.width, view.height);
    gl.uniform2f(at.uCam, camera.x, camera.y);
    gl.uniform1f(at.uPixels, board.width / view.width);
    gl.uniform1f(at.uTime, performance.now() / 1000 % 20000);
    gl.uniform1f(at.uDark, dark);
    gl.uniform1i(at.uLit, lit);
    gl.uniform4fv(at.uLights, places);
    gl.uniform3fv(at.uTints, tints);
    gl.uniform4fv(at.uFrames, frames);
  }
  Object.assign(api, { socketsOf, share });

  function texture(unit, target, filter, make) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, t);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
    make();
    return t;
  }

  function init() {
    if (!board) {
      board = document.createElement('canvas');
      board.id = 'seaCanvas';
      canvas.before(board);
      board.addEventListener('webglcontextlost', (e) => { e.preventDefault(); api.on = false; });
      board.addEventListener('webglcontextrestored', setUp);
    }
    setUp();
  }

  // Whatever was given to the graphics card before is gone. `life` tells the others so
  function setUp() {
    api.life++;
    api.on = false;
    starting = null;
    board.style.display = 'none';
    gl = board.getContext('webgl2', { alpha: false, antialias: false, depth: true, powerPreference: 'high-performance' });
    if (!gl || gl.isContextLost()) return;
    starting = { maker: build(NOISE), picture: build(PICTURE) };
    Minerals.setUp(gl);
  }
  // Once the programs are there. Asked for with every picture
  function finish() {
    if (!isBuilt(starting.maker) || !isBuilt(starting.picture)) return;
    const { maker, picture } = starting;
    starting = null;
    try {
      const corners = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      // The noise is drawn by the graphics card itself
      const frame = gl.createFramebuffer();
      check(maker);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.useProgram(maker);
      gl.viewport(0, 0, 512, 512);
      ['noise', 'cells'].forEach((name, i) => {
        textures[name] = texture(2 + i, gl.TEXTURE_2D, gl.LINEAR, () => gl.texStorage2D(gl.TEXTURE_2D, 10, gl.RGBA8, 512, 512));
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[name], 0);
        gl.uniform1f(gl.getUniformLocation(maker, 'uWhich'), i);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      textures.field = texture(0, gl.TEXTURE_2D, gl.LINEAR, () => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG16F, FIELD, FIELD));
      textures.kind = texture(1, gl.TEXTURE_2D, gl.NEAREST, () => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, FIELD, FIELD));
      textures.land = texture(4, gl.TEXTURE_2D_ARRAY, gl.LINEAR, () => gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, LAND, LAND, 4));
      pieces.clear();
      tiles.fill(null);

      program = check(picture);
      at = socketsOf(program);
      for (const name of ['uFalls', 'uFalling', 'uGiant', 'uGait', 'uGlow']) at[name] = gl.getUniformLocation(program, name);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      api.on = true;
      resize();
    } catch (error) {
      console.warn('No WebGL sea:', error.message);
      api.on = false;
    }
    board.style.display = api.on ? '' : 'none';
  }

  function resize() {
    if (!api.on) return;
    const scale = QUALITY[quality] === 1.5 ? Math.min(1.5, view.dpr) : Math.min(QUALITY[quality], view.dpr);
    board.width = Math.max(1, Math.round(view.screenWidth * scale));
    board.height = Math.max(1, Math.round(view.screenHeight * scale));
    board.style.width = view.screenWidth + 'px';
    board.style.height = view.screenHeight + 'px';
  }

  // ---------- Rock on its way to the graphics card ----------
  const PIECE = Terrain.CHUNK, SIDE = PIECE / Terrain.STEP, ROUND = FIELD / SIDE;
  const pieces = new Map();    // place in the texture → which piece of terrain is there
  const distances = new Float32Array(SIDE * SIDE * 2), kinds = new Uint8Array(SIDE * SIDE);
  const wrap = (v, n) => ((v % n) + n) % n;

  function upload(cx, cy, chunk) {
    for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
      const from = j * Terrain.N + i, to = j * SIDE + i;
      distances[to * 2] = chunk ? chunk.d[from] : Terrain.FAR;
      distances[to * 2 + 1] = chunk ? chunk.glow[from] / 255 : 0;
      kinds[to] = chunk ? chunk.style[from] + 1 : 0;
    }
    const x = wrap(cx, ROUND) * SIDE, y = wrap(cy, ROUND) * SIDE;
    gl.activeTexture(gl.TEXTURE0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, SIDE, SIDE, gl.RG, gl.FLOAT, distances);
    gl.activeTexture(gl.TEXTURE1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, SIDE, SIDE, gl.RED, gl.UNSIGNED_BYTE, kinds);
  }

  function bringRock() {
    const halfW = view.width / 2 * (1 + LEAN) + 60, halfH = view.height / 2 * (1 + LEAN) + 60;
    const wanted = [];
    const look = (margin, now) => {
      for (let cx = Math.floor((camera.x - halfW - margin) / PIECE); cx <= Math.floor((camera.x + halfW + margin) / PIECE); cx++) {
        for (let cy = Math.floor((camera.y - halfH - margin) / PIECE); cy <= Math.floor((camera.y + halfH + margin) / PIECE); cy++) {
          const slot = wrap(cx, ROUND) * ROUND + wrap(cy, ROUND), key = cx + ',' + cy;
          if (pieces.get(slot) !== key) wanted.push({ cx, cy, slot, key, now });
        }
      }
    };
    look(0, true);
    look(420, false);
    // All that is in view, and one piece ahead per frame
    let ahead = 1;
    for (const p of wanted) {
      if (pieces.get(p.slot) === p.key || (!p.now && ahead-- <= 0)) continue;
      upload(p.cx, p.cy, Terrain.chunkAt(p.cx, p.cy));
      pieces.set(p.slot, p.key);
    }
  }

  // ---------- The colours of the biomes ----------
  const tiles = new Array(LAND * LAND).fill(null);
  const texel = new Uint8Array(4);
  function bringLand() {
    const halfW = view.width / 2 * (1 + LEAN) + 700, halfH = view.height / 2 * (1 + LEAN) + 700;
    gl.activeTexture(gl.TEXTURE4);
    for (let tx = Math.floor((camera.x - halfW) / LAND_TILE); tx <= Math.floor((camera.x + halfW) / LAND_TILE); tx++) {
      for (let ty = Math.floor((camera.y - halfH) / LAND_TILE); ty <= Math.floor((camera.y + halfH) / LAND_TILE); ty++) {
        const x = wrap(tx, LAND), y = wrap(ty, LAND), key = tx + ',' + ty;
        if (tiles[y * LAND + x] === key) continue;
        tiles[y * LAND + x] = key;
        const mix = Biomes.mixAt((tx + 0.5) * LAND_TILE, (ty + 0.5) * LAND_TILE);
        const layers = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
        for (const id in mix) {
          const look = LOOK[id], share = mix[id];
          [[Biomes.BIOMES[id].water, look.fog], [look.low, look.ripple], [look.high, look.crack], [look.glow, look.sun]].forEach(([rgb, extra], l) => {
            for (let i = 0; i < 3; i++) layers[l][i] += rgb[i] * share;
            layers[l][3] += extra * 255 * share;
          });
        }
        layers.forEach((v, l) => {
          for (let i = 0; i < 4; i++) texel[i] = v[i];
          gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, l, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, texel);
        });
      }
    }
  }

  // ---------- What shines ----------
  const places = new Float32Array(MAX_LIGHTS * 4), tints = new Float32Array(MAX_LIGHTS * 3), frames = new Float32Array(16);
  let dark = 0, lit = 0;
  function bringLights(t) {
    const range = Math.max(view.width, view.height) / 2 + 420, found = [];
    const add = (thing, radius, strength, r, g, b) => found.push({ x: thing.renderX ?? thing.x, y: thing.renderY ?? thing.y, radius, strength, r, g, b });
    dark = Biomes.valueAt('dark', camera.x, camera.y);
    for (const l of Landmarks.landmarksNear(camera.x, camera.y, range)) {
      if (l.kind === 'vent') add(l, 430, 0.95 + Math.sin(t * 1.3 + l.seed) * 0.08, 1, 0.45, 0.14);
      else if (l.kind === 'soup') add(l, 420, 0.7 + Math.sin(t * 0.9 + l.seed) * 0.08, 0.62, 0.45, 1);
      else if (l.kind === 'reef') add(l, 300, 0.22, 0.35, 0.95, 0.6);
    }
    for (const h of Terrain.heartsNear(camera.x, camera.y, range)) add(h, 330, 0.55 + Math.sin(t * 1.7) * 0.1, 0.5, 1, 0.85);
    for (const { thing, reach, strength, floor } of Wildlife.lights()) if (floor) add(thing, reach * 2, strength * (0.2 + dark * 0.4), ...floor);
    // Your creatures shed some light of their own
    for (const tad of myTadpoles.slice(0, 4)) if (!isCarried(tad)) add(tad, 300, 0.14 + dark * 0.5, 0.6, 0.85, 1);
    const near = (l) => Math.hypot(l.x - camera.x, l.y - camera.y);
    found.sort((a, b) => near(a) - near(b)).splice(MAX_LIGHTS);
    found.forEach((l, i) => {
      places.set([l.x, l.y, l.radius, l.strength], i * 4);
      tints.set([l.r, l.g, l.b], i * 3);
    });
    lit = found.length;
    // Which way the basalt columns stand
    frames.fill(0);
    Terrain.structuresNear(camera.x, camera.y, range + 300).filter(s => s.kind === 'causeway').slice(0, 4).forEach((s, i) => frames.set([s.x, s.y, Math.cos(s.turn || 0), Math.sin(s.turn || 0)], i * 4));
  }

  // ---------- Drawing ----------
  const spots = new Float32Array(MAX_FALLS * 4);
  // Less sharp where the computer can't keep up. After a while without trouble it tries again
  let slowFrames = 0, frameCount = 0, lastAt = 0, calm = 0, patience = 12, isTrying = false;
  function mindSpeed(now) {
    const took = now - lastAt;
    lastAt = now;
    if (took > 250 || document.hidden || !Loading.isOver) return; // Was away, or everything is still getting ready
    frameCount++;
    if (took > 24) slowFrames++;
    if (frameCount < 90) return;
    calm = slowFrames < 5 ? calm + 1 : 0;
    if (slowFrames > 45 && quality < QUALITY.length - 1) {
      do quality++; while (quality < QUALITY.length - 1 && QUALITY[quality] >= view.dpr);
      if (isTrying) patience = Math.min(400, patience * 2);
      isTrying = false;
      resize();
    } else if (quality && calm >= patience) {
      quality--;
      calm = 0;
      isTrying = true;
      resize();
    }
    frameCount = slowFrames = 0;
  }

  // Takes in what the graphics card has got ready
  function prepare() {
    if (starting) finish();
    if (api.on) Minerals.prepare();
  }
  function draw() {
    prepare();
    if (!api.on) return false;
    const now = performance.now(), t = now / 1000;
    mindSpeed(now);
    bringRock();
    bringLand();
    bringLights(t);
    gl.viewport(0, 0, board.width, board.height);
    share(program, at);
    const { falls, giant } = Scenery.inFloor();
    gl.uniform1i(at.uFalling, falls.length);
    falls.forEach((f, i) => spots.set([f.x, f.y, f.angle, f.wide], i * 4));
    gl.uniform4fv(at.uFalls, spots);
    if (giant) {
      gl.uniform4f(at.uGiant, giant.x, giant.y, giant.dx, giant.dy);
      gl.uniform3fv(at.uGlow, Giants.KINDS[giant.kind].glow);
    }
    gl.uniform4f(at.uGait, giant?.size || 0, giant?.gait || 0, giant?.seen || 0, giant?.kind || 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    Minerals.draw(t);
    return true;
  }

  return api;
})();

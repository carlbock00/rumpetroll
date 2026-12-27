// Crystals, stones, reef domes, vents and nests as solid things: drawn into the
// sea right after the rock, in the same light, and seen from the same point high
// above. Most stand on an outcrop that reaches up from the floor. What is where, and
// whether it still stands, comes from landmarks.js and items.js; those also draw a
// flat version of everything where this can't run. Loaded before game.js.
const Minerals = (() => {
  const DEPTH = 110;               // From the swimmers down to the floor
  const EYE = DEPTH / Sea.LEAN;    // From the swimmers up to the eye
  const MAX_PARTS = 14;            // Crystals, holes, towers or bubbles of one thing
  const LEANING = 0.66, EGG = 0.90, HINGE = 1.12; // The halves of a geode: how far they lean apart, how large, and how far down they touch

  // ---------- Shaders ----------
  // A box on the screen that holds the whole thing
  const BOX = `#version 300 es
uniform highp vec2 uView;
uniform vec4 uBox;
uniform vec2 uAxis;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec2 p = uBox.xy + uAxis * c.x * uBox.z + vec2(-uAxis.y, uAxis.x) * c.y * uBox.w;
  gl_Position = vec4(p / uView * vec2(2., -2.), 0., 1.);
}`;

  // Places are given from the middle of the thing: x and y as in the world, z up from the swimmers
  const HEAD = `
uniform vec4 uThing;                     // Where it is, its radius, a number of its own
uniform vec4 uHow;                       // How far it has sunk, light of a fresh hit, the rock around here, how high it reaches
uniform vec4 uStand;                     // The outcrop under it: how wide on top, how high, how wide at the foot. 0 = none
uniform vec4 uPart[${MAX_PARTS}], uMore[${MAX_PARTS}];
uniform int uParts;
uniform vec3 uTone, uTone2, uGlow, uStain;
uniform vec4 uCut;                       // Crystals: how blunt the tip is, share of it cut off, flatness, how clear
uniform vec4 uFace;                      // How they shine: mirror, gloss, own light, stain on the rock
out vec4 result;

const float DEPTH = ${DEPTH.toFixed(1)}, EYE = DEPTH / LEAN, PI = 3.14159265;
vec2 here;                               // This pixel, from the middle of the view
vec3 water, eye, ray;
float fog, sun;

void lookAround() {
  here = vec2(gl_FragCoord.x, -gl_FragCoord.y) / uPixels + vec2(-.5, .5) * uView;
  vec2 top = uCam + here, wander = wandering(top);
  vec4 w = land(top + wander, 0.);
  water = waterOf(w, drifting(top));
  fog = w.a;
  sun = land(top + wander, 3.).a;
  eye = vec3(uCam - uThing.xy, EYE + uHow.x);
  ray = normalize(vec3(here, -EYE));
}
float deepOf(vec3 p) { return clamp((uHow.x - p.z) / DEPTH, 0., 1.); }

float dice(float n) { return fract(sin(n * 12.9898 + uThing.w * 78.233) * 43758.5453); }
float blend(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float carve(float a, float b, float k) { return -blend(-a, -b, k); }
// Soft lumps, about one unit high
float lumps(vec3 p) {
  p += uThing.w * .37;
  return (sin(p.x + 1.7 * cos(p.y * .8)) * sin(p.y * 1.1 + p.z * .7) + sin(p.z * 1.2 + 1.4 * cos(p.x * .9 - p.y * .4)) * .6) * .62;
}
vec3 dice3(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
// Small round holes: how deep in one this is, and the way to its middle
float pocks(vec3 p, out vec3 way) {
  vec3 c = floor(p - .5);
  float deepest = 0.;
  way = vec3(0.);
  for (int i = 0; i < 8; i++) {
    vec3 g = c + vec3(i & 1, (i >> 1) & 1, i >> 2), r = dice3(g + uThing.w + 40.), v = p - g - .25 - .5 * r.yzx;
    float d = length(v) / (.24 + .30 * r.x), k = 1. - d * d;
    if (k > deepest) { deepest = k; way = -v / (.24 + .30 * r.x); }
  }
  return deepest;
}
// A flat texture on a round thing
vec2 unfold(vec3 p, vec3 n) { vec3 a = abs(n); return a.z > a.x && a.z > a.y ? p.xy : a.x > a.y ? p.yz + 50. : p.xz + 90.; }

// An outcrop of the rock around here, growing wider towards its foot
float stand(vec3 p) {
  float a = atan(p.y, p.x), deep = (uStand.y - p.z) / (uStand.y + DEPTH), id = uThing.w;
  float wide = mix(uStand.x, uStand.z, deep * deep * .5 + deep * .5);
  wide *= 1. + .10 * sin(a * 3. + id) + .06 * sin(a * 5. - id * 1.7 + p.z * .05) + .045 * sin(p.z * .15 + 2. * sin(a * 2. + id));
  return carve((length(p.xy) - wide) * .8, p.z - uStand.y - 1.8 * lumps(p * .22), 7.);
}

// Has the main picture rock in front of something this deep?
bool behindRock(float deep) {
  float d = field(uCam + here).r;
  if (d < 0.) return deep > .02;
  if (deep < .03 || (d > 88. && field(uCam + here * (1. + LEAN * deep)).r > 88. && field(uCam + here * (1. + LEAN * deep * .5)).r > 88.)) return false;
  float at = 0., reach = length(here) * LEAN + SLOPE;
  for (int i = 0; i < 12; i++) {
    float gap = field(uCam + here * (1. + LEAN * at)).r - at * SLOPE;
    if (gap < .5 && at > 0.) return at < deep - .03;
    at += max(gap, 1.4) / reach;
    if (at >= deep) return false;
  }
  return false;
}
// Sunlight that the great structures leave for something at this place and depth
float pastRock(vec2 q, float deep) {
  float d = field(q).r, light = 1.;
  if (deep < .02 || d > 88.) return 1.;
  for (int i = 0; i < 4; i++) {
    float far = deep * 150. * (float(i) + .5) / 4.;
    light = min(light, clamp((field(q + normalize(SUN.xy) * far).r - SLOPE * (deep - far / 150.)) / (8. + far * .26) + .4, 0., 1.));
  }
  return mix(light, 1., smoothstep(46., 88., d));
}

// Light and water on something at p. open: how much of the water around it it sees
vec3 inSea(vec3 p, vec3 n, vec3 tone, vec3 shine, float open, float shadow) {
  float deep = deepOf(p);
  vec2 q = uThing.xy + p.xy;
  tone = mix(tone, tone * (water * 3.1 + .25), .34 + deep * .3);
  float light = max(0., dot(n, SUN)) * shadow * pastRock(q, deep);
  vec3 color = tone * ((.21 + .13 * n.z) * open + .92 * light) * (1. - deep * .42);
  color += tone * caustics(q + deep * 80.) * sun * .55 * light * (1. - deep);
  color += tone * (water * 1.6 + .12) * max(0., dot(n, vec3(.62, .55, -.10))) * (.25 + .75 * open) * .62 * (1. - deep * .3);
  color += tone * lights(q, 1.6) * (1. - deep * .5) * (.35 + .65 * open) * 1.1;
  color += (tone * .5 + water * .7) * pow(1. - max(0., dot(n, -ray)), 3.) * .34 * open * (1. - deep);
  color = color * (1. + uHow.y) + shine;
  return mix(color, water, deep * (.30 + fog * .55));
}
// The dark hides them less than the rock: they are there to be found
vec4 seen(vec3 color, vec3 shine, float cover) { return vec4(veil(color, shine + color * .62, here, water, sun), 1.) * cover; }
`;

  // For things whose surface is found step by step. `map` is the distance to it
  const STEPS = `
float map(vec3 p);
float scale = 1.;                        // \`map\` keeps its steps short: by how much
vec3 normalAt(vec3 p, float e) {
  const vec2 k = vec2(1., -1.);
  vec3 n = k.xyy * map(p + k.xyy * e) + k.yyx * map(p + k.yyx * e) + k.yxy * map(p + k.yxy * e) + k.xxx * map(p + k.xxx * e);
  scale = clamp(length(n) / (4. * e), .25, 1.);
  return normalize(n);
}
float openAt(vec3 p, vec3 n) {
  float shut = 0.;
  for (int i = 1; i <= 3; i++) { float h = float(i * i) * 1.7; shut += max(0., h - map(p + n * h) / scale) / h * (.62 - .14 * float(i)); }
  return clamp(1. - shut, .12, 1.);
}
float sunAt(vec3 p) {
  float t = 2.2, light = 1.;
  for (int i = 0; i < 9; i++) {
    float d = map(p + SUN * t) / scale;
    light = min(light, .5 + d / (t * .22 + 1.));
    if (light < .02 || t > 60.) break;
    t += clamp(d, 2.4, 11.);
  }
  return smoothstep(.05, .95, light);
}
// The floor of the sea as the main picture paints it (see sea.js), for what bends it
vec3 floorTone(vec2 q, out vec2 bumps) {
  vec2 at = uCam + here + wandering(uCam + here);
  vec4 a = textureLod(uNoise, q / 2700., 4.3), b = textureLod(uNoise, q / 900. + .37, 3.4), high = land(at, 2.);
  bumps = ((a.gb - .5) * 5.2 + (b.gb - .5) * 1.7) * 1.5;
  return mix(land(at, 1.).rgb, high.rgb, smoothstep(.28, .74, a.r * .68 + b.r * .32));
}
vec3 floorLit(vec2 q, vec3 ground, vec2 slope, float shadow, float nook) {
  float light = max(0., dot(normalize(vec3(slope, 1.)), SUN)) * 1.5;
  vec3 lit = ground * (.42 + light * (.30 + .52 * sun) * mix(.45, 1., shadow)) * nook + (ground * .9 + .05) * caustics(q) * sun * .78 * shadow * nook + ground * lights(q, 1.7) * 1.9;
  return mix(lit * (1. + uHow.y * .4), water, clamp(fog * (.82 + .36 * drifting(uCam + here)), 0., 1.));
}
// Follows the ray to the surface. Returns how much of this pixel it covers. On its way it may
// brush past an edge that stands in front: where that is, and how much of the pixel it covers
float edge = 0., edgeAt = 0.;
float follow(out float t) {
  float end = (EYE + DEPTH + 1.) / -ray.z, near = 1e9, at;
  t = at = (EYE + uHow.x - uHow.w) / -ray.z;
  for (int i = 0; i < 48; i++) {
    float w = t / (EYE * uPixels), d = map(eye + ray * t) / w;
    if (d < .4) return 1.;
    if (d < near) { near = d; at = t; }
    else if (near < 1.2 && d > near + 1.5) {
      if (1.2 - near > edge) { edge = 1.2 - near; edgeAt = at; }
      near = 1e9;
    }
    t += d * w;
    if (t > end) break;
  }
  if (edge > 1.2 - near) { near = 1.2 - edge; at = edgeAt; edge = 0.; }
  t = at;
  return clamp(1.2 - near, 0., 1.);
}
// The outcrop: the rock of this place, stained by what grows on it
vec3 standColor(vec3 p, vec3 n, vec3 stain, float stained) {
  float deep = deepOf(p), open = openAt(p, n);
  vec2 q = uThing.xy + p.xy;
  vec3 tone, shine;
  vec2 bumps;
  rock(int(uHow.z + .5), q + vec2(deep * 90., deep * 260.), max(.002, deep * smoothstep(.95, .5, n.z)), 12., n.xy, tone, shine, bumps);
  float patchy = textureLod(uNoise, q / 90. + .2, level(90.)).r + .2 * lumps(p * .3);
  tone = mix(tone, stain * (.75 + .5 * patchy), smoothstep(.36, .60, patchy + stained - .5) * smoothstep(46., 4., uStand.y - p.z) * step(.001, stained));
  float light = sunAt(p + n);
  n = normalize(vec3(n.xy * 1.2 + bumps * .8, n.z + .36));
  open = mix(.55, 1.35, open) * mix(.55, 1., smoothstep(1., .7, deep)); // Darker down at the foot
  return inSea(p, n, tone * 1.12, shine * .5, open, light);
}
`;
  const FOLLOW = `
void main() {
  lookAround();
  float t, cover = follow(t);
  if (cover <= 0.) discard;
  vec3 p = eye + ray * t;
  if (behindRock(deepOf(p))) discard;
  vec3 shine = vec3(0.), color = colorAt(p, normalAt(p, .7), shine);
  if (edge > .04) {
    vec3 q = eye + ray * edgeAt, shine2 = vec3(0.), color2 = colorAt(q, normalAt(q, .7), shine2);
    color = mix(color, color2, min(1., edge));
    shine = mix(shine, shine2, min(1., edge));
  }
  result = seen(color, shine, cover);
}`;

  // Crystals: columns with a pointed end, or cubes (sides = 0). Their faces are flat,
  // so where a ray enters and leaves them can be worked out exactly
  const GEMS = (sides) => `
vec3 frameU, frameV, frameW;
float tall, wide;
void frame(int i) {
  tall = length(uMore[i].xyz);
  wide = uPart[i].w;
  frameW = uMore[i].xyz / tall;
  vec3 side = abs(frameW.z) < .995 ? normalize(vec3(-frameW.y, frameW.x, 0.)) : vec3(1., 0., 0.), other = cross(frameW, side);
  frameU = side * cos(uMore[i].w) + other * sin(uMore[i].w);
  frameV = cross(frameW, frameU);
}
vec3 inFrame(vec3 p) { return vec3(dot(p, frameU), dot(p, frameV), dot(p, frameW)); }
vec3 fromFrame(vec3 n) { return frameU * n.x + frameV * n.y + frameW * n.z; }

float t0, t1;                            // Where the ray enters and leaves, and the faces it goes through
vec3 in0, out1;
void face(vec3 n, float far, vec3 o, vec3 d) {
  float q = far - dot(n, o), r = dot(n, d);
  q /= r;
  if (r < 0.) { if (q > t0) { t0 = q; in0 = n; } }
  else if (q < t1) { t1 = q; out1 = n; }
}
#define NEXT(e) d = e; if (d < first) { second = first; first = d; } else second = min(second, d);
${sides ? `
void faces(vec3 o, vec3 d) {
  t0 = -1e5; t1 = 1e5;
  for (int k = 0; k < ${sides}; k++) {
    float a = float(k) * PI / ${sides}., w = k == 0 ? wide * uCut.z : wide;
    vec3 f = vec3(cos(a), sin(a), 0.), tip = normalize(vec3(f.xy, uCut.x));
    face(f, w, o, d);
    face(-f, w, o, d);
    face(tip, tip.z * tall, o, d);
    face(vec3(-tip.xy, tip.z), tip.z * tall, o, d);
  }
  face(vec3(0., 0., 1.), tall * (1. - uCut.y), o, d);
  face(vec3(0., 0., -1.), 0., o, d);
}
float rimAt(vec3 o) { // How far the closest neighbouring face is
  float first = 1e9, second = 1e9, d, l = length(vec2(1., uCut.x));
  for (int k = 0; k < ${sides}; k++) {
    float a = float(k) * PI / ${sides}., w = k == 0 ? wide * uCut.z : wide, s = dot(vec2(cos(a), sin(a)), o.xy);
    NEXT(w - s) NEXT(w + s) NEXT((uCut.x * (tall - o.z) - s) / l) NEXT((uCut.x * (tall - o.z) + s) / l)
  }
  NEXT(tall * (1. - uCut.y) - o.z)
  return second;
}
vec3 lowEnd(int i) { return uPart[i].xyz; }` : `
void faces(vec3 o, vec3 d) {
  t0 = -1e5; t1 = 1e5;
  face(vec3(1., 0., 0.), wide, o, d); face(vec3(-1., 0., 0.), wide, o, d);
  face(vec3(0., 1., 0.), wide, o, d); face(vec3(0., -1., 0.), wide, o, d);
  face(vec3(0., 0., 1.), tall * .5, o, d); face(vec3(0., 0., -1.), tall * .5, o, d);
}
float rimAt(vec3 o) {
  vec3 q = vec3(wide, wide, tall * .5) - abs(o);
  float first = 1e9, second = 1e9, d;
  NEXT(q.x) NEXT(q.y) NEXT(q.z)
  return second;
}
vec3 lowEnd(int i) { return uPart[i].xyz - uMore[i].xyz * .5; }`}
bool through(int i, vec3 o, vec3 d) {
  frame(i);
  faces(inFrame(o - uPart[i].xyz), inFrame(d));
  return t0 < t1 && t1 > 0.;
}
// The shade crystals throw on each other and on the rock: how close the sunbeam passes them
float gemShade(vec3 p, int skip) {
  float light = 1.;
  for (int i = 0; i < uParts; i++) {
    if (i == skip) continue;
    vec3 axis = uMore[i].xyz, d = p - lowEnd(i);
    float a = dot(axis, axis), b = dot(axis, SUN), e = dot(axis, d), f = dot(SUN, d);
    float along = clamp((e - b * f) / max(a - b * b, .001), 0., 1.), up = along * b - f;
    if (up > .5) light = min(light, smoothstep(uPart[i].w * .5, uPart[i].w * 1.4 + up * .1, length(d + SUN * up - axis * along)));
  }
  return light;
}

vec3 gemColor(int i, vec3 p, out vec3 shine) { // After through()
  vec3 o = inFrame(p - uPart[i].xyz), n = fromFrame(in0), face0 = in0;
  float rim = rimAt(o), along = clamp(dot(p - lowEnd(i), frameW) / tall, 0., 1.), own = dice(float(i) + 3.);
  float px = 1. / uPixels, shadow = mix(.4, 1., gemShade(p + n, i)), gleam = max(0., dot(reflect(ray, n), SUN));
  vec3 color;
  shine = vec3(0.);
  if (uFace.x > .5) { // Metal: it shows the water above it, in fine lines
    float cut = .5 + .5 * sin((abs(face0.z) > .5 ? o.x : o.z) * 1.5 + own * 9.);
    vec3 bent = normalize(n + (textureLod(uNoise, o.xy * .009 + o.z * .012 + own, 3.).gbr - .5) * .55 + frameW * (cut - .5) * .05), back = reflect(ray, bent);
    float sky = smoothstep(-.35, .95, back.z), glare = textureLod(uNoise, back.xy * .20 + (o.xy + o.z) * .0035 + own * .3, 3.).r;
    vec3 mirrored = mix(vec3(.07, .045, .035), water * 1.4 + vec3(.62, .58, .48), sky * (.25 + 1.25 * smoothstep(.34, .66, glare)));
    mirrored += vec3(1., .95, .8) * pow(max(0., dot(back, SUN)), 9.) * 1.7 * (.3 + .7 * shadow);
    color = mirrored * mix(uTone2, uTone, .5 + .5 * n.z) * (.90 + .12 * cut) * mix(.55, 1., shadow);
    color += uTone * lights(uThing.xy + p.xy, 1.6) * .9;
    color += uTone * smoothstep(1.5 * px + .5, 0., rim) * .4;
    color += uTone * caustics(uThing.xy + p.xy) * sun * .5 * max(0., n.z);
    color = mix(color, color * (water * 2. + .4), .25) * (1. + uHow.y);
    return mix(color, water, deepOf(p) * (.30 + fog * .55));
  }
  // Clear: light goes in at one face and comes back from the far ones
  vec3 inside = inFrame(refract(ray, n, 1. / 1.42));
  faces(o + inside * .01, inside);
  vec3 far = fromFrame(out1);
  float thick = clamp(t1 / (uThing.z * .9), 0., 1.), back = rimAt(o + inside * t1);
  float lit = .5 + .5 * dot(far, normalize(vec3(.50, .62, -.35))); // Sun coming in through the far side
  float haze = textureLod(uNoise, (o.xy + o.z * vec2(.7, .4)) / 70. + own, level(70.)).r;
  float clear = clamp(.10 + .55 * lit * (.4 + .6 * shadow) + .42 * along - .30 * thick + (haze - .5) * .6, 0., 1.);
  vec3 tone = mix(uTone2, uTone, clear) * (.88 + .24 * own);
  tone += uTone * smoothstep(2.2, 0., back) * .22 * uCut.w;                                // Far edges, seen through it
  color = inSea(p, n, tone, vec3(0.), .55 + .45 * along, shadow);
  float up = 1. - deepOf(p) * .8;
  color += tone * (.10 + .34 * lit * lit) * (.4 + .6 * sun) * uCut.w * (.5 + .5 * shadow) * up; // Light held inside
  color += (uTone * .5 + .3) * smoothstep(1.3 * px + .55, .1, rim) * (.30 + .5 * max(0., dot(n, SUN))) * up;
  color += vec3(1., .98, .92) * (pow(gleam, 60.) * 1.4 + pow(gleam, 9.) * .22) * uFace.y * shadow * (.35 + .65 * sun) * up;
  shine = uGlow * uFace.z * (.35 + .65 * (1. - along)) * (.5 + .5 * lit) * up;
  return color + shine;
}

float enters[${MAX_PARTS}];
void main() {
  lookAround();
  float ground = 1e6, cover = 0., left = 1., last = -1e6;
  if (HAS_GROUND) cover = follow(ground);
  if (cover <= 0.) ground = 1e6;
  for (int i = 0; i < uParts; i++) enters[i] = through(i, eye, ray) ? t0 : 1e7;
  vec4 sum = vec4(0.);
  // From the front to the back: what shows through the crystals and beside them
  for (int layer = 0; layer < 3; layer++) {
    float best = ground;
    int which = -1;
    for (int i = 0; i < uParts; i++) if (enters[i] > last && enters[i] < best) { best = enters[i]; which = i; }
    if (which < 0) break;
    last = best;
    through(which, eye, ray);
    vec3 p = eye + ray * t0, shine;
    if (behindRock(deepOf(p))) break;
    float w = t0 / (EYE * uPixels), solid = clamp((t1 - t0) / (w * 2.2), 0., 1.) * mix(1., .80, uCut.w * smoothstep(0., .5, dot(p - lowEnd(which), frameW) / tall));
    vec3 color = gemColor(which, p, shine);
    sum += seen(color, shine, solid) * left;
    left *= 1. - solid;
    if (left < .03) break;
  }
  if (left >= .03 && cover > 0.) {
    vec3 p = eye + ray * ground;
    if (!behindRock(deepOf(p))) {
      vec3 shine = vec3(0.), color = groundColor(p, normalAt(p, .7), shine);
      sum += seen(color, shine, cover) * left;
      left *= 1. - cover;
    }
  }
  if (left > .985) discard;
  result = sum;
}`;

  const SHAPES = {
    // Crystals on an outcrop (or lying about, when there is none)
    gems: `#define HAS_GROUND uStand.x > 0.
float map(vec3 p) { return stand(p); }
float gemShade(vec3 p, int skip);
vec3 groundColor(vec3 p, vec3 n, inout vec3 shine) { return standColor(p, n, uStain, uFace.w) * mix(.42, 1., gemShade(p + n, -1)); }
${GEMS(3)}`,
    prisms: `#define HAS_GROUND uStand.x > 0.
float map(vec3 p) { return stand(p); }
float gemShade(vec3 p, int skip);
vec3 groundColor(vec3 p, vec3 n, inout vec3 shine) { return standColor(p, n, uStain, uFace.w) * mix(.42, 1., gemShade(p + n, -1)); }
${GEMS(2)}`,
    cubes: `#define HAS_GROUND uStand.x > 0.
float map(vec3 p) { return stand(p); }
float gemShade(vec3 p, int skip);
vec3 groundColor(vec3 p, vec3 n, inout vec3 shine) { return standColor(p, n, uStain, uFace.w) * mix(.42, 1., gemShade(p + n, -1)); }
${GEMS(0)}`,

    // A stone split in two that hangs on the wall of a rock, on a ledge of its own: both halves lean
    // apart, full of crystals. uStand: the way out of the wall, and how far away the wall is
    geode: `#define HAS_GROUND true
const float LEANING = ${LEANING.toFixed(2)}, EGG = ${EGG.toFixed(2)}, HINGE = ${HINGE.toFixed(2)};
// As seen from one half: away from the other one, away from the wall, and up, from its middle
vec3 inHalf(vec3 p, float side) {
  vec3 q = p + vec3(0., 0., uThing.z * HINGE);
  float x = dot(q.xy, vec2(-uStand.y, uStand.x)) * side, k = cos(LEANING), s = sin(LEANING);
  return vec3(x * k - q.z * s, dot(q.xy, uStand.xy), x * s + q.z * k - uThing.z * EGG);
}
float half1(vec3 q, float side) {
  float E = uThing.z * EGG, d = (length(q * vec3(1., 1.05, .97)) - E) * .92 + lumps(q * .21 + side * 4.) * 1.3;
  d = carve(d, -q.x - .8 - 1.9 * lumps(vec3(0., q.yz * .30) + side * 7.), 2.2);
  return carve(d, E * .75 - length(q), 1.4);
}
float ledge(vec3 p) {
  float R = uThing.z;
  vec3 a = vec3(0., 0., -R * 1.42), b = vec3(-uStand.xy * (uStand.z + 18.), -R * 2.3) - a;
  float h = clamp(dot(p - a, b) / dot(b, b), 0., 1.);
  return carve((length(p - a - b * h) - R * mix(.74, 1.30, h)) * .84 + lumps(p * .15) * 2.4 + lumps(p * .36) * .8, p.z + R * mix(.86, .30, h) - 1.8 * lumps(p * .21), 7.);
}
float map(vec3 p) { return min(blend(min(half1(inHalf(p, 1.), 1.), half1(inHalf(p, -1.), -1.)), ledge(p), 4.), 60.) * .88; }
float gemShade(vec3 p, int skip);
vec3 groundColor(vec3 p, vec3 n, inout vec3 shine) {
  float E = uThing.z * EGG, one = half1(inHalf(p, 1.), 1.), two = half1(inHalf(p, -1.), -1.), side = one < two ? 1. : -1.;
  if (ledge(p) < min(one, two)) {
    shine = uGlow * .16 * smoothstep(uThing.z * .9, 0., min(one, two));
    return standColor(p, n, uStain, 0.) * mix(.45, 1., gemShade(p + n, -1)) + shine;
  }
  vec3 q = inHalf(p, side);
  float hollow = length(q) - E * .75, flatly = smoothstep(3.2, 1.2, q.x);
  if (hollow < 1.3) { // A crust of tiny crystals
    vec3 way;
    float bit = pocks(q * .55, way);
    n = normalize(n + (dice3(floor(q * 1.1) + 9.) - .5) * 1.1);
    float gleam = pow(max(0., dot(reflect(ray, n), SUN)), 14.);
    shine = uGlow * .42;
    return inSea(p, n, mix(uTone2, uTone, .25 + .5 * bit), shine + uTone * gleam * .7, .8, mix(.5, 1., gemShade(p + n, -1)));
  }
  // Bands of agate where it broke, rough stone outside
  float bands = sin(hollow * 2.1 + lumps(q * .3) * 1.2) * .5 + .5;
  vec3 agate = mix(mix(vec3(.96, .92, .86), uTone, .40), uTone2 * .85, smoothstep(.3, .7, bands)), tone, shiny;
  vec2 bumps, at = uThing.xy + unfold(q, n);
  rock(int(uHow.z + .5), at * 1.6, .05, 9., n.xy, tone, shiny, bumps);
  tone = mix(tone * .9 + .04, agate, flatly * smoothstep(E * .27, E * .21, hollow));
  return inSea(p, normalize(n + vec3(bumps * .7, 0.) * (1. - flatly)), tone, vec3(0.), openAt(p, n), sunAt(p + n) * mix(.55, 1., gemShade(p + n, -1)));
}
${GEMS(3)}`,

    // Full of bubbles from the volcano it came out of: it floats, and rocks a little
    pumice: `
vec3 rocked(vec3 p) {
  float a = .16 * sin(uTime * .53 + uThing.w), b = .13 * sin(uTime * .41 + uThing.w * 2.), c = .22 * sin(uTime * .17 + uThing.w * 3.);
  p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
  p.yz = mat2(cos(b), -sin(b), sin(b), cos(b)) * p.yz;
  p.xy = mat2(cos(c), -sin(c), sin(c), cos(c)) * p.xy;
  return p;
}
float map(vec3 p) {
  vec3 q = rocked(p);
  float R = uThing.z, d = (length(q * vec3(1., 1.13, 1.35)) - R * .92) * .8 + lumps(q * .15) * R * .06;
  for (int i = 0; i < uParts; i++) d = carve(d, uPart[i].w - length(q - uPart[i].xyz), 1.8);
  return d * .88;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  vec3 q = rocked(p), way, way2;
  float big = pocks(q * .15, way), small = pocks(q * .34 + 7., way2), open = openAt(p, n), light = sunAt(p + n);
  float cloudy = textureLod(uNoise, unfold(q, n) / 60. + uThing.w * .01, level(60.)).r;
  n = normalize(n * (1. - .55 * max(big, small)) + way * big * .85 + way2 * small * .65);
  vec3 tone = mix(uTone2, uTone, smoothstep(.25, .7, cloudy)) * (1. - .50 * big) * (1. - .34 * small);
  return inSea(p, n, tone, vec3(0.), open * (1. - .45 * big), light);
}
${FOLLOW}`,

    // Scorched iron from the sky in the crater it made, still hot: down on the floor. What is around it
    // is the floor itself, pushed about. uFace.x: how much of it is there (the crater always is)
    crater: `
float wideAt(float a) { return uThing.z * 1.78 * (1. + .055 * sin(a * 3. + uThing.w) + .045 * sin(a * 5. - uThing.w * 2.) + .028 * sin(a * 9. + uThing.w * 3.)); }
float floorAt(vec2 q) {
  float R = uThing.z, r = length(q) / wideAt(atan(q.y, q.x)), bank = (r - 1.) / (r < 1. ? .17 : .30);
  return R * (.34 * exp(-bank * bank) - .46 * (1. - smoothstep(.18, 1.02, r)) + .07 * smoothstep(.62, .70, r) * (1. - smoothstep(.80, 1., r))) + 1.5 * lumps(vec3(q * .10, 1.)) * smoothstep(2.1, .7, r);
}
vec3 middle() { return vec3(0., 0., uThing.z * (.36 - 1.7 * (1. - uFace.x)) - DEPTH); }
float map(vec3 p) {
  float R = uThing.z;
  vec3 q = p - middle();
  float d = (length(q * vec3(1., 1.09, 1.16)) - R * .94) * .84 + lumps(q * .095) * R * .08;
  if (d > 9.) return d - 4.;
  for (int i = 0; i < uParts; i++) d = carve(d, uPart[i].w - length(q - uPart[i].xyz), 2.6);
  return d;
}
vec3 stoneColor(vec3 p, vec3 n, float beat, out vec3 shine) {
  float R = uThing.z, id = uThing.w, ridge = 1e9;
  vec3 v = p - middle();
  for (int i = 0; i < uParts; i++) ridge = min(ridge, abs(length(v - uPart[i].xyz) - uPart[i].w));
  vec2 flat0 = unfold(v, n);
  vec4 grain = textureLod(uNoise, flat0 / 74. + id * .013, level(74.));
  float high = p.z + DEPTH, open = mix(.42, 1., smoothstep(-R * .1, R * .9, high)) * (.70 + .30 * smoothstep(R * .70, R * .92, length(v))), crack = textureLod(uCells, flat0 / 330. + (grain.gb - .5) * .035 + id * .017, level(330.)).r;
  n = normalize(n + vec3((grain.gb - .5) * 1.1, 0.));
  vec3 tone = mix(uTone2, uTone, smoothstep(.3, .75, grain.r) * .6 + .4 * smoothstep(3.2, 0., ridge));
  float fleck = step(.965, dice(floor(flat0.x * .9) * 7.1 + floor(flat0.y * .9) * 13.7)), gleam = max(0., dot(reflect(ray, n), SUN));
  float foot = smoothstep(R * .75, R * .05, high), hot = smoothstep(.034, .0, crack);
  shine = uGlow * (hot * 1.25 + smoothstep(.15, 0., crack) * (.18 + .35 * foot) + .16 * foot * foot) * beat;
  tone *= 1. - .6 * smoothstep(.07, .02, crack);
  return inSea(p, n, tone, shine, open, .9) + vec3(.85, .80, .78) * (pow(gleam, 18.) * .34 + fleck * pow(gleam, 3.) * .7) * open * (.4 + .6 * sun);
}
// The floor, painted as everywhere, but bent by the blow, scorched, and strewn with what flew out
vec3 groundColor(vec3 p, float beat, out vec3 shine, out float solid) {
  float R = uThing.z, id = uThing.w, far = length(p.xy), a = atan(p.y, p.x), r = far / wideAt(a), h = p.z + DEPTH;
  vec2 q = uThing.xy + p.xy, bumps, round2 = p.xy / max(far, .1), up = r > 2. ? vec2(0.) : vec2(h - floorAt(p.xy + vec2(1.6, 0.)), h - floorAt(p.xy + vec2(0., 1.6))) / 1.6;
  vec3 ground = floorTone(q, bumps), c0 = middle() - p;
  vec4 grain = textureLod(uNoise, q / 190. + .3, level(190.));
  float streak = textureLod(uNoise, round2 * .23 + id * .037, 2.).r * .62 + textureLod(uNoise, round2 * .47 + id * .071, 1.).r * .38 + (grain.r - .5) * .16, rays = smoothstep(.49, .60, streak) * smoothstep(.96, 1.10, r) * (1. - smoothstep(1.10, 2.15, r + (grain.g - .5) * .6));
  ground *= mix(1., .40 + .30 * grain.r, smoothstep(1.02, .45, r));
  ground += (ground * .85 + .03) * rays * .55;
  ground *= 1. + .26 * exp(-pow((r - 1.) / .13, 2.));
  // Cracks that run out from the stone, glowing where it is close
  vec2 c = textureLod(uCells, q / 210. + (grain.gb - .5) * .05 + id * .01, level(210.)).rg;
  float near = smoothstep(R * 1.75, R * .85, far + (c.g - .5) * R * .7), crack = smoothstep(.060, .012, c.r) * near;
  ground *= 1. - .7 * smoothstep(.10, .03, c.r) * near;
  float along = dot(c0, SUN), shade = along > 0. ? smoothstep(-3., 9., length(c0 - SUN * along) - R * .96) : 1., mine = max(0., length(c0) - R * .97), there = smoothstep(.1, .8, uFace.x);
  vec3 color = floorLit(q, ground, bumps + up * 1.5, min(shade, 1.) * pastRock(q, 1.), (1. - .50 * there * exp(-mine / (R * .30))) * mix(.80, 1., smoothstep(.6, 1.05, r)));
  shine = uGlow * uFace.x * beat * (crack * 1.1 + .55 * exp(-mine / (R * .16)) + .10 * exp(-mine / (R * .55)));
  solid = 1. - smoothstep(1.35, 2.2, r + (grain.r - .5) * .5);
  return color + shine;
}
void main() {
  lookAround();
  float R = uThing.z, beat = .74 + .26 * sin(uTime * 1.1 + uThing.w), t = (EYE + DEPTH) / -ray.z, cover = 0., solid = 0.;
  vec3 p = eye + ray * t;
  if (length(p.xy) > R * 4.3 || behindRock(1.)) discard;
  if (length(p.xy) < R * 3.) for (int i = 0; i < 3; i++) { t = (EYE + DEPTH - floorAt(p.xy)) / -ray.z; p = eye + ray * t; }
  // The stone, inside a ball around it
  vec3 color = vec3(0.), shine = vec3(0.), c = middle() - eye;
  float b = dot(c, ray), h = R * R * 1.32 - dot(c, c) + b * b;
  if (h > 0. && uFace.x > .02) {
    float s = b - sqrt(h), end = min(t, b + sqrt(h)), near = 1e9, at = s;
    for (int i = 0; i < 22 && s < end; i++) {
      float w = s / (EYE * uPixels), d = map(eye + ray * s) / w;
      if (d < near) { near = d; at = s; }
      if (d < .4) break;
      s += d * w;
    }
    cover = clamp(1.2 - near, 0., 1.);
    if (cover > 0.) { vec3 q = eye + ray * at; color = stoneColor(q, normalAt(q, .7), beat, shine); }
  }
  vec4 sum = vec4(veil(color, shine + color * .62, here, water, sun), 1.) * cover;
  if (cover < .99) {
    color = groundColor(p, beat, shine, solid);
    sum += vec4(veil(color, shine, here, water, sun), 1.) * solid * (1. - cover);
  }
  if (sum.a < .01) discard;
  result = sum;
}`,

    // A flower of soft, living mats around a warm spring in the floor. It opens for every puff of plankton,
    // and closes again. uFace.x: how far open it is
    bloom: `
vec3 leafAt;                               // Of the closest petal: how far along it, how far across, which ring
float ring(vec3 p, float count, float turn, float R, float from, float tall, float wide, float lift, float which, inout float best) {
  float far = length(p.xy), d = 1e3;
  if (far > from + tall * 1.12 + 7.) return far - from - tall * 1.12 - 3.;
  float part = 2. * PI / count, a = atan(p.y, p.x) + turn, k = floor(a / part + .5), off = a - k * part;
  for (int i = 0; i < 2; i++) {
    float b = i == 0 ? off : off - part * sign(off), id = i == 0 ? k : k + sign(off);
    id = mod(id, count);
    float own = dice(id + which * 20.) - .5, up = lift * (1. + .22 * own) + .05 * sin(uTime * 1.1 + id * 2.1 + which), L = tall * (1. + .20 * own);
    float x = far * cos(b) - from, y = far * sin(b), z = p.z;
    // Along the petal, which bends over towards its end
    float along = x * cos(up) + z * sin(up), high = z * cos(up) - x * sin(up);
    high += along * along / L * .30;
    float s = clamp(along / L, 0., 1.), half2 = wide * .5 * (.34 + 1.75 * pow(s, .8) * pow(1. - s * .985, .55)), v = y / half2;
    float shell = high - wide * .20 * v * v + .55 * sin(y * 1.9 / wide * 8.) * (1. - s) * .5; // Hollow like a spoon, with ribs
    float plan = max(abs(y) - half2, max(-along, along - L)), e = max(plan * .8, abs(shell) - 1.25 - 1.3 * (1. - s)) * .56;
    if (e < d) d = e;
    if (e < best) { best = e; leafAt = vec3(s, v, which + id * .01); }
  }
  return d;
}
float heart(vec3 p) { return length(p - vec3(0., 0., uThing.z * (.10 + .10 * uFace.x))) - uThing.z * (.30 + .10 * uFace.x) + .8 * lumps(p * .5); }
float map(vec3 p) {
  float R = uThing.z, open = uFace.x, best = 1e3;
  p.z += DEPTH;
  float d = ring(p, 9., uThing.w, R, R * .30, R * 1.95, R * 1.22, mix(.74, .37, open), 0., best);
  d = min(d, ring(p, 7., uThing.w * 1.7 + .4, R, R * .24, R * 1.42, R * 1.02, mix(1.06, .56, open), 1., best));
  d = min(d, ring(p, 5., uThing.w * 2.3, R, R * .16, R * .92, R * .72, mix(1.32, .86, open), 2., best));
  return min(d, heart(p));
}
vec3 groundColor(vec3 p, out vec3 shine, out float solid) {
  float R = uThing.z, open = uFace.x, far = length(p.xy) / R;
  vec2 w = uThing.xy + p.xy;
  // Its shade on the floor, and fine threads it has spread there
  float a = atan(p.y, p.x), n2 = textureLod(uNoise, w / 150., level(150.)).r, count = 13., bent = a * count / 6.2831853 + (n2 - .5) * 1.5 + .35 * sin(far * 2.2 + uThing.w);
  float line = abs(fract(bent) - .5) * 6.2831853 / count * far * R, reach = 2.7 + 1.3 * dice(floor(bent) + 60.);
  float thread = smoothstep(1.5, .4, line - .5 * (1. - far / reach)) * smoothstep(reach, reach * .55, far);
  float dark = smoothstep(2.7, 1.5, length(p.xy + SUN.xy * R * .45) / R) * (.26 + .34 * sun) + smoothstep(2.3, 1.2, far) * .35;
  shine = uGlow * thread * (.10 + .22 * open * smoothstep(3.4, .8, far)) + uGlow * (.10 + .24 * open) * exp(-far * .85);
  solid = clamp(dark + thread * .62 + .5 * exp(-far * .9), 0., 1.) * smoothstep(4., 3.2, far);
  return (mix(uTone, uTone2, .35) * thread * (.30 + .45 * sun) + shine) / max(solid, .05) * .9;
}
// The sun on a petal: only what is close by can be in its way
float sunOn(vec3 p) {
  float t = 3., light = 1.;
  for (int i = 0; i < 4; i++) { float d = map(p + SUN * t); light = min(light, .5 + d / (t * .24 + 1.)); t += clamp(d * 1.6, 3.2, 11.); }
  return smoothstep(.05, .95, light);
}
vec3 flowerColor(vec3 p, vec3 n, out vec3 shine) {
  float R = uThing.z, open = uFace.x, d = map(p);
  vec3 q = p + vec3(0., 0., DEPTH), leaf = leafAt;
  if (heart(q) < d + .02) { // Its heart: a dome of small glowing knobs
    vec3 way;
    float knob = pocks(q * .34, way), beat = .75 + .25 * sin(uTime * 2.4 + uThing.w);
    n = normalize(n - way * knob * .8);
    shine = mix(uGlow, uGlow * vec3(3.4, 1.35, .8), knob) * (.28 + .75 * open) * beat;
    return inSea(p, n, mix(uTone2, vec3(1., .96, .62), knob), shine, .9, 1.);
  }
  float s = leaf.x, v = leaf.y, layer = floor(leaf.z + .5), rim = smoothstep(.70, 1., abs(v)) * smoothstep(.1, .5, s) + smoothstep(.84, 1., s);
  float vein = smoothstep(.16, .02, abs(fract(v * 2.6 + .5) - .5) * (1.2 + s)) * smoothstep(1., .3, s), light = sunOn(p + n), open2 = clamp(.30 + (map(p + n * 5.) / 2.8) * .42 + .28 * s, .12, 1.), facing = max(0., dot(n, -ray));
  vec4 grain = textureLod(uNoise, vec2(v * 9., s * 22.) / 60. + leaf.z, 3.);
  n = normalize(n + vec3((grain.gb - .5) * .35, 0.));
  vec3 tone = mix(uTone2, uTone, smoothstep(.0, .62, s + (grain.r - .5) * .3)) * (.86 + .10 * layer);
  tone = mix(tone, uStain, smoothstep(.62, 1.08, s + .20 * rim) * .85);
  tone = mix(tone, uTone2 * .8, vein * .30);
  // Thin as they are, light comes through them, and they keep their colours down there
  vec3 color = inSea(p, n, tone, vec3(0.), open2, light) + tone * (.17 + .28 * (1. - light)) * (.35 + .65 * sun) * (1. - s * .3) + tone * .05;
  color = max(vec3(0.), mix(vec3(dot(color, vec3(.33))), color, 1.6));
  float wave = pow(.5 + .5 * sin(s * 7. - uTime * 2.4 + layer), 4.);
  shine = uGlow * ((1. - s) * (1. - s) * (.12 + .42 * open) + rim * (.08 + .16 * open) + vein * wave * (.12 + .30 * open)) * (.6 + .4 * facing);
  float gleam = pow(max(0., dot(reflect(ray, n), SUN)), 16.);
  return color + shine + vec3(.9, 1., .95) * gleam * .22 * (.4 + .6 * sun);
}
void main() {
  lookAround();
  float R = uThing.z, end = (EYE + DEPTH) / -ray.z, t = (EYE + DEPTH - R * 1.5) / -ray.z, cover = 0., solid = 0.;
  vec3 floor0 = eye + ray * end, top = eye + ray * t;
  if (length(floor0.xy) > R * 4.05 || behindRock(1.)) discard;
  vec3 color = vec3(0.), shine = vec3(0.);
  if (min(length(floor0.xy), length(top.xy)) < R * 2.65) {
    float near = 1e9, at = t;
    for (int i = 0; i < 30 && t < end; i++) {
      float w = t / (EYE * uPixels), d = map(eye + ray * t) / w;
      if (d < near) { near = d; at = t; }
      if (d < .4) break;
      t += max(d, .35) * w;
    }
    cover = clamp(1.2 - near, 0., 1.);
    if (cover > 0.) { vec3 q = eye + ray * at; color = flowerColor(q, normalAt(q, .7), shine); }
  }
  vec4 sum = vec4(veil(color, shine + color * .62, here, water, sun), 1.) * cover;
  if (cover < .99) {
    color = groundColor(floor0, shine, solid);
    sum += vec4(veil(color, shine, here, water, sun), 1.) * solid * (1. - cover);
  }
  if (sum.a < .01) discard;
  result = sum;
}`,

    // A stromatolite: layer upon layer of rock, laid down by the living mat on top
    dome: `
float terraces;
float map(vec3 p) {
  float R = uThing.z, a = atan(p.y, p.x), id = uThing.w, rim = smoothstep(.1, .9, length(p.xy) / R);
  float wide = R * (1. + rim * (.065 * sin(a * 3. + id) + .05 * sin(a * 5. - id * 1.7) + .03 * sin(a * 9. + id * 3.)));
  float thick = 4. + R * .04, k = (uHow.w - p.z + lumps(p * .12) * 1.6) / thick + rim * (.25 * sin(a * 2. + id) + .2 * sin(a * 5. + id * 2.));
  terraces = k;
  float up = (fract(k) - smoothstep(.0, .6, fract(k))) * thick * .8; // Every layer ends in a small step
  // A rounded head on a waist, then the foot
  float tall = R * .78, deep = clamp((uHow.w - p.z) / (uHow.w + DEPTH), 0., 1.);
  vec3 q = vec3(p.xy, p.z + up - uHow.w + tall), r = vec3(wide, wide, tall);
  float k0 = length(q / r), head = k0 * (k0 - 1.) / length(q / (r * r));
  float waist = length(p.xy) - wide * (.84 + .40 * smoothstep(.55, 1., deep)) - up * .35;
  return blend(head, max(waist, q.z), 7.) * .55;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  map(p);
  float R = uThing.z, layer = floor(terraces), step1 = fract(terraces), out2 = length(p.xy) / R;
  vec2 q = uThing.xy + p.xy;
  vec4 rough = textureLod(uNoise, q / 88. + p.z * .004, level(88.)), wide = textureLod(uNoise, q / 230. + .4, level(230.));
  float own = dice(layer), deep = deepOf(p), open = openAt(p, n);
  n = normalize(n + vec3((rough.gb - .5) * .75, 0.));
  vec3 tone = mix(uTone2, uTone, .25 + .5 * own + .5 * (rough.r - .5));
  tone *= .70 + .42 * smoothstep(0., .5, step1); // Each layer darker where it starts
  tone = mix(tone, uTone2 * .55, smoothstep(.80, .98, step1) * .5);
  // The mat: thick on the top, thinning out towards the rim
  float mat = smoothstep(1.08, .35, out2 + (wide.r - .5) * .9) * smoothstep(.15, .7, n.z) * (1. - smoothstep(.12, .3, deep));
  float fuzz = textureLod(uNoise, q / 34. + .1, level(34.)).r;
  vec3 green = mix(uStain * .55, uStain * 1.25, smoothstep(.3, .75, fuzz)) * (.85 + .3 * wide.r);
  tone = mix(tone, green, mat * .88);
  float bubble = textureLod(uCells, q / 260. + .3, level(260.)).b * mat;
  vec3 color = inSea(p, n, tone, vec3(0.), open, sunAt(p + n));
  shine = uGlow * mat * mat * (.10 + .05 * sin(uTime + uThing.w + fuzz * 6.));
  return color + shine + vec3(.75, 1., .88) * bubble * .22 * (.4 + .6 * sun);
}
${FOLLOW}`,

    // Chimneys of a vent: knobbly towers with a mouth, on a mound of what fell off them
    towers: `
float mouth;
float map(vec3 p) {
  float body = 1e9, knobs = lumps(p * .15) * 2.2 + lumps(p * .37 + 5.) * .9;
  mouth = 1e9;
  for (int i = 0; i < uParts; i++) {
    vec4 s = uPart[i];
    float down = s.z - p.z;
    vec2 q = p.xy - s.xy * (1. + down * .0035) - vec2(sin(p.z * .055 + float(i) * 2. + uThing.w), cos(p.z * .047 + float(i) * 3.)) * 1.6 * smoothstep(0., 30., down);
    float far = length(q), rings = .9 * sin(down * .42 + float(i) * 1.7);
    float side = far - s.w - max(0., down) * .13 - (knobs + rings) * smoothstep(-1., 9., down) * min(1., s.w * .09);
    body = blend(body, carve(side * .8, -down - knobs * .3, 3.), 5.);
    mouth = min(mouth, max(far - s.w * .56 + down * .03, down - s.w * 2.6));
  }
  float mound = (length(vec3(p.xy, (p.z + DEPTH) * 2.3)) - uStand.z - knobs * 2.4) * .5;
  body = blend(body, mound, 16.);
  return carve(body, -mouth, 1.6) * .86;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  map(p);
  float inside = smoothstep(2., .3, mouth), below = 1e9, up = 0., own = 1.;
  for (int i = 0; i < uParts; i++) {
    float down = uPart[i].z - p.z, d = length(p.xy - uPart[i].xy * (1. + down * .0035)) - uPart[i].w - max(0., down) * .13;
    if (d < below) { below = d; up = down; own = uPart[i].w; }
  }
  vec2 flat0 = unfold(p, n) + uThing.xy;
  vec4 grain = textureLod(uNoise, flat0 / 66., level(66.)), wide = textureLod(uNoise, flat0 / 190. + .3, level(190.));
  float open = openAt(p, n), beat = .84 + .16 * sin(uTime * 2.6 + uThing.w + own);
  n = normalize(n + vec3((grain.gb - .5) * 1.05, 0.));
  // Dark at the foot, crusted with minerals in bands towards the rim
  float crust = smoothstep(.40, .66, wide.r + (grain.r - .5) * .6 + .20 * sin(up * .21 + wide.g * 5.)), rim = smoothstep(11., 0., up) * (1. - inside);
  vec3 tone = mix(uTone2 * (.8 + .5 * grain.r), uTone, crust * smoothstep(95., 10., up));
  tone = mix(tone, uStain, rim * (.45 + .5 * grain.r));
  tone = mix(tone, uStain * .8, smoothstep(.60, .70, grain.a * .5 + wide.r * .6) * .3);
  vec3 color = inSea(p, n, tone * (1. - inside * .7), vec3(0.), open, sunAt(p + n));
  // The heat inside, and its light on the rim
  float down = clamp(up / (own * 1.5), 0., 1.);
  vec3 hot = mix(uGlow, uGlow * vec3(1.15, 2.1, 3.2) + .06, smoothstep(.15, .9, down));
  float churn = .72 + .5 * textureLod(uNoise, p.xy / 40. - uTime * vec2(.05, .08), 2.).r;
  shine = hot * inside * beat * (.45 + .95 * down) * churn + uGlow * rim * (.16 + .10 * beat) * smoothstep(.2, .8, grain.r);
  return color * (1. - inside * .6) + shine;
}
${FOLLOW}`,

    // A nest of phages: living flesh with sacs, in each of them one waiting to hatch
    nest: `
float sacs;
int whose;
float flesh(vec3 p) {
  float R = uThing.z, a = atan(p.y, p.x), id = uThing.w, deep = clamp((-R * .25 - p.z) / DEPTH, 0., 1.);
  float roots = 1. + (.05 + .55 * deep * deep) * sin(a * 6. + id + p.z * .03 + sin(a * 2.) * .8);
  float wide = R * (.88 - .42 * smoothstep(0., .45, deep) + .85 * deep * deep * deep) * roots + sin(uTime * 2.2 + id + p.z * .12) * .7;
  return carve((length(p.xy) - wide) * .62, p.z + R * .26 - lumps(p * .25) * 1.6, 9.);
}
float map(vec3 p) {
  sacs = 1e9;
  for (int i = 0; i < uParts; i++) {
    float r = uPart[i].w * (1. + .07 * sin(uTime * 3. + float(i) * 1.4)), d = length(p - uPart[i].xyz) - r;
    if (d < sacs) { sacs = d; whose = i; }
  }
  return blend(sacs, flesh(p), 4.) * .85;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  map(p);
  int i = whose;
  float isSac = smoothstep(1.6, -.2, sacs - max(0., -flesh(p)) - .2), beat = .5 + .5 * sin(uTime * 2.2 + uThing.w), open = openAt(p, n), light = sunAt(p + n);
  vec2 flat0 = unfold(p, n);
  vec4 grain = textureLod(uNoise, flat0 / 60. + uThing.w * .01, level(60.));
  float vein = textureLod(uCells, flat0 / 240. + (grain.gb - .5) * .05, level(240.)).r;
  n = normalize(n + vec3((grain.gb - .5) * .5, 0.));
  float gleam = max(0., dot(reflect(ray, n), SUN)), facing = max(0., dot(n, -ray));
  vec3 tone = mix(uTone2, uTone, smoothstep(.3, .75, grain.r) * .7);
  tone = mix(tone, uTone * 1.5, smoothstep(.10, .0, vein) * .55);
  shine = uGlow * (.05 + .07 * beat) * smoothstep(.12, 0., vein);
  // Through the skin of a sac: a six-sided head, slowly turning
  vec3 c = uPart[i].xyz;
  float r = uPart[i].w, turn = uTime * .5 + float(i) * 1.3;
  vec2 v = (p.xy - c.xy + ray.xy / -ray.z * (p.z - c.z)) / r;
  v = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * v;
  vec2 h = abs(v);
  float hex = max(h.x, dot(h, vec2(.5, .8660254)));
  vec3 skin = mix(uStain * .75, uStain, facing) + vec3(.10, .05, .02) * smoothstep(.9, .3, length(v));
  skin = mix(skin, vec3(.24, .40, .13), smoothstep(.50, .44, hex) * .92);
  skin = mix(skin, vec3(.58, .82, .34), smoothstep(.055, .02, abs(hex - .42)) * .9 + smoothstep(.10, .05, length(v)) * .7);
  tone = mix(tone, skin, isSac);
  shine += uStain * isSac * (.05 + .06 * beat) + uGlow * isSac * pow(1. - facing, 2.5) * .30;
  vec3 color = inSea(p, n, tone, shine, open, mix(light, 1., .3 * isSac));
  return color + vec3(1., .92, .88) * (pow(gleam, 34.) * .75 + pow(gleam, 6.) * .12) * open * (.45 + .55 * sun);
}
${FOLLOW}`,

    // Fat closing up into bubbles, as thin as soap
    bubbles: `
void main() {
  lookAround();
  vec4 sum = vec4(0.);
  float left = 1., last = -1e6;
  for (int layer = 0; layer < 5; layer++) {
    float best = 1e6;
    int which = -1;
    for (int i = 0; i < uParts; i++) {
      vec3 o = eye - uPart[i].xyz;
      float b = dot(o, ray), h = b * b - dot(o, o) + uPart[i].w * uPart[i].w, w = -b / (EYE * uPixels);
      if (h > 0.) { float t = -b - sqrt(h); if (t > last && t < best) { best = t; which = i; } }
    }
    if (which < 0) break;
    last = best;
    vec3 p = eye + ray * best, n = (p - uPart[which].xyz) / uPart[which].w;
    if (behindRock(deepOf(p))) break;
    float facing = max(0., dot(n, -ray)), edge = 1. - facing, own = dice(float(which));
    float cover = clamp((uPart[which].w - length(cross(eye - uPart[which].xyz, ray))) * uPixels * EYE / best, 0., 1.);
    // Colours of a film, thicker towards the bottom and always flowing
    float film = 1.1 + own * .8 + edge * 1.7 + .7 * n.y + 1.1 * textureLod(uNoise, n.xy * .16 + own + uTime * .012, 2.5).r;
    vec3 rainbow = .5 + .5 * cos(6.2831853 * (film * vec3(1., 1.22, 1.45) + vec3(0., .12, .28)));
    vec3 tone = mix(uTone, uTone * .35 + rainbow, .42);
    float rim = pow(edge, 2.2);
    vec3 back = reflect(ray, n);
    float spot = pow(max(0., dot(back, SUN)), 70.) * 1.5 + pow(max(0., dot(reflect(ray, -n * vec3(1., 1., -1.)), SUN)), 26.) * .4;
    vec3 day = water * 2.4 + vec3(.20, .24, .24) * (.35 + .65 * sun);
    vec3 color = tone * day * (.75 + 1.5 * rim) + uTone * lights(uThing.xy + p.xy, 1.6) * .6 + uTone * uGlow * .14;
    color += tone * caustics(uThing.xy + p.xy) * sun * .4;
    color *= 1. + uHow.y;
    float body = clamp(.20 + .74 * smoothstep(.12, .85, edge) + .06 * n.z, 0., 1.) * cover;
    color = color * body + vec3(1., .97, .90) * spot * (.45 + .55 * sun) * cover;
    vec4 bubble = seen(color / max(body, .001), vec3(0.), body);
    sum += bubble * left;
    left *= 1. - body;
  }
  if (left > .995) discard;
  result = sum;
}`,

    // What a thing keeps from the light of the floor. uFace: radius of its upper end and how high
    // that is, radius of its lower end and how high that is. uCut.x: how dark
    shadow: `
void main() {
  lookAround();
  if (behindRock(1.)) discard;
  vec2 q = uCam + here * (1. + LEAN) - uThing.xy, d = -SUN.xy / SUN.z;
  float h = clamp(dot(q, d) / dot(d, d), uFace.w, uFace.y), wide = mix(uFace.z, uFace.x, (h - uFace.w) / (uFace.y - uFace.w + .01));
  float soft = 4. + h * .17, dark = (1. - smoothstep(-soft, soft, length(q - d * h) - wide)) * (1. - .25 * h / DEPTH);
  float nook = uFace.w > 1. ? 0. : (1. - smoothstep(-6., 44., length(q) - uFace.z)) * .55;
  float a = 1. - (1. - dark * (.18 + .32 * sun) * pastRock(uThing.xy + q, 1.)) * (1. - nook);
  result = vec4(0., 0., 0., a * uCut.x * (1. - fog * .62));
}`,

    // A plume over a vent, rising towards the eye. uFace: how high and wide it gets, how dense, how
    // much light it gives by itself. uTone: in the light, uTone2: in the shade, uGlow: from the mouth
    smoke: `
// Noise with the same grain in every direction
float puff(vec3 q, float size) { return (textureLod(uNoise, q.xy + .13, size).r + textureLod(uNoise, q.yz + .47, size).r + textureLod(uNoise, q.zx + .71, size).r) / 3.; }
float cloud(vec3 p) {
  float h = (p.z + 8.) / uFace.x;
  if (h < 0. || h > 1.) return 0.;
  // It carries its puffs up and out, and they grow as it does
  float wide = uStand.x + (uFace.y - uStand.x) * pow(h, .8);
  vec2 q = p.xy / wide - vec2(sin(uTime * .21 + uThing.w), cos(uTime * .17 + uThing.w)) * h * h * .14;
  float far = length(q);
  if (far > 1.) return 0.;
  vec3 r = vec3(q, log(wide) * 1.3 - uTime * .20) * .15 + uThing.w * .017;
  float puffs = puff(r, 4.5) + (abs(puff(r * 2.3 + .3, 3.5) - .5) - .06) * .9;
  return smoothstep(0., .13, puffs - .40 - .16 * far * far - .05 * h) * smoothstep(1., .75, far) * smoothstep(1., .5, h) * smoothstep(0., .06, h);
}
void main() {
  lookAround();
  float t = (EYE + uHow.x + 8. - uFace.x) / -ray.z, wide = uFace.x / 16. / -ray.z, left = 1.;
  t += wide * (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) * .8;
  vec3 sum = vec3(0.);
  for (int i = 0; i < 16; i++) {
    vec3 p = eye + ray * (t + wide * float(i));
    float d = cloud(p);
    if (d > .004) {
      float h = clamp((p.z + 8.) / uFace.x, 0., 1.), lit = clamp(.22 + (d - cloud(p + SUN * (5. + 14. * h))) * 1.25 + .30 * h, 0., 1.), warm = exp(-length(vec3(p.xy, (p.z + 8.) * .9)) / (uStand.x * 1.2));
      vec3 tone = mix(uTone2, uTone, lit) * (.30 + .75 * sun + water * 1.2) + uGlow * (warm * 1.3 + uFace.w) + uTone * lights(uThing.xy + p.xy, 2.) * .10;
      float a = 1. - exp(-d * uFace.z * wide * .055);
      sum += tone * a * left;
      left *= 1. - a;
    }
  }
  if (left > .995) discard;
  vec3 color = veil(sum / (1. - left), sum / (1. - left) * .6, here, water, sun);
  result = vec4(color, 1.) * (1. - left);
}`,

    // A drop of primordial soup: thick, glowing, oily and never quite still. uFace.x: how lively
    pool: `
void main() {
  lookAround();
  vec2 q = uCam + here - uThing.xy;
  float R = uThing.z, a = atan(q.y, q.x), far = length(q), px = 1. / uPixels;
  float shore = R * (1. + .07 * sin(3. * a + uTime * .8 + uThing.w) + .04 * sin(5. * a - uTime * 1.1)), d = far - shore, f = far / shore;
  if (d > 60.) discard;
  float turn = uTime * .10 + (1. - f) * 2.6, c = cos(turn), k = sin(turn);
  vec2 v = mat2(c, -k, k, c) * q / 250.;
  vec4 n = textureLod(uNoise, v + uThing.w * .01, 2.5), m = textureLod(uNoise, v * 1.7 + (n.gb - .5) * .55 + uTime * .006, 2.);
  float film = n.r * 1.5 + m.r * 1.5 + f * .7 + uTime * .02;
  vec3 oil = .5 + .5 * cos(6.2831853 * (film * vec3(1., 1.12, 1.28) + vec3(.78, .40, .08)));
  vec3 soup = mix(vec3(.50, .20, .78), vec3(.10, .46, .56), smoothstep(.25, 1., f + (m.r - .5) * .9));
  vec3 up = normalize(vec3(q / shore * pow(min(f, 1.), 4.) * 1.7 + (m.gb - .5) * .7, 1.));
  float light = max(0., dot(up, SUN)), gleam = pow(max(0., dot(reflect(ray, up), SUN)), 22.);
  float rim = exp(-max(0., -d) / 5.), thread = smoothstep(.10, .0, abs(m.r - .52)) * .5 + smoothstep(.05, 0., abs(n.r - .47)) * .5;
  vec3 color = mix(soup, soup * .4 + oil * .75, .30 + .30 * thread) * (.35 + .75 * light) * (.75 + .5 * uFace.x);
  color += oil * thread * .22 * uFace.x + vec3(.78, .58, 1.) * rim * (.25 + .75 * light) * .85 + vec3(1., .95, 1.) * gleam * .5;
  float inside = smoothstep(px, -px, d), body = inside * clamp(.40 + .22 * m.r + .10 * thread + .42 * rim, 0., .95) * (.55 + .45 * uFace.x);
  vec3 around = vec3(.52, .30, .95) * exp(-max(0., d) / 20.) * (1. - inside) * smoothstep(60., 30., d) * .30 * uFace.x;
  result = vec4(veil(color, color * .75, here, water, sun) * body + around, body);
}`,

    // Light that hangs in the water around a thing. uFace: how far, how strong, how deep down
    halo: `
void main() {
  lookAround();
  vec2 q = uCam + here * (1. + LEAN * uFace.z) - uThing.xy;
  float f = max(0., 1. - length(q) / uFace.x), cloudy = textureLod(uNoise, (uCam + here) / 420. + uTime * .004, level(420.)).r;
  result = vec4(uGlow * pow(f, 2.2) * uFace.y * (.6 + .8 * cloudy), 0.);
}`
  };

  // ---------- What each thing looks like ----------
  // Grown from its seed, so everyone sees the same. Sizes are shares of its radius
  const TAU = Math.PI * 2;
  const diceOf = (seed) => { let n = 0; return (from = 0, to = 1) => { const v = Math.sin((seed % 1000) * 12.9898 + ++n * 78.233) * 43758.5453; return from + (v - Math.floor(v)) * (to - from); }; };
  // Where its lower end is, how thick, how far it leans over and which way, how long
  const crystal = (x, y, z, thick, lean, way, long, twist) => ({ at: [x, y, z, thick], more: [Math.sin(lean) * Math.cos(way) * long, Math.sin(lean) * Math.sin(way) * long, Math.cos(lean) * long, twist] });
  const spot = (x, y, z, r) => ({ at: [x, y, z, r], more: [0, 0, 1, 0] });
  const rgb = (...v) => v;

  // Crystals in rings round a tall one, leaning further out the further out they stand
  function cluster(roll, rings, foot) {
    const parts = [];
    for (const { count, out, lean, long, thick } of rings) {
      const start = roll(0, TAU);
      for (let i = 0; i < count; i++) {
        const way = start + (i + roll(-0.28, 0.28)) / count * TAU, tilt = lean + roll(-0.12, 0.12);
        parts.push(crystal(Math.cos(way) * out * roll(0.8, 1.2), Math.sin(way) * out * roll(0.8, 1.2), foot, thick * roll(0.8, 1.2), Math.max(0.05, tilt), way + roll(-0.25, 0.25), long * roll(0.8, 1.15), roll(0, TAU)));
      }
    }
    return parts;
  }
  // Holes all over a stone
  function dents(roll, count, R, squash, size, sunk) {
    return Array.from({ length: count }, (_, i) => {
      const z = 1 - (i + 0.5) / count * 1.5, a = i * 2.39996 + roll(0, 0.8), flat = Math.sqrt(Math.max(0, 1 - z * z)), r = R * roll(size[0], size[1]);
      const far = R * 0.92 + r * sunk;
      return spot(Math.cos(a) * flat * far, Math.sin(a) * flat * far, z * far * squash, r);
    });
  }

  // Per style of rock: what grows in its geodes, in the light and in the depth
  const GEODES = [
    [rgb(1, 0.84, 0.58), rgb(0.72, 0.38, 0.16)], [rgb(0.62, 1, 0.90), rgb(0.08, 0.52, 0.50)], [rgb(1, 0.86, 0.40), rgb(0.85, 0.40, 0.06)], [rgb(0.80, 0.94, 1), rgb(0.20, 0.48, 0.80)],
    [rgb(0.86, 0.66, 1), rgb(0.36, 0.14, 0.72)], [rgb(0.80, 1, 0.86), rgb(0.22, 0.60, 0.44)], [rgb(1, 0.70, 0.90), rgb(0.72, 0.16, 0.52)], [rgb(1, 0.86, 0.56), rgb(0.74, 0.36, 0.12)],
    [rgb(1, 0.88, 0.96), rgb(0.54, 0.24, 0.80)]
  ];
  const ROCK_OF = { open: 0, shallows: 1, rift: 2, ice: 3, abyss: 4, lostcity: 5, gardens: 6, iron: 7, anemones: 8 };

  const MODELS = {
    sulfur(o, roll, R) {
      const top = -R * 0.98;
      return {
        shape: 'prisms', top: 4, stand: [R * 0.62, top, R * 1.05 + 14], reach: R * 1.15,
        parts: cluster(roll, [{ count: 1, out: 0.5, lean: 0.12, long: R * 1.05, thick: R * 0.27 }, { count: 5, out: R * 0.26, lean: 0.62, long: R * 0.98, thick: R * 0.20 }, { count: 6, out: R * 0.44, lean: 1.02, long: R * 0.66, thick: R * 0.14 }], top - 2),
        tone: rgb(1, 0.96, 0.30), tone2: rgb(0.98, 0.66, 0.04), glow: rgb(1, 0.78, 0.06), stain: rgb(0.80, 0.66, 0.16),
        cut: [0.52, 0.06, 0.86, 0.8], face: [0, 0.9, 0.26, 0.72], halo: [R * 2.6, 0.12]
      };
    },
    ice(o, roll, R) {
      const top = -R * 0.72;
      return {
        shape: 'gems', top: R * 0.42, stand: [R * 0.60, top, R + 16], reach: R * 1.16,
        parts: cluster(roll, [{ count: 1, out: 0.5, lean: 0.10, long: R * 1.08, thick: R * 0.24 }, { count: 6, out: R * 0.20, lean: 0.84, long: R * 1.10, thick: R * 0.19 }, { count: 5, out: R * 0.34, lean: 1.20, long: R * 0.80, thick: R * 0.13 }], top - 2),
        tone: rgb(0.90, 0.98, 1), tone2: rgb(0.20, 0.52, 0.80), glow: rgb(0.45, 0.80, 1), stain: rgb(0.86, 0.94, 1),
        cut: [0.62, 0, 0.55, 1], face: [0, 1.25, 0.06, 0.80], halo: [R * 2.5, 0.08]
      };
    },
    pyrite(o, roll, R) {
      const top = -R * 0.62, parts = [];
      const sizes = [0.46, 0.36, 0.33, 0.27, 0.24, 0.18, 0.15];
      sizes.forEach((s, i) => {
        const way = i * 2.39996 + roll(0, 0.6), out = i ? R * (0.36 + 0.055 * i) : R * 0.05, half = s * R;
        parts.push(crystal(Math.cos(way) * out, Math.sin(way) * out, top + half * roll(0.55, 0.95), half, roll(0.10, 0.75), roll(0, TAU), half * 2, roll(0, TAU)));
      });
      return {
        shape: 'cubes', top: R * 0.45, stand: [R * 0.74, top, R + 16], reach: R * 1.1, parts,
        tone: rgb(1, 0.84, 0.46), tone2: rgb(0.80, 0.52, 0.20), glow: rgb(1, 0.85, 0.5), stain: rgb(0.17, 0.15, 0.18),
        cut: [0, 0, 1, 0], face: [1, 1, 0, 0.92], halo: [0, 0]
      };
    },
    geode(o, roll, R) {
      const [bright, deep] = GEODES[o.style] || GEODES[0], parts = [], out = o.x === undefined ? null : Terrain.normalAt(o.x, o.y), n = out || { x: 0, y: 1 }, c = { x: -n.y, y: n.x };
      const cos = Math.cos(LEANING), sin = Math.sin(LEANING), E = R * EGG;
      // From a half's own view (away from the other, away from the wall, up) into the world, see the shader
      const turned = (side, x, y, z) => { const a = (x * cos + z * sin) * side, up = z * cos - x * sin; return [c.x * a + n.x * y, c.y * a + n.y * y, up]; };
      const grow = (side, tilt, way, long, thick) => { // From the wall of a hollow towards its opening
        const from = [Math.cos(tilt), Math.sin(tilt) * Math.cos(way), Math.sin(tilt) * Math.sin(way)].map(v => v * E * 0.77), to = [-E * 0.55 - from[0], -from[1] * 0.75, E * 0.25 - from[2]], far = Math.hypot(...to), size = R * long;
        const at = turned(side, from[0], from[1], from[2] + E), more = turned(side, ...to.map(v => v / far * size));
        parts.push({ at: [at[0], at[1], at[2] - R * HINGE, R * thick], more: [...more, roll(0, TAU)] });
      };
      for (const side of [1, -1]) {
        grow(side, 0.12, 0, 0.92 * roll(0.85, 1.12), 0.185);
        for (let i = 0, start = roll(0, TAU); i < 4; i++) grow(side, 0.92, start + (i + roll(-0.2, 0.2)) / 4 * TAU, 0.66 * roll(0.75, 1.2), 0.15 * roll(0.8, 1.2));
      }
      for (const [y, lean, long, thick] of [[0.42, 0.42, 1.1, 0.17], [-0.36, 0.34, 1.0, 0.16], [0.10, 0.10, 1.34, 0.20], [-0.12, 0.22, 0.92, 0.17]]) parts.push(crystal(n.x * y * R, n.y * y * R, -R * 1.02, R * thick, lean, Math.atan2(n.y, n.x) + (y < 0 ? Math.PI : 0) + roll(-0.5, 0.5), R * long * roll(0.9, 1.1), roll(0, TAU)));
      return {
        shape: 'geode', top: R * 0.62, stand: [n.x, n.y, out ? Math.min(60, Terrain.distanceAt(o.x, o.y)) : 30], reach: R * 1.75, foot: R * 1.3 + 30, hangs: true, parts, rock: o.style,
        tone: bright, tone2: deep, glow: deep, stain: rgb(0.4, 0.38, 0.4),
        cut: [0.62, 0, 1, 0.9], face: [0, 1.2, 0.34, 0], halo: [R * 3.4, 0.30]
      };
    },
    pumice: (o, roll, R) => ({
      shape: 'pumice', top: R * 0.80, reach: R * 1.02, floats: true,
      parts: dents(roll, 11, R, 0.72, [0.13, 0.27], 0.12),
      tone: rgb(0.80, 0.81, 0.82), tone2: rgb(0.50, 0.50, 0.55), glow: rgb(0, 0, 0), stain: rgb(0, 0, 0), halo: [0, 0]
    }),
    meteorite: (o, roll, R) => ({
      shape: 'crater', top: R * 1.45 - DEPTH, reach: R * 1.1, foot: R * 3.7, lies: 0.8, stays: true,
      parts: dents(roll, 13, R, 0.86, [0.24, 0.42], 0.52),
      tone: rgb(0.54, 0.46, 0.48), tone2: rgb(0.20, 0.17, 0.20), glow: rgb(0.66, 0.36, 1), stain: rgb(0.10, 0.09, 0.11), halo: [R * 3.6, 0.20],
      smoke: { from: DEPTH - R * 1.1, high: 74, wide: R * 0.95, mouth: R * 0.35, dense: 0.26, light: 0.03, tone: rgb(0.52, 0.46, 0.62), tone2: rgb(0.10, 0.08, 0.15), glow: rgb(0.50, 0.28, 0.9) }
    }),
    dome: (o, roll, R) => ({
      shape: 'dome', top: Math.min(9, R * 0.22), reach: R * 1.12, foot: R * 1.3, parts: [],
      tone: rgb(0.74, 0.68, 0.50), tone2: rgb(0.40, 0.38, 0.27), glow: rgb(0.20, 0.95, 0.50), stain: rgb(0.20, 0.52, 0.28), halo: [0, 0]
    }),
    bloomVent: (o, roll, R) => ({
      shape: 'bloom', top: R * 1.5 - DEPTH, reach: R * 1.7, foot: R * 4, lies: 0.88, parts: [],
      tone: rgb(0.62, 1, 0.76), tone2: rgb(0.08, 0.50, 0.42), glow: rgb(0.16, 0.85, 0.46), stain: rgb(1, 0.56, 0.62), halo: [R * 5, 0.22],
      smoke: { from: DEPTH - R * 0.6, high: 92, wide: R * 1.9, mouth: R * 0.4, dense: 0.8, light: 0.08, tone: rgb(0.62, 1, 0.76), tone2: rgb(0.14, 0.44, 0.32), glow: rgb(0.16, 0.85, 0.46) }
    }),
    spawner: (o, roll, R) => ({
      shape: 'nest', top: R * 0.30, reach: R * 1.12, foot: R * 1.7,
      parts: Array.from({ length: 7 }, (_, i) => i ? spot(Math.cos(i / 6 * TAU + o.seed) * R * 0.62, Math.sin(i / 6 * TAU + o.seed) * R * 0.62, -R * roll(0.18, 0.34), R * roll(0.24, 0.31)) : spot(0, 0, -R * 0.06, R * 0.33)),
      tone: rgb(0.62, 0.20, 0.32), tone2: rgb(0.26, 0.06, 0.15), glow: rgb(1, 0.24, 0.34), stain: rgb(0.95, 0.56, 0.46), halo: [R * 3, 0.20]
    }),
    vesicles: (o, roll, R) => ({
      shape: 'bubbles', top: R * 0.8, reach: R * 1.15, floats: true, moves: true,
      parts: Array.from({ length: 11 }, (_, i) => { const far = R * 0.66 * Math.sqrt(i / 9), a = o.seed + i * 2.39996; return spot(Math.cos(a) * Math.min(far, R * 0.7), Math.sin(a) * Math.min(far, R * 0.7), R * roll(-0.42, 0.30), R * (i < 7 ? roll(0.27, 0.43) : roll(0.12, 0.2))); }),
      tone: rgb(1, 0.80, 0.42), tone2: rgb(0.9, 0.6, 0.2), glow: rgb(1, 0.75, 0.3), stain: rgb(0, 0, 0), face: [0, 0, 0, 1], halo: [R * 2.4, 0.06]
    }),
    // The chimneys of a hydrothermal vent are part of the landmark, not things to break
    chimney: (o, roll, R) => ({
      shape: 'towers', top: -5, reach: R * 1.1, foot: R + 30, stand: [0, 0, R + 26],
      parts: R > 30
        ? [[0.02, -0.04, 0, 0.50], [-0.66, 0.30, 0.30, 0.27], [0.58, 0.44, 0.42, 0.25], [0.42, -0.66, 0.20, 0.23], [-0.42, -0.62, 0.62, 0.20]].map(([x, y, down, r]) => spot(x * R, y * R, -7 - down * R, r * R * roll(0.9, 1.1)))
        : [spot(0, 0, -9 - roll(0, 9), R * 0.62), spot(R * 0.75 * Math.cos(o.seed), R * 0.75 * Math.sin(o.seed), -26 - roll(0, 14), R * 0.36)],
      tone: rgb(0.66, 0.40, 0.20), tone2: rgb(0.17, 0.125, 0.12), glow: rgb(1, 0.36, 0.05), stain: rgb(0.92, 0.80, 0.58), halo: [R > 30 ? 250 : R * 3, 0.24],
      smoke: { high: R > 30 ? 66 : 40, wide: R > 30 ? 80 : R * 1.8, mouth: R * 0.42, dense: R > 30 ? 3.6 : 2.4, light: 0, tone: rgb(0.44, 0.43, 0.46), tone2: rgb(0.045, 0.04, 0.055), glow: rgb(1, 0.36, 0.06) }
    })
  };

  // What is left of a thing: shards on the floor
  function rubbleOf(o, model, roll) {
    const R = o.radius, cubes = model.shape === 'cubes', clear = ['gems', 'prisms', 'geode'].includes(model.shape), parts = [];
    for (let i = 0; i < 9; i++) {
      const way = i * 2.39996 + roll(0, 0.7), out = R * (0.15 + 0.32 * Math.sqrt(i)) * roll(0.8, 1.2), size = R * roll(0.10, 0.22), long = cubes ? size * 1.6 : size * roll(1.5, clear ? 3.4 : 2.2);
      parts.push(crystal(Math.cos(way) * out, Math.sin(way) * out, -DEPTH + (cubes ? size * 0.5 : size * 0.2), size * (cubes ? 0.8 : 0.62), cubes ? roll(0.1, 0.5) : roll(1.15, 1.5), roll(0, TAU), long, roll(0, TAU)));
    }
    const stone = !cubes && !clear;
    return {
      shape: cubes ? 'cubes' : model.shape === 'prisms' ? 'prisms' : 'gems', top: -DEPTH + R * 0.5, reach: R * 1.35, foot: R * 1.35, parts, rubble: true,
      tone: model.tone, tone2: model.tone2, glow: model.glow, stain: model.stain, cut: stone ? [1.5, 0.12, 0.8, 0] : model.cut, face: stone ? [0, 0.2, 0, 0] : model.face, halo: [0, 0]
    };
  }

  const models = new Map();        // id → what it looks like, whole and broken
  function modelOf(o) {
    let m = models.get(o.id);
    if (m) return m;
    if (models.size > 500) models.clear();
    const whole = MODELS[o.kind](o, diceOf(o.seed), o.radius);
    m = { whole, broken: rubbleOf(o, whole, diceOf(o.seed + 5)) };
    for (const each of [m.whole, m.broken]) {
      each.at = new Float32Array(MAX_PARTS * 4);
      each.more = new Float32Array(MAX_PARTS * 4);
      each.parts.forEach((p, i) => { each.at.set(p.at, i * 4); each.more.set(p.more, i * 4); });
      each.stand ||= [0, 0, 0];
      each.foot ||= each.stand[2] * 1.2 || each.reach;
    }
    models.set(o.id, m);
    return m;
  }

  // ---------- Getting ready ----------
  let gl = null, waiting = [], later = [], rest = 0, sooner = null;
  const programs = {};             // name → program, once it is ready
  const SOCKETS = ['uBox', 'uAxis', 'uThing', 'uHow', 'uStand', 'uPart', 'uMore', 'uParts', 'uTone', 'uTone2', 'uGlow', 'uStain', 'uCut', 'uFace'];
  // Scenery brings shapes of its own, made of the same parts (see scenery.js). They can wait
  const LEARNT = {}, learn = (shapes) => Object.assign(LEARNT, shapes);
  const isBusy = () => waiting.length > 0;
  let lacks = false;               // Something in the last picture couldn't be drawn yet
  const api = { on: false, setUp, isBusy, get lacks() { return lacks; }, lack, ask, prepare, draw, draws, tones, seenAt, puffOf, programs, learn, use, box, DEPTH, EYE, MAX_PARTS, FOLLOW };

  // The browser translates them in the background; until one is ready its things are drawn flat
  function setUp(context) {
    gl = context;
    sooner = gl.getExtension('KHR_parallel_shader_compile');
    waiting = Object.entries(SHAPES).map(translate);
    later = Object.entries(LEARNT);
    for (const name in programs) delete programs[name];
    api.on = true;
  }
  // The rest one by one, with pauses: all of them together would hold up the game when it starts
  function nextOne(passed) {
    if ((rest -= passed) > 0 || !later.length) return;
    waiting.push(translate(later.shift()));
    rest = 0.12;
  }
  function lack() { lacks = true; }
  // The program for something that is in view: false if it isn't there yet. Then it comes next, before all others
  function ask(name) {
    if (programs[name]) return true;
    const i = later.findIndex(([other]) => other === name);
    if (i >= 0) waiting.push(translate(later.splice(i, 1)[0]));
    if (waiting.some(w => w.name === name)) lack(); // Not if it never works on this computer
    return false;
  }
  function translate([name, source]) {
    const p = gl.createProgram(), { vertex = BOX, fragment = source } = source, steps = /follow\(|openAt\(|normalAt\(/.test(fragment);
    const parts = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, Sea.SHARED + HEAD + (steps ? STEPS : '') + fragment]].map(([type, text]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(p, shader);
      return shader;
    });
    gl.linkProgram(p);
    return { name, p, parts };
  }

  // Takes in one that is ready. Returns false if there is none
  function finishOne() {
    const i = waiting.findIndex(w => !sooner || gl.getProgramParameter(w.p, sooner.COMPLETION_STATUS_KHR));
    if (i < 0) return false;
    const [{ name, p, parts }] = waiting.splice(i, 1);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn(`No ${name} in the sea:`, gl.getProgramInfoLog(p), ...parts.map(s => gl.getShaderInfoLog(s)));
      return true;
    }
    const at = Sea.socketsOf(p);
    for (const socket of SOCKETS) at[socket] = gl.getUniformLocation(p, socket);
    programs[name] = { p, at, frame: -1 };
    return true;
  }

  // Not too many in one picture
  function prepare() {
    for (const from = performance.now(); waiting.length && performance.now() - from < 8 && finishOne(););
  }

  // The light and the dark colour of a thing
  const FLAT = { tone: [0.93, 0.95, 1], tone2: [0.55, 0.62, 0.82] }; // Of what is only painted, as pearls are
  function tones(o) {
    const { tone, tone2 } = MODELS[o.kind] ? modelOf(o).whole : FLAT;
    return [tone, tone2].map(c => c.map(v => v * 255));
  }
  // Is this kind of thing drawn here, or does it need its flat version?
  const shapeOf = { soup: 'pool' };
  function draws(kind) {
    if (!api.on || !Sea.on || !programs.shadow || !programs.halo) return false;
    shapeOf[kind] ||= MODELS[kind] ? MODELS[kind]({ seed: 1, radius: 20 }, diceOf(1), 20).shape : 'none';
    return !!programs[shapeOf[kind]] && !!programs.gems && !!programs.prisms;
  }

  // ---------- Drawing ----------
  let frame = 0;
  function use(name) {
    const program = programs[name];
    if (program.frame === frame && program === use.last) return program.at;
    if (program.frame === frame) gl.useProgram(program.p);
    else Sea.share(program.p, program.at);
    program.frame = frame;
    use.last = program;
    return program.at;
  }

  // The smallest box around two circles at different depths, as seen on the screen
  function box(at, x, y, z1, r1, z2, r2) {
    const k1 = EYE / (EYE - z1), k2 = EYE / (EYE - z2), dx = x - camera.x, dy = y - camera.y;
    const far = Math.hypot(dx, dy), ux = far > 1 ? dx / far : 1, uy = far > 1 ? dy / far : 0;
    const a = [far * k1, r1 * k1 + 2], b = [far * k2, r2 * k2 + 2];
    const from = Math.min(a[0] - a[1], b[0] - b[1]), to = Math.max(a[0] + a[1], b[0] + b[1]);
    const wide = Math.max(a[1], b[1]), mid = (from + to) / 2, long = (to - from) / 2;
    const cx = ux * mid, cy = uy * mid, w = Math.abs(ux) * long + Math.abs(uy) * wide, h = Math.abs(uy) * long + Math.abs(ux) * wide;
    if (Math.abs(cx) - w > view.width / 2 || Math.abs(cy) - h > view.height / 2) return false; // Out of view
    gl.uniform4f(at.uBox, cx, cy, long, wide);
    gl.uniform2f(at.uAxis, ux, uy);
    return true;
  }

  const moved = new Float32Array(MAX_PARTS * 4), longer = new Float32Array(MAX_PARTS * 4);
  function drawBody(thing, model, size, sink, t) {
    const at = use(model.shape), { o } = thing, R = o.radius, isFree = model.floats || model.hangs; // Free of the floor: it grows as a whole
    const top = model.top - sink, reach = model.reach * (isFree ? size : 1);
    if (!(isFree ? box(at, thing.x, thing.y, top, reach, top - R * (model.hangs ? 4 : 2), model.hangs ? model.foot : reach) : box(at, thing.x, thing.y, top, reach, -DEPTH, model.foot * (model.rubble ? 1 : 1.06)))) return;
    gl.uniform4f(at.uThing, thing.x, thing.y, isFree || model.shape === 'bloom' ? R * size : R, o.seed % 1000);
    gl.uniform4f(at.uHow, sink, thing.flash, model.rock ?? thing.rock, model.top);
    gl.uniform4f(at.uStand, ...model.stand, 0);
    let parts = model.at, more = model.more;
    if (size !== 1 || model.moves) { // Growing, or drifting about
      moved.set(parts);
      longer.set(more);
      for (let i = 0; i < model.parts.length; i++) {
        if (isFree) for (let k = 0; k < 3; k++) moved[i * 4 + k] *= size;
        if (!model.lies) moved[i * 4 + 3] *= Math.max(0.01, size) * (model.moves ? 1 + 0.05 * Math.sin(t * 2 + i) : 1);
        if (!model.floats) for (let k = 0; k < 3; k++) longer[i * 4 + k] *= Math.max(0.02, size);
        if (model.moves) {
          moved[i * 4] += Math.sin(t * 0.8 + i * 1.7) * 1.6;
          moved[i * 4 + 1] += Math.cos(t * 0.63 + i * 2.3) * 1.3;
          moved[i * 4 + 2] += Math.sin(t * 0.5 + i) * 1.5;
        }
      }
      parts = moved;
      more = longer;
    }
    gl.uniform4fv(at.uPart, parts);
    gl.uniform4fv(at.uMore, more);
    gl.uniform1i(at.uParts, model.parts.length);
    gl.uniform3fv(at.uTone, model.tone);
    gl.uniform3fv(at.uTone2, model.tone2);
    gl.uniform3fv(at.uGlow, model.glow);
    gl.uniform3fv(at.uStain, model.stain);
    if (model.cut) gl.uniform4fv(at.uCut, model.cut);
    if (model.lies) gl.uniform4f(at.uFace, model.shape === 'bloom' ? openness(o) : size, 0, 0, 0);
    else if (model.face) gl.uniform4fv(at.uFace, model.face);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function drawShadow(thing, model, size, sink) {
    if (model.lies) return; // Those see to it themselves
    const at = use('shadow'), R = thing.o.radius, isFree = model.floats || model.hangs, high = Math.max(2, DEPTH + Math.min(0, model.top) - sink), low = isFree ? Math.max(0, high - R * (model.hangs ? 2 : 1)) : 0;
    const topR = model.reach * (model.hangs ? 0.62 : 0.82) * size, footR = isFree ? topR : model.rubble ? model.reach * 0.6 : model.foot * 0.86;
    // The floor from the foot to where the shadow of the top ends: 1.38 px further per px of height
    const far = high * 1.38, x = thing.x + 0.52 / 0.62 * high / 2, y = thing.y + 0.68 / 0.62 * high / 2, r = far / 2 + Math.max(topR, footR) + 34;
    if (!box(at, x, y, -DEPTH, r, -DEPTH, r)) return;
    gl.uniform4f(at.uThing, thing.x, thing.y, R, 0);
    gl.uniform4f(at.uHow, 0, 0, 0, 0);
    gl.uniform4f(at.uFace, topR, high, footR, low);
    gl.uniform4f(at.uCut, model.rubble ? 0.5 : model.shape === 'bubbles' ? 0.45 : 1, 0, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function drawPool(l) {
    const at = use('pool');
    if (!box(at, l.x, l.y, 0, l.radius * 1.12 + 60, 0, l.radius * 1.12 + 60)) return;
    gl.uniform4f(at.uThing, l.x, l.y, l.radius, l.seed % 1000);
    gl.uniform4f(at.uHow, 0, 0, 0, 0);
    gl.uniform4f(at.uFace, isBroken(`${l.id}:n0`) ? 0.15 : 1, 0, 0, 0); // A beaten pool lies still
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function drawSmoke(thing, model, size) {
    if (!model.smoke || size < 0.05 || !programs.smoke) return;
    const at = use('smoke'), { from = 0, high, wide, mouth, light, tone, tone2, glow } = model.smoke, dense = model.smoke.dense * (model.shape === 'bloom' ? 0.35 + openness(thing.o) : 1);
    if (!box(at, thing.x, thing.y, high - from, wide * 1.25, -8 - from, mouth * 1.5)) return;
    gl.uniform4f(at.uThing, thing.x, thing.y, thing.o.radius, thing.o.seed % 1000);
    gl.uniform4f(at.uHow, from, 0, 0, 0);
    gl.uniform4f(at.uStand, mouth, 0, 0, 0);
    gl.uniform4f(at.uFace, high, wide, dense * size * 1.35, light);
    gl.uniform3fv(at.uTone, tone);
    gl.uniform3fv(at.uTone2, tone2);
    gl.uniform3fv(at.uGlow, glow);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function drawHalo(thing, model, size, t) {
    const [reach, strength] = model.halo;
    if (!strength || size < 0.05) return;
    const at = use('halo'), deep = model.lies || 0;
    if (!box(at, thing.x, thing.y, -DEPTH * deep, reach, -DEPTH * deep, reach)) return;
    gl.uniform4f(at.uThing, thing.x, thing.y, thing.o.radius, 0);
    gl.uniform4f(at.uHow, 0, 0, 0, 0);
    gl.uniform3fv(at.uGlow, model.glow);
    gl.uniform4f(at.uFace, reach, strength * size * (1 + 0.14 * Math.sin(t * 1.4 + thing.o.seed)), deep, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // A bloom vent opens wide for a puff every few seconds, and closes again slowly: 0 to 1. since: the last puff, in seconds
  const PUFFS = 3.6;
  function puffOf(o) {
    const at = performance.now() / 1000 / PUFFS + o.seed * 0.137, n = Math.floor(at);
    return { n, since: (at - n) * PUFFS, every: PUFFS };
  }
  function openness(o) {
    const { since } = puffOf(o), smooth = (v) => v * v * (3 - 2 * v);
    return since < 0.55 ? smooth(since / 0.55) : 1 - smooth((since - 0.55) / (PUFFS - 0.55));
  }
  // What lies on the floor is seen closer to the middle of the view than it is: where, and how much smaller
  function seenAt(o) {
    const deep = draws(o.kind) && modelOf(o).whole.lies || 0, k = 1 / (1 + Sea.LEAN * deep);
    return { x: camera.x + (o.x - camera.x) * k, y: camera.y + (o.y - camera.y) * k, k, deep };
  }

  // Things sink into the floor as they break and rise as they grow back
  const grown = new Map();         // id → 0 (broken) to 1 (whole)
  let lastAt = 0;
  function grownBy(o, passed) {
    if (o.kind === 'chimney') return 1;
    let size = grown.get(o.id);
    const goal = isBroken(o.id) ? 0 : 1;
    size = size === undefined ? goal : goal ? Math.min(1, size + passed * 0.7) : Math.max(0, size - passed * 2.4);
    if (grown.size > 1500) grown.clear();
    grown.set(o.id, size);
    if (o.bornAt) size *= Math.max(0, Math.min(1, (Date.now() - o.bornAt) / 900, (o.goneAt - Date.now()) / 4000)); // Bloom vents
    return size;
  }

  function draw(t) {
    lacks = false;
    if (!api.on) return;
    if (!programs.shadow || !programs.halo) return;
    frame++;
    const passed = Math.min(0.1, t - lastAt);
    lastAt = t;
    if (!waiting.length) nextOne(passed);
    // The foot of a thing shows further in than its top, so some are in view though their middle isn't
    const range = Math.max(view.width, view.height) / 2 * (1 + Sea.LEAN) + 90, things = [];
    const add = (o, rock) => {
      if (!draws(o.kind)) return;
      const size = grownBy(o, passed), hit = Date.now() - (objectShakes[o.id] || 0);
      const x = o.x + shakeOf(o.id), y = o.y;
      things.push({ o, x, y, size, rock, flash: hit < 220 ? 0.7 * (1 - hit / 220) : 0, far: Math.hypot(x - camera.x, y - camera.y) });
    };
    for (const o of Landmarks.objectsNear(camera.x, camera.y, range)) add(o, ROCK_OF[Biomes.idAt(o.x, o.y)]);
    const marks = Landmarks.landmarksNear(camera.x, camera.y, range), pools = draws('soup') ? marks.filter(l => l.kind === 'soup') : [];
    for (const l of marks) if (l.kind === 'vent') for (const c of chimneysOf(l)) add(c, 0);
    const scenery = Scenery.near(range, t, passed, gl);
    if (!things.length && !pools.length && !scenery.length) return;
    const ease = (v) => v * v * (3 - 2 * v);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const s of scenery) s.floor?.();
    for (const thing of things) {
      const { whole, broken } = modelOf(thing.o), size = ease(thing.size);
      thing.sink = (1 - size) * (whole.lies ? 0 : whole.hangs ? thing.o.radius : whole.floats ? DEPTH - thing.o.radius : DEPTH + whole.top - 4);
      thing.model = whole;
      if (size > 0.02) drawShadow(thing, whole, size, thing.sink);
      if (thing.size < 1 && !thing.o.bornAt) { thing.rubble = broken; drawShadow(thing, broken, 1 - size, 0); }
    }
    pools.forEach(drawPool);
    for (const thing of things) drawHalo(thing, thing.model, ease(thing.size), t);
    // What stands further out leans over what stands further in
    for (const thing of [...things, ...scenery].sort((a, b) => b.far - a.far)) {
      if (!thing.o) { thing.body?.(); continue; }
      const size = ease(thing.size), { model } = thing;
      if (thing.rubble && !model.stays) drawBody(thing, thing.rubble, 1 - size, 0, t);
      if (size > 0.02 || model.stays) drawBody(thing, model, model.lies ? size : model.stand[0] || model.stand[1] || model.floats ? Math.max(0.05, size) : 1, thing.sink, t);
      if (thing.rubble && model.stays) drawBody(thing, thing.rubble, 1 - size, 0, t); // In its crater
    }
    for (const thing of things) drawSmoke(thing, thing.model, ease(thing.size));
    gl.disable(gl.BLEND);
  }

  function chimneysOf(l) {
    if (!l.towers && GreatVents.isGreat(l)) l.chimneys = [...l.chimneys.map(c => ({ ...c, size: c.size * 1.5, dist: c.dist * 1.1 })), ...[1.3, 3.9].map((a, i) => ({ angle: a + l.seed % 7, dist: 92 + 22 * i, size: 21 - 3 * i }))]; // Taller, and with more towers around it
    l.towers ||= [{ angle: 0, dist: 0, size: GreatVents.isGreat(l) ? 58 : 40 }, ...l.chimneys].map((c, i) => ({
      id: `${l.id}:c${i}`, kind: 'chimney', x: l.x + Math.cos(c.angle) * c.dist, y: l.y + Math.sin(c.angle) * c.dist, radius: c.size + 4, seed: l.seed % 1000 + i * 37
    }));
    return l.towers;
  }

  return api;
})();

// What lies or stands on the floor of the sea since long ago. The remains of creatures: skeletons of giant
// tadpoles, the armour of crawlers, empty cells, imprints of the first animals. And between them columns of
// basalt, and clams that snap shut when somebody swims by. In a net of its own, beside what grows there
// (scenery.js), and made of the same parts. Loaded after scenery.js.
(() => {
  const { PI, sin, cos, min, max, exp, hypot, floor, atan2 } = Math, TAU = PI * 2;
  const { DEPTH } = Minerals, { put, spots, turning, lightsOf, liveLights, drawLights, puff, smooth, near } = Scenery.tools;

  // ---------- Shaders ----------
  // Along it, across it, and up from the floor. uMore[0]: which way it lies
  const LYING = `
vec3 lying(vec3 p) { vec2 w = uMore[0].xy; return vec3(dot(p.xy, w), dot(p.xy, vec2(-w.y, w.x)), p.z + DEPTH); }
`;
  // The same shape once more, for the shadow it throws on the floor and the dark around its foot
  const shadeOf = (shape) => shape + `
void main() {
  lookAround();
  if (behindRock(1.)) discard;
  vec2 q = uCam + here * (1. + LEAN) - uThing.xy;
  vec3 p = vec3(q, -DEPTH);
  float light = 1., t = 1.6;
  for (int i = 0; i < 24; i++) { // In short steps: long ones leave rings
    vec3 at = p + SUN * t;
    if (at.z > uHow.w - 3.) break;
    float d = map(at);
    light = min(light, .5 + d / (t * .16 + 1.3));
    if (light < .02) break;
    t += clamp(d * .5, 1.4, 8.);
  }
  float nook = max(0., exp(-max(0., map(p + vec3(0., 0., 1.5))) / 8.) - .06) * .49;
  float dark = 1. - mix(1., smoothstep(.05, .95, light), (.46 + .44 * sun) * pastRock(uThing.xy + q, 1.)) * (1. - nook);
  if (dark < .01) discard;
  result = vec4(0., 0., 0., dark * (1. - fog * .5));
}`;

  // The skeleton of a tadpole of giant size: a skull with large eyes, ribs that still stand, and a long tail that
  // sinks into the sand. uFace: how far the tail swings and where, how wide the ribs are, how many pairs.
  // uCut: how many of them have broken off, how brightly something shines in its eyes
  const BONES = LYING + `
const float SHRINK = .955;                 // From one bone of the back to the next
float swing(float x) { float u = x / uThing.z, k = 1. - u; return uThing.z * uFace.x * k * k * sin(u * 2.6 + uFace.y); }
float neck() { return uThing.z * .34; }
float placeOf(float i) { return neck() - uThing.z * 2.3333 * (1. - pow(SHRINK, i)); }
float countAt(float x) { return log(max(.05, 1. - (neck() - x) / (uThing.z * 2.3333))) / log(SHRINK); }
vec3 skullAt(vec3 q) { return q - vec3(uThing.z * .61, 0., uThing.z * .10); }
float socket(vec3 h) { float R = uThing.z; return length(vec3(h.x - R * .06, abs(h.y) - R * .118, h.z - R * .098)) - R * .084; }
float ribs(vec3 q) {
  float R = uThing.z, side = q.y < 0. ? 3. : 0., W0 = R * uFace.z, best = 9.;                           // No longer steps than this among them
  vec3 a = vec3(q.x, abs(q.y), q.z - R * .03);
  float x0 = placeOf(uFace.w) - W0 * .6, x1 = neck() + 4., away = length(max(vec3(abs(a.x - (x0 + x1) * .5) - (x1 - x0) * .5, a.yz - vec2(W0 + 5., W0 * 1.75)), 0.));
  if (away > 8.) return away;
  float turn = min(2.28, atan(a.y, W0 - a.z)), f = floor(countAt(q.x + W0 * .11 * turn * turn));
  for (int k = 0; k < 2; k++) {
    float j = clamp(f + float(k), 1., uFace.w), W = W0 * (1. - .024 * (j - 3.2) * (j - 3.2)), luck = dice(j * 7.3 + side);
    float reach = luck < uCut.x ? .55 + 1.5 * dice(j * 2.1 + side + 5.) : 2.28, th = clamp(atan(a.y, W - a.z), .06, reach);
    vec3 c = vec3(placeOf(j) - W * .11 * th * th, W * sin(th), W * (1. - cos(th)));
    best = min(best, length(a - c) - R * .0215 * (1.15 - .30 * th));
  }
  return best;
}
float map(vec3 p) {
  float R = uThing.z;
  vec3 q = lying(p);
  if (q.z > R * .50 + 8.) return q.z - R * .50;
  float round2 = length(q.xy) - R * 1.06;
  if (round2 > 34.) return round2;
  q.y -= swing(q.x);
  // Its backbone, with a wing on either side of each bone
  float i = clamp(floor(countAt(q.x) + .5), 0., 21.), s = R * .05 * pow(SHRINK, i);
  vec3 v = q - vec3(placeOf(i), 0., s * (1.05 - .075 * i));
  float d = min(length(v * vec3(1.06, 1., .95)) - s * .95, length(vec3(v.x * 1.6, max(abs(v.y) - s * 1.75, 0.), v.z * 1.2)) - s * .30);
  d = min(d, ribs(q));
  // Its skull, blunt in front, wide at the cheeks
  vec3 h = skullAt(q);
  float wide = R * (.215 - .035 * smoothstep(.0, .24, h.x / R));
  float skull = (length(h / vec3(R * .27, wide, R * .150)) - 1.) * R * .150;
  skull -= R * .014 * smoothstep(R * .05, 0., abs(socket(h) + R * .004)) * step(0., h.z); // Its brows
  skull = carve(skull, -socket(h), R * .018);
  skull = carve(skull, R * .020 - length(vec3(h.x - R * .222, abs(h.y) - R * .036, h.z - R * .078)), R * .010);
  skull = max(skull, -(length(vec3(h.x + R * .10, abs(h.y) - R * .10, h.z - R * .125)) - R * .035 * step(.5, dice(3.)))); // Something has gnawed at it
  // The lower jaw has slipped out in front
  vec2 j = vec2(length(h.xy - vec2(R * .045, R * .012)) - R * .215, h.z + R * .072);
  float jaw = max(length(j) - R * .021, -(h.x + R * .02));
  return min(min(d, skull), jaw) * .80;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  vec3 q = lying(p);
  float R = uThing.z, deep = deepOf(p);
  q.y -= swing(q.x);
  vec4 grain = textureLod(uNoise, unfold(p, n) / 120. + uThing.w * .01, level(120.)), fine = textureLod(uNoise, unfold(p, n) / 36., level(36.));
  float open = openAt(p, n), light = sunAt(p + n), hollow = smoothstep(R * .012, -R * .02, socket(skullAt(q)) - R * .006);
  vec3 tone = mix(uTone2, uTone, smoothstep(.24, .66, grain.r * .55 + fine.r * .45));
  tone = mix(tone, uStain, smoothstep(.75, .1, q.z / (R * .17) + (grain.r - .5) * 1.5) * .72); // Overgrown towards the floor
  tone *= mix(.34, 1., smoothstep(.10, .72, open)) * (1. - .72 * hollow);
  n = normalize(n + vec3((fine.gb - .5) * .5, 0.));
  float crack = smoothstep(1.3, .2, abs(skullAt(q).y - R * .02 + 5. * sin(q.x * .13) + 3. * sin(q.x * .31 + 1.))) * step(R * .40, q.x) * smoothstep(R * .75, R * .60, q.x) * step(R * .12, q.z);
  tone *= 1. - .55 * crack;
  shine = uGlow * uCut.y * hollow * (.8 + .2 * sin(uTime * 1.3 + uThing.w));
  float gleam = pow(max(0., dot(reflect(ray, n), SUN)), 14.);
  return inSea(p, n, tone * 2.15 + .03, shine, open, light) + vec3(1., .97, .90) * gleam * light * .12 * (.35 + .65 * sun) * (1. - deep);
}
`;

  // The armour of a crawler: a head with crescent eyes and long cheek spines, rings that lie over each other, three
  // lobes. uFace.x: how high its middle is. uMore: how it lies. uPart[0]: where its back has broken in
  const ARMOUR = `
mat3 turned() { return mat3(uMore[0].xyz, uMore[1].xyz, uMore[2].xyz); }
const float RING = .078;
float wideAt(float u) { return u > .35 ? .62 * sqrt(max(0., 1. - pow((u - .35) / .60, 2.))) : (.62 - .37 * pow(clamp((.35 - u) / 1.33, 0., 1.), 1.7)) * sqrt(max(0., 1. - pow(max(0., -.62 - u) / .36, 2.))); }
float ringed(float u) { return smoothstep(-.66, -.60, u) * smoothstep(.24, .20, u); }
// How high its back is above its middle, as a share of its length. saw: how far along a ring this is
float backAt(float u, float v, float w, out float saw) {
  float t = clamp(v / max(w, .02), 0., 1.), lobe = v / (.33 * max(w, .05)), rings = ringed(u);
  saw = fract((u + v * .20) / RING);
  float high = .235 * sqrt(max(0., 1. - t * t)) + .070 * sqrt(max(0., 1. - lobe * lobe));
  high += .030 * (saw - .45) * rings * smoothstep(1., .85, t);
  high -= .018 * smoothstep(.07, 0., abs(lobe - 1.) * .3) * step(u, .5);
  high += .050 * exp(-(pow(u - .60, 2.) / .030 + v * v / .022));                                    // Its brow
  high += .062 * smoothstep(.090, .030, length(vec2((u - .47) * .9, v - .33 + (u - .47) * .35)));    // Its eyes
  high += .010 * sin(u * 95.) * smoothstep(-.64, -.70, u);                                          // Its tail plate
  return high;
}
vec3 inIt(vec3 p) { return turned() * (p - vec3(0., 0., uFace.x)); }
float map(vec3 p) {
  float R = uThing.z;
  vec3 q = inIt(p);
  float far = length(q) - R * 1.42;
  if (far > 26.) return far;
  float u = q.x / R, v = abs(q.y) / R, saw, w = wideAt(u), high = backAt(u, v, w, saw);
  w += .050 * saw * ringed(u);                                                                        // Every ring ends in a point
  float top = q.z / R - high, shell = max(top, -top - .050), edge = max((v - w) * .80, max(-u - .98, u - .95));
  float d = max(shell * .60, edge) * R;
  // Spines from its cheeks backwards, and one behind
  vec2 a = vec2(.30, .60), b = vec2(-.46, .74), e = vec2(u, v) - a, g = b - a;
  float k = clamp(dot(e, g) / dot(g, g), 0., 1.);
  d = min(d, (length(vec3(e - g * k, q.z / R - .035 + .05 * k)) - mix(.034, .006, k)) * R * .9);
  k = clamp((-.94 - u) / .42, 0., 1.);
  d = min(d, (length(vec3(u + .94 + .42 * k, v, q.z / R - .03)) - mix(.030, .005, k)) * R * .9);
  float gone = uPart[0].w - length(q - uPart[0].xyz) + lumps(q * .19) * R * .055;
  return carve(d, gone, 1.6) * .92;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  vec3 q = inIt(p);
  float R = uThing.z, deep = deepOf(p), u = q.x / R, v = abs(q.y) / R, saw, w = wideAt(u), high = backAt(u, v, w, saw), under = smoothstep(.02, .04, high - q.z / R);
  vec4 grain = textureLod(uNoise, q.xy / 130. + uThing.w * .01, level(130.)), fine = textureLod(uNoise, unfold(q, n) / 38., level(38.));
  float open = openAt(p, n), light = sunAt(p + n), lobe = smoothstep(.36, .30, v / max(w, .05));
  vec3 tone = mix(uTone2, uTone, smoothstep(.22, .70, grain.r * .6 + fine.r * .4 + .16 * lobe));
  tone *= 1. - .42 * smoothstep(.80, .98, saw) * ringed(u) - .30 * smoothstep(.12, .0, saw) * ringed(u);
  float eye = smoothstep(.080, .050, length(vec2((u - .47) * .9, v - .33 + (u - .47) * .35)));
  tone = mix(tone, uTone2 * .42, eye * .8);
  tone = mix(tone, uTone2 * .55, under * .8);
  tone = mix(tone, uStain, smoothstep(.62, .98, deep + (grain.r - .5) * .8) * .70);
  tone *= mix(.45, 1., smoothstep(.10, .65, open));
  n = normalize(n + vec3((fine.gb - .5) * .35, 0.));
  float gleam = pow(max(0., dot(reflect(ray, n), SUN)), 18.);
  shine = vec3(0.);
  return inSea(p, n, tone * 2.2, shine, open, light) + vec3(1., .96, .90) * gleam * light * (.16 + .34 * eye) * (.35 + .65 * sun) * (1. - deep);
}
`;

  // Dead cells, some of them still joined: the wall stands, fallen in here and there, the skin has sunk and is all
  // wrinkles, and what was the nucleus lies in it like a stone. uPart: where each is, how large, a number of its own.
  // uMore: how each is turned, how far its skin has sunk, on which side its wall has fallen
  const HUSKS = `
float what;                                 // 0 wall, 1 skin, 2 nucleus
float eight(vec2 q, float a) { q = abs(q); return max(max(q.x, q.y), (q.x + q.y) * .70710678) - a; }
float map(vec3 p) {
  float best = 1e9, z = p.z + DEPTH;
  what = 1.;
  if (z > uFace.x) return z - uFace.x + 1.;
  for (int i = 0; i < uParts; i++) {
    vec4 at = uPart[i], how = uMore[i];
    vec2 e = p.xy - at.xy;
    float a = at.z;
    if (length(e) > a * 1.2 + 40.) { best = min(best, length(e) - a * 1.12); continue; }
    e = vec2(dot(e, how.xy), dot(e, vec2(-how.y, how.x)));
    float way = atan(e.y, e.x), id = at.w, side = eight(e, a) + a * .035 * sin(way * 5. + id * 3.);
    float fallen = smoothstep(1.15, .55, abs(mod(way - how.w + PI, 2. * PI) - PI));
    float high = a * (.62 + .10 * sin(way * 3. + id) + .06 * sin(way * 7. - id * 2.)) * (1. - .86 * fallen);
    float wall = max(abs(side + a * .10 + z * .20) - a * .050, z - high);
    float skin = max(abs(z - a * (.10 + .24 * smoothstep(-.75 * a, 0., side)) - a * how.z * lumps(vec3(e * (6.5 / a), id))) - a * .035, side + a * .06);
    vec3 c = vec3(e - a * vec2(.20, -.14), z - a * .17);
    float core = length(c * vec3(1., 1.06, 1.2)) - a * (.27 + .02 * lumps(c * (9. / a)));
    core = carve(core, a * .13 - length(c - a * vec3(-.10, .08, .22)), a * .03);
    float d = min(wall, min(skin, core));
    if (d < best) { best = d; what = d == wall ? 0. : d == core ? 2. : 1.; }
  }
  return best * .74;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  map(p);
  float kind = what, deep = deepOf(p);
  vec4 grain = textureLod(uNoise, p.xy / 105. + uThing.w * .01, level(105.)), fine = textureLod(uNoise, unfold(p, n) / 30., level(30.));
  float open = openAt(p, n), light = sunAt(p + n);
  float film = dot(n, vec3(.8, .6, .3)) * .9 + grain.r * 1.5 + p.z * .01;
  vec3 sheen = .60 + .40 * cos(6.2831853 * (film * vec3(1., 1.12, 1.25) + vec3(.05, .25, .48)));
  vec3 tone = mix(uTone2, uTone, kind < .5 ? .75 + .4 * (fine.r - .5) : .25 + .75 * grain.r);
  tone = mix(tone, uTone * sheen, kind < .5 ? .16 : kind < 1.5 ? .34 : 0.);
  if (kind > 1.5) tone = mix(uGlow * .55, uTone2, .35 + .5 * fine.r);
  tone = mix(tone, uStain, smoothstep(.80, 1.02, deep + (grain.r - .5) * .5) * .55);
  tone *= mix(.52, 1., smoothstep(.10, .62, open));
  n = normalize(n + vec3((fine.gb - .5) * .4, 0.));
  float rim = pow(1. - max(0., dot(n, -ray)), 2.), gleam = pow(max(0., dot(reflect(ray, n), SUN)), 22.);
  shine = vec3(0.);
  return inSea(p, n, tone * 2.5 + .02, shine, open, light) + uTone * rim * .16 * open * (.4 + .6 * sun) + vec3(.95, .98, 1.) * gleam * light * (kind > .5 ? .30 : .14) * (.35 + .65 * sun) * (1. - deep);
}
`;

  // The imprint of one of the first animals: flat as a leaf, quilted from its middle outwards
  const IMPRINT = LYING + `
float relief(vec2 at) {
  vec2 e = lying(vec3(at, -DEPTH)).xy / uThing.z;
  float far = length(e / vec2(1., .74 + .05 * e.x)), v = abs(e.y), inside = smoothstep(1.02, .90, far);
  float ribs = cos(atan(e.x * 1.04, v + .15) * uCut.x + uThing.w), worn = smoothstep(.30, .58, textureLod(uNoise, (at + uThing.xy) / 420., 4.).r);
  float h = -uFace.x * inside + uFace.x * .62 * ribs * inside * smoothstep(.0, .22, v) * smoothstep(1., .80, far) * (.18 + .82 * worn);
  h += uFace.x * .45 * exp(-pow(e.y / .022, 2.)) * smoothstep(1., .9, far) + uFace.x * .55 * exp(-pow((far - 1.06) / .055, 2.)) * (.25 + .75 * worn);
  return h;
}
float map(vec3 p) { return p.z + DEPTH - relief(p.xy); }
void main() {
  lookAround();
  if (behindRock(1.)) discard;
  vec2 w = uCam + here * (1. + LEAN), q = w - uThing.xy, bumps;
  float R = uThing.z;
  if (length(q) > R * 1.35) discard;
  vec2 e = lying(vec3(q, -DEPTH)).xy / R;
  float far = length(e / vec2(1., .74 + .05 * e.x)), step1 = 1.1, h = relief(q);
  vec2 slope = vec2(h - relief(q + vec2(step1, 0.)), h - relief(q + vec2(0., step1))) / step1;
  vec3 ground = floorTone(w, bumps), tone = mix(ground, uTone * (.35 + .65 * dot(ground, vec3(.4))) * 2., .32 * smoothstep(1.08, .94, far));
  float nook = (1. - .40 * smoothstep(.1, -1.2, h / uFace.x) * smoothstep(1.1, .9, far)) * mix(.70, 1., openAt(vec3(q, h - DEPTH + .4), normalize(vec3(slope, 1.))));
  vec3 color = floorLit(w, tone, slope * 1.5 + bumps * .5, pastRock(w, 1.), nook);
  result = vec4(veil(color, color * .4, here, water, sun), 1.) * smoothstep(1.30, 1.08, far);
}`;

  // Columns of basalt, as lava leaves them where it cools slowly: six sides each, no two of the same height.
  // uFace: how high the highest is, how wide each one is. uPart, uMore: how high each of them is, row by row
  const ACROSS = 9, ROWS = 12;               // As many as there is room for in uPart and uMore
  const COLUMNS = `
float whose;                                // A number of the column that is closest
vec2 atHex(vec2 p) {                        // From the middle of the closest hexagon
  const vec2 S = vec2(1., 1.7320508);
  vec4 c = floor(vec4(p, p - vec2(.5, .8660254)) / S.xyxy + .5);
  vec2 a = p - c.xy * S, b = p - vec2(.5, .8660254) - c.zw * S;
  return dot(a, a) < dot(b, b) ? a : b;
}
float hexFar(vec2 p) { p = abs(p); return max(p.x, p.x * .5 + p.y * .8660254); }
float topOf(vec2 c) {
  int row = int(floor(c.y * 1.1547005 + .5)) + ${ROWS >> 1}, col = int(floor(c.x - .5 * float(row & 1) + .5)) + ${ACROSS >> 1};
  if (row < 0 || row >= ${ROWS} || col < 0 || col >= ${ACROSS}) return 0.;
  int i = row * ${ACROSS} + col, k = i >> 2;
  return (k < ${14} ? uPart[k] : uMore[k - ${14}])[i & 3];
}
float map(vec3 p) {
  float w = uFace.y, z = p.z + DEPTH, best = w * .75;
  if (z > uFace.x + 5.) return z - uFace.x;
  float out2 = length(p.xy) - uThing.z * 1.1;
  if (out2 > 30.) return out2;
  vec2 q = p.xy / w, e = atHex(q), mid = q - e, s = vec2(e.x < 0. ? -1. : 1., e.y < 0. ? -1. : 1.);
  whose = 0.;
  for (int i = 0; i < 4; i++) { // Its own, and those on this side of it
    vec2 c = mid + (i == 0 ? vec2(0.) : i == 1 ? vec2(s.x, 0.) : vec2(i == 2 ? .5 : -.5, .8660254) * s);
    float high = topOf(c);
    if (high < 3.) continue;
    vec2 f = q - c, d = vec2((hexFar(f) - .5) * w + 1.5, z - high - dot(f, fract(high * vec2(3.1, 2.3)) - .5) * w * .22);
    float far = length(max(d, 0.)) + min(max(d.x, d.y), 0.) - .9;
    if (far < best) { best = far; whose = fract(high * 7.77); }
  }
  return best * .88;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  map(p);
  float id = whose, deep = deepOf(p), z = p.z + DEPTH, top = smoothstep(.55, .85, n.z);
  vec4 grain = textureLod(uNoise, unfold(p, n) / 95. + id, level(95.)), fine = textureLod(uNoise, unfold(p, n) / 28. + id, level(28.));
  float open = openAt(p, n), light = sunAt(p + n);
  float joint = smoothstep(.10, .02, abs(fract(z / 17. + id * 5. + (grain.r - .5) * .5) - .5)) * (1. - top);
  vec3 tone = mix(uTone2, uTone, .30 + .40 * grain.r + .22 * (id - .5) + .34 * top) * (1. - .42 * joint);
  float moss = smoothstep(.52, .66, grain.r + .22 * (fract(id * 3.3) - .5) + .10 * (fine.r - .5)) * top;
  tone = mix(tone, uStain * (.7 + .6 * fine.r), moss * .85);
  tone *= mix(.40, 1., smoothstep(.10, .70, open));
  n = normalize(n + vec3((fine.gb - .5) * .5, 0.));
  shine = uGlow * smoothstep(.55, 1., deep) * (1. - top) * (.5 + .5 * sin(uTime * .5 + id * 20.));   // Down between them it is still warm
  float gleam = pow(max(0., dot(reflect(ray, n), SUN)), 12.);
  return inSea(p, n, tone * 2.1, shine, open, light) + vec3(.9, .95, 1.) * gleam * light * .10 * (.35 + .65 * sun);
}
`;

  // A clam. Its lips fit into each other, and between them its flesh glows in all colours. uFace.x: how wide it is open
  const CLAM = LYING + `
float what;                                 // 0 shell, 1 flesh
float lips(float x) { return sin(x * uCut.x + uCut.y); }
float map(vec3 p) {
  float R = uThing.z, open = uFace.x;
  vec3 q = lying(p);
  float ball = length(q - vec3(0., 0., R * .4)) - R * 1.08;
  what = 0.;
  if (ball > 26.) return ball;
  float x = q.x / R, round2 = sqrt(max(0., 1. - x * x)), tall = R * (.16 + .80 * pow(round2, .8)), up = clamp(q.z / tall, 0., 1.1);
  float wave = R * .085 * lips(x) * smoothstep(.30, 1., up), y = abs(q.y - wave);
  // How far each half stands off the middle: a belly below, lips that meet above, or not if it is open
  float off = R * round2 * (.47 * sin(min(3.1, 2.75 * pow(up, .62) + .28)) + .54 * open * pow(up, 1.35)) + R * .018 * cos(x * uCut.x * 2.) * up;
  float shell = max((abs(y - off) - R * .045) * .62, (q.z - tall) * .8);
  shell = max(shell, (abs(x) - 1.) * R);
  float flesh = max((y - off) * .62, (q.z - tall + R * (.10 + .20 * (1. - open)) - R * .045 * sin(x * 21. + y * .3) * smoothstep(.2, .9, y / max(off, 1.)) + R * .20 * exp(-pow(y / (R * .055), 2.))) * .7);
  flesh = max(flesh, (abs(x) - .95) * R);
  what = flesh < shell ? 1. : 0.;
  return min(shell, flesh) * .88;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  map(p);
  float kind = what, R = uThing.z, deep = deepOf(p);
  vec3 q = lying(p);
  float x = q.x / R, up = q.z / R;
  vec4 grain = textureLod(uNoise, unfold(q, n) / 90. + uThing.w * .01, level(90.)), fine = textureLod(uNoise, unfold(q, n) / 26., level(26.));
  float open = openAt(p, n), light = sunAt(p + n);
  vec3 tone;
  shine = vec3(0.);
  if (kind < .5) { // Chalk in layers, one for every year
    float years = .5 + .5 * sin((up + x * x * .5) * 46. + grain.r * 7.);
    tone = mix(uTone2, uTone, .40 + .45 * grain.r + .22 * years);
    tone = mix(tone, uStain, smoothstep(.50, .95, deep + (grain.r - .5) * .7) * .62);
  } else {
    float off = abs(q.y - R * .085 * lips(x)) / R, dots = smoothstep(.56, .70, textureLod(uNoise, q.xy / 33. + uThing.w * .03, level(33.)).r), edge = smoothstep(.05, .30, off);
    tone = mix(uGlow * .35, uGlow, edge * (.55 + .6 * grain.r));
    tone = mix(tone, vec3(.96, 1., .92) * .9 + uGlow * .2, dots * edge * .75);
    tone = mix(tone, uGlow.brg, smoothstep(.55, .75, fine.r) * .30);
    shine = tone * .16 * (.7 + .3 * sin(uTime * .8 + x * 6.));
  }
  tone *= mix(.42, 1., smoothstep(.10, .66, open));
  n = normalize(n + vec3((fine.gb - .5) * .35, 0.));
  float gleam = pow(max(0., dot(reflect(ray, n), SUN)), kind > .5 ? 30. : 14.);
  return inSea(p, n, tone * (kind > .5 ? 1.6 : 2.1), shine, open, light) + vec3(1.) * gleam * light * (kind > .5 ? .40 : .10) * (.35 + .65 * sun) * (1. - deep);
}
`;
  const solid = (name, shape) => ({ [name]: shape + Minerals.FOLLOW, [`${name}Shade`]: shadeOf(shape.slice(0, shape.indexOf('vec3 colorAt('))) });
  Minerals.learn({ ...solid('bones', BONES), ...solid('armour', ARMOUR), ...solid('husks', HUSKS), imprint: IMPRINT, ...solid('columns', COLUMNS), ...solid('clam', CLAM) });

  // ---------- Colours: light, dark, what grows on it ----------
  const BONE = {
    open: [[0.95, 0.93, 0.84], [0.62, 0.58, 0.48], [0.24, 0.36, 0.30]], shallows: [[1, 0.96, 0.84], [0.70, 0.62, 0.44], [0.32, 0.46, 0.22]],
    rift: [[0.80, 0.70, 0.62], [0.42, 0.30, 0.26], [0.30, 0.14, 0.10]], ice: [[0.92, 0.97, 1], [0.54, 0.66, 0.78], [0.46, 0.60, 0.70]],
    abyss: [[0.82, 0.82, 0.94], [0.42, 0.40, 0.58], [0.16, 0.14, 0.30]], iron: [[0.96, 0.80, 0.60], [0.60, 0.36, 0.22], [0.48, 0.20, 0.10]],
    gardens: [[1, 0.92, 0.92], [0.66, 0.50, 0.56], [0.46, 0.22, 0.42]], lostcity: [[0.96, 1, 0.92], [0.60, 0.68, 0.58], [0.28, 0.44, 0.36]]
  };
  const PLATES = {
    open: [[0.74, 0.60, 0.46], [0.30, 0.22, 0.20], [0.22, 0.34, 0.30]], shallows: [[0.90, 0.66, 0.40], [0.44, 0.24, 0.16], [0.34, 0.46, 0.22]],
    rift: [[0.56, 0.36, 0.32], [0.20, 0.10, 0.12], [0.36, 0.14, 0.08]], abyss: [[0.52, 0.48, 0.80], [0.16, 0.14, 0.32], [0.14, 0.12, 0.26]],
    iron: [[0.92, 0.58, 0.30], [0.40, 0.16, 0.10], [0.46, 0.20, 0.10]], gardens: [[0.84, 0.54, 0.70], [0.36, 0.16, 0.34], [0.40, 0.22, 0.42]],
    lostcity: [[0.66, 0.76, 0.66], [0.26, 0.36, 0.34], [0.26, 0.42, 0.36]], ice: [[0.66, 0.78, 0.88], [0.28, 0.38, 0.50], [0.42, 0.54, 0.62]]
  };
  const EMPTY = { open: [[0.80, 0.84, 0.92], [0.36, 0.40, 0.52], [0.22, 0.32, 0.30]], abyss: [[0.66, 0.70, 0.96], [0.26, 0.24, 0.46], [0.14, 0.12, 0.26]], iron: [[0.92, 0.80, 0.68], [0.48, 0.32, 0.26], [0.46, 0.20, 0.10]] };
  const STONE = {
    open: [[0.42, 0.44, 0.50], [0.15, 0.16, 0.21], [0.32, 0.52, 0.40]], rift: [[0.40, 0.35, 0.36], [0.13, 0.10, 0.12], [0.62, 0.36, 0.16]],
    iron: [[0.56, 0.42, 0.36], [0.22, 0.13, 0.12], [0.74, 0.40, 0.18]], ice: [[0.52, 0.60, 0.70], [0.20, 0.25, 0.33], [0.80, 0.90, 0.96]], abyss: [[0.36, 0.35, 0.50], [0.12, 0.11, 0.20], [0.30, 0.50, 0.66]]
  };
  const FLESH = [[0.10, 0.62, 0.95], [0.10, 0.85, 0.70], [0.60, 0.26, 0.95], [0.95, 0.42, 0.30], [0.22, 0.36, 1]];
  const coloursOf = (looks, biome) => { const [uTone, uTone2, uStain] = looks[biome] || looks.open; return { uTone, uTone2, uStain }; };
  const wayOf = (a) => spots([[cos(a), sin(a), 0, 0]]);
  const shade = (name, thing, wide) => put(`${name}Shade`, thing, [-DEPTH, wide, -DEPTH, wide], thing.values);

  // ---------- The kinds ----------
  const kinds = {
    bones: {
      make(thing, roll, biome) {
        const R = roll(150, 208), top = -DEPTH + R * 0.5;
        return {
          R, reach: R * 1.4, top, lights: lightsOf(thing, roll, R * 0.5, 0.72), glow: 0,
          values: {
            uHow: [0, 0, 0, top], uFace: [roll(0.10, 0.20), roll(-0.5, 1.6), roll(0.24, 0.285), floor(roll(6, 8.9))], uCut: [roll(0.18, 0.5), 0, 0, 0], uMore: wayOf(roll(0, TAU)),
            uGlow: biome === 'rift' || biome === 'iron' ? [1, 0.45, 0.12] : [0.25, 0.85, 1], ...coloursOf(BONE, biome)
          }
        };
      },
      // Something seems to look back at whoever comes close
      live(thing, t, passed) {
        liveLights(thing, t, passed);
        thing.glow += (near(thing.x, thing.y, 60, 260) - thing.glow) * (1 - exp(-passed * 1.4));
        thing.values.uCut[1] = 0.04 + 0.7 * thing.glow;
      },
      floor(thing) { shade('bones', thing, thing.R * 1.16 + 46); },
      body(thing) { put('bones', thing, [thing.top, thing.R * 1.04, -DEPTH, thing.R * 1.1], thing.values); },
      over(thing, isAbove) { if (!isAbove) drawLights(thing); }
    },
    armour: {
      make(thing, roll, biome) {
        const R = roll(74, 118), high = -DEPTH + R * roll(0.02, 0.10), a = roll(0, TAU), far = R * roll(0.2, 0.5), top = high + R * 0.62;
        return {
          R, reach: R * 1.7, top,
          values: {
            uHow: [0, 0, 0, min(-9, top)], uFace: [high, 0, 0, 0], uMore: turning(roll(0, TAU), roll(-0.22, 0.22), roll(-0.30, 0.30)),
            uPart: spots([[cos(a) * far, sin(a) * far * 0.6, R * 0.26, roll() < 0.75 ? R * roll(0.16, 0.36) : -9]]), uGlow: [0, 0, 0], ...coloursOf(PLATES, biome)
          }
        };
      },
      floor(thing) { shade('armour', thing, thing.R * 1.2 + 46); },
      body(thing) { put('armour', thing, [min(-9, thing.top), thing.R * 1.12, -DEPTH, thing.R * 1.16], thing.values); }
    },
    husks: {
      make(thing, roll, biome) {
        const a = roll(37, 46), turn = roll(0, TAU), parts = [], ways = [], taken = new Set(['0,0']), count = floor(roll(2, 4.9));
        let at = [0, 0];
        // A joined creature, as far as it still holds together, and one that has come off
        for (let i = 0; i < count; i++) {
          parts.push([(cos(turn) * at[0] - sin(turn) * at[1]) * a * 2, (sin(turn) * at[0] + cos(turn) * at[1]) * a * 2, a * roll(0.96, 1.03), roll(0, 9)]);
          ways.push([cos(turn), sin(turn), roll(0.05, 0.10), roll(0, TAU)]);
          for (let k = 0; k < 9; k++) { const [dx, dy] = [[1, 0], [0, 1], [-1, 0], [0, -1]][floor(roll(0, 3.99))], to = [at[0] + dx, at[1] + dy]; if (!taken.has(to.join())) { taken.add(to.join()); at = to; break; } }
        }
        const off = roll(0, TAU), loose = roll(0, TAU), away = a * roll(3.9, 4.7);
        parts.push([cos(off) * away, sin(off) * away, a * roll(0.8, 1), roll(0, 9)]);
        ways.push([cos(loose), sin(loose), roll(0.05, 0.11), roll(0, TAU)]);
        const mx = parts.reduce((n, p) => n + p[0], 0) / parts.length, my = parts.reduce((n, p) => n + p[1], 0) / parts.length;
        for (const p of parts) { p[0] -= mx; p[1] -= my; }
        const R = max(...parts.map(p => hypot(p[0], p[1]) + p[2] * 1.1));
        return { R, reach: R * 1.3 + 40, values: { uHow: [0, 0, 0, -DEPTH + a * 0.78], uFace: [a * 0.76, 0, 0, 0], uPart: spots(parts), uMore: spots(ways), uParts: parts.length, uGlow: [0.52, 0.34, 0.66], ...coloursOf(EMPTY, biome) } };
      },
      floor(thing) { shade('husks', thing, thing.R * 1.1 + 30); },
      body(thing) { put('husks', thing, [thing.values.uHow[3], thing.R * 1.05, -DEPTH, thing.R * 1.05], thing.values); }
    },
    imprint: {
      make(thing, roll) {
        const R = roll(72, 128);
        return { R, reach: R * 1.5, values: { uHow: [0, 0, 0, -DEPTH + 4], uFace: [roll(3.4, 5.2), 0, 0, 0], uCut: [roll(15, 22), 0, 0, 0], uMore: wayOf(roll(0, TAU)), uTone: [0.86, 0.72, 0.58], uTone2: [0.4, 0.3, 0.24], uStain: [0, 0, 0], uGlow: [0, 0, 0] } };
      },
      floor(thing) { put('imprint', thing, [-DEPTH, thing.R * 1.36, -DEPTH, thing.R * 1.36], thing.values); }
    },
    columns: {
      make(thing, roll, biome) {
        const wide = roll(29, 36), R = wide * roll(3.6, 4.4), most = roll(72, 92), a = roll(0, TAU), away = R * roll(0.05, 0.32), bend = [roll(0, TAU), roll(0, TAU), roll(0, TAU)];
        // Steeper on one side, frayed at the edge, and some have broken off
        const tops = Array.from({ length: ACROSS * ROWS }, (_, i) => {
          const row = floor(i / ACROSS) - (ROWS >> 1), x = (i % ACROSS - (ACROSS >> 1) + (row & 1) * 0.5) * wide, y = row * 0.8660254 * wide, way = atan2(y, x), luck = roll();
          const far = hypot(x - cos(a) * away, y - sin(a) * away) / R * (1 + 0.14 * sin(way * 2 + bend[0]) + 0.10 * sin(way * 3 + bend[1]) + 0.06 * sin(way * 5 + bend[2])) + 0.12 * (luck - 0.5);
          return (hypot(x, y) < R * 1.1 ? 1 : 0) * most * smooth(1.04, 0.08, far) * (0.68 + 0.32 * luck) * (roll() < 0.13 ? 0.45 : 1);
        });
        const high = max(...tops) + 3, four = (k) => tops.slice(k * 4, k * 4 + 4), rows = (from, count) => spots(Array.from({ length: count }, (_, k) => four(from + k)));
        return {
          R, reach: R * 1.6, top: -DEPTH + high,
          values: { uHow: [0, 0, 0, -DEPTH + high + 1], uFace: [high, wide, 0, 0], uPart: rows(0, 14), uMore: rows(14, 13), uGlow: biome === 'rift' ? [0.9, 0.28, 0.06] : [0, 0, 0], ...coloursOf(STONE, biome) }
        };
      },
      floor(thing) { shade('columns', thing, thing.R * 1.35 + 50); },
      body(thing) { put('columns', thing, [thing.top, thing.R * 1.28, -DEPTH, thing.R * 1.34], thing.values); }
    },
    clams: {
      make(thing, roll, biome) {
        const flesh = FLESH[floor(roll(0, FLESH.length - 0.01))], count = floor(roll(1, 3.9));
        const all = Array.from({ length: count }, (_, i) => {
          const a = roll(0, TAU), far = i ? 104 + 26 * i : 0, R = i ? roll(38, 54) : roll(56, 74);
          return { x: thing.x + cos(a) * far, y: thing.y + sin(a) * far, R, seed: thing.seed + i * 31, open: 0.8, beat: roll(0, 9), top: -DEPTH + R * 1.02, values: { uHow: [0, 0, 0, -DEPTH + R * 1.02], uFace: [0.8, 0, 0, 0], uCut: [roll(8.5, 11.5), roll(0, TAU), 0, 0], uMore: wayOf(roll(0, TAU)), uGlow: flesh, ...coloursOf(BONE, biome) } };
        });
        return { R: 90, reach: 260, all };
      },
      // Shut in a moment, and open again only once everybody has long been gone
      live(thing, t, passed) {
        for (const c of thing.all) {
          const isNear = near(c.x, c.y, c.R + 34, c.R + 78) > 0.3;
          if (isNear) { if (c.open > 0.5 && !c.isShut) puff(c.x, c.y, 0.55, 26, [0.75, 0.9, 1]); c.isShut = true; c.waits = t + 2.6; } else if (t > (c.waits || 0)) c.isShut = false;
          const to = c.isShut ? 0.015 : 0.78 + 0.16 * sin(t * 0.5 + c.beat);
          c.open += (to - c.open) * (1 - exp(-passed * (c.isShut ? 9 : 0.55)));
          c.values.uFace[0] = c.open;
        }
      },
      floor(thing) { for (const c of thing.all) shade('clam', c, c.R * 1.35 + 40); },
      body(thing) { for (const c of thing.all) put('clam', c, [c.top, c.R * 1.3, -DEPTH, c.R * 1.2], c.values); }
    }
  };
  const both = (name) => [`${name}Shade`, name];
  Scenery.learn({
    kinds, room: { bones: 190, armour: 130, husks: 235, imprint: 130, columns: 175, clams: 200 },
    madeOf: { bones: both('bones'), armour: both('armour'), husks: both('husks'), imprint: ['imprint'], columns: both('columns'), clams: both('clam') },
    called: { bones: ['bones'], armour: ['armour'], husks: ['husks'], imprint: ['imprint'], columns: ['columns'], clams: ['clams'] },
    // Its net: how wide the meshes are, how many of them hold something, and what there is in each biome
    net: {
      size: 1250, chance: 0.5, salt: 6100, first: ['bones', 'armour'], lives: {
        open: { bones: 3, armour: 2.5, husks: 2.5, imprint: 1.5, columns: 2, clams: 1.5 }, shallows: { clams: 4, armour: 2.5, bones: 1.5, husks: 1.5, imprint: 1.5 },
        rift: { columns: 5, bones: 2.5, armour: 1.5 }, ice: { bones: 3, husks: 2, columns: 2, armour: 1 }, abyss: { bones: 4, husks: 3, armour: 2, columns: 1 },
        lostcity: { husks: 2, armour: 2, bones: 1.5, clams: 1.5 }, gardens: { clams: 3, armour: 2, imprint: 2, bones: 1.5, husks: 1 }, iron: { columns: 3, armour: 3, bones: 2, imprint: 1.5 },
        anemones: { bones: 2, armour: 1, clams: 1 }
      }
    }
  });
})();

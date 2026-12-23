// The giants that pass far below now and then: a shadow on the sea floor, and where it is
// dark the lights along their bodies. This is what they look like, for the shader of the
// sea (sea.js); where and when one comes is in scenery.js. Loaded before both.
const Giants = (() => {
  // size: how long they are, from and to. glow: the colour of their lights
  // stroke: those that swim in strokes - how many radians a second, and how far each carries them
  const KINDS = [
    { name: 'anomalocaris', size: [1000, 1700], glow: [0.35, 0.75, 1] },
    { name: 'jellyfish', size: [1150, 1750], glow: [0.8, 0.5, 1], stroke: [1.3, 46] },
    { name: 'nautiloid', size: [1350, 1900], glow: [0.35, 1, 0.75], stroke: [1.6, 34] },
    { name: 'scorpion', size: [1100, 1700], glow: [1, 0.7, 0.35], stroke: [1.5, 24] },
    { name: 'trilobite', size: [1000, 1550], glow: [0.5, 0.95, 1] },
    { name: 'siphonophore', size: [1500, 1950], glow: [1, 0.5, 0.42] },
    { name: 'dickinsonia', size: [1000, 1500], glow: [0.55, 0.6, 1] }
  ];

  // Each takes a point in the creature's own frame (x: ahead, y: to its side, both in lengths of
  // its body) and its clock in seconds. Gives x: how dark it makes the floor, y: its lights
  const SHAPES = `
const float EDGE = .013; // How soft their outlines are
float within(float d) { return smoothstep(EDGE, -EDGE, d); }
vec2 turned(vec2 v, float a) { return vec2(v.x * cos(a) + v.y * sin(a), v.y * cos(a) - v.x * sin(a)); }
float egg(vec2 p, vec2 r) { float k = length(p / r); return k * (k - 1.) / max(length(p / (r * r)), .0001); }
float stick(vec2 p, vec2 a, vec2 b, float thick, float thin) {
  vec2 v = p - a, w = b - a;
  float k = clamp(dot(v, w) / dot(w, w), 0., 1.);
  return length(v - w * k) - mix(thick, thin, k);
}
float spark(vec2 p) { return exp(-dot(p, p) * 9000.); }
float wave(float at) { return .25 + .75 * pow(.5 + .5 * sin(at), 3.); } // Lights that go on one after the other

vec2 anomalocaris(vec2 p, float t) {
  float x = clamp(p.x + .5, 0., 1.), bend = .040 * sin(x * 6. - t * 1.1) * (1. - x * .75);
  p.y -= bend;
  float soft = .015, wide = .088 * pow(max(x, .0001), .55) * pow(max(1. - x, .0001), .30) * 1.75;
  float body = smoothstep(soft, -soft, abs(p.y) - wide) * smoothstep(-.5 - soft, -.5 + soft, p.x) * smoothstep(.5 + soft, .5 - soft, p.x);
  // Rows of lobes along both sides, beating one after the other
  float n = (p.x + .40) / .80 * 13., lobe = 0., lamps = 0.;
  for (int i = -1; i <= 1; i++) {
    float id = floor(n) + float(i);
    if (id < 0. || id > 12.) continue;
    float beat = sin(t * 1.7 - id * .75), reach = (.060 + .085 * sin(3.14159265 * (id + .5) / 13.)) * (.86 + .14 * beat), out2 = (abs(p.y) - wide * .7) / reach;
    vec2 v = vec2((n - id - .5 + (.55 + .20 * beat) * out2 * out2) * .78, out2 - .30);
    lobe = max(lobe, smoothstep(.16, -.16, length(v * vec2(1.15, 1.)) - .62));
    lamps += spark(vec2(p.x - ((id + .5) / 13. * .80 - .40), abs(p.y) - wide * .74)) * wave(t * 1.3 - id * .55);
  }
  // A fan at its end, and two long arms rolled up in front
  float fan = 0.;
  for (int i = -1; i <= 1; i++) { vec2 v = turned(p - vec2(-.49, -bend * .2), 3.14159265 + float(i) * .55 + .12 * sin(t + float(i))); fan = max(fan, smoothstep(.016, -.016, abs(v.y) - .022 * sin(3.14159265 * clamp(v.x / .19, 0., 1.))) * step(0., v.x) * smoothstep(.24, .17, v.x)); }
  vec2 v = vec2(p.x - .47, abs(p.y) - .030);
  float curl = .030 + .010 * sin(t * .9 + sign(p.y)), arm = abs(length(v - vec2(.085, .012)) - .062) - .010 * (1. - smoothstep(.0, .16, v.x));
  arm = smoothstep(.012, -.012, arm + smoothstep(.02, -.03, v.y + curl) * .08);
  return vec2(max(max(body, lobe * .72), max(fan * .7, arm * .8)), lamps);
}

vec2 jellyfish(vec2 p, float t) {
  // The bell: a dome ahead, a wavy hem behind
  float squeeze = .5 + .5 * sin(t * 1.3), wide = mix(.250, .190, squeeze), tall = mix(.150, .195, squeeze);
  vec2 v = p - vec2(.25, 0.);
  float side = wide * (1. - (.08 + .26 * squeeze) * pow(clamp(-v.x / .10, 0., 1.), 2.)), across = clamp(v.y / side, -1., 1.);
  float hem = .085 + .013 * cos(across * 17.) - .03 * across * across;
  float bell = within(v.x > 0. ? egg(v, vec2(tall, wide)) : max(abs(v.y) - side, -v.x - hem));
  // Seen through: thicker towards its rim, with seams from top to hem
  float turn = asin(clamp(v.y / (side * sqrt(max(.02, 1. - max(0., v.x * v.x * sign(v.x)) / (tall * tall)))), -1., 1.));
  float dark = bell * (.60 + .26 * pow(abs(turn) / 1.5708, 2.) + .16 * smoothstep(.55, 1., cos(turn * 8.)) + .20 * smoothstep(.055, .0, abs(v.x + hem - .012)));
  float lamps = .42 * exp(-dot(v - vec2(.03, 0.), v - vec2(.03, 0.)) * 260.);
  for (int i = 0; i < 7; i++) {
    float a = (float(i) - 3.) * .44, y = sin(a);
    lamps += 1.5 * spark((v - vec2(-.070 + .03 * y * y, y * side * .96)) * .85) * wave(t * 1.3 - abs(a) * 1.4);
  }
  // Four frilled arms, and threads from its hem
  float rim = wide * (.92 - .26 * squeeze);
  for (int i = 0; i < 4; i++) {
    float k = float(i) - 1.5, run = (.19 - p.x) / (.50 - .05 * abs(k));
    if (run < 0. || run > 1.) continue;
    float y = p.y - k * .046 * (1. + .9 * run) - .040 * run * sin(run * 6.5 - t * 1.3 + k * 1.9);
    dark = max(dark, .84 * within(abs(y) - .026 * pow(1. - run, .7) * (1. + .40 * sin(run * 44. + k * 2.3 - t * .9))) * smoothstep(1., .85, run));
    lamps += spark(vec2((fract(run * 6. + k * .4) - .5) * .08, y)) * .85 * wave(t * 1.3 - run * 5.) * (1. - run);
  }
  for (int i = 0; i < 9; i++) {
    float k = (float(i) - 4.) / 4., run = (.19 - p.x) / (.68 - .16 * k * k);
    if (run < 0. || run > 1.) continue;
    float y = p.y - k * rim * .97 * (1. - .30 * run) - .034 * run * sin(run * 8. - t * 1.3 + k * 4.);
    dark = max(dark, within(abs(y) - .004) * .72 * (1. - .75 * run));
  }
  return vec2(dark, lamps);
}

vec2 nautiloid(vec2 p, float t) {
  float squeeze = .5 + .5 * sin(t * 1.6);
  // A long straight shell, its tip ahead, ringed all the way
  float run = (.56 - p.x) / .68, wide = .066 * pow(clamp(run, 0., 1.), .82), across = p.y / max(wide, .001);
  float shell = within(max(abs(p.y) - wide, (run - 1.) * .68)) * step(0., run);
  float ring = .5 + .5 * cos(pow(clamp(run, 0., 1.), .8) * 92. - across * across * 2.2);
  float dark = shell * (.66 + .34 * smoothstep(.25, .7, ring)), lamps = 0.;
  float n = run * 11., id = floor(n);
  if (id >= 1. && id < 11.) lamps += spark(vec2((n - id - .5) * .062, abs(p.y) - .066 * pow((id + .5) / 11., .82) * .75)) * wave(t * 1.6 + id * .7);
  // Its head, an eye on each side
  vec2 h = vec2(p.x + .150, abs(p.y));
  dark = max(dark, .92 * within(min(egg(h, vec2(.058, .056)), length(h - vec2(-.004, .054)) - .020)));
  lamps += 1.3 * spark((h - vec2(-.004, .058)) * .75);
  // Arms that spread, and close with every stroke
  for (int i = 0; i < 8; i++) {
    float k = (float(i) - 3.5) / 3.5, far = (-.175 - p.x) / (.40 - .07 * k * k);
    if (far < 0. || far > 1.) continue;
    float y = p.y - k * (.042 + mix(.155, .045, squeeze) * far * sqrt(far)) - .024 * far * sin(far * 6. - t * 1.6 + k * 5.);
    dark = max(dark, .80 * within(abs(y) - .013 * (1. - far) - .002) * (1. - .45 * far) * smoothstep(1., .75, far));
    lamps += spark(vec2((far - .93) * .4, y)) * .6 * squeeze;
  }
  return vec2(dark, lamps);
}

vec2 scorpion(vec2 p, float t) {
  float back = clamp((.12 - p.x) / .62, 0., 1.);
  p.y -= .045 * back * sin(back * 3.6 - t * 1.1);
  vec2 q = vec2(p.x, abs(p.y));
  // The shield over its head, then twelve rings, each narrower than the one before
  float shield = max(egg(q - vec2(.19, 0.), vec2(.150, .125)), .165 - p.x);
  float n = (.165 - p.x) / .47 * 12., id = floor(n), ring = n - id, wide = mix(.120, .024, pow(clamp((id + .5) / 12., 0., 1.), 1.2));
  float dark = within(shield) * .95, lamps = 0.;
  if (id >= 0. && id < 12.) {
    dark = max(dark, within(q.y - wide * (.92 + .11 * smoothstep(0., .8, ring) * smoothstep(1., .8, ring))) * (.62 + .34 * smoothstep(0., .22, min(ring, 1. - ring))));
    lamps += spark(vec2((ring - .55) * .039, q.y - wide * .72)) * wave(t * 1.5 - id * .5);
  }
  dark = max(dark, .9 * within(stick(q, vec2(-.30, 0.), vec2(-.56, 0.), .024, .001)));
  // Two oars, three pairs of legs
  float row = sin(t * 1.5), a = 1.72 + .32 * row, b = 2.42 + .55 * sin(t * 1.5 - 1.);
  vec2 elbow = vec2(.13, .105) + .135 * vec2(cos(a), sin(a)), blade = turned(q - elbow, b);
  dark = max(dark, .85 * within(min(stick(q, vec2(.13, .095), elbow, .021, .015), egg(blade - vec2(.082, 0.), vec2(.096, .036)))));
  lamps += spark(blade - vec2(.115, 0.)) * .5;
  for (int i = 0; i < 3; i++) {
    float k = float(i), turn = 1.42 - .30 * k + .10 * sin(t * 1.5 + k * 1.4);
    vec2 from = vec2(.185 + .045 * k, .115 - .012 * k * k);
    dark = max(dark, .66 * within(stick(q, from, from + (.125 - .016 * k) * vec2(cos(turn), sin(turn)), .012, .002)));
  }
  // Long arms ahead that end in pincers
  float open = .018 + .016 * sin(t * .8 + sign(p.y) * 1.2);
  vec2 joint = vec2(.445, .118 + .010 * sin(t * .6 + sign(p.y))), hand = vec2(.555, .072);
  float arm = min(stick(q, vec2(.320, .050), joint, .016, .014), stick(q, joint, hand, .015, .020));
  arm = min(arm, min(stick(q, hand, vec2(.680, .088 + open), .020, .002), stick(q, hand, vec2(.670, .062 - open), .014, .002)));
  dark = max(dark, .88 * within(arm));
  lamps += 1.2 * spark((q - vec2(.265, .082)) * .8) + spark(q - vec2(.655, .080)) * .4;
  return vec2(dark, lamps);
}

vec2 trilobite(vec2 p, float t) {
  vec2 q = vec2(p.x, abs(p.y));
  // A half moon of a head, its corners drawn out into long spines
  float corner = q.y / .235, rear = .215 - .050 * corner * corner;
  float dark = .84 * within(max(egg(q - vec2(.185, 0.), vec2(.190, .235)), rear - p.x));
  float s = (.215 - p.x) / .50;
  if (s > 0. && s < 1.) dark = max(dark, .84 * within(abs(q.y - .208 - .085 * s * (1. - .45 * s)) - .026 * pow(1. - s, .8)) * smoothstep(1., .75, s));
  // Ribs that end in spines, swept back. They beat one after the other
  float axis = mix(.064, .018, clamp((.20 - p.x) / .62, 0., 1.)), away = max(0., q.y - axis), lamps = 0.;
  float n = (.205 - p.x - .62 * away) / .57 * 15., id = floor(n);
  if (id > -4. && id < 15.) { // The first ones begin under its head
    float reach = mix(.150, .050, pow(max(id, 0.) / 14., 1.3)) * (1. + .07 * sin(t * 2.2 - id * .7)), out2 = away / reach;
    float gap = abs(n - id - .5);
    dark = max(dark, (.80 - .26 * smoothstep(.30, .50, gap)) * within((gap - mix(.80, .05, smoothstep(.30, 1., out2))) * .038) * within(away - reach));
    lamps += .7 * spark(vec2((n - id - .5) * .033, away - reach * .86)) * wave(t * 2.2 - id * .7);
  }
  // The ridge along its back, a bulb in its head, a small tail
  float m = (.20 - p.x) / .59 * 15., knot = floor(m);
  if (knot >= 0. && knot < 15.) {
    dark = max(dark, within(q.y - axis) * (.78 + .22 * smoothstep(0., .25, min(m - knot, 1. - m + knot))));
    lamps += spark(vec2((m - knot - .5) * .039, q.y)) * wave(t * 1.8 - knot * .5);
  }
  dark = max(dark, max(within(egg(p - vec2(.285, 0.), vec2(.080, .066))), .85 * within(egg(p + vec2(.405, 0.), vec2(.050, .046)))));
  // Eyes like sickles, and two long feelers
  vec2 eye = q - vec2(.262, .085);
  lamps += exp(-pow(length(eye) - .036, 2.) * 14000.) * smoothstep(-.010, .020, eye.y) * .9;
  float f = (p.x - .355) / .37;
  if (f > 0. && f < 1.) dark = max(dark, .62 * within(abs(q.y - .035 - .150 * f * sqrt(f) - .020 * f * sin(f * 5. - t * 1.4 + sign(p.y))) - .006 * (1. - f) - .001) * smoothstep(1., .8, f));
  return vec2(dark, lamps);
}

vec2 siphonophore(vec2 p, float t) {
  // A chain that winds after its own head
  float run = .57 - p.x, sway = smoothstep(.0, .7, run);
  p.y -= (.014 + .095 * sway) * sin(p.x * 8.2 + t * .55) + .045 * sway * sin(p.x * 3.3 + t * .24);
  float dark = max(.95 * within(egg(p - vec2(.565, 0.), vec2(.034, .024))), .62 * within(max(abs(p.y) - .006, abs(p.x) - .56))), lamps = 1.2 * spark((p - vec2(.565, 0.)) * .8);
  // Behind its float two rows of bells that push, one after the other
  float offset = p.y > 0. ? 0. : .5, n = (.525 - p.x) / .036 + offset;
  for (int i = -1; i <= 1; i++) {
    float id = floor(n) + float(i), push = sin(t * 2. - id * .9);
    if (id < 0. || id > 8.) continue;
    vec2 v = vec2((id + .5 - n) * .036, abs(p.y) - .036);
    dark = max(dark, .84 * within(egg(turned(v, -.45), vec2(.017 + .002 * push, .031 - .003 * push))));
    lamps += spark(v) * .55 * wave(t * 2. - id * .9);
  }
  // Then group after group of small animals, each with its fishing lines
  float m = (.175 - p.x) / .054, group = floor(m);
  if (group >= 0. && group < 13.) {
    dark = max(dark, .86 * within(egg(vec2((m - group - .5) * .054, abs(p.y) - .012), vec2(.021, .019))));
    lamps += spark(vec2((m - group - .5) * .054, p.y) * .85) * wave(t * 1.1 - group * .6);
  }
  float down = abs(p.y), line = (.175 - p.x - .75 * down - .012 * sin(down * 45. - t * 1.2)) / .054, which = floor(line);
  if (which >= 0. && which < 13.) {
    float far = down / (.125 + .055 * sin(which * 2.4 + t * .5 + offset * 5.));
    if (far < 1.) { float thread = within(abs(line - which - .5) * .044 - .003); dark = max(dark, thread * .62 * (1. - far)); lamps += thread * .16 * (1. - far); }
  }
  return vec2(dark, lamps);
}

vec2 dickinsonia(vec2 p, float t) {
  // A quilted oval, broader ahead. Its ribs stand on a line down the middle and fan out to both ends
  p.y /= 1. + .30 * p.x;
  const float C = .300;
  float ahead = length(p - vec2(C, 0.)), behind = length(p + vec2(C, 0.)), size = (ahead + behind) / (2. * C), along = acos(clamp((behind - ahead) / (2. * C), -1., 1.));
  float side = p.y > 0. ? 0. : .5, r = along / 3.14159265 * 22. + side, rib = r - floor(r) - .5;
  float rim = 1.42 + .035 * sin(along * 6. - t * 1.7 + side * 1.5) + .022 * cos(rib * 6.2831853); // Waves run along its edge
  float dark = within((size - rim) * C);
  dark *= (.94 - .34 * smoothstep(.28, .50, abs(rib)) * smoothstep(1.005, 1.05, size)) * (.86 + .14 * sin(along * 5. - t * 1.7 + size * 3.));
  dark *= 1. - .30 * smoothstep(.012, .004, abs(p.y)) * smoothstep(C, C - .05, abs(p.x));
  float lamps = spark(vec2(rib * .052, (size - rim * .955) * C)) * wave(along * 4. - t * 1.7) + .5 * spark(vec2(rib * .052, (size - 1.10) * C)) * wave(along * 4. - t * 1.7 + 1.);
  return vec2(dark, lamps);
}

vec2 giantOf(int kind, vec2 p, float t) {
  if (abs(p.x) > .74 || abs(p.y) > .46) return vec2(0.);
  ${KINDS.map(({ name }, i) => `if (kind == ${i}) return ${name}(p, t);`).join('\n  ')}
  return vec2(0.);
}
`;

  return { KINDS, SHAPES };
})();

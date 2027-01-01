// Things to look at, here and there in the ocean: forests of fronds, the shells of dead
// giants, glass sponges, worms in their tubes, a lake on the sea floor, fingers of ice,
// falling sand, bubbling springs, and once in a while a huge shadow. They are in nobody's
// way and hold nothing, but they notice who swims by. Drawn into the sea with the parts of
// minerals.js. Loaded before game.js.
const Scenery = (() => {
  const { PI, sin, cos, min, max, abs, exp, sqrt, floor, hypot, atan2 } = Math, TAU = PI * 2;
  const { DEPTH, EYE, MAX_PARTS } = Minerals;
  const CELL = 1700, CHANCE = 0.62;    // At most one of them per cell this size
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v)), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };

  // What there is in each biome, and how often. room: how much space it needs around it
  const LIVES = {
    open: { fronds: 4, globe: 2, spiral: 1.5, springs: 2 }, shallows: { fronds: 5, spiral: 2.5, globe: 1.5 }, rift: { worms: 1 },
    ice: { sponges: 4, finger: 2.5, globe: 1.5 }, abyss: { sponges: 4, fronds: 3, lake: 1.5 }, lostcity: { fronds: 2, globe: 1.5, spiral: 1.5, lake: 2 },
    gardens: { fronds: 4, springs: 3 }, iron: { spiral: 3, globe: 1.5, fronds: 1.5 },
    anemones: { spiral: 2, globe: 1.5, springs: 2 }
  };
  const ROOM = { fronds: 130, globe: 130, spiral: 150, sponges: 140, worms: 90, lake: 300, finger: 170, springs: 90 };

  // ---------- Where they are: worked out from the place alone, so everyone sees the same ----------
  function fits(x, y, room) {
    if (Terrain.distanceAt(x, y) < min(room, 85) || Ores.near(x, y, room + Ores.WIDE).length) return false;
    for (let i = 0; i < 8; i++) if (Terrain.distanceAt(x + cos(i / 8 * TAU) * room, y + sin(i / 8 * TAU) * room) < 34) return false;
    if (Landmarks.landmarksNear(x, y, 0).some(l => l.kind !== 'current' && hypot(l.x - x, l.y - y) < (l.radius || 190) + room)) return false;
    return !Landmarks.objectsNear(x, y, room + 60).some(o => hypot(o.x - x, o.y - y) < room + o.radius * (o.isLasting ? 2.2 : 1));
  }
  // Each net has at most one thing per mesh: what grows there, and what lies there since long ago (seafloor.js)
  const nets = [{ size: CELL, chance: CHANCE, salt: 5200, first: 'fronds', lives: LIVES, cells: new Map() }], [{ cells }] = nets;
  function inMesh(net, cx, cy) {
    const { size, cells } = net, key = cx + ',' + cy;
    if (cells.has(key)) return cells.get(key);
    if (net.placeOf) { // Its places are settled elsewhere
      const p = net.placeOf(cx, cy), placed = p && make(p.kind, p.x, p.y, p.seed, p.biome);
      cells.set(key, placed);
      return placed;
    }
    const r = (n) => cellRandom(cx, cy, net.salt + n), first = !cx && !cy; // There is always one close to where colonies start
    let thing = null;
    if (first || r(1) < net.chance) for (let i = 0; i < 16 && !thing; i++) {
      const share = (n) => first ? 0.1 + r(n) * (net === nets[0] ? 0.3 : 0.8) : 0.05 + r(n) * 0.9;
      let spot = { x: (cx + share(10 + i)) * size, y: (cy + share(30 + i)) * size };
      const biome = Biomes.idAt(spot.x, spot.y), kind = first ? [].concat(net.first)[i > 10 ? 1 : 0] || net.first : pick(net.lives[biome], (r(2) + (i > 9 ? 0.4 : 0)) % 1); // Another kind if there is no room for the first
      if (kind === 'worms') spot = warmSpot(spot, r(50 + i));
      if (!spot || Biomes.idAt(spot.x, spot.y) !== biome) continue;
      // Away from the edge of the mesh, so it can't meet one of the next
      const { x, y } = spot, room = ROOM[kind], edge = min(x - cx * size, y - cy * size, (cx + 1) * size - x, (cy + 1) * size - y);
      if (edge > room && fits(x, y, room) && !(net !== nets[0] && inNet(nets[0], x, y, room + 330).some(t => hypot(t.x - x, t.y - y) < room + t.reach))) thing = make(kind, x, y, floor(r(3) * 1e5), biome);
    }
    if (cells.size > 900) cells.clear();
    cells.set(key, thing);
    return thing;
  }
  const inCell = (cx, cy) => inMesh(nets[0], cx, cy);
  function inNet(net, x, y, range) {
    const found = [];
    for (let i = floor((x - range) / net.size); i <= floor((x + range) / net.size); i++) for (let j = floor((y - range) / net.size); j <= floor((y + range) / net.size); j++) { const thing = inMesh(net, i, j); if (thing) found.push(thing); }
    return found;
  }
  const thingsNear = (x, y, range) => nets.flatMap(net => inNet(net, x, y, range));
  // Worms live where it is warm: beside a vent, or close to lava, but not in it
  function warmSpot({ x, y }, roll) {
    const vent = Landmarks.landmarksNear(x, y, 0).find(l => l.kind === 'vent' && hypot(l.x - x, l.y - y) < 900);
    if (vent) return { x: vent.x + cos(roll * TAU) * 330, y: vent.y + sin(roll * TAU) * 330 };
    const heat = (far) => { let most = 0; for (let i = 0; i < 10; i++) most = max(most, Terrain.heatAt(x + cos(i / 10 * TAU) * far, y + sin(i / 10 * TAU) * far)); return most; };
    return heat(150) > 0.3 && heat(80) < 0.12 && heat(30) < 0.12 ? { x, y } : null;
  }
  function pick(shares, roll) {
    let left = roll * Object.values(shares).reduce((a, b) => a + b, 0);
    for (const kind in shares) if ((left -= shares[kind]) < 0) return kind;
    return null;
  }
  const diceOf = (seed) => { let n = 0; return (from = 0, to = 1) => { const v = sin((seed % 1000) * 12.9898 + ++n * 78.233) * 43758.5453; return from + (v - floor(v)) * (to - from); }; };
  function make(kind, x, y, seed, biome) {
    const thing = { kind, x, y, seed, biome, reach: ROOM[kind] + 60 };
    Object.assign(thing, KINDS[kind].make(thing, diceOf(seed), biome));
    return thing;
  }

  // ---------- Who swims by ----------
  let swimmers = [];
  const before = new WeakMap();
  function lookRound(passed) {
    swimmers = [];
    const add = (c, isMine) => {
      const x = c.renderX ?? c.x, y = c.renderY ?? c.y;
      if (!(abs(x - camera.x) < view.width * 0.7 + 100 && abs(y - camera.y) < view.height * 0.7 + 100)) return;
      let was = before.get(c);
      if (!was) before.set(c, was = { x, y, vx: 0, vy: 0 });
      const k = passed > 0 ? 1 - exp(-passed * 12) : 0, far = hypot(x - was.x, y - was.y) > 80; // Moved by a cheat, or back from afar
      was.vx += ((far ? 0 : (x - was.x) / (passed || 1)) - was.vx) * k;
      was.vy += ((far ? 0 : (y - was.y) / (passed || 1)) - was.vy) * k;
      was.x = x; was.y = y;
      swimmers.push({ x, y, r: c.radius || 10, vx: was.vx, vy: was.vy, speed: hypot(was.vx, was.vy), isMine, body: c.body?.id });
    };
    for (const tad of myTadpoles) add(tad, true); // Each cell of a joined one
    for (const npc of Object.values(npcs)) add(npc, false);
    for (const p of Object.values(players)) for (const c of Object.values(p._creatureRenderCache || {})) add(c, false);
  }

  // ---------- Fronds ----------
  // Every frond is a ribbon along its curved spine. What makes it a feather is drawn on it
  const SPINE = 14, FLOATS = 12;
  const frond = (tone, tone2, glow = tone2, shine = 0) => ({ tone, tone2, glow, shine });
  const FROND_LOOKS = { // Two per biome, which rarely grow together
    open: [frond([0.70, 0.96, 0.84], [0.10, 0.38, 0.42]), frond([1, 0.80, 0.70], [0.42, 0.22, 0.38])],
    shallows: [frond([0.98, 0.94, 0.48], [0.16, 0.44, 0.20]), frond([1, 0.72, 0.52], [0.50, 0.20, 0.24])],
    abyss: [frond([0.36, 0.40, 0.78], [0.10, 0.08, 0.28], [0.30, 0.85, 1], 1), frond([0.60, 0.34, 0.74], [0.20, 0.06, 0.26], [1, 0.42, 0.90], 1)],
    lostcity: [frond([0.96, 1, 0.92], [0.28, 0.50, 0.48], [0.3, 0.9, 0.7], 0.12), frond([1, 0.90, 0.70], [0.46, 0.36, 0.28])],
    gardens: [frond([1, 0.70, 0.88], [0.42, 0.12, 0.48]), frond([0.70, 0.96, 0.80], [0.16, 0.34, 0.40])],
    iron: [frond([1, 0.78, 0.44], [0.46, 0.18, 0.12]), frond([0.86, 0.90, 0.72], [0.34, 0.34, 0.28])]
  };
  const FROND_VERTEX = `#version 300 es
layout(location = 0) in vec4 aAt;    // x and y from the middle of the view, how deep, what it is: 0 frond, 1 its foot, 2 its shadow
layout(location = 1) in vec4 aLeaf;  // Across from -1 to 1, along from 0 to 1, half its width, a number of its own
layout(location = 2) in vec4 aWay;   // The way it grows, its length, branches on each side
uniform highp vec2 uView;
out vec4 vAt, vLeaf, vWay;
void main() { vAt = aAt; vLeaf = aLeaf; vWay = aWay; gl_Position = vec4(aAt.xy / uView * vec2(2., -2.), 0., 1.); }`;
  const FROND = `
in vec4 vAt, vLeaf, vWay;
float outline(float leaf) { return 2.38 * sqrt(leaf) * pow(1. - leaf, .8); }
void main() {
  lookAround();
  float deep = vAt.z, u = vLeaf.x, v = vLeaf.y, W = vLeaf.z, id = vLeaf.w, a = abs(u), px = uPixels * W;
  if (behindRock(deep)) discard;
  vec2 q = uCam + here * (1. + LEAN * deep);
  vec3 p = vec3(q - uThing.xy, -DEPTH * deep);
  if (vAt.w > 1.5) { // Its shadow
    float leaf = clamp((v - .13) / .87, 0., 1.), wide = max(.10, outline(leaf));
    result = vec4(0., 0., 0., (1. - smoothstep(wide * .35, wide * 1.15 + .12, a)) * (.16 + .30 * sun) * mix(1., .55, v) * (1. - fog * .5));
    return;
  }
  if (vAt.w > .5) { // Its foot: a knob that holds on to the floor
    vec4 grain = textureLod(uNoise, q / 90. + id, level(90.));
    float far = length(vec2(u, v)) * (1.15 + (grain.r - .5) * .7), z = sqrt(max(0., 1. - far * far));
    float cover = smoothstep(1., .86, far);
    vec3 n = normalize(vec3(vec2(u, v) + (grain.gb - .5) * .5, z + .3));
    vec3 tone = mix(uTone2, uTone, .30 + .45 * grain.r * z);
    result = seen(inSea(p, n, tone, vec3(0.), .5 + .5 * z, 1.), vec3(0.), cover);
    return;
  }
  // Branches on both sides, by turns, each bent towards the tip
  float N = vWay.w, leaf = clamp((v - .13) / .87, 0., 1.), side = u < 0. ? 0. : .5, rise = N * .17;
  float b = leaf * N - rise * pow(a, 1.35) + side, c = floor(b), f = b - c - .5, base = clamp((c + .5 - side) / N, .005, .995);
  float far2 = outline(base) * (1. + .10 * sin(c * 2.4 + id * 20.)), g = a / max(far2, .001);
  float slim = (.49 - .15 * g) * sqrt(clamp((1. - g) / .16, 0., 1.)), thick = vWay.z / N * .93;
  float e = clamp(f / max(slim, .01), -1., 1.), leafy = clamp((slim - abs(f)) * thick * uPixels + .5, 0., 1.) * step(g, 1.) * step(.001, leaf) * step(-.5, c);
  float rib = mix(.115, .035, smoothstep(0., .9, v)), stem = clamp((rib - a) * px + .5, 0., 1.);
  float cover = max(leafy, stem);
  if (cover < .01) discard;
  vec2 way = vWay.xy, over = vec2(-way.y, way.x), out2 = over * sign(u);
  vec2 branch = normalize(out2 + way * .62 * pow(a + .02, .35)), across = normalize(way - out2 * .5);
  // Quilted: every branch a row of small swellings
  float rows = g * far2 * W * .235, chevron = rows + abs(e) * .55, bead = cos(chevron * 6.2831853);
  float close = sqrt(max(0., 1. - e * e));
  vec3 n = vec3(across * e * 1.05 + branch * bead * .30 * smoothstep(.5, 1.6, W / 14.) + over * u * .55, 1.);
  float isStem = stem * (1. - leafy * smoothstep(rib * .7, rib * 1.1, a));
  n = normalize(mix(n, vec3(over * u / rib * 1.2, .7), isStem));
  float bright = clamp(.12 + .42 * v + .42 * g + .16 * sin(c * 1.7 + id * 31.), 0., 1.);
  vec3 tone = mix(uTone2, uTone, bright) * (.50 + .50 * close) * (.90 + .14 * bead);
  tone = mix(tone, mix(uTone2, uTone, .55), isStem);
  float open = mix(.45 + .55 * close, 1., isStem) * (.55 + .45 * smoothstep(1., .2, deep));
  // Light shines through the thin ends
  vec3 through = uTone * (.10 + .24 * smoothstep(.45, 1., g)) * (.25 + .75 * sun) * (1. - deep * .7);
  // Lights at the ends of the branches run up to the tip
  float wave = pow(.5 + .5 * sin(v * 9. - uTime * 1.5 + id * 40.), 3.), spots = exp(-pow((g - .80) / .13, 2.) - e * e * 2.2);
  vec3 shine = uGlow * uFace.x * leafy * (spots * (.35 + 1.1 * wave) + .10 * bead * close) + uGlow * uFace.y * spots * .5;
  vec3 color = inSea(p, n, tone, shine, open, 1.) + through * leafy;
  result = seen(color, shine, cover * .97);
}`;
  let gl = null, ribbon = null;
  const corners = new Float32Array(64000);
  function ribbonOf() {
    if (ribbon?.life === Sea.life) return ribbon; // (Asking the graphics card itself would make it stop for an answer)
    ribbon = { life: Sea.life, shape: gl.createVertexArray(), data: gl.createBuffer() };
    gl.bindVertexArray(ribbon.shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, ribbon.data);
    gl.bufferData(gl.ARRAY_BUFFER, corners.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16); }
    gl.bindVertexArray(null);
    return ribbon;
  }

  // ---------- Shells of dead giants, half sunk into the floor ----------
  // The closest of n points spread evenly over a ball: which one, and how far away it is on a ball of radius 1
  const PORES = `
mat3 turned() { return mat3(uMore[0].xyz, uMore[1].xyz, uMore[2].xyz); }
vec2 pore(vec3 p, float n) {
  const float PHI = 1.6180339887, S5 = 2.2360679775;
  float k = max(2., floor(log(max(1e-4, n * PI * S5 * (1. - p.z * p.z))) / .9624236501)), Fk = pow(PHI, k) / S5;
  vec2 F = vec2(round(Fk), round(Fk * PHI)), ka = 2. * F / n, kb = 6.2831853 * (fract((F + 1.) * PHI) - (PHI - 1.));
  mat2 back = mat2(ka.y, -ka.x, kb.y, -kb.x) / (ka.y * kb.x - ka.x * kb.y);
  vec2 c = floor(back * vec2(min(atan(p.y, p.x), PI), p.z - 1. + 1. / n));
  float best = 8., which = 0.;
  for (int s = 0; s < 4; s++) {
    float i = clamp(dot(F, vec2(s & 1, s >> 1) + c), 0., n - 1.), a = 6.2831853 * fract(i * PHI), z = 1. - (2. * i + 1.) / n;
    vec3 d = vec3(vec2(cos(a), sin(a)) * sqrt(max(0., 1. - z * z)), z) - p;
    float far = dot(d, d);
    if (far < best) { best = far; which = i; }
  }
  return vec2(which, sqrt(best));
}
float poreSize(float i) { return uCut.y * (.90 + .13 * sin(i * 2.4 + uThing.w)); }
`;
  // A ball of lattice with another one inside, and six spines. uFace.x: how high its middle is, uFace.y: how far
  // the spines reach. uCut: number of pores, how wide they are. uPart[0]: where a piece has broken out, and how big
  const GLOBE = PORES + `
float map(vec3 p) {
  vec3 o = p - vec3(0., 0., uFace.x);
  float R = uThing.z, len = length(o), reach = uFace.y;
  if (len > R * (1. + reach) + 6.) return len - R * (1. + reach);
  vec3 q = turned() * o, a = abs(q);
  float m = max(a.x, max(a.y, a.z)), off = sqrt(max(0., len * len - m * m)), up = (len - R) / (R * reach);
  float spine = (off - R * (len > R ? .058 * (1. - up) + .008 : .026) - R * .075 * exp(-abs(len - R) / (R * .08))) * .85;
  spine = max(spine, len - R * (1. + reach));
  float shell = abs(len - R * .97) - R * .034;
  if (shell < R * .12) { vec2 h = pore(q / len, uCut.x); shell = carve(shell, (poreSize(h.x) - h.y) * R, R * .055); }
  float gone = uPart[0].w - length(o - uPart[0].xyz) + lumps(o * .16) * R * .06;
  float d = carve(min(shell, spine), gone, 1.5), core = abs(len - R * .38) - R * .028;
  if (core < R * .08) { vec2 h = pore(q / len, 27.); core = carve(core, (.285 - h.y) * R * .38, R * .03); }
  return min(d, core) * .82;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  vec3 o = p - vec3(0., 0., uFace.x);
  float R = uThing.z, len = length(o), inside = smoothstep(R * .97, R * .88, len), deep = deepOf(p);
  vec4 grain = textureLod(uNoise, unfold(o, n) / 130. + uThing.w * .01, level(130.)), fine = textureLod(uNoise, unfold(o, n) / 46., level(46.));
  float open = openAt(p, n), light = sunAt(p + n);
  vec3 tone = mix(uTone2, uTone, smoothstep(.25, .68, grain.r * .7 + fine.r * .3));
  tone = mix(tone, uStain, smoothstep(.35, .95, deep + (grain.r - .5) * 1.1) * .62); // What settled and grew on it, more towards the floor
  tone *= 1. - .30 * inside;
  n = normalize(n + vec3((fine.gb - .5) * .5, 0.));
  float gleam = pow(max(0., dot(reflect(ray, n), SUN)), 20.);
  shine = uGlow * inside * (.6 + .4 * sin(uTime * .6 + uThing.w)) * .5;
  return inSea(p, n, tone * 1.3 + .04, shine, open, light) + vec3(.92, .98, 1.) * gleam * light * .30 * (.35 + .65 * sun) * (1. - deep);
}
${Minerals.FOLLOW}`;
  // The sun shines through its pores onto the floor
  const GLOBE_SHADE = PORES + `
void main() {
  lookAround();
  if (behindRock(1.)) discard;
  vec2 q = uCam + here * (1. + LEAN) - uThing.xy;
  float R = uThing.z, lift = uFace.x + DEPTH, through = 1.;
  vec3 o = vec3(q, -lift);
  for (int ball = 0; ball < 2; ball++) {
    float r = ball == 0 ? R * .97 : R * .38, b = dot(o, SUN), h = b * b - dot(o, o) + r * r;
    if (h < 0.) continue;
    float s = sqrt(h), soft = ball == 0 ? .035 : .10;
    for (int i = 0; i < 2; i++) {
      float t = i == 0 ? -b - s : -b + s;
      if (t < 0.) continue;
      vec3 at = o + SUN * t;
      vec2 k = pore(normalize(turned() * at), ball == 0 ? uCut.x : 27.);
      float size = ball == 0 ? poreSize(k.x) : .285, blur = soft + t / R * .035;
      float rib = smoothstep(size - blur, size + blur * .8, k.y);
      rib = mix(rib, 1., smoothstep(.42, .0, s / r)); // Seen from the side it is dense
      if (ball == 0) rib *= smoothstep(-6., 6., length(at - uPart[0].xyz) - uPart[0].w);
      through *= 1. - rib * .82 * smoothstep(0., .10, s / r);
    }
  }
  float rim = sqrt(max(0., R * R - lift * lift)), off = length(q) - rim, a = atan(q.y, q.x);
  float nook = exp(-max(0., off) / 20.) * .46;
  // Sand has drifted up against it
  float bank = exp(-pow((off - 9. - 5. * sin(a * 3. + uThing.w)) / 11., 2.)), facing = dot(normalize(q), normalize(SUN.xy));
  vec3 sand = land(uCam + here * (1. + LEAN) + wandering(uCam + here), 2.).rgb;
  float dark = 1. - mix(1., through, (.46 + .44 * sun) * pastRock(uThing.xy + q, 1.)) * (1. - nook * (1. - .5 * bank));
  float lift2 = bank * max(0., facing) * (.10 + .22 * sun);
  result = vec4(sand * lift2, min(1., dark + lift2)) * (1. - fog * .5);
}`;

  // A shell rolled up in chambers, each a little bigger than the one before. Its upper side is worn open here
  // and there. uFace.x: how high its middle is. uCut: chambers per turn, how open, which side
  const SPIRAL = PORES + `
float turnAt, thick, part; // How far back from the mouth, how wide the tube is there, and what is there: 0 its wall, 1 a wall between chambers, 2 sand
vec3 coiled(vec3 p) { return turned() * (p - vec3(0., 0., uFace.x)); }
float map(vec3 p) {
  vec3 q = coiled(p);
  float R = uThing.z, far = length(q.xy), a = atan(q.y, q.x), away = max(far - R * 1.05, abs(q.z) - R * .33);
  if (away > 9.) return away * .9;
  const float GROW = .108;
  float back = log(max(far, R * .035) / (R * .75)) / GROW, rest = (back - a) / 6.2831853, turn = floor(rest + .5), best = 1e9;
  part = 0.; thick = 1.; turnAt = 0.;
  for (int i = 0; i < 2; i++) {
    float th = a + 6.2831853 * (turn + (i == 0 ? 0. : sign(rest - turn)));
    if (th > 0.) { best = min(best, length(vec2(th * R * .75, max(0., length(vec2(far - R * .75, q.z)) - R * .25))) * .8 + .4); continue; }
    float mid = R * .75 * exp(GROW * th), w = mid * .335, over = (far - mid) / w;
    float ribs = cos(th * 24.) * .045 * smoothstep(-.6, .7, over);
    float d = (length(vec2(far - mid, q.z * 1.08)) - w * (1. + ribs)) * .9, wall = max(1.3, w * .075);
    float shell = abs(d + wall) - wall, step1 = 6.2831853 / uCut.x, ph = th / step1 + .30 * over * over - .12 * over;
    float between = (.5 - abs(fract(ph) - .5)) * step1 * mid * .82 - wall * .62;
    if (th > -1.45) between = 1e9; // It lived in the last one
    between = max(d + wall, between);
    float sand = max(d + wall, q.z + w * (.42 + .16 * sin(ph * 2.1)));
    float mine = min(shell, min(between, sand));
    if (mine < best) { best = mine; turnAt = th; thick = w; part = mine == shell ? 0. : mine == sand ? 2. : 1.; }
  }
  float worn = dot(q.xy, vec2(cos(uCut.z), sin(uCut.z))) / R + lumps(vec3(q.xy * .07, 3.)) * .22;
  float level = thick * mix(1.35, .14, smoothstep(-.25, .15, worn + uCut.y));
  return max(best, (q.z - level) * .9) * .84;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  map(p);
  vec3 q = coiled(p);
  float th = turnAt, w = thick, what = part, R = uThing.z, mid = R * .75 * exp(.108 * th), deep = deepOf(p);
  float outside = smoothstep(.80, .93, length(vec2(length(q.xy) - mid, q.z * 1.08)) / w) * step(what, .5);
  vec4 grain = textureLod(uNoise, q.xy / 150. + uThing.w * .01, level(150.)), fine = textureLod(uNoise, unfold(q, n) / 42., level(42.));
  // Flames of colour on the outside, mother of pearl inside
  float flame = smoothstep(.15, .75, sin(th * 11. + abs(q.z) / w * 2.4 + (grain.r - .5) * 6.)) * smoothstep(.05, .45, abs(q.z) / w + .2);
  vec3 skin = mix(uTone, uTone2, flame * .8) * (.80 + .35 * fine.r);
  float film = dot(n, vec3(.9, .5, .4)) * 1.1 + q.z / w * .35 + grain.r * 1.4;
  vec3 pearl = mix(uTone * .92, .62 + .38 * cos(6.2831853 * (film * vec3(1., 1.13, 1.27) + vec3(.02, .22, .42))), .38);
  vec3 tone = mix(pearl, skin, outside);
  if (what > 1.5) tone = land(uThing.xy + p.xy, 2.).rgb * (.55 + .4 * fine.r);
  tone = mix(tone, uStain, smoothstep(.55, 1.05, deep + (grain.r - .5) * .9) * .55);
  float open = openAt(p, n), light = sunAt(p + n);
  n = normalize(n + vec3((fine.gb - .5) * .35, 0.));
  float gleam = pow(max(0., dot(reflect(ray, n), SUN)), 24.);
  shine = uGlow * (1. - outside) * .3;
  return inSea(p, n, tone * 1.62, shine, open, light) + vec3(1., .97, .92) * gleam * light * (.20 + .30 * (1. - outside)) * (.35 + .65 * sun) * (1. - deep);
}
${Minerals.FOLLOW}`;
  Minerals.learn({ globe: GLOBE, globeShade: GLOBE_SHADE, spiral: SPIRAL });

  // Turned about three axes, as rows for uMore
  function turning(a, b, c) {
    const [ca, sa, cb, sb, cc, sc] = [cos(a), sin(a), cos(b), sin(b), cos(c), sin(c)];
    const m = [ca * cb, ca * sb * sc - sa * cc, ca * sb * cc + sa * sc, sa * cb, sa * sb * sc + ca * cc, sa * sb * cc - ca * sc, -sb, cb * sc, cb * cc];
    const out = new Float32Array(MAX_PARTS * 4);
    for (let i = 0; i < 3; i++) out.set([m[i], m[i + 3], m[i + 6]], i * 4); // By columns
    return out;
  }
  const spots = (list) => { const out = new Float32Array(MAX_PARTS * 4); list.forEach((p, i) => out.set(p, i * 4)); return out; };
  const SHELL_LOOKS = {
    open: [[0.92, 0.95, 0.92], [0.52, 0.62, 0.62], [0.26, 0.32, 0.28]], shallows: [[1, 0.96, 0.84], [0.70, 0.62, 0.46], [0.30, 0.44, 0.24]],
    ice: [[0.88, 0.96, 1], [0.46, 0.62, 0.76], [0.42, 0.54, 0.62]], lostcity: [[0.98, 1, 0.94], [0.58, 0.68, 0.62], [0.26, 0.42, 0.36]],
    iron: [[0.96, 0.78, 0.58], [0.60, 0.34, 0.20], [0.46, 0.20, 0.10]], abyss: [[0.70, 0.72, 0.90], [0.30, 0.28, 0.46], [0.14, 0.12, 0.24]]
  };
  const SPIRAL_LOOKS = {
    open: [[0.97, 0.92, 0.84], [0.62, 0.34, 0.24], [0.28, 0.32, 0.26]], shallows: [[1, 0.94, 0.82], [0.84, 0.42, 0.24], [0.34, 0.46, 0.24]],
    lostcity: [[0.98, 0.98, 0.92], [0.44, 0.58, 0.54], [0.26, 0.42, 0.36]], iron: [[0.94, 0.72, 0.48], [0.46, 0.18, 0.10], [0.46, 0.20, 0.10]]
  };

  // ---------- Glass sponges ----------
  // A vase woven of glass threads, thin enough to see its other side through it. uThing.z: its widest radius,
  // uStand: how far its top leans over (xy), how many threads run round it, uHow.w: how high it reaches, uFace.x: how brightly it glows
  const SPONGE = `
float tall;
vec2 axisAt(float z) { float h = clamp((z + DEPTH) / tall, 0., 1.1); return uStand.xy * h * h; }
float wideAt(float z) {
  float h = clamp((z + DEPTH) / tall, 0., 1.);
  return uThing.z * ((.24 + .76 * smoothstep(-.10, .70, h)) * (1. - .20 * smoothstep(.70, .92, h)) + .30 * smoothstep(.90, 1.02, h) + .035 * sin(h * 17. + uThing.w));
}
float side(vec3 p) { return (length(p.xy - axisAt(p.z)) - wideAt(p.z)) * .84; }
float line(float v, float wide, float soft) { return 1. - smoothstep(wide - soft, wide + soft, .5 - abs(fract(v) - .5)); }
void main() {
  lookAround();
  tall = DEPTH + uHow.w;
  float t = (EYE - uHow.w - 5.) / -ray.z, left = 1., threads = uStand.z, was = side(eye + ray * t), lit = uFace.x;
  vec3 sum = vec3(0.), own = vec3(0.);
  int walls = 0;
  bool first = true;
  for (int i = 0; i < 52; i++) {
    vec3 p = eye + ray * t;
    if (p.z < -DEPTH || left < .03) break;
    float s = side(p), h = clamp((p.z + DEPTH) / tall, 0., 1.);
    vec2 v = p.xy - axisAt(p.z);
    if (abs(s) < .5 || s * was < 0.) {
      float a = atan(v.y, v.x), rim = uHow.w + 2.6 * sin(a * 7. + uThing.w) + 1.6 * sin(a * 11. - uThing.w);
      float slope = (wideAt(p.z + 2.) - wideAt(p.z - 2.)) / 4.;
      vec3 n = normalize(vec3(v, 0.) / max(length(v), .1) - vec3(0., 0., slope)), face = dot(n, ray) > 0. ? -n : n;
      float facing = max(.14, abs(dot(n, ray)));
      if (p.z < rim) {
        if (first && behindRock(deepOf(p))) discard;
        first = false;
        // Threads up and round, crossed ones between them, and ribs winding up on the outside
        float cell = 6.2831853 * wideAt(p.z) / threads, aa = min(.45, 1.1 / (uPixels * cell * facing) * t / EYE);
        float up = a / 6.2831853 * threads, round2 = (p.z + DEPTH) / (6.2831853 * uThing.z / threads) * 1.05;
        float net = max(line(up, .13, aa), line(round2, .13, aa)) * .95;
        net = max(net, max(line((up + round2) * .5, .065, aa * .6), line((up - round2) * .5, .065, aa * .6)) * .7);
        float ribs = line((up + round2 * 1.0) / 4., .085, aa * .35), frill = smoothstep(9., 0., rim - p.z);
        float soft = smoothstep(0., 2.4, rim - p.z), thread = clamp(max(net, ribs) + frill * .7, 0., 1.) * mix(.72, .97, smoothstep(.0, .8, h)) * soft;
        vec3 tone = mix(uTone2, uTone, .35 + .45 * ribs + .35 * frill) * mix(.55, 1., h);
        vec3 shine = uGlow * lit * (.16 + .34 * thread) * (.35 + .65 * h);
        vec3 color = inSea(p, face, tone, shine, .8, 1.) + uTone * pow(max(0., dot(reflect(ray, face), SUN)), 16.) * .5 * (.35 + .65 * sun);
        sum += color * thread * left; own += shine * thread * left;
        left *= 1. - thread;
        float film = (.10 + .16 * (1. - facing)) * soft;
        vec3 glass = inSea(p, face, uTone2, uGlow * lit * .10, .8, 1.);
        sum += glass * film * left; own += uGlow * lit * .10 * film * left;
        left *= 1. - film;
      }
      if (++walls > 4) break;
      t += 2.4 / facing;
      was = side(eye + ray * t);
      continue;
    }
    float go = max(abs(s), 1.2);
    if (s < 0. && p.z < uHow.w) { // The light in it
      float core = 1. - dot(v, v) / pow(wideAt(p.z), 2.), low = exp(-pow((h - .38) / .34, 2.));
      vec3 light = uGlow * max(0., core) * (low * .9 + .2) * go * .020 * lit;
      sum += light * left; own += light * left;
    }
    was = s;
    t += go;
  }
  if (was < 0. && left > .03) { // Down to where it holds on to the floor
    if (first && behindRock(1.)) discard;
    vec3 bed = uGlow * lit * (.55 + .25 * sun);
    sum += (uTone2 * (.22 + .26 * sun) + bed) * left * .94; own += bed * left * .94;
    left *= .06;
  }
  float cover = 1. - left;
  if (cover < .01) discard;
  vec3 color = veil(sum / cover, own / cover + sum / cover * .45, here, water, sun);
  result = vec4(color, 1.) * cover;
}`;

  // ---------- Worms in their tubes ----------
  // uPart: where each mouth is, and how wide. uMore: its foot, how far its plume is out, a number of its own. uFace.x: how wide a plume gets
  const WORMS = `
int whose;
vec2 middle(int i, float z) {
  float h = clamp((z + DEPTH) / (uPart[i].z + DEPTH), 0., 1.), id = uMore[i].w;
  return mix(uMore[i].xy, uPart[i].xy, h * h * (1.7 - .7 * h)) + vec2(sin(h * 5. + id), cos(h * 4.2 + id * 2.)) * 9. * h * (1. - h);
}
float hollow;
float map(vec3 p) {
  float d = 1e9;
  hollow = 1e9;
  for (int i = 0; i < uParts; i++) {
    vec4 s = uPart[i];
    float down = s.z - p.z, far = length(p.xy - middle(i, p.z)), wide = s.w * (1. + .16 * exp(-max(0., down) / 5.) + .0035 * max(0., down)) + .32 * sin(p.z * .62 + uMore[i].w * 7.) * smoothstep(2., 9., down);
    float tube = carve((far - wide) * .84, -down, 1.2), mouth = max(far - s.w * .74, down - 9.);
    tube = carve(tube, -mouth, .8);
    if (tube < d) { d = tube; whose = i; hollow = mouth; }
  }
  float mound = (length(vec3(p.xy, (p.z + DEPTH) * 3.4)) - uStand.z - lumps(p * .13) * 5.) * .42;
  if (mound < d) whose = -1;
  return blend(d, mound, 5.) * .9;
}
vec3 colorAt(vec3 p, vec3 n, inout vec3 shine) {
  map(p);
  vec2 q = uThing.xy + p.xy;
  vec4 grain = textureLod(uNoise, unfold(p, n) / 52., level(52.));
  float open = openAt(p, n), light = sunAt(p + n), deep = deepOf(p);
  if (whose < 0) {
    vec3 ground = mix(land(q, 1.).rgb, land(q, 2.).rgb, .25 + .5 * grain.r);
    return inSea(p, normalize(n + vec3((grain.gb - .5) * .7, 0.)), mix(ground, uStain, .35 * grain.g), vec3(0.), open, light);
  }
  float down = uPart[whose].z - p.z, id = uMore[whose].w, inside = smoothstep(.5, -.4, hollow);
  // Grown ring by ring: pale and new on top, old and stained below
  vec3 tone = mix(uTone, uTone2, smoothstep(8., 85., down + (grain.r - .5) * 50.));
  tone *= .80 + .26 * smoothstep(-.5, .8, sin(p.z * .62 + id * 7.)) + .20 * (grain.r - .5);
  tone = mix(tone, uStain, smoothstep(.52, .72, grain.r + .25 * sin(id * 5. + p.z * .05)) * .45);
  tone = mix(tone, vec3(.10, .015, .02), inside);
  return inSea(p, normalize(n + vec3((grain.gb - .5) * .5, 0.)), tone, vec3(0.), mix(open, .5, inside), light);
}
// A plume from above: fine red threads in a ring, bent like a flame, in several floors
vec4 plumes(float before, inout vec3 shine) {
  vec4 all = vec4(0.);
  for (int floor2 = 0; floor2 < 4; floor2++) for (int i = 0; i < uParts; i++) {
    float out2 = uMore[i].z, id = uMore[i].w;
    if (out2 < .04) continue;
    float h = float(3 - floor2) / 3., z = uPart[i].z + (2. + 11. * h) * out2, t = (EYE - z) / -ray.z;
    if (t > before) continue;
    vec3 p = eye + ray * t;
    vec2 lean = vec2(sin(uTime * 1.1 + id * 3.), cos(uTime * .9 + id * 5.)) * (1. + 2.4 * h), v = p.xy - uPart[i].xy - lean;
    float wide = uFace.x * uPart[i].w * mix(1.0, .55, h * h) * out2, far = length(v) / wide;
    if (far > 1.15) continue;
    float a = atan(v.y, v.x) + far * (.7 + .5 * sin(id)) + h * 1.9, count = 23. - 4. * h;
    float sway = .22 * sin(uTime * 1.7 + a * 3. + id * 4. + h * 2.) * far;
    float thread = abs(fract((a + sway) / 6.2831853 * count) - .5) * 2., tip = 1. - .20 * abs(sin(a * 5. + id * 9.));
    float slim = mix(.92, .30, far), aa = min(.6, count / (3.14159 * max(.15, far) * wide * uPixels)), cover = smoothstep(slim + aa, slim - aa, thread) * smoothstep(tip, tip - .16, far) * smoothstep(.02, .14, far + .1 * h);
    cover *= .55 + .45 * out2;
    if (cover < .01) continue;
    vec3 n = normalize(vec3(v / wide * 1.4, .8)), tone = mix(uGlow * .34, uGlow * (.78 + .22 * sin(id * 3.)), smoothstep(.05, .75, far)) + vec3(.42, .36, .34) * smoothstep(.55, 1., far) * (.35 + .65 * h);
    tone *= .72 + .42 * h;
    float light = .30 + .75 * max(0., dot(n, SUN));
    vec3 color = tone * light * (.80 + .55 * sun) + tone * lights(uThing.xy + p.xy, 1.6) * .7 + uGlow * .06;
    shine += uGlow * .10 * cover * (1. - all.a);
    all += vec4(color, 1.) * cover * (1. - all.a);
  }
  return all;
}
void main() {
  lookAround();
  if (behindRock(.12)) discard;
  float t, cover = follow(t);
  vec3 p = eye + ray * t, shine = vec3(0.), color = vec3(0.);
  if (cover > 0. && !behindRock(deepOf(p))) color = colorAt(p, normalAt(p, .6), shine); else cover = 0.;
  vec3 red = vec3(0.);
  vec4 top = plumes(cover > .5 ? t + 1. : 1e9, red);
  float whole = top.a + cover * (1. - top.a);
  if (whole < .01) discard;
  color = (top.rgb + color * cover * (1. - top.a)) / whole;
  result = seen(color, red / whole, whole);
}`;
  Minerals.learn({ sponge: SPONGE, worms: WORMS });
  const SPONGE_LOOKS = {
    abyss: [[[0.80, 0.92, 1], [0.22, 0.30, 0.52], [0.25, 0.75, 1]], [[0.95, 0.84, 1], [0.36, 0.22, 0.50], [0.85, 0.40, 1]], [[0.86, 1, 0.92], [0.18, 0.40, 0.40], [0.20, 1, 0.70]]],
    ice: [[[0.96, 1, 1], [0.42, 0.62, 0.74], [0.35, 0.80, 1]], [[1, 0.98, 0.94], [0.60, 0.62, 0.68], [1, 0.72, 0.42]]]
  };

  // ---------- A lake on the sea floor ----------
  // Water so salty that it lies there by itself, with a shore and waves of its own. uPart: who swims above it, and how
  // wide its ripples are. uTone: the salt, uStain: what grows by the water, uTone2: the depth, uGlow: its sheen, uFace.x: how much it glows
  const LAKE = `
// Worked out rather than looked up: smooth however close you are
float swell(vec2 p) {
  vec2 b = p + 70. * vec2(sin(p.y * .0071 + uTime * .11), sin(p.x * .0083 - uTime * .09));
  return .5 + .25 * sin(b.x * .0123 + b.y * .0047 + uTime * .13) + .16 * sin(b.y * .0171 - b.x * .0062 - uTime * .17) + .09 * sin((b.x + b.y) * .0257 + uTime * .21);
}
vec2 waves(vec2 p) {
  const vec4 W[5] = vec4[5](vec4(.86, .51, .019, .30), vec4(-.42, .91, .031, -.42), vec4(.28, -.96, .050, .60), vec4(-.90, -.44, .079, .80), vec4(.60, -.80, .121, 1.05));
  vec2 sum = vec2(0.);
  float high = .20;
  for (int i = 0; i < 5; i++) {
    float bend = sin(dot(p, vec2(-W[i].y, W[i].x)) * W[i].z * .47 + float(i) * 2.1 + uTime * .07) * 1.5;
    sum += W[i].xy * cos(dot(p, W[i].xy) * W[i].z - uTime * W[i].w + bend) * high;
    high *= .74;
  }
  return sum;
}
void main() {
  lookAround();
  if (behindRock(1.)) discard;
  vec2 w = uCam + here * (1. + LEAN), q = w - uThing.xy;
  float R = uThing.z, id = uThing.w, a = atan(q.y, q.x), far = length(q);
  if (far > R * 1.9) discard;
  vec4 n = textureLod(uNoise, w / 1700. + id * .013, level(1700.)), m = textureLod(uNoise, w / 520. + .3, level(520.)), f = textureLod(uNoise, w / 150., level(150.));
  float shore = R * (1. + .17 * sin(a * 2. + id) + .10 * sin(a * 3. - id * 2.) + .05 * sin(a * 5. + id * 3.));
  float d = far - shore + (n.r - .5) * R * .75 + (m.r - .5) * 50. + (textureLod(uNoise, w / 190. + .4, 4.).r - .5) * 11.;
  vec2 out2 = vec2(dFdx(d), -dFdy(d)) * uPixels / (1. + LEAN);
  d += 2.4 * sin(uTime * .6 + m.r * 14. + a * 2.); // It laps at its shore
  if (d > 84.) discard;
  // The shore: a crust of salt, raised a little, and a band of life at the water's edge
  vec4 c = textureLod(uCells, w / 520. + .1, level(520.));
  float rise = d < 12. ? .62 * smoothstep(0., 7., d) : -.20 * smoothstep(84., 16., d);
  vec3 up = normalize(vec3(-out2 * rise + (f.gb - .5) * .9 + (m.gb - .5) * .5, 1.));
  float light = max(0., dot(up, SUN)) * 1.35, shade2 = pastRock(w, 1.);
  vec3 crust = uTone * (.74 + .30 * f.r) * mix(.62, 1., smoothstep(0., .06, c.r));
  float life = smoothstep(19., 7., d + (f.r - .5) * 16.), dots = smoothstep(.55, .66, textureLod(uNoise, w / 62., level(62.)).r);
  crust = mix(crust, uStain * (.55 + .8 * dots), life * .85);
  vec3 land2 = crust * (.34 + light * (.34 + .42 * sun) * shade2) + crust * caustics(w) * sun * .5 + crust * lights(w, 1.7) * 1.7;
  // The water: slow waves, and rings where someone swims above
  vec2 slope = waves(w);
  float seenBelow = 0.;
  for (int i = 0; i < uParts; i++) {
    vec2 r = w - uPart[i].xy;
    float dist = length(r), reach = 40. + uPart[i].w * 110.;
    slope += r / max(dist, 1.) * cos(dist * .19 - uTime * 6.) * 1.1 * uPart[i].w * exp(-dist / reach) * smoothstep(2., 12., dist);
    // The mirror shows them twice as deep as the lake lies
    seenBelow = max(seenBelow, smoothstep(1.15, .5, length(here + slope * 7. - (uPart[i].xy - uCam) / (1. + 2. * LEAN)) / (uPart[i].z / (1. + 2. * LEAN))));
  }
  vec3 face = normalize(vec3(slope * .62, 1.)), back = reflect(ray, face);
  float sheen = pow(max(0., dot(back, SUN)), 5.), spark = pow(max(0., dot(back, normalize(SUN + vec3(.10, .12, .5)))), 60.);
  vec2 sky = w + back.xy * 190.;
  float shafts = smoothstep(.34, .82, swell(sky));
  vec3 depth2 = mix(uTone2 * 1.7, uTone2 * .55, smoothstep(0., -70., d));
  vec3 lake = depth2 * (.55 + .35 * sun) + (water * 1.5 + uGlow * .20) * (.16 + .50 * shafts) + (water + uGlow * .8) * sheen * (.35 + .65 * sun);
  lake += (vec3(.8, .95, 1.) * (.25 + .75 * sun) + uGlow * .3) * spark * .8 + caustics(sky) * sun * (water + .12) * .85;
  lake += uTone * lights(w, 1.7) * .45;
  lake = mix(lake, water * 1.1 + vec3(.34, .40, .44), seenBelow * .42);
  // Where it ends, a thread of light, and mist hanging over it
  lake += (uGlow * .8 + .25) * exp(-pow((d + 1.5) / 1.8, 2.)) * (.35 + .55 * sun);
  float mist = smoothstep(.46, .74, textureLod(uNoise, w / 1100. + uTime * vec2(.0030, -.0016), level(1100.)).r) * smoothstep(10., -40., d);
  lake = mix(lake, water * 1.9 + uGlow * .10, mist * .30);
  float wet = smoothstep(.9, -.9, d);
  vec3 shine = uGlow * uFace.x * ((.55 * exp(-pow(d / 9., 2.)) + .30 * exp(-abs(d) / 26.)) * (.45 + .75 * m.r) + .13 * wet * (shafts + sheen));
  vec3 color = mix(mix(land2, water, fog * .72), mix(lake, water, fog * .34), wet) + shine;
  float cover = 1. - smoothstep(26., 82., d + (m.r - .5) * 40.) * (1. - wet);
  result = vec4(veil(color, shine + color * .35 * wet, here, water, sun), 1.) * cover;
}`;

  // ---------- Fingers of ice ----------
  // Brine so cold that it freezes the sea around it as it sinks. uThing.z: how wide it is on top, uFace.x: how far down
  // its tip is, uFace.y: how solid it is, uFace.z: glitter
  const FINGER = `
vec2 axisAt(float z) { float h = z + DEPTH; return vec2(sin(z * .034 + uThing.w), cos(z * .027 + uThing.w * 2.)) * 3.4 * smoothstep(0., 60., h) + uStand.xy * h; }
float wideAt(float z) { float h = max(0., z - uFace.x); return uThing.z * (.17 + .83 * smoothstep(-20., 210., h)) * (.55 + .45 * smoothstep(0., 14., h)); }
float side(vec3 p) {
  vec2 v = p.xy - axisAt(p.z);
  float a = atan(v.y, v.x), knobs = .10 * sin(a * 3. + p.z * .05 + uThing.w) + .07 * sin(a * 5. - p.z * .11) + .06 * sin(p.z * .27 + 2. * sin(a * 2.));
  return (length(v) - wideAt(p.z) * (1. + knobs)) * .8;
}
void main() {
  lookAround();
  float t = (EYE - uHow.w) / -ray.z, left = 1., was = side(eye + ray * t);
  vec3 sum = vec3(0.), own = vec3(0.);
  int walls = 0;
  bool first = true;
  for (int i = 0; i < 64; i++) {
    vec3 p = eye + ray * t;
    if (p.z < max(-DEPTH, uFace.x) || left < .04) break;
    float s = side(p);
    if (abs(s) < .5 || s * was < 0.) {
      if (first && behindRock(deepOf(p))) discard;
      first = false;
      const vec2 e = vec2(.8, 0.);
      vec3 n = normalize(vec3(side(p + e.xyy) - side(p - e.xyy), side(p + e.yxy) - side(p - e.yxy), side(p + e.yyx) - side(p - e.yyx)));
      if (dot(n, ray) > 0.) n = -n;
      float facing = max(.12, abs(dot(n, ray))), above = smoothstep(6., uHow.w - 6., p.z);
      vec2 flat0 = vec2(atan(p.y - axisAt(p.z).y, p.x - axisAt(p.z).x) * 14., p.z);
      vec4 grain = textureLod(uNoise, flat0 / 120. + uThing.w * .01, level(120.));
      float needles = textureLod(uCells, flat0 * vec2(1.6, .5) / 210. + .2, level(210.)).r;
      n = normalize(n + vec3((grain.gb - .5) * .8, (needles - .2) * .5));
      vec3 tone = mix(uTone2, uTone, .38 + .60 * pow(1. - facing, 1.1) + .45 * smoothstep(.10, .0, needles)) * 1.22;
      vec3 back = reflect(ray, n);
      float gleam = pow(max(0., dot(back, SUN)), 18.);
      vec3 shine = uGlow * (.05 + .10 * uFace.z);
      vec3 color = inSea(p, n, tone, shine, .9, 1.) + vec3(.92, .98, 1.) * gleam * (.45 + .55 * sun);
      float body = clamp(mix(.60, 1., pow(1. - facing, 1.1)) + .34 * smoothstep(.10, .0, needles) + gleam * .4, 0., 1.) * uFace.y * (1. - above);
      sum += color * body * left; own += shine * body * left;
      left *= 1. - body;
      if (++walls > 5) break;
      t += 2.2 / facing;
      was = side(eye + ray * t);
      continue;
    }
    was = s;
    t += max(abs(s), 1.2);
  }
  float cover = 1. - left;
  if (cover < .01) discard;
  vec3 color = veil(sum / cover, own / cover + sum / cover * .5, here, water, sun);
  result = vec4(color, 1.) * cover;
}`;
  // The star it freezes into the floor. uFace.x: how far it has grown, uFace.y: how much of it is left, uFace.z: glitter, uFace.w: arms
  const FROST = `
float seg(float d, float wide) { return smoothstep(wide + .7, wide - .7, d); }
void main() {
  lookAround();
  if (behindRock(1.)) discard;
  vec2 w = uCam + here * (1. + LEAN), q = w - uThing.xy;
  float grown = uFace.x, id = uThing.w, far = length(q);
  if (far > grown * 1.25 + 20.) discard;
  vec4 n = textureLod(uNoise, w / 420. + id * .01, level(420.)), f = textureLod(uNoise, w / 110., level(110.));
  q += (n.gb - .5) * 26. * min(1., far / 60.);
  float a = atan(q.y, q.x) + .22 * sin(atan(q.y, q.x) * 2. + id), part = a / 6.2831853 * uFace.w + .5, k = floor(part);
  float angle = (fract(part) - .5) / uFace.w * 6.2831853, L = grown * (.70 + .42 * fract(sin(k * 12.9898 + id) * 43758.5));
  vec2 p = vec2(cos(angle), sin(angle)) * length(q);
  float along = p.x, off = abs(p.y);
  const float S = .8660254, C = .57735;
  float ice = seg(off, 2.6 * (1. - along / L) + .7) * step(along, L), ridge = ice * (1. - off / 4.);
  // Every arm has branches, and every branch has twigs
  float base = along - off * C, j = floor(base / 15. + .5), l = off / S, across = (base - j * 15.) * S;
  float Lj = (L - j * 15.) * (.34 + .16 * fract(sin(j * 78.233 + k * 3.7 + id) * 9758.5)) * step(.5, j);
  float twig = seg(abs(across), 1.7 * (1. - l / max(Lj, 1.)) + .45) * step(l, Lj);
  ridge = max(ridge, twig * .8);
  float base2 = l - abs(across) * C, i2 = floor(base2 / 7. + .5), l2 = abs(across) / S, L2 = (Lj - i2 * 7.) * .42 * step(.5, i2);
  float needle = seg(abs(base2 - i2 * 7.) * S, .75) * step(l2, L2);
  ridge = max(ridge, needle * .55);
  ice = max(ice, max(twig, needle * .85));
  // Between them a skin of frost, thinner further out
  float skin = smoothstep(grown * (.78 + .30 * n.r), grown * .15, far) * (.30 + .40 * smoothstep(.40, .66, f.r));
  float whole = max(ice, skin) * uFace.y;
  if (whole < .01) discard;
  vec2 slope = vec2(dFdx(ridge), -dFdy(ridge)) * uPixels;
  vec3 up = normalize(vec3(-slope * 1.4 + (f.gb - .5) * .8, 1.));
  float light = max(0., dot(up, SUN)) * 1.5;
  vec3 tone = mix(uTone2, uTone, .30 + .70 * ice);
  vec3 color = tone * (.40 + light * (.30 + .45 * sun) * pastRock(w, 1.)) + tone * caustics(w) * sun * .5 + tone * lights(w, 1.7) * 1.5;
  // Glitter: single crystals that flash
  float who = dice(floor(w.x / 4.) * 7.3 + floor(w.y / 4.) * 3.1), flash = pow(max(0., sin(uTime * (1. + who * 2.) + who * 80.)), 24.) * step(.86, who) * ice;
  vec3 shine = vec3(.85, .97, 1.) * flash * (.35 + 1.3 * uFace.z) + uGlow * ice * (.05 + .22 * uFace.z);
  color = mix(color, water, fog * .62) + shine;
  result = seen(color, shine, whole * mix(.95, .70, far / (grown * 1.1 + 1.)));
}`;

  // ---------- Bubbling springs ----------
  // The cracks they come out of. uMore: which way each one runs, and how far
  const FISSURE = `
void main() {
  lookAround();
  if (behindRock(1.)) discard;
  vec2 w = uCam + here * (1. + LEAN), q = w - uThing.xy;
  if (length(q) > uThing.z) discard;
  vec4 n = textureLod(uNoise, w / 260. + uThing.w * .01, level(260.)), f = textureLod(uNoise, w / 80., level(80.));
  float d = 1e3;
  for (int i = 0; i < uParts; i++) {
    vec2 way = uMore[i].xy;
    float along = dot(q, way), off = dot(q, vec2(-way.y, way.x)) + (n.r - .5) * 30. * smoothstep(0., 30., along), reach = uMore[i].z;
    d = min(d, along < 0. ? length(q) - 3. : abs(off) - 6.2 * sqrt(max(0., 1. - along / reach)) + max(0., along - reach));
  }
  d += (f.r - .5) * 5.;
  float open = smoothstep(.8, -.8, d), crust = exp(-max(0., d) / 9.) * (1. - open), dust = exp(-max(0., d) / 26.) * (1. - open);
  vec2 slope = vec2(dFdx(d), -dFdy(d)) * uPixels;
  vec3 up = normalize(vec3(slope * crust * .9 + (f.gb - .5) * .9, 1.));
  float light = max(0., dot(up, SUN)) * 1.5;
  vec3 tone = uTone * (.7 + .5 * f.r), color = tone * (.36 + light * (.32 + .45 * sun) * pastRock(w, 1.)) + tone * caustics(w) * sun * .5 + tone * lights(w, 1.7) * 1.6;
  color = mix(color, water, fog * .62);
  vec3 hot = uGlow * (.5 + .5 * smoothstep(-6., 0., d)) * (.8 + .2 * sin(uTime * 1.4 + q.x * .05));
  color = mix(color, uTone2 * .35 + hot * .42, open);
  float cover = max(open, min(1., crust * .85 + dust * .35)) * smoothstep(uThing.z, uThing.z * .6, length(q));
  result = seen(color, hot * .42 * open, cover);
}`;
  Minerals.learn({ lake: LAKE, finger: FINGER, frost: FROST, fissure: FISSURE });
  const LAKE_LOOKS = {
    lostcity: { uTone: [0.94, 0.97, 0.90], uStain: [0.56, 0.44, 0.20], uTone2: [0.05, 0.22, 0.26], uGlow: [0.45, 1, 0.85], uFace: [0.06, 0, 0, 0] },
    abyss: { uTone: [0.60, 0.58, 0.84], uStain: [0.22, 0.52, 0.62], uTone2: [0.05, 0.05, 0.20], uGlow: [0.30, 0.75, 1], uFace: [0.75, 0, 0, 0] }
  };
  const SPRING_LOOKS = {
    open: { uTone: [0.78, 0.84, 0.76], uTone2: [0.06, 0.14, 0.18], uGlow: [0.20, 0.75, 0.85] },
    gardens: { uTone: [0.90, 0.72, 0.84], uTone2: [0.16, 0.06, 0.18], uGlow: [1, 0.45, 0.80] }
  };
  // Bubbles rise past the swimmers and out of sight. deep: 1 at the floor, 0 among the swimmers, below 0 above them
  const bubbleSprite = () => lookSprite('springBubble', 96, (g, c) => {
    const R = c * 0.92, body = g.createRadialGradient(c, c, R * 0.35, c, c, R);
    body.addColorStop(0, 'rgba(205, 240, 255, 0.04)'); body.addColorStop(0.72, 'rgba(205, 240, 255, 0.10)'); body.addColorStop(0.93, 'rgba(225, 248, 255, 0.62)'); body.addColorStop(1, 'rgba(225, 248, 255, 0)');
    g.fillStyle = body; g.beginPath(); g.arc(c, c, R, 0, TAU); g.fill();
    const low = g.createRadialGradient(c * 1.36, c * 1.42, 0, c * 1.36, c * 1.42, R * 0.62); // Light gathered on the far side
    low.addColorStop(0, 'rgba(235, 252, 255, 0.55)'); low.addColorStop(1, 'rgba(235, 252, 255, 0)');
    g.save(); g.beginPath(); g.arc(c, c, R * 0.93, 0, TAU); g.clip(); g.fillStyle = low; g.fillRect(0, 0, c * 2, c * 2); g.restore();
    g.fillStyle = 'rgba(255, 255, 255, 0.95)'; g.beginPath(); g.ellipse(c * 0.62, c * 0.56, R * 0.17, R * 0.10, -0.8, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.6)'; g.beginPath(); g.arc(c * 0.46, c * 0.80, R * 0.045, 0, TAU); g.fill();
  });
  const seeAt = (x, y, deep) => { const k = 1 / (1 + Sea.LEAN * deep); return [camera.x + (x - camera.x) * k, camera.y + (y - camera.y) * k, k]; };
  // A few lights live in the old shells. They scatter when someone comes, and find their way back
  const LIGHTS = { open: '150, 226, 214', shallows: '250, 232, 150', ice: '170, 222, 255', lostcity: '150, 250, 205', iron: '255, 188, 112', abyss: '150, 168, 255' };
  const lightsOf = (thing, roll, wide, deep) => Array.from({ length: floor(roll(5, 8.9)) }, () => {
    const a = roll(0, TAU), far = sqrt(roll()) * wide;
    return { x: thing.x + cos(a) * far, y: thing.y + sin(a) * far, vx: 0, vy: 0, a, far, deep: deep + roll(-0.12, 0.12), pace: roll(0.12, 0.3) * (roll() < 0.5 ? -1 : 1), id: roll(0, 9) };
  });
  function liveLights(thing, t, passed) {
    const step = min(0.05, passed);
    for (const m of thing.lights) {
      const a = m.a + t * m.pace, wide = m.far * (1 + 0.25 * sin(t * 0.7 + m.id));
      let ax = (thing.x + cos(a) * wide - m.x) * 2 - m.vx * 2.4, ay = (thing.y + sin(a) * wide - m.y) * 2 - m.vy * 2.4;
      for (const s of swimmers) {
        const dx = m.x - s.x, dy = m.y - s.y, far = hypot(dx, dy) || 1, near = 1 - far / (s.r + 105);
        if (near > 0) { ax += dx / far * 780 * near; ay += dy / far * 780 * near; }
      }
      m.vx += ax * step; m.vy += ay * step;
      m.x += m.vx * step; m.y += m.vy * step;
    }
  }
  function drawLights(thing) {
    const t = performance.now() / 1000;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const m of thing.lights) {
      const [x, y, k] = seeAt(m.x, m.y, m.deep), alpha = 0.34 + 0.20 * sin(t * 1.7 + m.id * 5);
      if (Terrain.distanceAt(x, y) < 0) continue; // Behind rock
      drawGlow(x, y, 9 * k, LIGHTS[thing.biome] || LIGHTS.open, alpha);
      drawGlow(x, y, 2.6 * k, '255, 255, 255', alpha * 1.3);
    }
    ctx.restore();
  }

  const sizeOf = (b) => b.r * (1 + 0.75 * (1 - b.deep)); // Less weight on it, more room for the gas

  // ---------- What rises and drifts away ----------
  let puffs = [];
  function puff(x, y, deep, size, rgb) {
    const { x: px, y: py } = Landmarks.currentAt(x, y);
    for (let i = 0; i < 7; i++) puffs.push({ x: x + (i % 3 - 1) * size * 0.4, y: y + (i % 2 - 0.5) * size * 0.5, deep, size: size * (0.35 + 0.1 * (i % 4)), way: i * 2.4 + x, vx: px * 40, vy: py * 40, born: performance.now() / 1000 + i * 0.09, tone: rgb.map(v => Math.round(120 + 135 * v)).join(', ') });
    if (puffs.length > 260) puffs.splice(0, puffs.length - 260);
  }

  // Draws a shape, if it is ready and in view. ends: how high and how wide it is at the top, and at its foot
  function put(shape, thing, ends, values) {
    if (!Minerals.ask(shape)) return;
    const at = Minerals.use(shape);
    if (!Minerals.box(at, thing.x, thing.y, ...ends)) return;
    gl.uniform4f(at.uThing, thing.x, thing.y, thing.R, thing.seed % 1000);
    for (const name in values) {
      const v = values[name];
      if (typeof v === 'number') gl.uniform1i(at[name], v);
      else if (v.length === 3) gl.uniform3fv(at[name], v);
      else gl.uniform4fv(at[name], v);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  // The shadow of something round: how wide it is at the top, how high that is above the floor, how wide at its foot
  function shade(thing, wide, high, foot, dark = 1) {
    const r = high * 0.69 + max(wide, foot) + 40, x = thing.x + 0.42 * high, y = thing.y + 0.55 * high;
    const at = Minerals.programs.shadow && Minerals.use('shadow');
    if (!at || !Minerals.box(at, x, y, -DEPTH, r, -DEPTH, r)) return;
    gl.uniform4f(at.uThing, thing.x, thing.y, thing.R, 0);
    gl.uniform4f(at.uHow, 0, 0, 0, 0);
    gl.uniform4f(at.uFace, wide, high, foot, 0);
    gl.uniform4f(at.uCut, dark, 0, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  const KINDS = {
    globe: {
      make(thing, roll, biome) {
        const R = roll(76, 104), high = -DEPTH + R * roll(-0.06, 0.14), a = roll(0, TAU), up = roll(0.35, 0.8);
        const [tone, tone2, stain] = SHELL_LOOKS[biome] || SHELL_LOOKS.open;
        return {
          R, reach: R * 1.9, top: min(-9, high + R * 1.5), lights: lightsOf(thing, roll, R * 0.62, 0.62),
          values: {
            uHow: [0, 0, 0, min(-9, high + R * 1.5)], uFace: [high, 0.52, 0, 0], uCut: [floor(roll(62, 88)), 0.172, 0, 0], uMore: turning(roll(0, TAU), roll(0, TAU), roll(0, TAU)),
            uPart: spots([[cos(a) * cos(up) * R, sin(a) * cos(up) * R, sin(up) * R, R * roll(0.42, 0.72)]]), uTone: tone, uTone2: tone2, uStain: stain, uGlow: [0.10, 0.20, 0.22]
          }
        };
      },
      floor(thing) { put('globeShade', thing, [-DEPTH, thing.R * 3.4 + 40, -DEPTH, thing.R * 3.4 + 40], thing.values); },
      body(thing) { put('globe', thing, [thing.top, thing.R * 1.2, -DEPTH, thing.R * 1.52], thing.values); },
      live: liveLights,
      over(thing, isAbove) { if (!isAbove) drawLights(thing); }
    },
    spiral: {
      make(thing, roll, biome) {
        const R = roll(104, 156), high = -DEPTH + R * roll(0.08, 0.16), [tone, tone2, stain] = SPIRAL_LOOKS[biome] || SPIRAL_LOOKS.open, top = min(-8, high + R * 0.56);
        return {
          R, reach: R * 1.4, top, lights: lightsOf(thing, roll, R * 0.7, 0.55),
          values: {
            uHow: [0, 0, 0, top], uFace: [high, 0, 0, 0], uCut: [floor(roll(10, 14)), roll(-0.1, 0.35), roll(0, TAU), 0], uMore: turning(roll(0, TAU), roll(-0.32, 0.32), roll(-0.32, 0.32)),
            uTone: tone, uTone2: tone2, uStain: stain, uGlow: [0.08, 0.10, 0.10], uPart: spots([])
          }
        };
      },
      floor(thing) { shade(thing, thing.R * 0.86, DEPTH + thing.top - 12, thing.R * 0.98, 0.66); },
      body(thing) { put('spiral', thing, [thing.top, thing.R * 1.1, -DEPTH, thing.R * 1.12], thing.values); },
      live: liveLights,
      over(thing, isAbove) { if (!isAbove) drawLights(thing); }
    },
    lake: {
      make: (thing, roll, biome) => { const R = roll(170, 250); return { R, reach: R * 1.7, values: { ...(LAKE_LOOKS[biome] || LAKE_LOOKS.lostcity) } }; },
      floor(thing) {
        const above = swimmers.filter(s => hypot(s.x - thing.x, s.y - thing.y) < thing.R * 1.6 + 120).slice(0, MAX_PARTS);
        put('lake', thing, [-DEPTH, thing.R * 1.75, -DEPTH, thing.R * 1.75], { ...thing.values, uPart: spots(above.map(s => [s.x, s.y, s.r, 0.12 + min(1, s.speed / 220)])), uParts: above.length });
      }
    },
    finger: {
      make: (thing, roll) => ({
        R: roll(21, 29), arms: floor(roll(6, 10)), big: roll(130, 185), shift: roll(0, 330), near: 0, reach: 260,
        values: { uHow: [0, 0, 0, 96], uStand: [roll(-0.10, 0.10), roll(-0.10, 0.10), 0, 0], uTone: [0.97, 1, 1], uTone2: [0.28, 0.58, 0.80], uGlow: [0.45, 0.85, 1] }
      }),
      // It comes down, spreads its star, and after some minutes breaks. The same for everyone
      live(thing, t, passed) {
        const life = ((Date.now() / 1000 + thing.shift) % 330) / 330;
        let near = 0;
        for (const s of swimmers) near = max(near, smooth(190, 50, hypot(s.x - thing.x, s.y - thing.y)));
        thing.near += (near - thing.near) * (1 - exp(-passed * 3));
        thing.tip = mix(110, -DEPTH, smooth(0, 0.16, life));
        thing.solid = smooth(0, 0.05, life) * (1 - smooth(0.90, 0.915, life));
        thing.star = smooth(0.15, 0.62, life) ** 0.8;
        thing.left = 1 - smooth(0.93, 1, life);
        if (life > 0.90 && life < 0.92 && !thing.broke) { thing.broke = true; Dust.splinter(thing.x, thing.y, [214, 240, 255]); }
        if (life < 0.5) thing.broke = false;
      },
      floor(thing) {
        if (thing.star > 0.01) put('frost', thing, [-DEPTH, thing.big * 1.3, -DEPTH, thing.big * 1.3], { ...thing.values, uFace: [thing.star * thing.big, thing.left, thing.near, thing.arms] });
        if (thing.solid > 0.02) shade(thing, 13, DEPTH, 6, 0.5 * thing.solid);
      },
      body(thing) {
        if (thing.solid < 0.02) return;
        put('finger', thing, [96, thing.R * 1.5 + 20, max(-DEPTH, thing.tip), 14], { ...thing.values, uFace: [thing.tip, thing.solid, thing.near, 0] });
      }
    },
    springs: {
      make(thing, roll, biome) {
        const start = roll(0, TAU), cracks = Array.from({ length: floor(roll(3, 5.9)) }, (_, i) => { const a = start + i * 1.9 + roll(-0.4, 0.4); return [cos(a), sin(a), roll(38, 84), 0]; });
        return {
          R: 100, reach: 220, bubbles: [], values: { ...(SPRING_LOOKS[biome] || SPRING_LOOKS.open), uMore: spots(cracks), uParts: cracks.length },
          mouths: [{ x: thing.x, y: thing.y, big: 1 }, ...cracks.map(([cx, cy, far]) => ({ x: thing.x + cx * far * 0.62, y: thing.y + cy * far * 0.62, big: roll(0.35, 0.8) }))].map(m => ({ ...m, next: 0, beat: roll(0, 9) }))
        };
      },
      live(thing, t, passed) {
        if (t - (thing.at ?? -9) > 2) { // It has been at it while no one was looking
          const here = swimmers;
          swimmers = []; thing.bubbles = []; thing.mouths.forEach(m => { m.next = 0; });
          for (let i = 90; i > 0; i--) { thing.at = t - i * 0.08; this.live(thing, thing.at, 0.08); }
          swimmers = here;
        }
        thing.at = t;
        const pull = thing.pull ||= Landmarks.currentAt(thing.x, thing.y), { random } = Math;
        // In trains, with pauses
        for (const m of thing.mouths) {
          if (t < m.next) continue;
          if (m.next) thing.bubbles.push({ x: m.x + (random() - 0.5) * 7, y: m.y + (random() - 0.5) * 7, deep: 1, r: m.big * (2.2 + 6.4 * random() ** 2), vx: 0, vy: 0, wag: random() * TAU, rise: 0.10 + 0.05 * random() });
          m.next = t + (sin(t * 0.7 + m.beat) > -0.35 ? 0.16 + 0.30 * random() : 0.9 + random()) / m.big;
        }
        const more = [];
        for (const b of thing.bubbles) {
          b.rise = min(0.19 + b.r * 0.018, b.rise + passed * 0.12);
          b.deep -= b.rise * passed;
          b.vx *= exp(-passed * 2.4); b.vy *= exp(-passed * 2.4);
          b.x += (b.vx + pull.x * 34 * (1 - b.deep) + sin(t * 4.2 + b.wag) * 9) * passed;
          b.y += (b.vy + pull.y * 34 * (1 - b.deep) + cos(t * 3.4 + b.wag) * 7) * passed;
          if (abs(b.deep) > 0.2) continue;
          // In somebody's way: aside with it, or it bursts
          for (const s of swimmers) {
            const dx = b.x - s.x, dy = b.y - s.y, far = hypot(dx, dy) || 1, size = sizeOf(b);
            if (far > s.r + size + 2) continue;
            if (size > 8 && random() < 0.5) {
              b.burst = true;
              Dust.pop(b.x, b.y, size);
              for (let i = 0; i < 4; i++) more.push({ ...b, burst: false, r: b.r * 0.32, vx: dx / far * 60 + (random() - 0.5) * 120, vy: dy / far * 60 + (random() - 0.5) * 120, wag: random() * TAU });
              break;
            }
            b.vx += dx / far * 95 + s.vx * 0.25; b.vy += dy / far * 95 + s.vy * 0.25;
            b.x = s.x + dx / far * (s.r + size + 2); b.y = s.y + dy / far * (s.r + size + 2);
          }
        }
        thing.bubbles = [...thing.bubbles.filter(b => !b.burst && b.deep > -1.15), ...more].slice(-150);
      },
      floor(thing) { put('fissure', thing, [-DEPTH, 100, -DEPTH, 100], thing.values); },
      over(thing, isAbove) {
        const picture = bubbleSprite();
        for (const b of thing.bubbles) {
          if ((b.deep < 0) !== isAbove) continue;
          const [x, y, k] = seeAt(b.x, b.y, b.deep), r = sizeOf(b) * k * 1.09;
          if (b.deep > 0.05 && Terrain.distanceAt(x, y) < 0) continue; // Behind rock
          ctx.globalAlpha = min(1, (1 - b.deep) * 9) * (0.55 + 0.40 * (1 - max(0, b.deep))) * smooth(-1.15, -0.45, b.deep);
          ctx.drawImage(picture, x - r, y - r, r * 2, r * 2);
        }
        ctx.globalAlpha = 1;
      }
    },
    sponges: {
      make(thing, roll, biome) {
        const looks = SPONGE_LOOKS[biome] || SPONGE_LOOKS.ice, [tone, tone2, glow] = looks[floor(roll(0, looks.length))], list = [], count = floor(roll(4, 8));
        for (let tries = 0; list.length < count && tries < 60; tries++) {
          const big = list.length ? roll() : 1, R = mix(15, 31, big), a = roll(0, TAU), d = list.length ? roll(30, 100) : 0, x = thing.x + cos(a) * d, y = thing.y + sin(a) * d;
          if (list.some(s => hypot(s.x - x, s.y - y) < (s.R + R) * 1.25)) continue;
          const way = roll(0, TAU), far = roll(4, 26), top = mix(-62, -14, big) + roll(-8, 6);
          list.push({ x, y, R, seed: floor(roll(0, 1000)), top, lit: 0, puffed: 0, values: { uHow: [0, 0, 0, top], uStand: [cos(way) * far, sin(way) * far, big > 0.45 ? 15 : 10, 0], uTone: tone, uTone2: tone2, uGlow: glow } });
        }
        return { list, glow, reach: 170 };
      },
      // They light up when someone comes close, and breathe out
      live(thing, t, passed) {
        for (const s of thing.list) {
          let near = 0;
          for (const c of swimmers) near = max(near, smooth(200, 60, hypot(c.x - s.x, c.y - s.y) - c.r));
          s.lit += (near - s.lit) * (1 - exp(-passed * (near > s.lit ? 3.2 : 0.7)));
          s.values.uFace = [0.42 + 0.14 * sin(t * 0.8 + s.seed) + 1.15 * s.lit, 0, 0, 0];
          s.far = hypot(s.x - camera.x, s.y - camera.y);
          const breath = floor((t + s.seed) / (s.lit > 0.4 ? 2.6 : 9));
          if (s.puffed !== breath) { if (s.puffed) puff(s.x + s.values.uStand[0], s.y + s.values.uStand[1], -s.top / DEPTH, s.R * 0.5, thing.glow); s.puffed = breath; }
        }
        thing.list.sort((a, b) => b.far - a.far);
      },
      floor(thing) { for (const s of thing.list) shade(s, s.R * 0.9, DEPTH + s.top, s.R * 0.42, 0.62); },
      body(thing) {
        for (const s of thing.list) {
          const [lx, ly] = s.values.uStand, lean = hypot(lx, ly); // A box around the whole of it, though it leans over
          put('sponge', s, [s.top + 5, s.R * 1.2 + lean, -DEPTH, s.R * 0.4], s.values);
        }
      }
    },
    worms: {
      make(thing, roll) {
        const parts = [], feet = [], count = floor(roll(9, MAX_PARTS + 0.99));
        for (let i = 0, tries = 0; i < count && tries < 90; tries++) {
          const a = roll(0, TAU), d = sqrt(roll()) * 40, x = cos(a) * d, y = sin(a) * d, r = roll(3.6, 6.4), k = 1.35 + roll(0, 0.75);
          const top = [x * k + roll(-9, 9), y * k + roll(-9, 9), mix(-20, -74, (d / 40) ** 0.8) + roll(-12, 10), r];
          if (parts.some(p => hypot(p[0] - top[0], p[1] - top[1]) < 21)) continue;
          parts.push(top); feet.push([x * 0.62, y * 0.62, 1, roll(0, 9)]);
          i++;
        }
        return {
          R: 60, reach: 130, plumes: parts.map(() => ({ out: 1, shy: 0 })),
          values: {
            uHow: [0, 0, 0, max(...parts.map(p => p[2])) + 1.5], uPart: spots(parts), uMore: spots(feet), uParts: parts.length, uStand: [0, 0, 44, 0], uFace: [2.9, 0, 0, 0],
            uTone: [0.98, 0.94, 0.84], uTone2: [0.52, 0.40, 0.30], uGlow: [0.86, 0.10, 0.12], uStain: [0.62, 0.50, 0.24]
          }
        };
      },
      // Their plumes snap back into the tubes, and dare to come out again one by one
      live(thing, t, passed) {
        const { uPart, uMore } = thing.values;
        thing.plumes.forEach((p, i) => {
          const x = thing.x + uPart[i * 4], y = thing.y + uPart[i * 4 + 1];
          if (swimmers.some(s => hypot(s.x - x, s.y - y) < s.r + 46 + min(60, s.speed * 0.25))) p.shy = 1.6 + (i * 0.618 % 1) * 3.4;
          p.shy = max(0, p.shy - passed);
          p.out += ((p.shy ? 0 : 1) - p.out) * (1 - exp(-passed * (p.shy ? 13 : 1.5)));
          uMore[i * 4 + 2] = p.out;
        });
      },
      floor(thing) { shade(thing, 44, 62, 40, 0.8); },
      body(thing) { put('worms', thing, [-4, 96, -DEPTH, 66], thing.values); }
    },
    fronds: {
      make(thing, roll, biome) {
        const look = (FROND_LOOKS[biome] || FROND_LOOKS.open)[roll() < 0.62 ? 0 : 1], count = floor(roll(7, 13)), fronds = [], lean = roll(0, TAU);
        for (let i = 0, tries = 0; i < count && tries < 60; tries++) {
          const a = roll(0, TAU), d = sqrt(roll()) * 118, x = thing.x + cos(a) * d * 1.15, y = thing.y + sin(a) * d * 0.85;
          if (fronds.some(f => hypot(f.x - x, f.y - y) < 34)) continue;
          const big = roll() ** 0.7, long = mix(78, 196, big), way = lean + roll(-0.95, 0.95);
          fronds.push({ x, y, long, wide: mix(17, 37, big) * roll(0.85, 1.12), high: mix(0.5, 0.94, big), way, bend: roll(-0.5, 0.5), n: floor(mix(9, 18, big)), id: roll(), ox: 0, oy: 0, vx: 0, vy: 0 });
          i++;
        }
        return { look, fronds, reach: 330 };
      },
      // Pushed aside by who swims through, then back, swinging
      live(thing, t, passed) {
        for (const f of thing.fronds) {
          const pull = f.pull ||= Landmarks.currentAt(f.x, f.y);
          // Where its upper half is without anyone near
          const mx = f.x + cos(f.way) * f.long * 0.55, my = f.y + sin(f.way) * f.long * 0.55;
          let ax = -f.ox * 26 - f.vx * 3.6, ay = -f.oy * 26 - f.vy * 3.6;
          for (const s of swimmers) {
            const dx = mx + f.ox - s.x, dy = my + f.oy - s.y, far = hypot(dx, dy) || 1, reach = s.r + 62;
            if (far > reach) continue;
            const near = (1 - far / reach) * f.high;
            ax += (dx / far * 2300 + s.vx * 9) * near;
            ay += (dy / far * 2300 + s.vy * 9) * near;
          }
          const step = min(0.05, passed);
          f.vx += ax * step; f.vy += ay * step;
          f.ox = clamp(f.ox + f.vx * step, -80, 80); f.oy = clamp(f.oy + f.vy * step, -80, 80);
          // The way it lies now
          const swell = sin(t * 0.72 - f.x * 0.0042 - f.y * 0.003), k = 1 + 0.4 * min(1, hypot(pull.x, pull.y));
          const tx = cos(f.way) * f.long + pull.x * 46, ty = sin(f.way) * f.long + pull.y * 46;
          f.spine = Array.from({ length: SPINE + 1 }, (_, i) => {
            const s = i / SPINE, bow = s ** 1.55, sway = s * s, a = f.bend * s * s;
            const x = f.x + (tx * cos(a) - ty * sin(a)) * bow + (f.ox + swell * 13 * k + sin(t * 1.3 + f.id * 40 - s * 2.4) * 5) * sway;
            const y = f.y + (ty * cos(a) + tx * sin(a)) * bow + (f.oy + swell * 8 * k + cos(t * 1.1 + f.id * 30 - s * 2.1) * 5) * sway;
            const z = -DEPTH + DEPTH * f.high * (1 - (1 - s) ** 1.7) - 1.5, deep = -z / DEPTH, q = EYE / (EYE - z);
            return { x, y, z, deep, sx: (x - camera.x) * q, sy: (y - camera.y) * q, q };
          });
          f.far = hypot(f.x - camera.x, f.y - camera.y);
        }
        thing.fronds.sort((a, b) => b.far - a.far);
      },
      ribbons(thing, isShadow) {
        const at = Minerals.ask('fronds') && Minerals.use('fronds');
        if (!at) return;
        let n = 0, last = null;
        const put = (...v) => { corners.set(v, n * FLOATS); last = v; n++; };
        const strip = (rows) => rows.forEach((row, i) => { if (!i && n) { put(...last); put(...row[0]); } row.forEach(v => put(...v)); }); // Joined by corners without a surface
        for (const f of thing.fronds) {
          const line = isShadow ? f.spine.map(p => { const high = p.z + DEPTH, x = p.x + high * 0.84, y = p.y + high * 1.1, q = EYE / (EYE + DEPTH); return { deep: 1, q, sx: (x - camera.x) * q, sy: (y - camera.y) * q }; }) : f.spine;
          let long = 0;
          for (let i = 1; i <= SPINE; i++) long += hypot(line[i].sx - line[i - 1].sx, line[i].sy - line[i - 1].sy);
          if (!isShadow) {
            const p = line[0], r = f.wide * 0.36 * p.q;
            strip([-1, 1].map(v => [-1, 1].map(u => [p.sx + u * r, p.sy + v * r, 0.98, 1, u, v, r, f.id, 1, 0, 1, 1])));
          }
          strip(line.map((p, i) => { // The shadow of a leaf is as wide as the leaf, whichever way it falls
            const a = f.spine[max(0, i - 1)], b = f.spine[min(SPINE, i + 1)], far = hypot(b.sx - a.sx, b.sy - a.sy) || 1, tx = (b.sx - a.sx) / far, ty = (b.sy - a.sy) / far;
            const roll = isShadow ? 0.9 : 0.86 + 0.14 * sin(i * 0.35 + f.id * 20), w = f.wide * p.q * roll, wide = isShadow ? 1.25 : 1.12;
            return [-wide, wide].map(u => [p.sx - ty * w * u, p.sy + tx * w * u, p.deep, isShadow ? 2 : 0, u, i / SPINE, w, f.id, tx, ty, long, f.n]);
          }));
        }
        const { tone, tone2, glow, shine } = thing.look;
        gl.uniform4f(at.uThing, thing.x, thing.y, 100, thing.seed % 1000);
        gl.uniform4f(at.uHow, 0, 0, 0, 0);
        gl.uniform3fv(at.uTone, tone);
        gl.uniform3fv(at.uTone2, tone2);
        gl.uniform3fv(at.uGlow, glow);
        gl.uniform4f(at.uFace, shine, 0, 0, 0);
        const { shape, data } = ribbonOf();
        gl.bindVertexArray(shape);
        gl.bindBuffer(gl.ARRAY_BUFFER, data);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, corners.subarray(0, n * FLOATS));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, n);
        gl.bindVertexArray(null);
      },
      floor(thing) { this.ribbons(thing, true); },
      body(thing) { this.ribbons(thing, false); }
    }
  };
  Minerals.learn({ fronds: { vertex: FROND_VERTEX, fragment: FROND } });

  // ---------- Falling sand ----------
  // Where it runs over the edge of a rock: found once per structure. Drawn with the rock itself (see sea.js)
  const SANDY = { labyrinth: 1, canyons: 1 };
  function fallsOf(s) {
    if (s.falls) return s.falls;
    s.falls = [];
    const count = s.great ? 3 : cellRandom(Math.round(s.x), Math.round(s.y), 5399) < 0.5 ? 1 : 0, geodes = Landmarks.objectsNear(s.x, s.y, s.reach).filter(o => o.kind === 'geode');
    for (let n = 0; n < count; n++) for (let tries = 0; tries < 26; tries++) {
      const r = (k) => cellRandom(Math.round(s.x) + n * 53 + tries, Math.round(s.y) + k, 5400), a = r(1) * TAU, far = sqrt(r(2)) * s.size, x = s.x + cos(a) * far, y = s.y + sin(a) * far, d = Terrain.distanceAt(x, y);
      if (d < 6 || d > 46) continue;
      const out = Terrain.normalAt(x, y);
      if (!out) continue;
      const rx = x - out.x * d, ry = y - out.y * d, wide = 44 + r(3) * 46, side = (k) => Terrain.distanceAt(rx - out.y * k + out.x * 4, ry + out.x * k + out.y * 4);
      // A fairly straight stretch, with room to fall
      if (Terrain.distanceAt(rx + out.x * 74, ry + out.y * 74) < 56 || abs(side(wide * 0.6) - 4) > 20 || abs(side(-wide * 0.6) - 4) > 20) continue;
      if (s.falls.some(f => hypot(f.x - rx, f.y - ry) < 420) || geodes.some(g => hypot(g.x - rx, g.y - ry) < wide + 50) || (s.heart && hypot(s.heart.x - rx, s.heart.y - ry) < 150)) continue;
      s.falls.push({ x: rx, y: ry, angle: atan2(out.y, out.x), wide, nx: out.x, ny: out.y });
      break;
    }
    return s.falls;
  }
  // Whoever brushes along one knocks some loose
  let falls = [];
  function stirSand(passed) {
    for (const f of falls) for (const s of swimmers) {
      const dx = s.x - f.x, dy = s.y - f.y, off = dx * f.nx + dy * f.ny, along = -dx * f.ny + dy * f.nx;
      if (off > -8 && off < s.r + 26 && abs(along) < f.wide && s.speed > 24 && Math.random() < passed * 16) Dust.sift(s.x - f.nx * s.r * 0.7, s.y - f.ny * s.r * 0.7, s.r, s.vx, s.vy);
    }
  }

  // ---------- The giants ----------
  // Every few minutes one passes far below, each time of another kind (giants.js). Where, when and which is the same for everyone around
  const RANGE = 3400, PACE = 125, EVERY = 210;
  function giantIn(i, j, now) {
    const shift = cellRandom(i, j, 5500) * EVERY, turn = floor((now + shift) / EVERY), gait = (now + shift) % EVERY, r = (n) => cellRandom(i * 7 + turn, j * 13 - turn, 5510 + n);
    if (r(1) > 0.7) return null;
    const all = Giants.KINDS, kind = (floor(cellRandom(i, j, 5501) * all.length) + turn * 3) % all.length, { size: [least, most], stroke = [0, 0] } = all[kind];
    const size = least + r(2) * (most - least), way = r(3) * TAU, path = 2600 + size, came = gait * PACE - path + stroke[1] * sin(gait * stroke[0]);
    if (came > path) return null;
    const mx = (i + (r(4) - 0.5) * 0.5) * RANGE, my = (j + (r(5) - 0.5) * 0.5) * RANGE, dx = cos(way), dy = sin(way);
    // Not quite straight
    const wind = came / 900 + r(6) * 6, bow = 260 * sin(wind), turnBy = 260 / 900 * cos(wind), len = hypot(1, turnBy);
    return { id: `${i},${j},${turn}`, kind, x: mx + dx * came - dy * bow, y: my + dy * came + dx * bow, size, dx: (dx - dy * turnBy) / len, dy: (dy + dx * turnBy) / len, gait, seen: smooth(0, 500, path - abs(came)), left: path - came };
  }
  function giants(x, y, cellsAway) {
    const now = Date.now() / 1000, cx = Math.round(x / RANGE), cy = Math.round(y / RANGE), out = [];
    for (let i = -cellsAway; i <= cellsAway; i++) for (let j = -cellsAway; j <= cellsAway; j++) {
      const g = giantIn(cx + i, cy + j, now);
      if (g) out.push({ ...g, far: hypot(g.x - x, g.y - y) });
    }
    return out.sort((a, b) => a.far - b.far);
  }
  // Only one can be drawn. Whichever was there first stays until it is gone, and the next fades in
  let watched = null, watchedSince = 0;
  function giantInView() {
    const inView = giants(camera.x, camera.y, 2).filter(g => g.far < hypot(view.width, view.height) * 0.65 + g.size * 0.75), now = performance.now() / 1000;
    const g = inView.find(g => g.id === watched) || inView[0];
    if (g?.id !== watched) {
      watched = g?.id;
      watchedSince = now;
    }
    return g ? { ...g, seen: g.seen * smooth(0, 2.5, now - watchedSince) } : null;
  }
  // For the floor itself, before anything is drawn on it
  function inFloor() {
    const range = max(view.width, view.height) / 2 * (1 + Sea.LEAN) + 160;
    falls = Terrain.structuresNear(camera.x, camera.y, range).filter(s => SANDY[s.kind]).flatMap(fallsOf)
      .map(f => ({ ...f, far: hypot(f.x - camera.x, f.y - camera.y) })).filter(f => f.far < range).sort((a, b) => a.far - b.far).slice(0, Sea.MAX_FALLS);
    return { falls, giant: giantInView() };
  }

  // ---------- Drawing ----------
  let layers = [];                     // Those with something to draw between or over the swimmers
  function drawPuffs() {
    const now = performance.now() / 1000;
    puffs = puffs.filter(p => now - p.born < 4.2);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of puffs) {
      const age = now - p.born, q = age / 4.2;
      if (age < 0) continue;
      const [x, y, k] = seeAt(p.x + p.vx * age + cos(p.way) * 13 * q + sin(age * 1.3 + p.way) * 5, p.y + p.vy * age + sin(p.way) * 13 * q + cos(age * 1.1 + p.way) * 5, max(0.02, p.deep - age * 0.05));
      drawGlow(x, y, p.size * k * (0.6 + 1.9 * sqrt(q)), p.tone, 0.34 * (1 - q) ** 1.5 * min(1, age * 4));
    }
    ctx.restore();
  }
  function drawBelow() {
    if (!Sea.on) return;
    if (puffs.length) drawPuffs();
    for (const thing of layers) KINDS[thing.kind].over(thing, false);
  }
  function drawAbove() {
    if (!Sea.on) return;
    for (const thing of layers) KINDS[thing.kind].over(thing, true);
    Anemones.drawAbove(swimmers);
  }

  // What can be seen now. Called once per frame, while the sea is drawn
  // Which programs draw it. While the loading screen is still up, all that is around is looked for and
  // gets ready: later there is one new cell per frame
  const MADE_OF = { globe: ['globeShade', 'globe'], spiral: ['spiral'], lake: ['lake'], finger: ['frost', 'finger'], springs: ['fissure'], sponges: ['sponge'], worms: ['worms'], fronds: ['fronds'] };
  function foresee() {
    const until = performance.now() + 12, range = max(view.width, view.height) / 2 * (1 + Sea.LEAN) + 420, from = (v, { size }) => floor((v - range) / size), to = (v, { size }) => floor((v + range) / size);
    Anemones.foresee();
    for (const net of nets) for (let cx = from(camera.x, net); cx <= to(camera.x, net); cx++) for (let cy = from(camera.y, net); cy <= to(camera.y, net); cy++) {
      if (performance.now() > until) return;
      const thing = inMesh(net, cx, cy);
      if (thing) MADE_OF[thing.kind]?.forEach(name => Minerals.ask(name));
    }
  }

  function near(range, t, passed, context) {
    gl = context;
    lookRound(passed);
    if (falls.length) stirSand(passed);
    layers = [];
    const shown = [], from = (v, { size }) => floor((v - range - 330) / size), to = (v, { size }) => floor((v + range + 330) / size);
    let looked = 0;
    for (const net of nets) for (let cx = from(camera.x, net); cx <= to(camera.x, net); cx++) for (let cy = from(camera.y, net); cy <= to(camera.y, net); cy++) {
      if (!net.cells.has(cx + ',' + cy) && looked++ > (Loading.isOver ? 0 : 9)) { Minerals.lack(); continue; } // One new mesh per frame
      const thing = inMesh(net, cx, cy);
      if (!thing || abs(thing.x - camera.x) > view.width / 2 * (1 + Sea.LEAN) + thing.reach || abs(thing.y - camera.y) > view.height / 2 * (1 + Sea.LEAN) + thing.reach) continue;
      const kind = KINDS[thing.kind];
      kind.live?.(thing, t, passed);
      if (kind.over) layers.push(thing);
      shown.push({ far: hypot(thing.x - camera.x, thing.y - camera.y), floor: kind.floor && (() => kind.floor(thing, t)), body: kind.body && (() => kind.body(thing, t)) });
    }
    shown.push(...Anemones.near(passed, gl, swimmers));
    return shown;
  }
  // ---------- Finding one ----------
  function nearest(kinds, x, y) {
    let best = null;
    const net = nets.find(net => Object.values(net.lives).some(lives => kinds.some(kind => lives[kind]))) || nets[0], cx = floor(x / net.size), cy = floor(y / net.size);
    for (let ring = 0; ring < 14 && !best; ring++) for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
      const thing = max(abs(i), abs(j)) === ring && inMesh(net, cx + i, cy + j);
      if (thing && kinds.includes(thing.kind) && (!best || hypot(thing.x - x, thing.y - y) < hypot(best.x - x, best.y - y))) best = thing;
    }
    return best;
  }
  // Where to go to see something, for the cheat
  const CALLED = { fronds: ['fronds'], shell: ['globe', 'spiral'], sponges: ['sponges'], worms: ['worms'], lake: ['lake'], icicle: ['finger'], springs: ['springs'] };
  let visited = -1;
  function visit(name, x, y) {
    if (name === 'giant') { // Ahead of one that is still on its way, and of the next kind each time
      const coming = giants(x, y, 9).filter(g => g.left > 2400), kinds = Giants.KINDS.map((_, k) => (visited + 1 + k) % Giants.KINDS.length);
      const g = kinds.map(kind => coming.find(g => g.kind === kind)).find(Boolean);
      if (!g) return null;
      visited = g.kind;
      return Terrain.clearSpot(g.x + g.dx * 700, g.y + g.dy * 700, 40);
    }
    if (name === 'sandfall') {
      const all = Object.keys(LIVES).map(id => Biomes.nearest(id, x, y)).filter(Boolean).flatMap(m => Terrain.structuresNear(m.x, m.y, 900)).filter(s => SANDY[s.kind]).flatMap(fallsOf);
      const f = all.sort((a, b) => hypot(a.x - x, a.y - y) - hypot(b.x - x, b.y - y))[0];
      return f ? Terrain.clearSpot(f.x + f.nx * 120, f.y + f.ny * 120, 30) : null;
    }
    const thing = CALLED[name] && nearest(CALLED[name], x, y);
    return thing ? Terrain.clearSpot(thing.x, thing.y + 190, 40) : null;
  }

  // Another net with kinds of its own
  function learn({ kinds, room, madeOf, called, net }) {
    Object.assign(KINDS, kinds); Object.assign(ROOM, room); Object.assign(MADE_OF, madeOf); Object.assign(CALLED, called);
    nets.push({ ...net, cells: new Map() });
  }
  // How close the closest swimmer is: 1 within `from`, 0 beyond `to`
  const closeness = (x, y, from, to) => swimmers.reduce((most, s) => max(most, smooth(to, from, hypot(s.x - x, s.y - y) - s.r)), 0);
  const tools = { put, spots, turning, lightsOf, liveLights, drawLights, puff, smooth, near: closeness };
  return { near, foresee, nearest, at: inCell, thingsNear, visit, giants, inFloor, fallsOf, drawBelow, drawAbove, make, learn, tools, nets, cells, CELL, KINDS };
})();

// Very gentle music and sounds: deep water, slow chords that change with the biome, single notes
// like drops, now and then bubbles or something large far away, and a soft word for what happens.
// The browser makes all of it as it goes, so there is nothing to load, and it never repeats.
// M or the button turns it off. Loaded before game.js, sharing its scope.
const Sound = (() => {
  const { random, min, max, floor } = Math;

  // ---------- What it sounds like where ----------
  // root: the note everything stands on (60 is the C in the middle). chords: how far above it their
  // notes are, in half tones. bright: how high a tone may be to get through the water, in Hz.
  // drops: single notes a minute. track: which of the pieces below is played there
  const MOODS = {
    open: { root: 50, chords: [[0, 7, 14, 16], [-3, 4, 12, 19], [5, 12, 16, 21], [-5, 2, 11, 16]], bright: 640, drops: 10, track: 'drift' },
    shallows: { root: 55, chords: [[0, 7, 11, 16], [-3, 4, 7, 14], [5, 9, 12, 19], [2, 9, 12, 17]], bright: 900, drops: 9, track: 'glass' },
    rift: { root: 40, chords: [[0, 7, 12, 15], [1, 8, 12, 17], [0, 7, 10, 14], [-2, 5, 10, 14]], bright: 420, drops: 5, track: 'deep' },
    ice: { root: 57, chords: [[0, 7, 14, 15], [3, 10, 14, 19], [-4, 3, 10, 14], [5, 12, 15, 19]], bright: 1050, drops: 8, track: 'glass' },
    abyss: { root: 37, chords: [[0, 7, 14, 15], [3, 10, 15, 19], [-2, 5, 12, 17], [-4, 3, 8, 12]], bright: 330, drops: 4, track: 'deep' },
    lostcity: { root: 42, chords: [[0, 7, 12, 16], [-2, 5, 12, 14], [5, 12, 16, 19], [3, 10, 14, 19]], bright: 700, drops: 7, track: 'choir' },
    gardens: { root: 51, chords: [[0, 7, 11, 14], [-3, 4, 7, 12], [5, 12, 16, 19], [2, 9, 12, 17]], bright: 820, drops: 5, track: 'lullaby' },
    iron: { root: 38, chords: [[0, 7, 12, 15], [5, 12, 17, 21], [3, 10, 15, 19], [0, 7, 10, 17]], bright: 480, drops: 6, track: 'choir' },
    anemones: { root: 55, chords: [[0, 4, 9, 14], [5, 12, 14, 16], [-3, 4, 12, 14], [2, 7, 12, 16]], bright: 860, drops: 5, track: 'lullaby' },
    night: { root: 45, chords: [[0, 7, 12, 15], [-4, 3, 8, 12], [3, 10, 15, 19], [-2, 5, 10, 14]], bright: 380, drops: 5, track: 'deep' } // The page for those who were lost
  };
  // The pieces: how much there is of everything in them. pad: the slow chords, drone: a low note that breathes under
  // them, glass: single tones that swell up and fade, plucks: a slow round of a few soft notes, choir: something like
  // far voices. Out in the open sea now and then another one than usual takes its turn
  const LAYERS = ['pad', 'drone', 'glass', 'plucks', 'choir'];
  const TRACKS = {
    drift: { pad: 1, drone: 0.3, glass: 0.15, plucks: 0, choir: 0 },
    glass: { pad: 0.6, drone: 0.15, glass: 1, plucks: 0.12, choir: 0 },
    lullaby: { pad: 0.72, drone: 0.2, glass: 0.12, plucks: 1, choir: 0 },
    choir: { pad: 0.55, drone: 0.45, glass: 0.2, plucks: 0, choir: 1 },
    deep: { pad: 0.7, drone: 1, glass: 0, plucks: 0, choir: 0.45 }
  };
  const GIVES_WAY = 9; // Seconds in which one of them flows into the next
  const LOUD = { all: 0.62, music: 0.34, water: 0.3, effects: 0.3 };
  const FADE_IN = 7, FADE_OUT = 0.5; // Seconds
  const AHEAD = 1.5;                 // So far ahead everything is worked out, in seconds

  const hz = (note) => 440 * 2 ** ((note - 69) / 12);
  const between = (a, b) => a + random() * (b - a);
  const pick = (list) => list[floor(random() * list.length)];

  // ---------- Making it ----------
  // audio: where it is played. Everything is planned a little ahead, see compose()
  function createSea(audio, moodNow) {
    const gain = (value, to) => { const g = audio.createGain(); g.gain.value = value; g.connect(to); return g; };
    const calm = audio.createDynamicsCompressor(); // Many sounds at once don't get louder than one
    for (const [what, value] of Object.entries({ threshold: -22, ratio: 5, attack: 0.02, release: 0.4 })) calm[what].value = value;
    const out = gain(0, audio.destination);
    calm.connect(out);
    const dry = { music: gain(LOUD.music, calm), effects: gain(LOUD.effects, calm), water: gain(LOUD.water, calm) };

    // Noise, once and for all
    const length = floor(audio.sampleRate * 7), noise = audio.createBuffer(1, length, audio.sampleRate), wave = noise.getChannelData(0);
    for (let i = 0, last = 0; i < length; i++) wave[i] = (last = last * 0.985 + (random() * 2 - 1) * 0.12); // The deeper the louder, as under water
    for (let i = 0, n = audio.sampleRate; i < n; i++) wave[i] = wave[i] * (i / n) + wave[length - n + i] * (1 - i / n); // Its end runs into its beginning
    const loopEnd = 6;

    // A wide, dark room
    const room = audio.createConvolver(), tail = audio.createBuffer(2, floor(audio.sampleRate * 3), audio.sampleRate);
    for (let side = 0; side < 2; side++) {
      const data = tail.getChannelData(side);
      for (let i = 0, soft = 0; i < data.length; i++) {
        const t = i / data.length;
        soft += ((random() * 2 - 1) - soft) * (0.5 - 0.42 * t); // Darker and darker
        data[i] = soft * (1 - t) ** 3 * min(1, i / 900);
      }
    }
    room.buffer = tail;
    room.connect(gain(0.55, calm));
    const wet = { music: gain(0.55, room), effects: gain(0.34, room) };

    // One note. to: where it glides, hold: how long it stays before it fades, cut: highest frequency that gets through
    function tone(bus, at, note, { loud, attack = 0.012, hold = 0, fade = 1, type = 'sine', to = note, glide = fade, pan = 0, cut = 0, detune = 0 }) {
      const o = audio.createOscillator(), g = audio.createGain(), end = at + attack + hold + fade;
      o.type = type;
      o.detune.value = detune;
      o.frequency.setValueAtTime(hz(note), at);
      if (to !== note) o.frequency.exponentialRampToValueAtTime(hz(to), at + glide);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(loud, at + attack);
      g.gain.setValueAtTime(loud, at + attack + hold);
      g.gain.setTargetAtTime(0, at + attack + hold, fade / 4.5);
      let last = o.connect(g);
      if (cut) { const f = audio.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; f.Q.value = 0.3; last = last.connect(f); }
      if (pan && audio.createStereoPanner) { const p = audio.createStereoPanner(); p.pan.value = pan; last = last.connect(p); }
      last.connect(dry[bus]);
      last.connect(wet[bus]);
      o.start(at);
      o.stop(end + 0.3);
    }
    // A puff of water
    function puff(at, { loud, fade, cut, pan = 0 }) {
      const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
      s.buffer = noise;
      f.type = 'lowpass';
      f.frequency.setValueAtTime(cut, at);
      f.frequency.exponentialRampToValueAtTime(cut * 0.3, at + fade);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(loud, at + 0.012);
      g.gain.setTargetAtTime(0, at + 0.012, fade / 4);
      let last = s.connect(f).connect(g);
      if (pan && audio.createStereoPanner) { const p = audio.createStereoPanner(); p.pan.value = pan; last = last.connect(p); }
      last.connect(dry.effects);
      s.start(at, random() * 5);
      s.stop(at + fade + 0.3);
    }

    // The water itself, swelling slowly
    function openWater(at) {
      const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain(), swell = audio.createOscillator(), much = audio.createGain();
      s.buffer = noise;
      s.loop = true;
      s.loopEnd = loopEnd;
      f.type = 'lowpass';
      f.frequency.value = 210;
      g.gain.value = 0.05;
      swell.frequency.value = 0.07;
      much.gain.value = 0.018;
      swell.connect(much).connect(g.gain);
      s.connect(f).connect(g).connect(dry.water);
      s.start(at);
      swell.start(at);
    }

    // ---------- Music ----------
    let chord = { mood: MOODS.open, notes: [50, 57, 64, 66] }, count = 0, left = 0, last = -1;
    let chordAt = 0, dropAt = 0, bubblesAt = 0, callAt = 0, droneAt = 0, glassAt = 0, pluckAt = 0, choirAt = 0;
    // How much of each layer there is by now: it changes so slowly that nobody notices when
    const share = { pad: 1, drone: 0, glass: 0, plucks: 0, choir: 0 };
    let guest = '', sharedAt = 0, plucked = 0;
    function flow(at) {
      const mood = MOODS[moodNow()] || MOODS.open, track = TRACKS[(mood.track === 'drift' && guest) || mood.track], passed = max(0, min(2, at - sharedAt));
      sharedAt = at;
      for (const layer of LAYERS) share[layer] += (track[layer] - share[layer]) * (1 - Math.exp(-passed * 3 / GIVES_WAY));
    }
    function playChord(at) {
      const mood = MOODS[moodNow()] || MOODS.open;
      if (!left) { left = floor(between(4, 7)); guest = random() < 0.45 ? pick(['glass', 'lullaby', 'choir']) : ''; } // Then it is quiet for a while
      let n = count++ % 4 === 0 ? 0 : floor(random() * mood.chords.length);
      if (n === last) n = (n + 1) % mood.chords.length;
      last = n;
      chord = { mood, notes: mood.chords[n].map(up => mood.root + up) };
      const long = between(12, 16), attack = between(4, 5.5);
      chord.notes.forEach((note, i) => {
        const loud = share.pad * 0.1 / (1 + i * 0.35) * (note < 45 ? 1.25 : 1), pan = (i % 2 ? 1 : -1) * 0.14 * i;
        // Two voices, a little apart from each other: that makes it wide without a wobble
        for (const [detune, share, side] of [[-2, 0.64, -0.16], [2.6, 0.36, 0.2]]) tone('music', at + i * 0.22, note, { loud: loud * share, attack, hold: long - attack, fade: 8, type: i ? 'triangle' : 'sine', cut: mood.bright, detune, pan: pan + side });
      });
      return at + long + (--left ? 0 : between(9, 20));
    }
    // Notes of the chord that sounds, further up. step: how high
    const ladder = (from) => { const notes = []; for (let up = 0; up <= 48; up += 12) for (const n of chord.notes) if (n + up >= from) notes.push(n + up); return [...new Set(notes)].sort((a, b) => a - b); };
    function playDrop(at) {
      const notes = ladder(66).slice(0, 7), n = random() < 0.25 ? 3 : random() < 0.4 ? 2 : 1, pan = between(-0.6, 0.6);
      for (let i = 0, t = at; i < n; i++, t += between(0.32, 0.7)) {
        const note = pick(notes), loud = between(0.014, 0.036);
        tone('music', t, note, { loud, attack: 0.02, fade: 3.4, pan });
        tone('music', t, note + 19, { loud: loud * 0.16, attack: 0.01, fade: 0.9, pan });
      }
      return at + between(0.5, 1.5) * 60 / chord.mood.drops;
    }
    function playBubbles(at) {
      const pan = between(-0.7, 0.7), loud = between(0.012, 0.03);
      for (let i = 0, t = at, n = floor(between(3, 8)); i < n; i++, t += between(0.06, 0.19)) {
        const note = between(64, 80);
        tone('music', t, note, { to: note + between(5, 11), glide: 0.09, loud: loud * between(0.4, 1), attack: 0.008, fade: 0.1, pan });
      }
      return at + between(9, 26);
    }
    // Something large, far away
    function playCall(at) {
      const note = between(47, 53), pan = between(-0.8, 0.8), up = between(3, 7);
      tone('music', at, note, { to: note + up, glide: 1.8, loud: 0.02, attack: 1, hold: 0.7, fade: 1.6, cut: 500, pan });
      tone('music', at + 2.3, note + up, { to: note - between(1, 4), glide: 3, loud: 0.024, attack: 0.9, hold: 1.2, fade: 2.6, cut: 500, pan });
      return at + between(70, 160);
    }
    // The root, an octave down, and its fifth: two of each, a hair apart, so they breathe
    function playDrone(at) {
      const low = chord.mood.root - (chord.mood.root > 46 ? 12 : 0), long = between(13, 17);
      if (share.drone > 0.03) for (const [up, much] of [[0, 1], [7, 0.42]]) for (const [detune, pan] of [[-3.2, -0.3], [3.2, 0.3]]) {
        tone('music', at, low + up, { loud: 0.052 * share.drone * much, attack: 5, hold: long - 5, fade: 7, type: 'sine', detune, pan });
      }
      return at + long;
    }
    function playGlass(at) {
      if (share.glass > 0.04) {
        const notes = ladder(69).slice(0, 8), note = pick(notes), pan = between(-0.65, 0.65), loud = 0.021 * share.glass, attack = between(1.1, 2);
        tone('music', at, note, { loud, attack, hold: 0.4, fade: 4.5, pan });
        tone('music', at + 0.03, note, { loud: loud * 0.7, attack: attack * 1.2, hold: 0.3, fade: 4, pan: -pan, detune: 4 });
        tone('music', at + 0.2, note + 12, { loud: loud * 0.22, attack: attack * 0.8, fade: 2.6, pan });
        if (random() < 0.4) tone('music', at + between(0.9, 1.6), pick(notes), { loud: loud * 0.6, attack, hold: 0.2, fade: 4, pan: -pan });
      }
      return at + between(3.2, 6.4);
    }
    // Always the same slow round, over whatever chord there is. One note is left out now and then
    const ROUND = [0, 2, 1, 3, 2, 4];
    function playPluck(at) {
      const step = plucked++ % ROUND.length;
      if (share.plucks > 0.04 && random() > 0.12) {
        const notes = ladder(chord.mood.root + 12), note = notes[min(ROUND[step], notes.length - 1)], loud = (step ? 0.03 : 0.04) * share.plucks, pan = (step % 2 ? 1 : -1) * 0.25;
        tone('music', at, note, { loud, attack: 0.018, fade: 2.6, pan });
        tone('music', at, note + 12, { loud: loud * 0.18, attack: 0.012, fade: 0.9, pan });
        tone('music', at, note + 28, { loud: loud * 0.05, attack: 0.008, fade: 0.35, pan });
      }
      return at + 0.92 + (step === ROUND.length - 1 ? 0.5 : 0) + between(-0.02, 0.03);
    }
    function playChoir(at) {
      if (share.choir > 0.04) {
        const notes = ladder(55).slice(0, 5), one = pick(notes), other = pick(notes.filter(n => Math.abs(n - one) > 2).concat(one + 12)), long = between(3.5, 6);
        for (const [note, pan] of [[one, -0.35], [other, 0.35]]) for (const detune of [-7, 0, 6]) {
          tone('music', at + between(0, 0.5), note, { loud: 0.011 * share.choir, attack: 2.6, hold: long - 2.6, fade: 4.5, type: 'triangle', cut: 620, detune, pan });
        }
      }
      return at + between(7, 12);
    }
    // Plans everything that begins before `until`
    function compose(until) {
      flow(until);
      while (droneAt < until) droneAt = playDrone(droneAt);
      while (glassAt < until) glassAt = playGlass(glassAt);
      while (pluckAt < until) pluckAt = playPluck(pluckAt);
      while (choirAt < until) choirAt = playChoir(choirAt);
      while (chordAt < until) chordAt = playChord(chordAt);
      while (dropAt < until) dropAt = playDrop(dropAt);
      while (bubblesAt < until) bubblesAt = playBubbles(bubblesAt);
      while (callAt < until) callAt = playCall(callAt);
    }
    function begin(at) {
      openWater(at);
      chordAt = at + 0.2;
      dropAt = at + between(6, 10);
      bubblesAt = at + between(3, 9);
      callAt = at + between(35, 80);
      droneAt = at + 1;
      glassAt = at + 4;
      pluckAt = at + 5;
      choirAt = at + 3;
      sharedAt = at;
      const track = TRACKS[(MOODS[moodNow()] || MOODS.open).track];
      for (const layer of LAYERS) share[layer] = track[layer];
      fade(1, FADE_IN, at);
    }
    // After a pause: what was planned for then doesn't come all at once
    function goOn(at) {
      chordAt = max(chordAt, at);
      dropAt = max(dropAt, at + 2);
      bubblesAt = max(bubblesAt, at + 3);
      callAt = max(callAt, at + 20);
      droneAt = max(droneAt, at);
      glassAt = max(glassAt, at + 2);
      pluckAt = max(pluckAt, at + 2);
      choirAt = max(choirAt, at + 1);
      sharedAt = at;
    }
    function fade(to, seconds, at = audio.currentTime) {
      out.gain.cancelScheduledValues(at);
      out.gain.setTargetAtTime(to * LOUD.all, at, seconds / 3);
    }

    // ---------- What happens ----------
    // A few notes of the chord one after the other
    const run = (at, steps, { loud = 0.05, apart = 0.11, fade = 1.3, from = 67 } = {}) => {
      const notes = ladder(from);
      steps.forEach((step, i) => {
        const note = notes[min(step, notes.length - 1)];
        tone('effects', at + i * apart, note, { loud, attack: 0.012, fade });
        tone('effects', at + i * apart, note + 12, { loud: loud * 0.2, attack: 0.01, fade: fade * 0.4 });
      });
    };
    let bite = 0, bitAt = 0;
    const EFFECTS = {
      // Every bite a note higher, as long as they follow each other
      eat(at) {
        bite = at - bitAt < 1.8 ? bite + 1 : 0;
        bitAt = at;
        const notes = ladder(67), up = bite % 12, note = notes[min(up < 7 ? up : 12 - up, notes.length - 1)];
        tone('effects', at, note - 5, { to: note, glide: 0.05, loud: 0.13, attack: 0.008, fade: 0.32, pan: between(-0.15, 0.15) });
      },
      take(at) { run(at, [2, 4], { loud: 0.07, apart: 0.08, fade: 0.7, from: 72 }); },
      hit(at, { power = 0.3, pan = 0 }) {
        tone('effects', at, 52 + between(-1, 1), { to: 40, glide: 0.09, loud: 0.08 + 0.09 * power, attack: 0.005, fade: 0.17, pan });
        puff(at, { loud: 0.12 + 0.2 * power, fade: 0.16, cut: 900, pan });
      },
      hurt(at, { power = 0.3, pan = 0 }) {
        tone('effects', at, 45 + between(-1, 1), { to: 31, glide: 0.16, loud: 0.13 + 0.13 * power, attack: 0.006, fade: 0.32, pan });
        puff(at, { loud: 0.14 + 0.2 * power, fade: 0.26, cut: 520, pan });
      },
      // A bubble closes around somebody, slips off again, or bursts
      bubble(at, { power = 1, pan = 0 }) { tone('effects', at, 58, { to: 70, glide: 0.13, loud: 0.05 * power, attack: 0.03, fade: 0.3, pan }); tone('effects', at + 0.1, 77, { loud: 0.016 * power, attack: 0.01, fade: 0.4, pan }); },
      slip(at, { power = 1, pan = 0 }) { tone('effects', at, 67, { to: 56, glide: 0.2, loud: 0.034 * power, attack: 0.02, fade: 0.3, pan }); },
      pop(at, { power = 1, pan = 0 }) { tone('effects', at, 60, { to: 79, glide: 0.035, loud: 0.15 * power, attack: 0.003, fade: 0.07, pan }); puff(at + 0.02, { loud: 0.2 * power, fade: 0.1, cut: 2400, pan }); },
      kill(at) { run(at, [1, 3], { loud: 0.05, apart: 0.09, fade: 0.8, from: 62 }); puff(at, { loud: 0.2, fade: 0.4, cut: 700 }); },
      lost(at) { [64, 60, 55].forEach((note, i) => tone('effects', at + i * 0.24, note, { loud: 0.085, attack: 0.03, fade: 1.5, type: 'triangle', cut: 700 })); },
      born(at) { run(at, [0, 2, 4, 3], { loud: 0.055, apart: 0.15 }); },
      found(at) { run(at, [0, 3, 5], { loud: 0.05, apart: 0.17, fade: 2 }); },
      level(at) { run(at, [0, 1, 2, 4], { loud: 0.06, apart: 0.12, fade: 1.8 }); },
      badge(at) { run(at, [0, 1, 2, 3, 4, 6], { loud: 0.062, apart: 0.13, fade: 2.6 }); [0, 1, 2].forEach(i => tone('effects', at + 0.7, chord.notes[i] + 12, { loud: 0.04, attack: 0.5, hold: 0.6, fade: 2.6, type: 'triangle', cut: 1000 })); },
      // A creature has grown something: a warm step up
      upgrade(at) { run(at, [0, 2, 3], { loud: 0.06, apart: 0.075, fade: 1.1, from: 62 }); tone('effects', at, chord.notes[0] + 12, { loud: 0.05, attack: 0.05, hold: 0.1, fade: 1.2, type: 'triangle', cut: 800 }); },
      // It turns into something else: a long breath that rises and opens
      evolve(at) {
        const low = chord.notes[0] + 12;
        for (const [up, later] of [[0, 0], [7, 0.12], [12, 0.24]]) tone('effects', at + later, low + up - 5, { to: low + up, glide: 1.1, loud: 0.05, attack: 0.7, hold: 0.5, fade: 2.4, type: 'triangle', cut: 900, pan: (up - 6) / 20 });
        puff(at, { loud: 0.12, fade: 1.1, cut: 500 });
        run(at + 0.9, [1, 3, 5, 6], { loud: 0.045, apart: 0.14, fade: 2.2 });
      },
      // The colony has understood something: small lights that go on one after the other, and a chord under them
      tech(at) {
        [0, 1, 2].forEach(i => tone('effects', at, chord.notes[i] + 12, { loud: 0.045, attack: 0.25, hold: 0.5, fade: 2.8, type: 'triangle', cut: 1100, pan: (i - 1) * 0.3 }));
        run(at + 0.1, [2, 4, 3, 5, 6, 8], { loud: 0.042, apart: 0.1, fade: 1.9, from: 69 });
      },
      // A Behemoth calls: low and long, up and down again, and an answer from further off
      giant(at) {
        for (const [later, note, up, loud, pan] of [[0, 38, 7, 0.15, -0.25], [2.7, 45, -5, 0.13, -0.1], [5.6, 41, 5, 0.05, 0.5]]) {
          tone('effects', at + later, note, { to: note + up, glide: 2.1, loud, attack: 0.9, hold: 0.8, fade: 2.2, type: 'triangle', cut: 420, pan });
          tone('effects', at + later + 0.05, note + 12, { to: note + 12 + up, glide: 2.1, loud: loud * 0.32, attack: 1.1, hold: 0.6, fade: 1.8, cut: 700, pan, detune: 5 });
        }
      },
      // It falls: a last call that sinks away
      fall(at, { pan = 0 }) {
        for (const [later, note, down, loud] of [[0, 45, 9, 0.17], [1.1, 40, 12, 0.13]]) tone('effects', at + later, note, { to: note - down, glide: 3, loud, attack: 0.3, hold: 1, fade: 3.2, type: 'triangle', cut: 460, pan });
        [0, 2, 4, 3, 5].forEach((up, i) => tone('effects', at + 1.4 + i * 0.42, chord.notes[up % chord.notes.length] + 24, { loud: 0.03, attack: 0.05, fade: 2.6, pan: pan + (i - 2) * 0.12 }));
      },
      // It draws itself together, and lets go
      charge(at, { pan = 0 }) { tone('effects', at, 34, { to: 53, glide: 1.65, loud: 0.13, attack: 1.35, hold: 0.25, fade: 0.2, type: 'triangle', cut: 520, pan }); tone('effects', at + 0.3, 46, { to: 65, glide: 1.35, loud: 0.05, attack: 1.1, hold: 0.2, fade: 0.2, cut: 900, pan }); },
      wave(at, { pan = 0 }) { tone('effects', at, 43, { to: 24, glide: 0.5, loud: 0.34, attack: 0.008, hold: 0.05, fade: 0.9, pan }); puff(at, { loud: 0.62, fade: 1.1, cut: 900, pan }); },
      warn(at) { [0, 0.42].forEach(later => tone('effects', at + later, 50, { to: 49, loud: 0.13, attack: 0.05, hold: 0.1, fade: 0.6, type: 'triangle', cut: 420 })); },
      gone(at) { [57, 53, 48, 45].forEach((note, i) => tone('effects', at + i * 0.6, note, { loud: 0.1, attack: 0.25, hold: 0.3, fade: 3.4, type: 'triangle', cut: 620 })); },
      hatch(at) { run(at, [0, 2, 4, 5, 6], { loud: 0.055, apart: 0.16, fade: 2 }); }
    };
    return { begin, compose, goOn, fade, effect: (name, at, more = {}) => EFFECTS[name](at, more) };
  }

  // ---------- In the game ----------
  const button = document.getElementById('soundBtn');
  const APART = { eat: 0.07, hit: 0.09, hurt: 0.12, warn: 8, kill: 0.15, take: 0.1, bubble: 0.22, slip: 0.3, pop: 0.09 }; // Not more often than that, in seconds
  let isOn = localStorage.getItem('sound') !== 'off', audio = null, sea = null, timer = 0;
  const playedAt = {};

  const moodNow = () => (Farewell.isCovering() ? 'night' : currentBiome);
  const isWanted = () => isOn && !document.hidden && !isSecondaryWindow;

  // Nothing in here is high, so half the usual samples a second will do, for a third of the work
  function newContext() {
    try { return new AudioContext({ sampleRate: 24000 }); } catch { return new AudioContext(); }
  }
  // Browsers only allow sound once somebody has clicked or pressed a key
  function start() {
    if (!isWanted() || typeof AudioContext === 'undefined') return;
    if (!audio) {
      audio = newContext();
      sea = createSea(audio, moodNow);
      sea.begin(audio.currentTime + 0.1);
    } else if (audio.state !== 'running') {
      sea.goOn(audio.currentTime + 0.2);
      sea.fade(1, FADE_IN / 2);
    }
    audio.resume();
    clearInterval(timer);
    timer = setInterval(() => { if (audio.state === 'running') sea.compose(audio.currentTime + AHEAD); }, 300);
  }
  function stop() {
    if (!audio) return;
    clearInterval(timer);
    sea.fade(0, FADE_OUT);
    setTimeout(() => { if (!isWanted()) audio.suspend(); }, FADE_OUT * 1000 + 200);
  }
  const settle = () => (isWanted() ? start() : stop());
  function toggle(to = !isOn) {
    isOn = to;
    localStorage.setItem('sound', isOn ? 'on' : 'off');
    show();
    settle();
  }
  function show() {
    button.classList.toggle('off', !isOn);
    button.setAttribute('aria-pressed', isOn);
    button.title = isOn ? 'Sound off (M)' : 'Sound on (M)';
  }

  // Something has happened. more: how hard (power, 0 to 1) and where (x)
  function play(name, { power, x } = {}) {
    if (!sea || !isWanted() || audio.state !== 'running') return;
    const now = audio.currentTime;
    if (now - (playedAt[name] ?? -99) < (APART[name] || 0.05)) return;
    playedAt[name] = now;
    sea.effect(name, now + 0.01, { power, pan: x === undefined ? 0 : max(-0.7, min(0.7, (x - camera.x) / view.width * 1.4)) });
  }
  // The news in the chat, see announce()
  const NEWS = { level: 'level', phoenix: 'hatch', strand: 'found', discovery: 'found', swarm: 'warn', boss: 'warn', golden: 'found', behemoth: 'giant' };
  const news = (kind = '') => { const name = NEWS[kind] || (kind.startsWith('biome-') && 'found'); if (name) play(name); };

  function init() {
    show();
    for (const kind of ['pointerdown', 'keydown', 'touchend']) addEventListener(kind, (e) => {
      if (!audio && !(e.key && ['Control', 'Shift', 'Alt', 'Meta', 'Escape'].includes(e.key))) start();
    }, { capture: true, passive: true });
    button.addEventListener('click', () => { toggle(); button.blur(); });
    addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() === 'm' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input, textarea')) toggle();
    });
    document.addEventListener('visibilitychange', settle);
  }
  return { init, play, news, createSea, MOODS, TRACKS };
})();

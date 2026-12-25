// Living pictures of creatures, for windows and pages: the ranks (ranks.js) and those that were
// lost (farewell.js). The game's brushes know only the big canvas. So the creatures are painted
// there, first thing in a frame, and copied over before the sea covers them again. Loaded before
// game.js, sharing its scope.
const Portraits = (() => {
  const { sin, cos, min, max, hypot, atan2, sqrt, PI } = Math;
  const stages = [];

  // A canvas to put into the page. isSeen: asked before every frame. tint: a colour that lies over them, for ghosts
  function createStage(className, isSeen, tint) {
    const canvas = Object.assign(document.createElement('canvas'), { className }), brush = canvas.getContext('2d');
    let scene = [], before = []; // Colonies: { x, y, scale, groups }, and those of the last drawing
    let frame = 0, fade;
    const stage = {
      canvas,
      fit() { // Once it has its place in the page
        canvas.width = Math.round(canvas.clientWidth * view.dpr);
        canvas.height = Math.round(canvas.clientHeight * view.dpr);
        fade = brush.createLinearGradient(0, 0, 0, 16 * view.dpr);
        fade.addColorStop(0, '#000');
        fade.addColorStop(1, 'transparent');
      },
      clear() { before = scene; scene = []; },
      // who: { name, creatures }. room: { x, y, wide, high, aim, ratio }: around where, how large, which way they look, how much wider than high
      add(who, room) { scene.push(colony(who, room, before)); },
      paint() {
        if (!scene.length || !isSeen()) return;
        const crowd = scene.reduce((n, { groups }) => n + groups.reduce((m, g) => m + g.mates.length, 0), 0);
        if (++frame % Math.ceil(crowd / 30)) return; // Very large colonies move a little less smoothly
        try {
          paintOn(canvas, scene);
        } catch (error) {
          scene = []; // The window without pictures, rather than no game
          console.error(error);
        }
        const { width, height } = canvas;
        brush.globalCompositeOperation = 'copy';
        brush.drawImage(ctx.canvas, 0, 0, width, height, 0, 0, width, height);
        if (tint) {
          brush.globalCompositeOperation = 'source-atop';
          brush.fillStyle = tint;
          brush.fillRect(0, 0, width, height);
        }
        brush.globalCompositeOperation = 'destination-out'; // The light that falls on farmers comes from above the picture
        brush.fillStyle = fade;
        brush.fillRect(0, 0, width, 16 * view.dpr);
      }
    };
    stages.push(stage);
    return stage;
  }

  // Each goes out from the middle in another direction, as the seeds of a sunflower do, to the first
  // free place there: right behind whoever is in the way. (Trying one spot after the other takes
  // forever where somebody claims to be joined over a great distance)
  function freePlace(groups, room, { aim, ratio }) {
    const a = aim + 1.92 + (groups.length - 1) * 2.39996, x = cos(a) * ratio, y = sin(a), long = x * x + y * y;
    const taken = groups.map(o => {
      const near = (o.x * x + o.y * y) / long, half = near * near - (o.x * o.x + o.y * o.y - (o.room + room) ** 2) / long;
      return half > 0 ? [near - sqrt(half), near + sqrt(half)] : [0, 0];
    }).sort((a, b) => a[0] - b[0]);
    let far = 0;
    for (const [from, to] of taken) if (from <= far) far = max(far, to);
    return { x: x * far, y: y * far };
  }

  // A colony in the middle of its room, with everyone around the finest: a group is all that are
  // joined, or a single one
  function colony({ name, creatures }, room, before) {
    const key = JSON.stringify([name, creatures, room]), same = before.find(old => old.key === key);
    if (same) return same; // It just goes on
    const { x, y, wide, high, aim, ratio } = room, byBody = new Map();
    creatures.forEach((look, i) => {
      const c = { ...look, id: `picture ${name} ${i}`, isPicture: true, color: '#FFFFFF', health: 1, maxHealth: 1, vx: 1.4, vy: 0, wiggleOffset: i * 1.9 };
      const id = c.body?.id || c.id;
      byBody.set(id, [...(byBody.get(id) || []), c]);
    });
    const groups = [], edge = { left: 0, right: 0, top: 0, bottom: 0 };
    for (const mates of byBody.values()) {
      if (mates[0].body) Structures.toSquares(mates); // Some died before cells joined in squares
      const g = { mates, middle: { x: 0, y: 0 }, forward: 0, aim, beat: groups.length * 1.3, room: mates[0].radius + 5 };
      if (mates.length > 1) {
        findSeams(mates);
        g.middle = middleOf(mates);
        // It looks where its tails push it, or its stingers point
        for (const organ of ['hasSword', 'hasCellTail']) {
          const pull = mates.filter(c => c[organ]).reduce((v, { body: { turn } }) => ({ x: v.x + cos(turn * QUARTER), y: v.y + sin(turn * QUARTER) }), { x: 0, y: 0 });
          if (hypot(pull.x, pull.y) > 0.1) g.forward = atan2(pull.y, pull.x);
        }
        g.room = max(...mates.map(c => { const p = placeIn(c, g.middle, 0); return hypot(p.x, p.y); })) + (mates.some(c => c.hasSword) ? 50 : 34);
      } else mates[0].body = null;
      groups.push(Object.assign(g, freePlace(groups, g.room, { aim, ratio })));
      pose(g, 0);
      for (const c of mates) {
        const r = c.radius * 1.15 + 3, tail = c.type === 'cell' ? (c.hasCellTail ? 24 * Structures.tailGrowth(c) : 0) : c.type === 'tadpole' ? 30 : 28, tip = r + (c.hasSword ? 24 * Structures.stingGrowth(c) : c.type === 'tadpole' ? 3 : 0); // With room to hover
        for (const [px, py] of [[c.x - r, c.y - r], [c.x + r, c.y + r], [c.x - cos(c.angle) * (r + tail), c.y - sin(c.angle) * (r + tail)], [c.x + cos(c.angle) * tip, c.y + sin(c.angle) * tip]]) {
          Object.assign(edge, { left: min(edge.left, px), right: max(edge.right, px), top: min(edge.top, py), bottom: max(edge.bottom, py) });
        }
      }
    }
    const scale = min(2, wide / (edge.right - edge.left), high / (edge.bottom - edge.top));
    return { key, x: x - (edge.left + edge.right) / 2 * scale, y: y - (edge.top + edge.bottom) / 2 * scale, scale, groups };
  }
  // It hovers on the spot, breathing and turning a little
  function pose({ mates, middle, forward, aim, x, y, beat }, t) {
    const heading = aim - forward + 0.07 * sin(t * 0.7 + beat), { sway, swell } = breathOf(mates[0]);
    for (const c of mates) {
      const p = mates.length > 1 ? placeIn(c, middle, heading + sway, swell) : { x: 0, y: 0 };
      c.x = c.renderX = x + p.x + 1.6 * sin(t * 0.9 + beat);
      c.y = c.renderY = y + p.y + 2.2 * sin(t * 1.3 + beat * 2);
      c.angle = heading + (c.body?.turn || 0) * QUARTER;
    }
  }
  function paintOn({ width, height }, scene) {
    const t = Date.now() / 1000, sea = camera, size = { width: view.width, height: view.height };
    ctx.save();
    try {
      camera = { x: 0, y: 0 };
      view.width = view.height = 1e5; // Nothing is out of sight
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.scale(view.dpr, view.dpr);
      for (const { x, y, scale, groups } of scene) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(scale, scale);
        for (const g of groups) pose(g, t);
        const all = groups.flatMap(g => g.mates);
        Cells.drawSkins(all);
        for (const c of all) {
          c.type === 'tadpole' ? updateTail(c, t, true) : updateCellTail(c, t, true);
          drawEntity(c, !c.isWild, !!c.isWild); // As its owner sees it
        }
        ctx.restore();
      }
    } finally {
      ctx.restore();
      camera = sea;
      Object.assign(view, size);
    }
  }
  // At the start of every frame of the game
  const paint = () => stages.forEach(stage => stage.paint());

  return { createStage, paint };
})();

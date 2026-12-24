// The ranks: a window at the edge of the running game. The first three colonies stand there as
// the creatures they are, and a click on any shows what is known about it. What is written in it
// comes from the server (ranks.js there). Loaded before game.js, sharing its scope.
window.Ranks = (() => {
  const { sin, cos, min, max, hypot, atan2, sqrt, PI } = Math;
  const BY = { level: 'Level', kills: 'Kills', creatures: 'Largest colony', seconds: 'Time played' };
  const PLACES = ['first', 'second', 'third'];
  const AGAIN = 10000; // While it can be seen, it asks for news this often

  const part = (name) => document.getElementById(`ranks${name}`);
  const box = document.getElementById('ranks'), title = part('Title'), back = part('Back'), tabs = part('Tabs'), body = part('Body');
  const stage = Object.assign(document.createElement('canvas'), { className: 'rank-stage' });
  let by = 'level', whose = null;    // What is shown: the list by one of the numbers, or somebody's colony
  let answer = null, shown = '';     // The latest answer, and the one on show as text: it is left alone while nothing has changed
  let asked = 0, timer = 0;
  let listAt = 0;                    // How far the list was scrolled, for the way back from a colony
  const lists = {};                  // The latest of each, to have something to show at once

  const isOpen = () => !box.classList.contains('hidden');
  function make(tag, className, ...content) {
    const e = Object.assign(document.createElement(tag), { className });
    e.append(...content.filter(c => c || c === 0));
    return e;
  }

  // ---------- Asking ----------
  function load() {
    clearTimeout(timer);
    if (!isOpen()) return;
    timer = setTimeout(load, AGAIN);
    if (document.hidden) return;
    const n = ++asked, name = whose;
    socket.timeout(6000).emit(name ? 'profile' : 'ranks', name || by, (error, reply) => {
      if (n !== asked || !isOpen()) return; // Something else was opened meanwhile
      if (error) return (name ? answer?.name === name : answer?.by === by) || lost();
      if (name && !reply) return openList(); // It has just been renamed or deleted
      const text = JSON.stringify([name, me.name, reply]);
      if (text === shown) return;
      if (!name) lists[by] = reply;
      shown = text;
      draw(reply);
    });
  }
  function lost() {
    answer = null;
    shown = '';
    scene = [];
    body.replaceChildren(make('p', 'rank-empty', 'No connection'));
  }
  function openList(how = by) {
    by = how;
    whose = null;
    for (const [i, key] of Object.keys(BY).entries()) {
      tabs.children[i].classList.toggle('active', key === by);
      tabs.children[i].setAttribute('aria-pressed', key === by);
    }
    if (lists[by] && lists[by] !== answer) draw(lists[by]);
    load();
  }
  function openProfile(name) {
    whose = name;
    load();
  }

  // ---------- Showing ----------
  function draw(news = answer) {
    const was = answer, isSame = was?.name === news.name && was?.by === news.by, at = body.scrollTop, isList = !!news.rows;
    if (was?.rows) listAt = at;
    answer = news;
    title.textContent = isList ? 'Ranks' : answer.name;
    back.classList.toggle('hidden', isList);
    tabs.classList.toggle('hidden', !isList);
    before = scene;
    scene = [];
    isList ? drawList(answer) : drawProfile(answer);
    body.scrollTop = isSame ? at : isList && was && !was.rows ? listAt : 0;
  }
  const hereDot = () => Object.assign(make('em', 'here'), { title: 'Playing now' });
  const leadsTo = (name, button) => Object.assign(button, { onclick: () => openProfile(name) });

  function drawList({ rows, mine }) {
    const steps = PLACES.map((place, i) => {
      const row = rows[i];
      if (!row) return make('span', '');
      const step = make('span', 'step', make('i', '', i + 1), make('b', row.name === me.name ? 'me' : '', row.name), make('span', '', row.value, row.isHere && hereDot()));
      return leadsTo(row.name, make('button', `rank-place ${place}`, step));
    });
    const line = (place, { name, value, isHere }) => {
      const isMine = name === me.name;
      return make('li', isMine ? 'mine' : '', leadsTo(name, make('button', 'rank-row', make('i', '', place), make('b', '', name), isHere && hereDot(), make('span', '', value))));
    };
    const list = make('ol', 'rank-list', ...rows.slice(3).map((row, i) => line(i + 4, row)));
    if (mine?.place > rows.length) list.append(make('li', 'rank-gap', '⋯'), line(mine.place, { ...mine, name: me.name, isHere: true }));
    if (me.isGuest) {
      const signUp = Object.assign(make('button', 'rank-join', 'Sign up'), { onclick: () => openLogin('register') });
      list.append(make('li', 'mine', make('div', 'rank-row', make('i', '', '–'), make('b', '', me.name), signUp)));
    }
    body.replaceChildren(...(rows.length ? [make('div', 'rank-podium', steps[1], steps[0], steps[2], stage)] : [make('p', 'rank-empty', 'Nobody yet')]), list);
    fitStage();
    const o = stage.getBoundingClientRect();
    rows.slice(0, 3).forEach((row, i) => {
      const place = steps[i].getBoundingClientRect(), step = steps[i].firstChild.getBoundingClientRect();
      const x = place.left - o.left + place.width / 2, bottom = step.top - o.top - 6, high = min(i ? 112 : 148, bottom);
      scene.push(colony(row, { x, y: bottom - high / 2, wide: place.width - 4, high, aim: -PI / 2 + [0, 0.35, -0.35][i], ratio: 1 }));
    });
  }

  function drawProfile({ creatures, isHere, seen, since, numbers }) {
    body.replaceChildren(
      make('p', `rank-seen${isHere ? ' here' : ''}`, make('b', '', seen), ` · ${since}`),
      make('div', 'rank-colony', creatures.length ? stage : 'No creatures at the moment'),
      make('dl', '', ...numbers.map(([what, value, note]) => make('div', '', make('dt', '', what), make('dd', '', value, note && make('small', '', note)))))
    );
    if (!creatures.length) return;
    fitStage();
    const { clientWidth: wide, clientHeight: high } = stage;
    scene.push(colony(answer, { x: wide / 2, y: high / 2, wide: wide - 24, high: high - 20, aim: -PI / 2, ratio: 1.7 }));
  }

  // ---------- Living pictures ----------
  // The game's brushes know only the big canvas. So the creatures are painted there, first thing
  // in a frame, and copied over here before the sea covers them again
  const brush = stage.getContext('2d');
  let scene = [], before = []; // Colonies: { x, y, scale, groups }, and those of the last drawing
  let frame = 0, fade;
  function fitStage() {
    stage.width = Math.round(stage.clientWidth * view.dpr);
    stage.height = Math.round(stage.clientHeight * view.dpr);
    fade = brush.createLinearGradient(0, 0, 0, 16 * view.dpr);
    fade.addColorStop(0, '#000');
    fade.addColorStop(1, 'transparent');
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
  function colony({ name, creatures }, room) {
    const key = JSON.stringify([name, creatures, room]), same = before.find(old => old.key === key);
    if (same) return same; // It just goes on
    const { x, y, wide, high, aim, ratio } = room, byBody = new Map();
    creatures.forEach((look, i) => {
      const c = { ...look, id: `rank ${name} ${i}`, isPicture: true, color: '#FFFFFF', health: 1, maxHealth: 1, vx: 1.4, vy: 0, wiggleOffset: i * 1.9 };
      const id = c.body?.id || c.id;
      byBody.set(id, [...(byBody.get(id) || []), c]);
    });
    const groups = [], edge = { left: 0, right: 0, top: 0, bottom: 0 };
    for (const mates of byBody.values()) {
      const g = { mates, middle: { x: 0, y: 0 }, forward: 0, aim, beat: groups.length * 1.3, room: mates[0].radius + 5 };
      if (mates.length > 1) {
        findSeams(mates);
        g.middle = middleOf(mates);
        // It looks where its tails push it, or its stingers point
        for (const organ of ['hasSword', 'hasCellTail']) {
          const pull = mates.filter(c => c[organ]).reduce((v, { body: { turn } }) => ({ x: v.x + cos(turn * PI / 3), y: v.y + sin(turn * PI / 3) }), { x: 0, y: 0 });
          if (hypot(pull.x, pull.y) > 0.1) g.forward = atan2(pull.y, pull.x);
        }
        g.room = max(...mates.map(c => { const p = placeIn(c, g.middle, 0); return hypot(p.x, p.y); })) + (mates.some(c => c.hasSword) ? 50 : 34);
      } else mates[0].body = null;
      groups.push(Object.assign(g, freePlace(groups, g.room, { aim, ratio })));
      pose(g, 0);
      for (const c of mates) {
        const r = c.radius * 1.15 + 3, tail = c.type === 'cell' ? (c.hasCellTail ? 24 : 0) : c.type === 'tadpole' ? 30 : 28, tip = r + (c.hasSword ? 24 : c.type === 'tadpole' ? 3 : 0); // With room to hover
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
      c.angle = heading + (c.body?.turn || 0) * PI / 3;
    }
  }
  // At the start of every frame of the game
  function paint() {
    if (!scene.length || !isOpen() || body.scrollTop > stage.offsetHeight) return;
    const crowd = scene.reduce((n, { groups }) => n + groups.reduce((m, g) => m + g.mates.length, 0), 0);
    if (++frame % Math.ceil(crowd / 30)) return; // Very large colonies move a little less smoothly
    const t = Date.now() / 1000, { width, height } = stage, sea = camera, size = { width: view.width, height: view.height };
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
          drawEntity(c, true, false); // As its owner sees it
        }
        ctx.restore();
      }
    } catch (error) {
      scene = []; // The window without pictures, rather than no game
      console.error(error);
    } finally {
      ctx.restore();
      camera = sea;
      Object.assign(view, size);
    }
    brush.globalCompositeOperation = 'copy';
    brush.drawImage(canvas, 0, 0, width, height, 0, 0, width, height);
    brush.globalCompositeOperation = 'destination-out'; // The light that falls on farmers comes from above the picture
    brush.fillStyle = fade;
    brush.fillRect(0, 0, width, 16 * view.dpr);
  }

  // ---------- Opening and closing ----------
  function toggle(isOn = !isOpen()) {
    box.classList.toggle('hidden', !isOn);
    part('Btn').setAttribute('aria-expanded', isOn);
    if (isOn) openList();
  }
  const close = () => toggle(false);

  for (const [key, name] of Object.entries(BY)) tabs.append(Object.assign(make('button', 'login-tab', name), { onclick: () => openList(key) }));
  back.onclick = () => openList();
  part('Close').onclick = close;
  part('Btn').onclick = (e) => {
    toggle();
    if (e.detail) e.currentTarget.blur();
  };
  document.getElementById('leaderboard').onclick = () => toggle(true);
  // A button that was clicked would keep the keys: Space dodges, it doesn't press it again
  box.addEventListener('click', (e) => { if (e.detail && box.contains(document.activeElement)) document.activeElement.blur(); });
  document.addEventListener('keydown', (e) => { // Before anybody else: what was in front when the key went down?
    if (e.target.closest?.('input, textarea') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!upgradeMenu.classList.contains('hidden') || !loginModal.classList.contains('hidden')) return; // Another window is in front
    if (e.key.toLowerCase() === 'r') toggle();
    else if (e.key === 'Escape' && isOpen()) close();
  }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  window.addEventListener('resize', () => requestAnimationFrame(() => { if (answer && isOpen()) draw(); })); // Once the game knows its new size
  // Where the other pages lead: /#ranks
  if (location.hash === '#ranks') window.addEventListener('load', () => {
    history.replaceState(null, '', location.pathname);
    toggle(true);
  });

  // news: something about who we are has changed
  return { toggle, paint, news: load, isOpen };
})();

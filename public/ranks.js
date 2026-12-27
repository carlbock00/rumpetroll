// The ranks: a window at the edge of the running game. The first three colonies stand there as
// the creatures they are, and a click on any shows what is known about it. What is written in it
// comes from the server (ranks.js there). Loaded before game.js, sharing its scope.
window.Ranks = (() => {
  const { min } = Math;
  const BY = { level: 'Level', kills: 'Kills', creatures: 'Largest colony', seconds: 'Time played' };
  const PLACES = ['first', 'second', 'third'];
  const AGAIN = 10000; // While it can be seen, it asks for news this often

  const part = (name) => document.getElementById(`ranks${name}`);
  const box = document.getElementById('ranks'), title = part('Title'), back = part('Back'), tabs = part('Tabs'), body = part('Body');
  const pictures = Portraits.createStage('rank-stage', () => isOpen() && body.scrollTop <= stage.offsetHeight), stage = pictures.canvas;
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
    pictures.clear();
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
    pictures.clear();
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
      const signUp = Object.assign(make('button', 'rank-join', 'Register'), { onclick: () => openLogin('register') });
      list.append(make('li', 'mine', make('div', 'rank-row', make('i', '', '–'), make('b', '', me.name), signUp)));
    }
    body.replaceChildren(...(rows.length ? [make('div', 'rank-podium', steps[1], steps[0], steps[2], stage)] : [make('p', 'rank-empty', 'Nobody yet')]), list);
    pictures.fit();
    const o = stage.getBoundingClientRect();
    rows.slice(0, 3).forEach((row, i) => {
      const place = steps[i].getBoundingClientRect(), step = steps[i].firstChild.getBoundingClientRect();
      const x = place.left - o.left + place.width / 2, bottom = step.top - o.top - 6, high = min(i ? 112 : 148, bottom);
      pictures.add(row, { x, y: bottom - high / 2, wide: place.width - 4, high, aim: -Math.PI / 2 + [0, 0.35, -0.35][i], ratio: 1 });
    });
  }

  function drawProfile({ creatures, isHere, seen, since, numbers, badges = [] }) {
    body.replaceChildren(...[
      make('p', `rank-seen${isHere ? ' here' : ''}`, make('b', '', seen), ` · ${since}`),
      make('div', 'rank-colony', creatures.length ? stage : 'No creatures at the moment'),
      badges.length && make('div', 'rank-badges', ...Badges.row(badges)),
      make('dl', '', ...numbers.map(([what, value, note]) => make('div', '', make('dt', '', what), make('dd', '', value, note && make('small', '', note)))))
    ].filter(Boolean));
    if (!creatures.length) return;
    pictures.fit();
    const { clientWidth: wide, clientHeight: high } = stage;
    pictures.add(answer, { x: wide / 2, y: high / 2, wide: wide - 24, high: high - 20, aim: -Math.PI / 2, ratio: 1.7 });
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
  return { toggle, news: load, isOpen };
})();

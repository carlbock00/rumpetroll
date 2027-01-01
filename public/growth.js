// The upgrades page (U): a creature as the root of a tree of all that it can grow into. Gold is
// what it has, green what can come next, and what follows after that is dim until one points at it.
// What there is to grow, and for how much, stands in expansion.js and structures.js.
// Loaded before game.js, sharing its scope.
const Growth = (() => {
  const SVG = 'http://www.w3.org/2000/svg', ROMAN = ['I', 'II', 'III', 'IV', 'V'], FIGHTERS = ['motorTail', 'sword', 'protector'];
  const box = document.getElementById('creatureUpgrades');
  const isOpen = () => openMenuPage() === 'upgrades';
  const portrait = Portraits.createStage('growth-portrait', isOpen);
  const make = (tag, className, html = '') => Object.assign(document.createElement(tag), { className, innerHTML: html });

  // ---------- What there is to grow ----------
  // A tree is a list of limbs: { name, note, twigs, research }, a twig a list of steps, one after the other: { name, icon, steps }.
  // A step: { mark or icon, name, effect, cost, state: 'owned', 'next' or 'later', why: what is in the way of it, buy }

  // Levels. as: what it would be by then, for those that only come with something it doesn't have yet
  function levels(tad, track, as) {
    const level = as ? -1 : tad[track.field] || 0;
    return track.costs.slice(0, as ? undefined : levelsOpen(tad, track)).map((cost, i) => ({
      mark: ROMAN[i], name: `${track.name} ${ROMAN[i]}`, effect: trackGain(as || tad, track, i), cost,
      state: i < level ? 'owned' : i === level ? 'next' : 'later', buy: () => buyCreatureLevel(tad, track)
    }));
  }
  const levelTwig = (tad, track) => ({ name: track.name, icon: track.icon, steps: levels(tad, track) });
  function step(tad, ability, name = ability.name) {
    const isOwned = ownsAbility(tad, ability.id), isNext = !isOwned && !closedBy(tad, ability) && !missingStep(tad, ability);
    return { icon: ability.icon, name, effect: ability.effect, cost: ability.cost, state: isOwned ? 'owned' : isNext ? 'next' : 'later', why: isNext ? whyNotNow(tad, ability) : '', buy: () => buyAbility(tad, ability) };
  }
  // Abilities that lead to each other, from the one that needs none
  function chains(list) {
    const next = (a) => list.find(b => b.needs === a.id);
    return list.filter(a => !list.some(b => b.id === a.needs)).map(a => { const chain = []; for (; a; a = next(a)) chain.push(a); return chain; });
  }
  const twigsOf = (tad, list) => chains(list).map(chain => ({ steps: chain.map(a => step(tad, a)) }));

  // What a cell learnt before cells only grew in what they do. It still counts
  function fromBefore(tad) {
    const tracks = [...FIGHTERS.filter(id => !ownsAbility(tad, id)).map(fighterLevels), ...(tad.job && tad.job !== 'storage' ? creatureTracks({ type: 'cell' }) : [])];
    return tracks.filter(track => tad[track.field] > 0).map(track => ({ name: track.name, icon: track.icon, steps: levels(tad, track).filter(s => s.state === 'owned') }));
  }

  function treeOf(tad) {
    const of = (...ids) => CREATURE_ABILITIES[tad.type].filter(a => ids.includes(a.id));
    if (tad.type === 'tadpole') { // Only what the colony knows already, and what this one has
      const all = CREATURE_ABILITIES.tadpole, known = all.filter(a => ownsAbility(tad, a.id) || hasTech(techFor(a)));
      return [
        { name: 'Body', twigs: creatureTracks(tad).map(track => levelTwig(tad, track)) },
        known.length ? { name: 'Abilities', twigs: twigsOf(tad, known), more: known.length < all.length } : { name: 'Abilities', twigs: twigsOf(tad, of('jet')), research: 'adaptation' }
      ];
    }
    if (tad.type === 'bacteria') return [
      { name: 'Body', twigs: creatureTracks(tad).map(track => levelTwig(tad, track)) },
      { name: 'Farming', twigs: twigsOf(tad, of('chloro', 'thylakoid', 'nitro')), research: 'adaptation' },
      { name: 'Company', twigs: twigsOf(tad, of('quorum', 'symbiosis', 'biofilm')), research: 'adaptation' },
      { name: 'Defence', twigs: twigsOf(tad, of('capsule', 'antibiotic')), research: 'adaptation' }
    ];
    return cellTree(tad);
  }
  function cellTree(tad) {
    const all = CREATURE_ABILITIES.cell, byId = (id) => all.find(a => a.id === id), mine = FIGHTERS.filter(id => ownsAbility(tad, id)), job = Structures.jobOf(tad);
    const [room] = tad.job ? [] : creatureTracks(tad);
    const limbs = [{ name: 'Body', twigs: [...(room ? [levelTwig(tad, room)] : []), { steps: [step(tad, byId('mito'))] }, ...fromBefore(tad)] }];
    const rest = (id) => all.filter(a => a.track === byId(id).track && a.id !== id);
    if (job) return [...limbs, { name: job.name, icon: job.icon, twigs: [levelTwig(tad, jobTrack(tad.job))] }];
    for (const id of mine) { // What it does, and at the end of its own way the one that opens the others
      const chain = [...rest(id), ...(id === mine[0] ? [byId('hybrid')] : [])];
      limbs.push({ name: byId(id).track, icon: byId(id).icon, twigs: [levelTwig(tad, fighterLevels(id)), { steps: chain.map(a => step(tad, a)) }], research: 'adaptation' });
    }
    if (mine.length && !hasPerk(tad, 'hybrid')) return limbs;
    const open = FIGHTERS.filter(id => !mine.includes(id)), jobs = mine.length ? [] : Structures.JOB_ORDER, known = jobs.filter(id => hasTech(Structures.JOBS[id].tech));
    if (open.length) limbs.push({ // Fighters first, then the workers that the colony knows
      name: 'Jobs', note: mine.length ? '' : 'One, for good', research: 'differentiation', more: known.length < jobs.length && hasTech('differentiation'),
      twigs: [
        ...open.map(id => { const { flag, track } = byId(id); return { steps: [step(tad, byId(id), track), ...levels(tad, fighterLevels(id), { ...tad, [flag]: true }), ...rest(id).map(a => step(tad, a))] }; }),
        ...known.map(id => {
          const { name, icon, effect, cost } = Structures.JOBS[id];
          return { steps: [{ icon, name, effect, cost, state: 'next', buy: () => takeJob(tad, id) }, ...levels(tad, jobTrack(id), { ...tad, job: id })] };
        })
      ]
    });
    return limbs;
  }

  // ---------- The page ----------
  let links = [];                    // What is joined by a branch: [from, to, how it is: 'owned', 'next' or 'later', how thick]
  const told = (e) => { for (const bud of box.querySelectorAll('.told')) if (!bud.contains(e?.target)) bud.classList.remove('told'); };
  document.addEventListener('pointerdown', told);

  function budOf(tad, s) {
    const canPay = s.state === 'next' && !s.why && hasItems(tad, s.cost), bud = make('button', `bud ${s.state}${s.state === 'next' ? (canPay ? ' ready' : ' poor') : ''}${s.mark ? ' level' : ''}`);
    const words = `<b>${s.name}</b><i>${s.effect}</i>${s.state === 'owned' ? '' : `<small>${s.why ? `<span class="lack">${s.why}</span>` : costHtml(tad, s.cost)}</small>`}`;
    bud.innerHTML = `<span class="bud-icon">${s.mark || s.icon}</span>${s.state === 'owned' && !s.mark ? `<span class="bud-name">${s.name}</span>` : ''}<span class="bud-card">${words}</span>`;
    bud.setAttribute('aria-label', `${s.name}: ${s.effect}`);
    bud.addEventListener('click', () => (s.state === 'next' ? s.buy() : bud.classList.toggle('told')));
    return bud;
  }
  // On a phone the levels it has stand beside their name
  const shown = (steps) => (Phone.isSmall && steps.every(s => s.mark) ? steps.filter(s => s.state === 'next') : steps);

  function render(tad) {
    const limbs = tad ? treeOf(tad) : [];
    const key = JSON.stringify([tad?.id, tad && titleOf(tad), tad?.items, Math.floor(tad?.food || 0), tad && Home.atp(tad), tad && Factory.GOODS.map(kind => Factory.stock(kind, tad)), tad && Home.isInBase(tad), Phone.isSmall, limbs]);
    if (box.dataset.key === key) return; // Rebuilding would swallow a click in progress
    box.dataset.key = key;
    box.replaceChildren();
    links = [];
    if (!tad) return;
    const purse = Object.entries({ ...carriedBy(tad), ...Object.fromEntries(Factory.GOODS.map(kind => [kind, Factory.stock(kind, tad)])) }).filter(([kind, n]) => n > 0 || kind === 'plankton').map(([kind, n]) => `<span data-item="${kind}"><img class="cost-icon" src="${itemIcon(kind)}" alt="${Landmarks.ITEMS[kind].name}">${n}</span>`).join('');
    const isOut = !Home.isInBase(tad) && Home.atp() > Home.atp(tad); // There is some, but only for those in the bubble
    const atp = Home.atp() || tad.job || tad.hasProtector ? `<span data-item="atp" class="all-atp"><img class="cost-icon" src="${itemIcon('atp')}" alt="ATP">${Home.atp(tad)}${isOut ? ' <small>in the bubble only</small>' : ''}</span>` : '';
    box.append(make('div', 'creature-head', `<strong>${titleOf(tad)}</strong><span class="purse">${purse}<small>${storedIn(tad)}/${storageOf(tad)}</small>${atp}</span>`));

    const tree = box.appendChild(make('div', 'growth')), root = tree.appendChild(make('div', 'growth-root')), crown = tree.appendChild(make('div', 'limbs'));
    tree.prepend(document.createElementNS(SVG, 'svg'));
    root.append(portrait.canvas);
    for (const { name, icon, note, twigs, research, more } of limbs) {
      const limb = crown.appendChild(make('section', 'limb')), title = limb.appendChild(make('h3', 'limb-name', `${icon ? `<span>${icon}</span>` : ''}${name}${note ? `<small>${note}</small>` : ''}`)), arms = limb.appendChild(make('div', 'twigs'));
      const isLocked = research && !hasTech(research), best = twigs.some(t => t.steps.some(s => s.state === 'owned')) ? 'owned' : !isLocked && twigs.some(t => t.steps.some(s => s.state === 'next')) ? 'next' : 'later';
      links.push([root, title, best === 'later' ? 'later' : 'owned', 9]);
      if (isLocked && !twigs.some(t => t.steps.some(s => s.state !== 'later'))) { // One way in, and it leads through the colony tree
        const way = arms.appendChild(make('div', 'twig')), button = way.appendChild(linkToResearch(make('button', 'bud research'), research));
        links.push([title, button, 'later', 5]);
        let last = button;
        for (const s of twigs.map(t => t.steps[0]).slice(0, 5)) { const bud = way.appendChild(budOf(tad, s)); links.push([last, bud, 'later', 3]); last = bud; }
        continue;
      }
      for (const { name: label, icon: sign, steps } of twigs) {
        const twig = arms.appendChild(make('div', 'twig'));
        let last = title, wide = 5;
        if (label) {
          const has = steps.filter(s => s.state === 'owned').at(-1), tag = twig.appendChild(make('span', `twig-name${has ? ' grown' : ''}`, `<span>${sign}</span>${label}${Phone.isSmall && has ? ` <em>${has.mark}</em>` : ''}`));
          links.push([last, tag, steps[0]?.state === 'owned' ? 'owned' : steps[0]?.state || 'later', wide]);
          last = tag;
        }
        for (const s of shown(steps)) {
          const bud = twig.appendChild(budOf(tad, s));
          links.push([last, bud, s.state, last === title ? wide : 4]);
          last = bud;
        }
      }
      if (more) {
        const way = arms.appendChild(make('div', 'twig')), button = way.appendChild(make('button', 'bud research need-link', `${twigs.length ? 'More are researched' : 'Researched'} in the colony tree →`));
        button.addEventListener('click', openColonyTree);
        links.push([title, button, 'later', 5]);
      }
    }
    if (isOpen()) grow();
  }

  // ---------- Its branches ----------
  // Drawn once everything has its place: thick ones out of the root, thin ones between the steps
  function grow() {
    const tree = box.querySelector('.growth');
    if (!tree || !tree.clientWidth) return;
    // What follows later is only there where it has room, and the root of a tall tree is in view from the start
    const edge = tree.getBoundingClientRect().right + 1, isNarrow = matchMedia('(max-width: 700px)').matches;
    for (const bud of tree.querySelectorAll('.bud.later')) bud.classList.toggle('crowded', isNarrow && !!bud.parentElement.querySelector('.next'));
    for (const bud of tree.querySelectorAll('.bud.later')) if (bud.getBoundingClientRect().right > edge) bud.classList.add('crowded');
    tree.classList.toggle('tall', tree.clientHeight > innerHeight * 0.72);
    const svg = tree.querySelector('svg'), from = tree.getBoundingClientRect(), wide = tree.clientWidth, high = tree.clientHeight; // Without the cards that aren't open
    svg.setAttribute('viewBox', `0 0 ${wide} ${high}`);
    Object.assign(svg.style, { width: `${wide}px`, height: `${high}px` });
    svg.replaceChildren();
    const spot = (el) => { const r = el.getBoundingClientRect(); return { left: r.left - from.left, right: r.right - from.left, top: r.top - from.top, bottom: r.bottom - from.top, x: (r.left + r.right) / 2 - from.left, y: (r.top + r.bottom) / 2 - from.top }; };
    const order = { later: 0, next: 1, owned: 2 }, layers = [0, 1].map(() => svg.appendChild(document.createElementNS(SVG, 'g')));
    const line = (layer, d, className, thick) => { const path = document.createElementNS(SVG, 'path'); path.setAttribute('d', d); path.setAttribute('class', className); path.setAttribute('stroke-width', thick); layers[layer].append(path); };
    for (const [one, other, state, thick] of links.filter(([a, b]) => ![a, b].some(el => el.classList.contains('crowded'))).sort((a, b) => order[a[2]] - order[b[2]])) {
      const a = spot(one), b = spot(other), isBelow = b.left < a.right + 6;
      const d = isBelow ? `M${a.left + 15},${a.bottom - 4} V${b.y - 12} Q${a.left + 15},${b.y} ${a.left + 27},${b.y} H${b.left + 3}`
        : Math.abs(a.y - b.y) < 3 ? `M${a.right - 3},${a.y} H${b.left + 3}`
        : `M${a.right - 4},${a.y} C${a.right + (b.left - a.right) * 0.62},${a.y} ${b.left - (b.left - a.right) * 0.62},${b.y} ${b.left + 3},${b.y}`;
      line(0, d, `bark ${state}`, thick + 3);
      line(1, d, `sap ${state}`, Math.max(1.5, thick * 0.36));
      if (state === 'owned' && !isBelow && b.left - a.right > 25) { // A leaf where it has grown
        const x = (a.right + b.left) / 2, y = (a.y + b.y) / 2, up = (Math.round(a.y + b.left) % 2 ? 1 : -1), leaf = document.createElementNS(SVG, 'path');
        leaf.setAttribute('d', 'M0,0 C3,-7 11,-8 15,-4 C12,2 5,4 0,0Z');
        leaf.setAttribute('class', 'leaf');
        leaf.setAttribute('transform', `translate(${x - 4} ${y}) scale(1 ${up})`);
        layers[1].append(leaf);
      }
    }
    // Cards that would stick out on the right open to the left. Where it is narrow they open below, moved over as far as needed
    for (const bud of tree.querySelectorAll('.bud:not(.next)')) {
      const { left } = spot(bud), card = bud.querySelector('.bud-card');
      bud.classList.toggle('leftwards', !isNarrow && left + 238 > wide);
      if (card) card.style.left = isNarrow ? `${Math.max(-left, Math.min(0, wide - card.offsetWidth - left))}px` : '';
    }
    portrait.fit();
    const tad = selectedCreature(), { clientWidth: w, clientHeight: h } = portrait.canvas;
    if (!tad || !w) return;
    const { type, job, radius, healthLevel, strengthLevel, hasSword, hasCellTail, hasProtector, perks } = tad;
    portrait.clear();
    portrait.add({ name: tad.id, creatures: [{ type, job, radius, healthLevel, strengthLevel, hasSword, hasCellTail, hasProtector, perks }] }, { x: w / 2, y: h / 2, wide: w * 0.74, high: h * 0.74, aim: -0.35, ratio: 1 });
  }
  new ResizeObserver(grow).observe(box); // Also when the page opens
  return { render };
})();

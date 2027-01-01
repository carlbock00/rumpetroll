// What there is to achieve: the badges, and how far somebody is with each. The browser shows it
// (badges.js), the server decides who has earned what (badges.js there). "Safe to sleep" comes first.
// Some come in bronze, silver and gold.
(function (root) {
  const isServer = typeof module !== 'undefined' && module.exports;
  const Base = isServer ? require('./base') : root.Base, Structures = isServer ? require('./structures') : root.Structures;
  const { max, min } = Math;
  const NIGHT = 8; // Hours one has to be away for it to count as a night

  // of: which number it goes by, see measure(). want: how much of it, once for each metal.
  // about: what to do for that. steps: several things that have to be true at the same time. inOrder: one after the other, so only the next one is explained
  const BADGES = {
    sleep: {
      icon: '🌕', name: 'Safe to sleep', group: 'Home', about: () => 'Get your colony ready for the time you are away',
      steps: [
        { of: 'protectors', want: 1, text: 'Grow a Protector' },
        { of: 'fuel', want: Base.NIGHT, text: `Give it ${Base.NIGHT} ATP, or an endless supply` },
        { of: 'fighters', want: Base.DEFENDERS, text: `${Base.DEFENDERS} creatures that can fight` },
        { of: 'home', want: 1, text: 'Everybody in its bubble' }
      ]
    },
    power: {
      icon: '⚡', name: 'Power supply', group: 'Home', about: () => 'Make ATP for your Protector without lifting a finger',
      steps: [
        { of: 'farmers', want: 1, text: 'A collar cell above a vent, or a bacterium that farms' },
        { of: 'powerhouses', want: 1, text: 'A Powerhouse' },
        { of: 'supplied', want: 1, text: 'A nanotube from it to the Powerhouse, and that in the bubble' }
      ]
    },
    iron: {
      icon: '⛏️', name: 'Iron age', group: 'Home', inOrder: true, about: () => 'Turn rust into armour: your first factory',
      steps: [
        { of: 'minerals', want: 1, text: 'Research Biomineralization' },
        { of: 'fields', want: 1, text: 'Take an ore field from a wild colony' },
        { of: 'smelts', want: 1, text: 'A drill cell above the ore, and a tube from it to a smelter' },
        { of: 'forges', want: 1, text: 'A forge. It takes the heart of a Leviathan' },
        { of: 'scales', want: 1, text: 'Your first iron scale' }
      ]
    },
    nights: { icon: '🌙', name: 'Good night', group: 'Home', of: 'nights', want: [1, 7, 30], about: (n) => `Be away for ${NIGHT} hours and find everybody alive${n > 1 ? `, ${n} times` : ''}` },
    keeper: { icon: '🌋', name: 'Vent keeper', group: 'Home', of: 'keeps', want: [60, 480, 2880], about: (n) => `Hold a great vent for ${n / 60} ${n > 60 ? 'hours' : 'hour'}` }, // In minutes
    held: { icon: '🛡️', name: 'Unbroken', group: 'Home', of: 'held', want: [1, 5, 20], about: (n) => `Your Protector holds while others attack${n > 1 ? `, ${n} times` : ''}` },

    cell: { icon: '🔵', name: 'First cell', group: 'Growing', of: 'cells', want: [1], about: () => 'Turn a tadpole into a cell' },
    family: { icon: '🐣', name: 'Family', group: 'Growing', of: 'creatures', want: [5, 15, 40], about: (n) => `Have ${n} creatures` },
    body: { icon: '🔗', name: 'One body', group: 'Growing', of: 'body', want: [3, 7, 15], about: (n) => `Join ${n} of them into one body` },
    roles: { icon: '🎭', name: 'Many talents', group: 'Growing', of: 'roles', want: [3, 6, 15], about: (n) => `Have cells with ${n} different jobs` },
    research: { icon: '🌳', name: 'Curious mind', group: 'Growing', of: 'research', want: [5, 12, 34], about: (n) => (n === 34 ? 'Research all of the colony tree' : `Research ${n} things in the colony tree`) },
    level: { icon: '⭐', name: 'Growing up', group: 'Growing', of: 'level', want: [5, 15, 30], about: (n) => `Reach colony level ${n}` },

    biomes: { icon: '🧭', name: 'Explorer', group: 'Exploring', of: 'biomes', want: [2, 5, 8], about: (n) => (n === 8 ? 'Find all biomes' : `Find ${n} biomes beyond the open ocean`) },
    places: { icon: '🗿', name: 'Sightseer', group: 'Exploring', of: 'places', want: [2, 5, 9], about: (n) => `Find ${n} kinds of great structures` },
    strands: { icon: '🧬', name: 'Ancient genes', group: 'Exploring', of: 'strands', want: [1, 5, 20], about: (n) => (n > 1 ? `Take in ${n} glowing strands of genes` : 'Take in a glowing strand of genes at the heart of a structure') },
    species: { icon: '🔬', name: 'Naturalist', group: 'Exploring', of: 'species', want: [5, 10, 20], about: (n) => (n === 20 ? 'Discover every kind of wild creature' : `Discover ${n} kinds of wild creatures`) },
    items: { icon: '💎', name: 'Collector', group: 'Exploring', of: 'items', want: [3, 7, 19], about: (n) => (n === 19 ? 'Have held every kind of item' : `Have held ${n} kinds of items`) },

    kills: { icon: '⚔️', name: 'Hunter', group: 'Hunting', of: 'kills', want: [10, 100, 1000], about: (n) => `Kill ${n.toLocaleString('en')} creatures` },
    golden: { icon: '✨', name: 'Quick catch', group: 'Hunting', of: 'golden', want: [1, 5, 20], about: (n) => (n > 1 ? `Catch ${n} golden tadpoles` : 'Catch a golden tadpole') },
    leviathans: { icon: '🐋', name: 'Giant slayer', group: 'Hunting', of: 'leviathans', want: [1, 5, 20], about: (n) => (n > 1 ? `Bring down ${n} Leviathans` : 'Bring down a Leviathan') },
    behemoths: { icon: '🏔️', name: 'Mountain mover', group: 'Hunting', of: 'behemoths', want: [1, 3, 10], about: (n) => (n > 1 ? `Bring down ${n} Behemoths` : 'Bring down a Behemoth. Its outriders have to go first') },
    fields: { icon: '🚩', name: 'Conqueror', group: 'Hunting', of: 'fields', want: [1, 5, 20], about: (n) => (n > 1 ? `Beat ${n} wild colonies` : 'Beat a wild colony: break all of its Protectors') },
    eaten: { icon: '🫧', name: 'Good appetite', group: 'Hunting', of: 'eaten', want: [100, 1000, 10000], about: (n) => `Eat ${n.toLocaleString('en')} plankton` }
  };
  for (const id in BADGES) BADGES[id].id = id;
  const METALS = ['bronze', 'silver', 'gold'];
  const tiers = (badge) => (badge.steps ? 1 : badge.want.length);
  const metalOf = (badge, tier) => (tier ? METALS[METALS.length - tiers(badge) + tier - 1] : 'none'); // What there is only one of is of gold

  // Everything the badges go by. creatures and colony: as they are now. n: what has been counted so
  // far (kills, eaten...), kinds: the items somebody has held
  // isEndless: its Protector never runs out of ATP
  function measure({ creatures = [], colony = null, n = {}, kinds = [], isEndless = false }) {
    const bodies = {}, roles = new Set(), found = (what) => (colony?.found || []).filter(id => id.startsWith(`${what}:`)).length;
    for (const c of creatures) {
      if (c.body) bodies[c.body.id] = (bodies[c.body.id] || 0) + 1;
      const kind = Structures.kindOf(c);
      if (kind !== c.type) roles.add(kind);
    }
    const { isFarmer } = Structures, home = Base.homeOf(creatures), atp = home ? Math.floor(Structures.atpOf(Base.poolOf(home, creatures)) + 1e-6) : 0;
    return {
      nights: 0, held: 0, keeps: 0, kills: 0, golden: 0, leviathans: 0, behemoths: 0, eaten: 0, fields: 0, ...n,
      minerals: Number(!!colony?.tech?.includes('minerals')), forges: creatures.filter(c => c.job === 'forge').length, scales: Number(kinds.includes('scale')),
      smelts: Number(Structures.tubesOf(creatures).some(t => t.from.job === 'drill' && t.to.job === 'smelter')),
      protectors: creatures.filter(c => c.hasProtector).length, fuel: home && isEndless ? max(atp, Base.NIGHT) : atp, fighters: creatures.filter(Base.canFight).length,
      home: Number(!!home?.circle && creatures.every(c => c.hasProtector || Base.coverOf(c, creatures) || Base.isAtWork(c, creatures))),
      farmers: creatures.filter(isFarmer).length, powerhouses: creatures.filter(c => c.job === 'power').length,
      supplied: Number(!!home && Structures.networks(creatures).some(net => net.some(isFarmer) && net.some(c => c.job === 'power' && Base.poolOf(home, creatures).includes(c)))),
      cells: creatures.filter(c => c.type === 'cell').length, creatures: creatures.length, body: max(0, ...Object.values(bodies)), roles: roles.size,
      research: (colony?.tech || []).length + Object.values(colony?.mutations || {}).filter(k => k > 0).length, level: colony?.level || 1,
      biomes: found('biome'), places: found('place'), strands: found('strand'), species: found('creature'), items: kinds.length
    };
  }

  // How far one is on the way to the next metal: { have, want, share, text }. tier: what one has already
  function progress(badge, m, tier = 0) {
    if (badge.steps) {
      const have = badge.steps.filter(s => m[s.of] >= s.want).length, want = badge.steps.length;
      return { have, want, share: badge.steps.reduce((sum, s) => sum + min(1, m[s.of] / s.want), 0) / want, text: badge.about() };
    }
    const want = badge.want[min(tier, badge.want.length - 1)], have = min(m[badge.of], want);
    return { have, want, share: have / want, text: badge.about(want) };
  }
  // The best one can have by now
  const reached = (badge, m) => (badge.steps ? Number(badge.steps.every(s => m[s.of] >= s.want)) : badge.want.filter(want => m[badge.of] >= want).length);

  const api = { NIGHT, BADGES, tiers, metalOf, measure, progress, reached };
  if (isServer) module.exports = api;
  else root.Goals = api;
})(typeof window !== 'undefined' ? window : globalThis);

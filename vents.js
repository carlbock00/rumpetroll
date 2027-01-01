// Who holds the great vents (public/greatvents.js), and what they get for it. A vent goes to whoever has settled
// there with a Protector and stays, as long as its bubble is open, also while its player is away. As long as
// somebody else's Protector stands there too it gives nothing, and nobody can hold more than one.
const GreatVents = require('./public/greatvents');
const Structures = require('./public/structures');
const Creature = require('./creature');
const { saves } = require('./db');

const GRACE = 20;                        // Seconds a holder can be without its bubble before the vent is free again
const LIES_FOR = 40 * 60000;             // How long a gift lies there, in ms

module.exports = function createVents(ctx) {
  // id → { holder, since, missing: seconds without its Protector, left: seconds to the next gift, kept: gifts since its
  // player has gone, rivals, claim: { by, n: for so many seconds } }
  const vents = new Map(Object.entries(saves.get('vents', '*') || {}));
  const save = () => saves.put('vents', '*', Object.fromEntries([...vents].filter(([, v]) => v.holder).map(([id, { holder, since, left, kept }]) => [id, { holder, since, left, kept }])));
  const holds = (name) => [...vents].find(([, v]) => v.holder === name)?.[0] || null;

  // The one this colony holds, if this is the Protector beside it
  function heldBy(name, protector) {
    const l = GreatVents.byId(holds(name) || '');
    return l && GreatVents.isIn(l, protector) ? l : null;
  }

  // ---------- What browsers hear ----------
  const told = new Map();                // id → what they know, as a text
  function forBrowser(v) {
    if (!v || (!v.holder && !v.claim)) return null;
    const { holder = null, since, rivals = [], claim, left } = v;
    return { holder, since, rivals, ...(holder && { gives: rivals.length ? null : left }), // In seconds, as it was when this was said
      ...(claim && !holder && { claim: { by: claim.by, isStuck: !!claim.isStuck, left: GreatVents.TAKES - claim.n } }) };
  }
  function tell(id, v) {
    const state = forBrowser(v), key = JSON.stringify(state && [state.holder, state.rivals, state.claim && [state.claim.by, state.claim.isStuck], v.gifts]);
    if ((told.get(id) ?? 'null') === key) return;
    told.set(id, key);
    ctx.io.emit('greatVents', { [id]: state });
  }
  const all = () => Object.fromEntries([...vents].map(([id, v]) => [id, forBrowser(v)]).filter(([, state]) => state));

  // ---------- Its gifts ----------
  function pick() {
    let left = Math.random() * Object.values(GreatVents.GIFTS).reduce((a, b) => a + b, 0);
    for (const kind in GreatVents.GIFTS) if ((left -= GreatVents.GIFTS[kind]) < 0) return kind;
  }
  const roomIn = (c, kind) => (c.job === 'storage' ? Structures.storageRoom(c, kind) : Creature.roomOf(c) - Structures.itemsIn(c) - (c.food || 0));
  // Into the bubble, where others have to come in to get it. To those who sleep it goes right into their stores
  function give(l, v, { protector, isOnline, cells }) {
    const kind = pick();
    v.gifts = (v.gifts || 0) + 1;
    if (isOnline) {
      const way = Math.atan2(l.y - protector.y, l.x - protector.x);
      ctx.place(kind, protector.x + Math.cos(way) * 62, protector.y + Math.sin(way) * 62, LIES_FOR);
      ctx.tell(v.holder, 'ventNews', { id: l.id, what: 'gift', kind });
      return;
    }
    if ((v.kept || 0) >= GreatVents.KEEPS) return;
    const store = cells.filter(c => c.type === 'cell' && c.health > 0 && roomIn(c, kind) >= 1).sort((a, b) => Number(b.job === 'storage') - Number(a.job === 'storage'))[0];
    if (!store) return;
    store.items = { ...store.items, [kind]: (store.items?.[kind] || 0) + 1 };
    v.kept = (v.kept || 0) + 1;
    ctx.gave(v.holder, kind);
  }

  // ---------- Once a second ----------
  function step(owners = ctx.owners()) {
    const there = new Map();             // id → name → { protector, isOnline, cells }
    for (const [name, { online, cells }] of owners) {
      if (online?.isDead) continue;
      for (const protector of cells) {
        if (!protector.hasProtector || !(protector.circle > 40)) continue;
        for (const l of GreatVents.near(protector.x, protector.y, GreatVents.REACH)) {
          if (!GreatVents.isHolding(l, protector)) continue;
          if (!there.has(l.id)) there.set(l.id, new Map());
          if (!there.get(l.id).has(name)) there.get(l.id).set(name, { protector, isOnline: !!online, cells });
        }
      }
    }
    for (const id of new Set([...vents.keys(), ...there.keys()])) {
      const l = GreatVents.byId(id), v = vents.get(id) || {}, here = there.get(id) || new Map();
      if (!l) { vents.delete(id); continue; }
      if (v.holder) hold(l, v, here);
      if (!v.holder) claim(l, v, here);
      if (v.holder || v.claim) vents.set(id, v);
      else vents.delete(id);
      tell(id, v);
    }
  }
  function hold(l, v, here) {
    const its = here.get(v.holder);
    if (!its) {
      if ((v.missing = (v.missing || 0) + 1) <= GRACE) return;
      const lost = v.holder;
      for (const key of Object.keys(v)) delete v[key];
      ctx.io.emit('ventNews', { id: l.id, what: 'free', name: lost });
      return;
    }
    v.missing = 0;
    v.rivals = [...here.keys()].filter(name => name !== v.holder);
    if (its.isOnline) v.kept = 0;
    if (v.rivals.length) return;
    v.seconds = (v.seconds || 0) + 1;
    if (v.seconds % 60 === 0) ctx.count(v.holder, 'keeps'); // In minutes
    if (--v.left > 0) return;
    v.left = GreatVents.GIVES_EVERY;
    give(l, v, its);
  }
  function claim(l, v, here) {
    const able = [...here.keys()].filter(name => !ctx.isSafe(name) && !holds(name)); // Whoever can't be attacked can't hold one either
    if (!able.includes(v.claim?.by)) v.claim = able.length ? { by: able[0], n: 0 } : null;
    if (!v.claim) return;
    v.claim.isStuck = able.length > 1;
    if (v.claim.isStuck || ++v.claim.n < GreatVents.TAKES) return;
    Object.assign(v, { holder: v.claim.by, since: Date.now(), left: GreatVents.GIVES_EVERY, kept: 0, missing: 0, rivals: [], claim: null });
    ctx.io.emit('ventNews', { id: l.id, what: 'taken', name: v.holder });
  }

  // ---------- Names ----------
  function rename(from, to) { for (const v of vents.values()) { if (v.holder === from) v.holder = to; if (v.claim?.by === from) v.claim.by = to; } told.clear(); }
  function forget(name) { for (const [id, v] of vents) if (v.holder === name || v.claim?.by === name) { vents.delete(id); tell(id, null); } }
  function register(socket) { socket.emit('greatVents', all()); }

  if (!ctx.isTest) {
    setInterval(() => step(), 1000);
    setInterval(save, 15000);
  }
  return { step, all, holds, heldBy, rename, forget, register, save, vents };
};

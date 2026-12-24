// What keeps a colony safe while its owner is away: the numbers, known to the browser and to the
// server. The server's part is in night.js, the browser's in safety.js.
(function (root) {
  const api = {
    BEGINNER_HOURS: 1,       // No player can attack a new colony for so long, whether its owner is there or not
    EATS_AN_HOUR: 5,         // Plankton the shield takes, however many Protectors there are
    NIGHT: 10,               // Hours: what a colony should have stored
    DEFENDERS: 3,            // Creatures it should have that can fight
    STRENGTH: 50             // The shield holds this many times the health of all Protectors
  };
  const holds = (creatures) => creatures.reduce((sum, c) => sum + Math.max(0, c.food || 0), 0);
  Object.assign(api, {
    holds,
    hoursFor: (plankton) => plankton / api.EATS_AN_HOUR,
    canFight: (c) => c.type !== 'bacteria' && (!c.job || c.job === 'gland' || c.job === 'spikes')
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Shield = api;
})(this);

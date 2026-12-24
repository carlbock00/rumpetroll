// Remembers what was worked out for as long as it is in use. The sea is worked out as somebody
// gets there, and that takes a while: whatever is needed all the time must never be forgotten,
// however many places are in use at once. Loaded by the browser as a script and by the server
// through require().
(function (root) {
  // most: how many things, roughly. When there are too many, those go that nobody has asked for lately
  function createMemory(most) {
    let used = new Map(), unused = new Map(); // The second one: up to the last clean-up, and not asked for since
    function set(key, value) {
      if (used.size >= most) {
        unused = used;
        used = new Map();
      }
      used.set(key, value);
      return value;
    }
    return {
      set,
      // undefined: not known. null is a thing like any other
      get(key) {
        const value = used.get(key);
        if (value !== undefined) return value;
        const older = unused.get(key);
        return older === undefined ? undefined : set(key, older);
      },
      get size() { return used.size + unused.size; }
    };
  }
  // One number for a square of the sea. Quicker to look up than a text
  const squareKey = (i, j) => (i + 1048576) * 2097152 + j + 1048576;

  const api = { createMemory, squareKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Memory = api;
})(typeof window !== 'undefined' ? window : globalThis);

// How the server is doing: how much of a processor core it needs, and the longest it was held
// up by something. Nothing in the sea moves during a hold-up. Shown at /healthz, and to whoever
// writes /ping into the chat
const { monitorEventLoopDelay } = require('node:perf_hooks');

const EVERY = 30000; // Both are about the last so many ms
const FINE = 10;

module.exports = function createPulse() {
  const delays = monitorEventLoopDelay({ resolution: FINE });
  delays.enable();
  let last = { busy: 0, held: 0 }, used = process.cpuUsage(), at = performance.now();
  setInterval(() => {
    const { user, system } = process.cpuUsage(used);
    last = { busy: Math.round((user + system) / 10 / (performance.now() - at)), held: Math.max(0, Math.round(delays.max / 1e6 - FINE)) };
    delays.reset();
    used = process.cpuUsage();
    at = performance.now();
  }, EVERY).unref();
  return () => last;
};

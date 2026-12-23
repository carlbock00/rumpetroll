// Talking, and keeping order. Who speaks is known from the connection, not from the message.
const { accounts } = require('./db');

const LONGEST = 160;
const HOUR = 3600000;

module.exports = function createChat({ io, people }) {
  const silenced = new Map(); // name → until when
  const clean = (text) => (typeof text === 'string' ? text.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LONGEST) : '');
  const reply = (socket, message) => socket.emit('chat', { name: 'Server', message });

  // For admins. "name" may contain a space (guests): what follows the last one is a number or nothing
  const ORDERS = {
    who: () => [...new Set([...io.sockets.sockets.values()].map(s => s.data.me?.name).filter(Boolean))].join(', ') || 'Nobody',
    say: (text) => { io.emit('chat', { name: 'Server', message: text }); return ''; },
    kick: (name) => { people.dismiss(name, 'kicked'); return `${name} was sent away`; },
    silence: (name, minutes = 60) => { silenced.set(name.toLowerCase(), Date.now() + minutes * 60000); return `${name} can't talk for ${minutes} minutes`; },
    ban(name, days = 365) {
      const user = accounts.byName(name);
      if (!user || accounts.isAdmin(user)) return `There is no account ${name} to ban`;
      accounts.ban(user, Date.now() + days * 24 * HOUR);
      people.dismiss(user.username, 'banned');
      return `${user.username} is banned for ${days} days`;
    },
    unban(name) {
      const user = accounts.byName(name);
      if (user) accounts.ban(user, 0);
      return user ? `${user.username} may come back` : `There is no account ${name}`;
    }
  };

  function register(socket) {
    socket.on('chat', (data) => {
      const { me } = socket.data, message = clean(data?.message);
      if (!message) return;
      const [, order, rest] = message.match(/^\/(\w+)\s*(.*)$/) || [];
      if (order) {
        if (!me.isAdmin || !Object.hasOwn(ORDERS, order)) return reply(socket, 'There is no such command');
        const [, name, n] = order === 'say' ? [0, rest] : rest.match(/^(.*?)(?:\s+(\d{1,4}))?$/);
        const isGuest = /^guest$/i.test(name); // "Guest 4821": the number belongs to the name
        const answer = order === 'who' || name ? ORDERS[order](isGuest ? `Guest ${n}` : name, n && !isGuest ? Number(n) : undefined) : `/${order} needs a name`;
        return answer && reply(socket, answer);
      }
      if ((silenced.get(me.name.toLowerCase()) || 0) > Date.now()) return reply(socket, "You can't talk at the moment");
      socket.broadcast.emit('chat', { name: me.name, message });
    });
  }
  return { register };
};

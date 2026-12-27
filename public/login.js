// Who is playing here: logging in and out, signing up, and the little window for it.
// Everything else about an account is on its own page (account.js). Loaded before
// game.js, sharing its scope.
let currentUser = null; // The account, once logged in
let me = { name: '', isGuest: true, isAdmin: false, cheats: false }; // As the server knows us
let isSwitching = false; // Logging in right now: the server will send this window away for a moment

const loginModal = document.getElementById('loginModal');
const loginError = document.getElementById('loginError');
const registerError = document.getElementById('registerError');
const forgotError = document.getElementById('forgotError');

async function askServer(path, body) {
  const answer = await fetch(`/api/auth/${path}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return answer.json();
}

// Also makes a guest known to the server, so that a reload finds the same colony
async function checkSession() {
  for (let asked = Loading.session; ; asked = null) {
    try {
      const { user, name } = await (asked || askServer('session'));
      currentUser = user;
      me.name = name;
      return showWho();
    } catch {
      showNotice('No connection. Trying again…');
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
}

function showWho() {
  const box = document.getElementById('userStatus');
  const button = (text, className, onClick) => Object.assign(document.createElement('button'), { textContent: text, className, onclick: onClick });
  if (currentUser) {
    const name = Object.assign(document.createElement('a'), { className: 'username', href: '/account', textContent: currentUser.username, title: 'Your account' });
    const info = Object.assign(document.createElement('div'), { className: 'user-info' });
    info.append(name, button('Log out', 'logout-btn', logout));
    box.replaceChildren(info);
  } else box.replaceChildren(Object.assign(button('Register', 'auth-btn', () => openLogin('register')), { title: 'Keeps your colony for good, and on every device. You can also log in there' }));
  for (const tad of myTadpoles) tad.name = me.name;
  window.Ranks?.news();
}

function openLogin(page) {
  loginModal.classList.remove('hidden');
  for (const [name, title] of [['login', 'Log in'], ['register', 'Register'], ['forgot', 'New password']]) {
    document.getElementById(`${name}Form`).classList.toggle('hidden', name !== page);
    if (name === page) document.getElementById('loginTitle').textContent = title;
  }
  document.getElementById('tabLogin').classList.toggle('active', page !== 'register');
  document.getElementById('tabRegister').classList.toggle('active', page === 'register');
  for (const error of [loginError, registerError, forgotError]) error.textContent = '';
  document.querySelector(`#${page}Form input`).focus();
}
const closeLogin = () => loginModal.classList.add('hidden');

// Runs a form: sends it, and shows what was wrong with it
async function send(path, body, errorBox) {
  errorBox.textContent = '';
  try {
    const result = await askServer(path, body);
    if (result.success) return result;
    errorBox.textContent = result.error || 'That did not work';
  } catch {
    errorBox.textContent = 'No connection. Please try again.';
  }
  return null;
}

async function login(who, password) {
  isSwitching = true;
  const result = await send('login', { who, password }, loginError);
  isSwitching = !!result;
  if (!result) return;
  currentUser = result.user;
  closeLogin();
  Loading.again();
  socket.disconnect().connect(); // Again, as somebody else
}

// The colony played so far comes along
async function register(username, email, password) {
  const result = await send('register', { username, email, password }, registerError);
  if (!result) return;
  currentUser = result.user;
  me = { ...me, name: currentUser.username, isGuest: false };
  closeLogin();
  showWho();
}

async function logout() {
  report();
  await askServer('logout', {}).catch(() => {});
  location.reload();
}

const typed = (id) => document.getElementById(id).value;
document.getElementById('loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  login(typed('loginEmail'), typed('loginPassword'));
});
document.getElementById('registerForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (typed('registerPassword') !== typed('registerConfirm')) registerError.textContent = 'The passwords are not the same';
  else register(typed('registerUsername').trim(), typed('registerEmail'), typed('registerPassword'));
});
document.getElementById('forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const result = await send('forgot', { email: typed('forgotEmail') }, forgotError);
  if (result) forgotError.textContent = 'If this email has an account, a link is on its way.';
});
document.getElementById('tabLogin').addEventListener('click', () => openLogin('login'));
document.getElementById('tabRegister').addEventListener('click', () => openLogin('register'));
document.getElementById('forgotLink').addEventListener('click', () => openLogin('forgot'));
document.getElementById('loginCloseBtn').addEventListener('click', closeLogin);
loginModal.addEventListener('mousedown', (e) => { if (e.target === loginModal) closeLogin(); });
loginModal.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeLogin(); });

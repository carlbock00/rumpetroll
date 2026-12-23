// Sends the forms of the account pages. What each one does is in its data- attributes (pages.js).
for (const form of document.querySelectorAll('form')) {
  const answer = form.querySelector('.answer'), button = form.querySelector('button');
  const say = (text, isBad) => {
    answer.textContent = text;
    answer.classList.toggle('bad', isBad);
  };
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const { action, done, ask } = form.dataset;
    if (ask && !confirm(ask)) return;
    const body = Object.fromEntries(new FormData(form));
    if (action === 'reset') body.token = location.hash.slice(1);
    button.disabled = true;
    say('', false);
    try {
      const reply = await fetch(`/api/auth/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await reply.json();
      if (!result.success) say(result.error || 'That did not work', true);
      else if (done.startsWith('/')) return location.replace(done); // The button stays off meanwhile
      else {
        say(done, false);
        for (const input of form.querySelectorAll('[type=password]')) input.value = '';
      }
    } catch {
      say('No connection. Please try again.', true);
    }
    button.disabled = false;
  });
}

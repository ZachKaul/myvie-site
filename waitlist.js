// Sends waitlist sign-ups to Supabase (join_waitlist function).
(function () {
  var year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());

  var form = document.getElementById('join');
  if (!form) return;
  var input = document.getElementById('email');
  var note = document.getElementById('note');
  var button = form.querySelector('button');
  var cfg = window.MYVIE_CONFIG || {};
  var ref = new URLSearchParams(location.search).get('ref');

  function show(text, kind) {
    note.textContent = text;
    note.className = 'note' + (kind ? ' ' + kind : '');
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var email = (input.value || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      show('Please enter a valid email address.', 'err');
      input.focus();
      return;
    }
    if (!cfg.supabaseUrl || cfg.supabaseUrl.indexOf('YOUR-PROJECT') !== -1) {
      show('The waitlist isn’t connected yet. Check back soon!', 'err');
      return;
    }
    button.disabled = true;
    show('Saving your spot…');
    fetch(cfg.supabaseUrl + '/rest/v1/rpc/join_waitlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseKey, Authorization: 'Bearer ' + cfg.supabaseKey },
      body: JSON.stringify({ p_email: email, p_ref: ref || null, p_source: 'website' }),
    })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (status) {
        form.querySelector('input').value = '';
        show(status === 'exists' ? 'You’re already on the list. We’ll be in touch!' : 'You’re on the list! We’ll email you when your spot opens.', 'ok');
      })
      .catch(function () {
        show('Something went wrong. Please try again in a minute.', 'err');
      })
      .then(function () {
        button.disabled = false;
      });
  });
})();

// Daily MYVIA on the web. Same questions as the app.
// Guests: answers are checked but not saved (kept in this browser for today).
// Signed in with a Myvie account: answers are saved exactly like in the app,
// so score, streak and leaderboard stay in sync.
(function () {
  var SECONDS = 20;
  var TIMED_OUT = -1;
  var cfg = window.MYVIE_CONFIG || {};
  var app = document.getElementById('app');
  var who = document.getElementById('who');

  if (!cfg.supabaseUrl || cfg.supabaseUrl.indexOf('YOUR-PROJECT') !== -1 || !window.supabase) {
    app.innerHTML = '<p class="empty">Daily MYVIA isn’t connected yet. Check back soon!</p>';
    return;
  }
  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);

  // Myvie's day starts at midnight US Eastern, same as the app.
  var today = (function () {
    var parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    var get = function (t) { return (parts.find(function (p) { return p.type === t; }) || {}).value; };
    return get('year') + '-' + get('month') + '-' + get('day');
  })();
  var guestKey = 'myvia-' + today;
  var state = { user: null, questions: [], index: 0, timer: null, secondsLeft: SECONDS, busy: false };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function guestAnswers() {
    try { return JSON.parse(localStorage.getItem(guestKey) || '{}'); } catch (e) { return {}; }
  }
  function saveGuest(map) {
    try { localStorage.setItem(guestKey, JSON.stringify(map)); } catch (e) { /* private mode */ }
  }
  function answered(q) { return q.my_choice !== null && q.my_choice !== undefined; }
  function correctCount() { return state.questions.filter(function (q) { return answered(q) && q.my_choice === q.correct_index; }).length; }
  function stopTimer() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }

  // ---------- data ----------
  // First player after midnight ET builds today's set from live movie data (same questions as the app).
  async function todaySet(fn) {
    var r = await sb.rpc(fn);
    if (r.error) throw r.error;
    if (r.data && r.data.length) return r.data;
    var made = await sb.functions.invoke('trivia-daily', { body: {} });
    if (made.error) throw made.error;
    r = await sb.rpc(fn);
    if (r.error) throw r.error;
    return r.data || [];
  }

  async function load() {
    var s = await sb.auth.getSession();
    state.user = s.data.session ? s.data.session.user : null;
    renderWho();
    if (state.user) {
      await syncGuestAnswers();
      state.questions = await todaySet('get_today_trivia');
    } else {
      var pub = await todaySet('get_public_trivia');
      var saved = guestAnswers();
      state.questions = pub.map(function (q) {
        var a = saved[q.id];
        return Object.assign({}, q, a ? { my_choice: a.choice, correct_index: a.correct_index, explanation: a.explanation } : { my_choice: null });
      });
    }
    var first = state.questions.findIndex(function (q) { return !answered(q); });
    state.index = first === -1 ? state.questions.length : first;
    render();
  }

  // After signing in, save any answers made today as a guest to the account (first answer counts).
  async function syncGuestAnswers() {
    var saved = guestAnswers();
    var ids = Object.keys(saved);
    for (var i = 0; i < ids.length; i++) {
      await sb.rpc('submit_trivia_answer', { p_question_id: Number(ids[i]), p_choice: saved[ids[i]].choice });
    }
    if (ids.length) { try { localStorage.removeItem(guestKey); } catch (e) {} }
  }

  async function choose(choice) {
    var q = state.questions[state.index];
    if (!q || answered(q) || state.busy) return;
    state.busy = true;
    stopTimer();
    try {
      var res = state.user
        ? await sb.rpc('submit_trivia_answer', { p_question_id: q.id, p_choice: choice })
        : await sb.rpc('check_public_trivia', { p_question_id: q.id, p_choice: choice });
      if (res.error) throw res.error;
      var row = (res.data || [])[0];
      if (!row) throw new Error('This question has expired. Reload for today’s set.');
      q.my_choice = choice;
      q.correct_index = row.correct_index;
      q.explanation = row.explanation;
      if (!state.user) {
        var map = guestAnswers();
        map[q.id] = { choice: choice, correct_index: row.correct_index, explanation: row.explanation };
        saveGuest(map);
      }
    } catch (e) {
      alert(e.message || 'Something went wrong. Please try again.');
    } finally {
      state.busy = false;
      render();
    }
  }

  // ---------- views ----------
  function renderWho() {
    if (state.user) {
      who.innerHTML = '<span>Signed in</span><button type="button" id="signout">Sign out</button>';
      document.getElementById('signout').onclick = async function () { await sb.auth.signOut(); location.reload(); };
    } else {
      who.innerHTML = '';
    }
  }

  function segments() {
    return '<div class="segments" aria-hidden="true">' + state.questions.map(function (q, i) {
      return '<span class="' + (answered(q) ? 'done' : i === state.index ? 'now' : '') + '"></span>';
    }).join('') + '</div>';
  }

  function render() {
    stopTimer();
    var qs = state.questions;
    if (!qs.length) {
      app.innerHTML = '<p class="empty">Today’s Daily MYVIA isn’t ready yet. Check back soon!</p>';
      return;
    }
    if (state.index >= qs.length) return renderResult();

    var q = qs[state.index];
    var done = answered(q);
    var opts = q.options.map(function (opt, i) {
      var cls = 'opt';
      var tag = '';
      if (done) {
        if (i === q.correct_index) { cls += ' correct'; tag = '<small>Correct</small>'; }
        else if (i === q.my_choice) { cls += ' wrong'; tag = '<small>Your pick</small>'; }
        else cls += ' faded';
      }
      return '<button type="button" class="' + cls + '" data-i="' + i + '"' + (done ? ' disabled' : '') + '><span>' + esc(opt) + '</span>' + tag + '</button>';
    }).join('');

    app.innerHTML =
      '<div class="top"><div><p class="label">Daily MYVIA</p><div class="muted">Question ' + (state.index + 1) + ' of ' + qs.length + '</div></div>' +
      '<div class="pill" aria-label="' + correctCount() + ' correct">' + correctCount() + ' / ' + qs.filter(answered).length + '</div></div>' +
      segments() +
      (done
        ? (q.my_choice === TIMED_OUT ? '<p class="timesup">Time’s up</p>' : '')
        : '<div class="clock" id="clock"><span>Time left</span><b id="secs">' + SECONDS + 's</b></div><div class="bar"><i id="bar" style="width:100%"></i></div>') +
      '<div class="qcard"><p class="cat">' + esc(q.category) + '</p><h1>' + esc(q.question) + '</h1></div>' +
      '<div class="opts">' + opts + '</div>' +
      (done && q.explanation ? '<div class="explain">' + esc(q.explanation) + '</div>' : '') +
      (done ? '<button type="button" class="button next" id="next">' + (state.index + 1 < qs.length ? 'Next question' : 'See my score') + '</button>' : '');

    Array.prototype.forEach.call(app.querySelectorAll('.opt'), function (b) {
      b.onclick = function () { choose(Number(b.getAttribute('data-i'))); };
    });
    if (done) {
      var nb = document.getElementById('next');
      nb.onclick = function () { state.index += 1; render(); window.scrollTo(0, 0); };
      nb.focus();
    } else {
      startTimer();
    }
  }

  function startTimer() {
    var deadline = Date.now() + SECONDS * 1000;
    var secs = document.getElementById('secs');
    var bar = document.getElementById('bar');
    var clock = document.getElementById('clock');
    state.timer = setInterval(function () {
      var left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      secs.textContent = left + 's';
      bar.style.width = (Math.max(0, deadline - Date.now()) / (SECONDS * 10)) + '%';
      clock.className = 'clock' + (left <= 5 ? ' low' : '');
      if (left === 0) { stopTimer(); choose(TIMED_OUT); }
    }, 250);
  }

  function renderResult() {
    var qs = state.questions;
    var n = correctCount();
    var grid = qs.map(function (q) { return q.my_choice === q.correct_index ? '🟨' : '⬛'; }).join('');
    var headline = n === qs.length ? 'Perfect score!' : n >= qs.length - 1 ? 'So close.' : n >= 2 ? 'Nice work.' : 'Tough one today.';
    app.innerHTML =
      '<div class="result"><p class="label">Daily MYVIA</p>' +
      '<p class="score">' + n + '/' + qs.length + '</p>' +
      '<div class="grid5" aria-hidden="true">' + grid + '</div>' +
      '<h1>' + headline + '</h1>' +
      '<p class="sub">New questions every day at midnight ET.</p>' +
      (state.user ? '<p class="saved">Saved to your Myvie account.</p>' : '') +
      '<div class="stack"><button type="button" class="button" id="share">Share score</button>' +
      '<button type="button" class="button secondary" id="submitQ">Submit to MYVIE trivia bank</button>' +
      (state.user ? '' : '<a class="button secondary" href="/#join">Join the waitlist</a>') + '</div>' +
      (state.user ? '' : signInBox()) +
      '</div>';

    document.getElementById('share').onclick = function () {
      var text = 'Daily MYVIA ' + today + ' · ' + n + '/' + qs.length + '\n' + grid + '\nmyvieapp.com/trivia';
      if (navigator.share) { navigator.share({ text: text }).catch(function () {}); return; }
      navigator.clipboard.writeText(text).then(function () {
        document.getElementById('share').textContent = 'Copied!';
      });
    };
    document.getElementById('submitQ').onclick = renderSubmit;
    if (!state.user) wireSignIn();
  }

  // ---------- submit a question to the MYVIE trivia bank (Myvie accounts only) ----------
  var CATEGORIES = ['Movies', 'TV', 'Actors', 'Directors', 'Quotes', 'Behind the scenes', 'Awards', 'Music & scores'];
  var LETTERS = ['A', 'B', 'C', 'D'];

  function renderSubmit() {
    stopTimer();
    window.scrollTo(0, 0);
    if (!state.user) {
      state.wantSubmit = true;
      app.innerHTML =
        '<div class="submitq"><p class="label">MYVIE trivia bank</p><h1>Write a question</h1>' +
        '<p class="sub">Questions come from Myvie members. Sign in with your Myvie email to send one in.</p>' +
        signInBox() + '<button type="button" class="linkish" id="backScore">Back to my score</button></div>';
      document.getElementById('backScore').onclick = render;
      wireSignIn();
      return;
    }
    var chips = CATEGORIES.map(function (c, i) {
      return '<label class="chip"><input type="radio" name="cat" value="' + esc(c) + '"' + (i === 0 ? ' checked' : '') + '><span>' + esc(c) + '</span></label>';
    }).join('');
    var answers = LETTERS.map(function (L, i) {
      return '<div class="ans"><label class="pick"><input type="radio" name="right" value="' + i + '" aria-label="Answer ' + L + ' is correct"><span>' + L + '</span></label>' +
        '<label class="sr" for="ans' + i + '">Answer ' + L + '</label><input id="ans' + i + '" maxlength="80" placeholder="Answer ' + L + '" required></div>';
    }).join('');
    app.innerHTML =
      '<form class="submitq" id="qForm"><p class="label">MYVIE trivia bank</p><h1>Write a question</h1>' +
      '<p class="sub">Stump your friends. Add 4 answers and pick the right one. Approved questions go into Daily MYVIA with your name on them.</p>' +
      '<fieldset><legend>Category</legend><div class="chips">' + chips + '</div></fieldset>' +
      '<label class="field">Question<textarea id="qText" maxlength="250" rows="3" placeholder="Which movie won Best Picture in 1998?" required></textarea></label>' +
      '<fieldset><legend>Answers (tap the letter next to the right one)</legend>' + answers + '</fieldset>' +
      '<label class="field">Fun fact (optional, shown after people answer)<textarea id="qFact" maxlength="300" rows="2" placeholder="Add a short fact or where you learned it"></textarea></label>' +
      '<p class="msg" id="qMsg"></p>' +
      '<div class="stack"><button type="submit" class="button" id="qSend">Submit question</button>' +
      '<button type="button" class="button secondary" id="backScore">Back to my score</button></div></form>';
    document.getElementById('backScore').onclick = render;
    var form = document.getElementById('qForm');
    var msg = document.getElementById('qMsg');
    function say(t, err) { msg.textContent = t; msg.className = 'msg' + (err ? ' err' : ''); }
    form.onsubmit = async function (e) {
      e.preventDefault();
      var right = form.querySelector('input[name=right]:checked');
      if (!right) { say('Tap the letter next to the right answer.', true); return; }
      var question = document.getElementById('qText').value.trim();
      if (question.length < 10) { say('Questions need at least 10 characters.', true); return; }
      var send = document.getElementById('qSend');
      send.disabled = true; say('Sending…');
      var r = await sb.rpc('submit_trivia_question', {
        p_category: form.querySelector('input[name=cat]:checked').value,
        p_question: question,
        p_options: [0, 1, 2, 3].map(function (i) { return document.getElementById('ans' + i).value.trim(); }),
        p_correct_index: Number(right.value),
        p_explanation: document.getElementById('qFact').value.trim() || null,
      });
      send.disabled = false;
      if (r.error) { say(r.error.message || 'Couldn’t send it. Please try again.', true); return; }
      app.innerHTML = '<div class="submitq result"><p class="label">MYVIE trivia bank</p><h1>Thanks!</h1>' +
        '<p class="sub">Your question is in the review queue. If it’s approved, it’ll show up in a future Daily MYVIA with your name on it.</p>' +
        '<div class="stack"><button type="button" class="button" id="another">Write another</button>' +
        '<button type="button" class="button secondary" id="backScore">Back to my score</button></div></div>';
      document.getElementById('another').onclick = renderSubmit;
      document.getElementById('backScore').onclick = render;
    };
  }

  // ---------- sign in (existing Myvie accounts only) ----------
  function signInBox() {
    return '<div class="signin" id="signin"><h2>Already on Myvie?</h2>' +
      '<p>Sign in with your Myvie email to save today’s score to your streak and leaderboard.</p>' +
      '<form id="emailForm"><label class="sr" for="si-email">Email</label>' +
      '<input id="si-email" type="email" autocomplete="email" placeholder="you@email.com" required>' +
      '<button type="submit">Email me a code</button><p class="msg" id="si-msg"></p></form></div>';
  }

  function wireSignIn() {
    var form = document.getElementById('emailForm');
    var msg = document.getElementById('si-msg');
    var email = '';
    function say(t, err) { msg.textContent = t; msg.className = 'msg' + (err ? ' err' : ''); }

    form.onsubmit = async function (e) {
      e.preventDefault();
      email = document.getElementById('si-email').value.trim();
      if (!email) return;
      say('Sending…');
      var r = await sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: false } });
      if (r.error) {
        say(/signup|not found|not allowed/i.test(r.error.message)
          ? 'No Myvie account uses that email yet. Join the waitlist to get early access!'
          : r.error.message, true);
        return;
      }
      form.innerHTML = '<label class="sr" for="si-code">6-digit code</label>' +
        '<input id="si-code" class="code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="Code" required>' +
        '<button type="submit">Sign in</button><p class="msg" id="si-msg">We emailed a code to ' + esc(email) + '.</p>';
      msg = document.getElementById('si-msg');
      form.onsubmit = async function (ev) {
        ev.preventDefault();
        say('Checking…');
        var v = await sb.auth.verifyOtp({ email: email, token: document.getElementById('si-code').value.trim(), type: 'email' });
        if (v.error) { say('That code didn’t work. Check it and try again.', true); return; }
        app.innerHTML = '<p class="loading">Saving your score…</p>';
        load().then(function () { if (state.wantSubmit) { state.wantSubmit = false; renderSubmit(); } }).catch(showError);
      };
    };
  }

  function showError(e) {
    app.innerHTML = '<p class="empty">Couldn’t load Daily MYVIA. Please refresh. ' + esc(e && e.message ? '(' + e.message + ')' : '') + '</p>';
  }

  load().catch(showError);
})();

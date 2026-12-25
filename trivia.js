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
  // ?day=YYYY-MM-DD plays a past set from the MYVIA archive (just for fun: no leaderboard or streak).
  var askedDay = new URLSearchParams(location.search).get('day');
  var state = { user: null, questions: [], index: 0, timer: null, secondsLeft: SECONDS, busy: false,
    day: askedDay && /^\d{4}-\d{2}-\d{2}$/.test(askedDay) && askedDay < today ? askedDay : null, plus: false, art: {}, artDay: null };
  var IMG = 'https://image.tmdb.org/t/p/';
  var LETTERS_ABCD = ['A', 'B', 'C', 'D'];
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- movie pictures (stills behind questions, posters on reveals) ----------
  var bg = document.createElement('div');
  bg.className = 'myvia-bg';
  bg.setAttribute('aria-hidden', 'true');
  bg.innerHTML = '<div class="still a"></div><div class="still b"></div><div class="shade"></div>';
  document.body.insertBefore(bg, document.body.firstChild);
  document.body.classList.add('has-myvia-bg');
  var bgFront = 'a';
  var bgPath = null;
  function setBackdrop(path) {
    if (!path || path === bgPath) return;
    bgPath = path;
    var url = IMG + 'w1280' + path;
    var img = new Image();
    img.onload = function () {
      var next = bgFront === 'a' ? 'b' : 'a';
      var el = bg.querySelector('.still.' + next);
      el.style.backgroundImage = 'url("' + url + '")';
      el.classList.add('on');
      bg.querySelector('.still.' + bgFront).classList.remove('on');
      bgFront = next;
    };
    img.src = url;
  }
  async function loadArt() {
    var day = state.day || today;
    if (state.artDay === day) return;
    state.artDay = day;
    try {
      var r = await sb.functions.invoke('myvia-art', { body: { day: day } });
      if (r.error || !r.data) return;
      state.art = {};
      (r.data.questions || []).forEach(function (a) { state.art[a.id] = a; });
      refreshBackdrop();
      // A reveal on screen right now gets its poster.
      var q = state.questions[state.index];
      if (q && answered(q) && !document.querySelector('.reveal img') && state.art[q.id] && state.art[q.id].reveal) render();
      else if (state.index >= state.questions.length) render();
    } catch (e) { /* pictures are a nice extra */ }
  }
  function refreshBackdrop() {
    var qs = state.questions;
    var q = qs[state.index];
    var a = q ? state.art[q.id] : null;
    if (q) setBackdrop(answered(q) && a && a.reveal && a.reveal.backdrop_path ? a.reveal.backdrop_path : a && a.scene);
    else {
      for (var i = 0; i < qs.length; i++) {
        var x = state.art[qs[i].id];
        if (x && x.reveal && x.reveal.backdrop_path) { setBackdrop(x.reveal.backdrop_path); return; }
        if (x && x.scene) { setBackdrop(x.scene); return; }
      }
    }
  }
  // Questions get harder through the set: 1-2 easy, 3 medium, 4 hard, 5 impossible.
  function levelFor(slot) { return slot <= 2 ? 'Easy' : slot === 3 ? 'Medium' : slot === 4 ? 'Hard' : 'Impossible'; }
  function rankFor(n, total) {
    var r = total ? n / total : 0;
    if (r === 1) return { title: 'Certified Cinephile', line: 'Flawless. The Academy would like a word.' };
    if (r >= 0.8) return { title: 'Film Buff', line: 'So close to perfect. One more rewatch and you’ve got it.' };
    if (r >= 0.6) return { title: 'Movie Night MVP', line: 'Solid run. You know your stuff.' };
    if (r >= 0.4) return { title: 'Popcorn Regular', line: 'Not bad. Tomorrow’s set is a fresh start.' };
    return { title: 'Opening Credits', line: 'Tough set today. Even critics have off nights.' };
  }
  function inARow() {
    var n = 0;
    for (var i = Math.min(state.index, state.questions.length - 1); i >= 0; i--) {
      var q = state.questions[i];
      if (!answered(q)) continue;
      if (q.my_choice === q.correct_index) n++; else break;
    }
    return n;
  }
  function guestKeyFor() { return 'myvia-' + (state.day || today); }
  function prettyDay(d) {
    var p = d.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  }
  function shortDay(d) {
    var p = d.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  function title() { return state.day ? 'MYVIA · ' + shortDay(state.day) : 'Daily MYVIA'; }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function guestAnswers() {
    try { return JSON.parse(localStorage.getItem(guestKeyFor()) || '{}'); } catch (e) { return {}; }
  }
  function saveGuest(map) {
    try { localStorage.setItem(guestKeyFor(), JSON.stringify(map)); } catch (e) { /* private mode */ }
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
    if (state.day) {
      var r = await sb.rpc('get_archive_trivia', { p_day: state.day });
      if (r.error) throw r.error;
      var mine = state.user ? {} : guestAnswers();
      state.questions = (r.data || []).map(function (q) {
        var a = mine[q.id];
        return a && q.my_choice == null ? Object.assign({}, q, { my_choice: a.choice, correct_index: a.correct_index, explanation: a.explanation }) : q;
      });
    } else if (state.user) {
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
    loadArt();
  }

  // After signing in, save any answers made today as a guest to the account (first answer counts).
  async function syncGuestAnswers() {
    var saved = guestAnswers();
    var ids = Object.keys(saved);
    for (var i = 0; i < ids.length; i++) {
      await sb.rpc('submit_trivia_answer', { p_question_id: Number(ids[i]), p_choice: saved[ids[i]].choice });
    }
    if (ids.length) { try { localStorage.removeItem(guestKeyFor()); } catch (e) {} }
  }

  async function choose(choice) {
    var q = state.questions[state.index];
    if (!q || answered(q) || state.busy) return;
    state.busy = true;
    stopTimer();
    try {
      var res = state.day
        ? await sb.rpc('answer_archive_trivia', { p_question_id: q.id, p_choice: choice })
        : state.user
          ? await sb.rpc('submit_trivia_answer', { p_question_id: q.id, p_choice: choice })
          : await sb.rpc('check_public_trivia', { p_question_id: q.id, p_choice: choice });
      if (res.error) throw res.error;
      var row = (res.data || [])[0];
      if (!row) throw new Error('This question has expired. Reload for today’s set.');
      q.my_choice = choice;
      q.justAnswered = true;
      q.correct_index = row.correct_index;
      q.explanation = row.explanation;
      if (!state.user) {
        var map = guestAnswers(); // guests: kept in this browser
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
      return '<span class="' + (answered(q) ? (q.my_choice === q.correct_index ? 'done right' : 'done miss') : i === state.index ? 'now' : '') + '"></span>';
    }).join('') + '</div>';
  }

  function render() {
    stopTimer();
    var qs = state.questions;
    if (!qs.length) {
      app.innerHTML = state.day
        ? '<p class="empty">There’s no MYVIA for that day. <a href="/trivia?archive=1">Pick another one</a>.</p>'
        : '<p class="empty">Today’s Daily MYVIA isn’t ready yet. Check back soon!</p>';
      return;
    }
    if (state.index >= qs.length) return renderResult();

    var q = qs[state.index];
    var done = answered(q);
    var fresh = !!q.justAnswered;
    q.justAnswered = false;
    var right = done && q.my_choice === q.correct_index;
    var opts = q.options.map(function (opt, i) {
      var cls = 'opt';
      var badge = LETTERS_ABCD[i];
      var tag = '';
      if (done) {
        if (i === q.correct_index) { cls += ' correct' + (fresh ? ' pop' : ''); badge = '✓'; }
        else if (i === q.my_choice) { cls += ' wrong' + (fresh ? ' shake' : ''); badge = '✕'; tag = '<small>Your pick</small>'; }
        else cls += ' faded';
      } else {
        cls += ' enter';
      }
      return '<button type="button" class="' + cls + '" data-i="' + i + '" style="--i:' + i + '"' + (done ? ' disabled' : '') +
        ' aria-label="' + LETTERS_ABCD[i] + '. ' + esc(opt) + (done && i === q.correct_index ? ', correct answer' : done && i === q.my_choice ? ', your answer, incorrect' : '') + '">' +
        '<b class="letter" aria-hidden="true">' + badge + '</b><span>' + esc(opt) + '</span>' + tag + '</button>';
    }).join('');

    var streak = done ? 0 : inARow();
    var a = state.art[q.id];
    var rv = a && a.reveal;
    var verdicts = right ? ['Nailed it!', 'Big screen energy!', 'Cinephile move!', 'Encore!'] : ['Plot twist!', 'Not this time.', 'Cut! Take two tomorrow.', 'So close.'];
    var verdict = q.my_choice === TIMED_OUT ? 'Too slow!' : verdicts[(q.slot || state.index) % 4];
    var reveal = done
      ? '<div class="reveal' + (fresh ? ' rise' : '') + (right ? ' good' : '') + '">' +
          (right && fresh ? '<span class="plus1" aria-hidden="true">+1</span>' : '') +
          (rv && rv.poster_path ? '<img src="' + IMG + 'w185' + esc(rv.poster_path) + '" alt="' + esc(rv.title) + ' poster">' : '<div class="ph" aria-hidden="true">' + (right ? '🏆' : '🎞️') + '</div>') +
          '<div><p class="verdict">' + esc(verdict) + '</p>' +
          (q.explanation ? '<p class="why">' + esc(q.explanation) + '</p>' : '') +
          (rv ? '<p class="about">About ' + esc(rv.title) + '</p>' : '') + '</div></div>'
      : '';

    app.innerHTML =
      '<div class="top"><div><p class="label">' + esc(title()) + '</p><div class="muted">Question ' + (state.index + 1) + ' of ' + qs.length + '</div></div>' +
      '<div class="pill' + (right && fresh ? ' bump' : '') + '" aria-label="' + correctCount() + ' correct">' + correctCount() + ' / ' + qs.filter(answered).length + '</div></div>' +
      segments() +
      (done
        ? (q.my_choice === TIMED_OUT ? '<p class="timesup">⏰ Time’s up</p>' : '')
        : '<div class="clock" id="clock"><span>Time left</span><b id="secs">' + SECONDS + 's</b></div><div class="bar"><i id="bar" style="width:100%"></i></div>') +
      '<div class="qcard' + (done ? '' : ' enter') + '"><div class="chips-row"><span class="cat">🎬 ' + esc(q.category) + '</span>' +
        '<span class="lvl ' + levelFor(q.slot || state.index + 1).toLowerCase() + '">' + levelFor(q.slot || state.index + 1) + '</span>' +
        (streak >= 2 ? '<span class="streak">🔥 ' + streak + ' in a row</span>' : '') + '</div><h1>' + esc(q.question) + '</h1></div>' +
      '<div class="opts">' + opts + '</div>' +
      reveal +
      (done ? '<button type="button" class="button next" id="next">' + (state.index + 1 < qs.length ? 'Next question' : 'See my score') + '</button>' : '');

    refreshBackdrop();
    Array.prototype.forEach.call(app.querySelectorAll('.opt'), function (b) {
      b.onclick = function () { choose(Number(b.getAttribute('data-i'))); };
    });
    if (done) {
      var nb = document.getElementById('next');
      nb.onclick = function () { state.index += 1; render(); window.scrollTo(0, 0); };
      nb.focus({ preventScroll: true });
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
      var frac = Math.max(0, deadline - Date.now()) / (SECONDS * 1000);
      clock.className = 'clock' + (left <= 5 ? ' low' : '');
      bar.className = frac <= 0.25 ? 'hot' : frac <= 0.5 ? 'warm' : '';
      if (left === 0) { stopTimer(); choose(TIMED_OUT); }
    }, 250);
  }

  function renderResult() {
    var qs = state.questions;
    var n = correctCount();
    var perfect = n === qs.length;
    var rank = rankFor(n, qs.length);
    var grid = qs.map(function (q) { return q.my_choice === q.correct_index ? '🟨' : '⬛'; }).join('');
    var squares = qs.map(function (q, i) {
      var r = q.my_choice === q.correct_index;
      return '<span class="sq' + (r ? ' r' : '') + '" style="--i:' + i + '">' + (r ? '✓' : '✕') + '</span>';
    }).join('');
    var posters = qs.map(function (q) { var a = state.art[q.id]; return a && a.reveal && a.reveal.poster_path; }).filter(Boolean).slice(0, 5);
    var mid = (posters.length - 1) / 2;
    var fan = posters.length ? '<div class="fan" aria-hidden="true">' + posters.map(function (p, i) {
      var off = i - mid;
      return '<img src="' + IMG + 'w185' + esc(p) + '" alt="" style="--x:' + (off * 54) + 'px;--y:' + (Math.abs(off) * 9) + 'px;--r:' + (off * 9) + 'deg;z-index:' + (10 - Math.abs(off)) + '">';
    }).join('') + '</div>' : '';
    var headline = state.day ? rank.line : (perfect ? 'Perfect score on today’s MYVIA!' : rank.line);
    var archiveLabel = state.plus ? 'MYVIA Unlimited' : 'Play the MYVIA archive';
    app.innerHTML =
      '<div class="result">' + fan + '<p class="label">' + esc(title()) + ' · your score</p>' +
      '<p class="score' + (perfect ? ' perfect' : '') + '" id="score" aria-label="' + n + ' out of ' + qs.length + '">' + (reduceMotion ? n : 0) + '/' + qs.length + '</p>' +
      '<p class="rank' + (perfect ? ' gold' : '') + '">' + esc(rank.title) + '</p>' +
      '<div class="squares" aria-hidden="true">' + squares + '</div>' +
      '<h1>' + esc(headline) + '</h1>' +
      '<p class="sub">' + (state.day
        ? 'Archive scores are just for fun. They don’t count toward leaderboards or streaks.'
        : 'New questions every day at midnight ET. Want more? Play past days in the archive.') + '</p>' +
      (state.user && !state.day ? '<p class="saved">Saved to your Myvie account.</p>' : '') +
      '<div class="stack"><button type="button" class="button" id="share">Share score</button>' +
      '<button type="button" class="button secondary" id="review">Review your answers</button>' +
      '<button type="button" class="button secondary" id="archive">' + (state.day ? 'Play another day' : archiveLabel) + '</button>' +
      '<button type="button" class="button secondary" id="submitQ">Submit to MYVIE trivia bank</button>' +
      (state.user ? '' : '<a class="button secondary" href="/#join">Join the waitlist</a>') + '</div>' +
      (state.user ? '' : signInBox()) +
      '</div>';
    refreshBackdrop();

    // Count the score up, then confetti for a perfect set.
    if (!reduceMotion) {
      var shown = 0;
      var el = document.getElementById('score');
      var t = setInterval(function () {
        if (shown >= n) {
          clearInterval(t);
          if (perfect) confetti();
          return;
        }
        shown += 1;
        el.textContent = shown + '/' + qs.length;
      }, 260);
    }
    document.getElementById('review').onclick = function () {
      state.index = 0;
      render();
      window.scrollTo(0, 0);
    };
    document.getElementById('share').onclick = function () {
      var text = (state.day ? 'MYVIA ' + state.day : 'Daily MYVIA ' + today) + ' · ' + n + '/' + qs.length + ' · ' + rank.title + '\n' + grid + '\nmyvieapp.com/trivia';
      if (navigator.share) { navigator.share({ text: text }).catch(function () {}); return; }
      navigator.clipboard.writeText(text).then(function () {
        document.getElementById('share').textContent = 'Copied!';
      });
    };
    document.getElementById('submitQ').onclick = renderSubmit;
    document.getElementById('archive').onclick = renderArchive;
    if (!state.user) wireSignIn();
  }

  // ---------- MYVIA archive: last 7 days free, every day with Myvie+ ----------
  async function renderArchive() {
    stopTimer();
    window.scrollTo(0, 0);
    app.innerHTML = '<p class="loading">Loading past sets…</p>';
    var r = await sb.rpc('myvia_archive');
    if (r.error) { showError(r.error); return; }
    var days = r.data || [];
    state.plus = !!(days[0] && days[0].plus);
    var rows = days.map(function (d) {
      var saved = {};
      if (!state.user) { try { saved = JSON.parse(localStorage.getItem('myvia-' + d.day) || '{}'); } catch (e) {} }
      var keys = Object.keys(saved);
      var answeredN = state.user ? d.answered : keys.length;
      var correctN = state.user ? d.correct : keys.filter(function (k) { return saved[k].choice === saved[k].correct_index; }).length;
      var right = d.locked ? '<span class="tag plus">Myvie+</span>'
        : answeredN >= d.total ? '<b class="dscore">' + correctN + '/' + d.total + '</b>'
        : '<span class="tag">' + (answeredN ? 'Continue' : 'Play') + '</span>';
      return '<button type="button" class="day' + (d.locked ? ' locked' : '') + (answeredN >= d.total ? ' done' : '') + '" data-day="' + d.day + '"' +
        (d.locked ? ' data-locked="1"' : '') + '><span><strong>' + esc(prettyDay(d.day)) + '</strong><small>' +
        (d.locked ? 'Myvie+ only' : answeredN >= d.total ? 'Played' : answeredN ? answeredN + ' of ' + d.total + ' answered' : d.total + ' questions') +
        '</small></span>' + right + '</button>';
    }).join('');
    app.innerHTML =
      '<div class="archive"><p class="label">' + (state.plus ? 'MYVIA Unlimited' : 'MYVIA archive') + '</p>' +
      '<h1>Past sets</h1><p class="sub">' + (state.plus ? 'Every past set, any time.' : 'The last 7 days are free. Every older set comes with Myvie+.') +
      ' Just for fun: archive scores don’t count toward leaderboards or streaks.</p>' +
      '<div class="days">' + (rows || '<p class="empty">No past sets yet. Check back tomorrow.</p>') + '</div>' +
      '<button type="button" class="linkish" id="backToday">Back to today’s MYVIA</button></div>';
    Array.prototype.forEach.call(app.querySelectorAll('.day'), function (b) {
      b.onclick = function () {
        if (b.getAttribute('data-locked')) { alert('The last 7 days are free. Every older MYVIA set comes with Myvie+.'); return; }
        playDay(b.getAttribute('data-day'));
      };
    });
    document.getElementById('backToday').onclick = function () { playDay(null); };
  }

  function playDay(day) {
    state.day = day;
    state.art = {};
    history.replaceState(null, '', day ? '/trivia?day=' + day : '/trivia');
    app.innerHTML = '<p class="loading">Loading…</p>';
    load().catch(showError);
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

  function confetti() {
    var box = document.createElement('div');
    box.className = 'confetti';
    box.setAttribute('aria-hidden', 'true');
    var colors = ['#F5B83D', '#B18CFF', '#FFFFFF', '#7B2FF7'];
    for (var i = 0; i < 40; i++) {
      var p = document.createElement('i');
      if (i % 9 === 0) { p.textContent = '🍿'; p.className = 'pc'; }
      else p.style.background = colors[i % 4];
      p.style.left = (Math.random() * 100) + 'vw';
      p.style.setProperty('--dx', ((Math.random() - 0.5) * 160) + 'px');
      p.style.setProperty('--spin', ((Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 540)) + 'deg');
      p.style.animationDelay = (Math.random() * 0.6) + 's';
      p.style.animationDuration = (2.2 + Math.random() * 1.6) + 's';
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 4800);
  }

  function showError(e) {
    app.innerHTML = '<p class="empty">Couldn’t load Daily MYVIA. Please refresh. ' + esc(e && e.message ? '(' + e.message + ')' : '') + '</p>';
  }

  // The plus flag (for the "MYVIA Unlimited" label) comes with the archive list.
  sb.rpc('myvia_archive').then(function (r) { if (r.data && r.data[0]) state.plus = !!r.data[0].plus; });
  if (new URLSearchParams(location.search).get('archive')) renderArchive();
  else load().catch(showError);
})();

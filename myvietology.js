// Myvietology on the web: vote in Myvie's monthly community bracket without an account.
// Votes go through get_community_bracket_web / vote_community_bracket_web, keyed by a random id kept
// on this browser, and count alongside members' votes in the app.
(function () {
  var cfg = window.MYVIE_CONFIG || {};
  var app = document.getElementById('app');
  if (!window.supabase || !cfg.supabaseUrl) { app.innerHTML = '<p class="empty">Couldn’t load the bracket. Please try again later.</p>'; return; }
  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false } });

  var ROUND_NAMES = ['Round of 16', 'Quarterfinals', 'Semifinals', 'Final'];
  var IMG = 'https://image.tmdb.org/t/p/w342';
  var state = { b: null, shown: 1, busy: false, setupTried: false };

  function guestId() {
    var k = 'myvie-guest-id', v = null;
    try { v = localStorage.getItem(k); } catch (e) {}
    if (!v) {
      v = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
      try { localStorage.setItem(k, v); } catch (e) {}
    }
    return v;
  }
  var GUEST = guestId();

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dayLabel(d) {
    var dt = new Date(d + 'T12:00:00');
    return dt.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  }
  function monthLabel(m) { return new Date(m + 'T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); }

  async function load() {
    var r = await sb.rpc('get_community_bracket_web', { p_guest: GUEST });
    if (r.error) throw r.error;
    if (!r.data && !state.setupTried) {
      // First visit of a new month: ask Myvie's server to draw this month's bracket, then load again.
      state.setupTried = true;
      try { await sb.functions.invoke('myvietology', { body: {} }); } catch (e) {}
      r = await sb.rpc('get_community_bracket_web', { p_guest: GUEST });
      if (r.error) throw r.error;
    }
    state.b = r.data;
    if (state.b) state.shown = Math.min(Math.max(state.b.current_round, 1), 4);
  }

  function titleAt(pos) { return state.b.titles[pos] || {}; }

  function side(pos, game, open) {
    var t = titleAt(pos);
    var picked = game.my_pick === pos;
    var won = game.winner === pos, lost = game.winner != null && game.winner !== pos;
    var total = (game.votes_a || 0) + (game.votes_b || 0);
    var votes = pos === game.a ? game.votes_a : game.votes_b;
    var pct = game.votes_a == null ? null : (total ? Math.round(100 * (votes || 0) / total) : 0);
    var poster = t.poster_path ? '<img src="' + IMG + esc(t.poster_path) + '" alt="" loading="lazy">' : '<span class="noposter">🎬</span>';
    var cls = 'pick' + (picked ? ' picked' : '') + (won ? ' won' : '') + (lost ? ' lost' : '');
    var inner = '<span class="poster">' + poster + '<span class="seed">' + esc(t.seed) + '</span></span>' +
      '<span class="info"><span class="t">' + esc(t.title) + '</span><span class="y">' + esc(t.year || '') + '</span>' +
      (pct != null ? '<span class="pct"><span class="pbar"><i style="width:' + pct + '%"></i></span><b>' + pct + '%</b></span>' : '') +
      (picked ? '<span class="you">Your pick ✓</span>' : '') + (won ? '<span class="you">Winner</span>' : '') + '</span>';
    if (open) return '<button class="' + cls + '" data-slot="' + game.slot + '" data-pick="' + pos + '" aria-pressed="' + picked + '">' + inner + '</button>';
    return '<div class="' + cls + '">' + inner + '</div>';
  }

  function render() {
    var b = state.b;
    if (!b) {
      app.innerHTML = '<div class="empty"><h1>Myvietology</h1><p>This month’s bracket opens soon. Check back in a little while.</p><a class="button" href="/trivia">Play Daily MYVIA meanwhile</a></div>';
      return;
    }
    var cur = b.current_round, shown = state.shown;
    var round = (b.rounds || []).filter(function (x) { return x.round === shown; })[0];
    var open = shown === cur && cur <= 4;
    var games = round ? round.games : [];
    var toVote = open ? games.filter(function (g) { return g.a != null && g.b != null; }).length : 0;
    var voted = open ? games.filter(function (g) { return g.my_pick != null; }).length : 0;

    var head = '<p class="label">Myvietology · ' + esc(monthLabel(b.month)) + (b.beta ? ' · Beta' : '') + '</p>' +
      '<h1>' + (cur === 5 ? 'The champion is in' : 'Vote in this month’s movie bracket') + '</h1>';
    if (cur === 5 && b.champion != null) {
      var c = titleAt(b.champion);
      head += '<div class="champ">' + (c.poster_path ? '<img src="' + IMG + esc(c.poster_path) + '" alt="">' : '') +
        '<div><p class="label">Champion</p><h2>' + esc(c.title) + '</h2><p class="muted">' + esc(c.year || '') + ' · ' + esc(c.side || '') + ' Conference</p></div></div>';
    } else {
      head += '<p class="sub">Sixteen movies, one champion. Tap the one you’d rather watch in each matchup. ' +
        (open ? (voted >= toVote && toVote ? (toVote === 1 ? 'Your vote is in. You can change it until ' : 'All your votes are in. Change any of them until ') + esc(dayLabel(round.ends)) + '.' : 'Voting is open until ' + esc(dayLabel(round.ends)) + (toVote === 1 ? '.' : ': ' + voted + ' of ' + toVote + ' votes in.')) : '') + '</p>';
    }

    var tabs = '<div class="tabs" role="tablist">' + ROUND_NAMES.map(function (n, i) {
      var r = i + 1, avail = r <= Math.min(cur, 4);
      return '<button role="tab" class="tab' + (r === shown ? ' on' : '') + (r < cur ? ' done' : '') + '" data-round="' + r + '" aria-selected="' + (r === shown) + '"' + (avail ? '' : ' disabled') + '>' + n + '</button>';
    }).join('') + '</div>';

    var status = shown < cur ? 'Final results' : open ? 'Voting open until ' + dayLabel(round.ends) : 'Coming up';
    var body = '<p class="status">' + esc(status) + '</p>';
    if (shown === 4) {
      body += sectionHead('The Final', esc(titleAt(0).side || 'Red Carpet') + ' champion vs ' + esc(titleAt(8).side || 'Silver Screen') + ' champion');
      body += games.map(function (g) { return matchup(g, open); }).join('');
    } else {
      var half = games.length / 2;
      body += sectionHead(esc(titleAt(0).side || 'Red Carpet') + ' Conference');
      body += games.slice(0, half).map(function (g) { return matchup(g, open); }).join('');
      body += sectionHead(esc(titleAt(8).side || 'Silver Screen') + ' Conference');
      body += games.slice(half).map(function (g) { return matchup(g, open); }).join('');
    }

    var cta = '<div class="cta"><h2>Want your own bracket?</h2><p>In the Myvie app you can build a bracket from your own top 64, challenge friends and rank every movie you’ve seen.</p>' +
      '<div class="cta-row"><a class="button" href="/#join">Join the waitlist</a><button class="button secondary" id="share">Share the bracket</button></div></div>';

    app.innerHTML = head + tabs + body + '<p class="msg" id="msg" role="status"></p>' + cta;
  }

  function sectionHead(title, sub) { return '<div class="sec"><h3>' + title + '</h3>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>'; }
  function matchup(g, open) {
    if (g.a == null || g.b == null) return '<div class="game tbd">To be decided</div>';
    return '<div class="game">' + side(g.a, g, open) + '<span class="vs">VS</span>' + side(g.b, g, open) + '</div>';
  }

  function message(text, err) { var m = document.getElementById('msg'); if (m) { m.textContent = text; m.className = 'msg' + (err ? ' err' : ''); } }

  async function vote(slot, pick) {
    if (state.busy) return;
    state.busy = true;
    // Show the pick right away, then confirm with the server.
    var round = state.b.rounds.filter(function (x) { return x.round === state.shown; })[0];
    var g = round.games.filter(function (x) { return x.slot === slot; })[0];
    var before = g.my_pick; g.my_pick = pick; render();
    var r = await sb.rpc('vote_community_bracket_web', { p_guest: GUEST, p_round: state.shown, p_slot: slot, p_pick: pick });
    if (r.error) {
      g.my_pick = before; render();
      message(r.error.message || 'Couldn’t save that vote. Please try again.', true);
    } else {
      try { await load(); } catch (e) {}
      render();
    }
    state.busy = false;
  }

  app.addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.round) { state.shown = Number(t.dataset.round); render(); return; }
    if (t.dataset.pick != null && t.dataset.slot != null) { vote(Number(t.dataset.slot), Number(t.dataset.pick)); return; }
    if (t.id === 'share') {
      var data = { title: 'Myvietology', text: 'Vote in this month’s Myvie movie bracket:', url: 'https://myvieapp.com/myvietology' };
      if (navigator.share) navigator.share(data).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(data.url).then(function () { message('Link copied.'); });
    }
  });

  load().then(render).catch(function () {
    app.innerHTML = '<div class="empty"><p>Couldn’t load the bracket right now.</p><button class="button" onclick="location.reload()">Try again</button></div>';
  });
})();

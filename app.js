(function () {
  'use strict';

  var D = window.GAME_DATA;
  var S = window.Sound;
  var KEY = 'client-casino-state-v1';
  var SUITS = ['♠', '♥', '♦'];
  var REEL_SYMBOLS = ['♠', '♥', '♦', '♣', '7', '★'];

  var $stage = document.getElementById('stage');
  var $score = document.getElementById('scoreboard');
  var $top = document.getElementById('topbar');
  var $pill = document.getElementById('roundPill');
  var $fx = document.getElementById('fx');
  var $modal = document.getElementById('modal');

  var state = null;
  var history = [];
  var shown = {};          // показанные на табло значения фишек (для анимации)
  var timer = null;        // { left, total, paused, id }
  var spinning = false;

  /* ---------- утилиты ---------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return Math.round(n).toLocaleString('ru-RU'); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function suitClass(i) { return i === 0 ? 'black' : 'red'; }

  function freshState() {
    return {
      phase: 'home',
      teams: [],
      teamCount: 4,
      names: ['Команда 1', 'Команда 2', 'Команда 3', 'Команда 4', 'Команда 5', 'Команда 6'],
      timerSeconds: D.timerSeconds,
      round: 0,
      deck: shuffle(D.outcomeDeck),
      outcome: null,
      reels: null,
      bets: [],
      deltas: [],
      finalPicks: [],
      startedAt: null
    };
  }

  /* ---------- переходы и история ---------- */
  function go(phase, mutate) {
    history.push(clone(state));
    if (history.length > 60) history.shift();
    if (mutate) mutate(state);
    state.phase = phase;
    save();
    render();
  }
  function back() {
    if (spinning || !history.length) return;
    stopTimer();
    state = history.pop();
    save();
    render(true);
  }

  /* ---------- игровая логика ---------- */
  function effectiveBet(team, bet) {
    if (team.chips <= 0) return 100; // «фишка надежды»: команде без фишек даём шанс отыграться
    return Math.min(bet, team.chips);
  }

  function roundResult(i) {
    var t = state.teams[i];
    var b = state.bets[i];
    var q = D.questions[state.round];
    var o = D.outcomes[state.outcome];
    if (!b || b.answer == null) return { delta: 0, status: 'skip' };
    var eff = effectiveBet(t, b.bet);
    if (b.answer === q.correct) return { delta: eff * o.mult, status: 'win', eff: eff };
    return { delta: -Math.min(t.chips, eff * o.lose), status: 'lose', eff: eff };
  }

  function finalResult(i) {
    var t = state.teams[i];
    var p = state.finalPicks[i];
    if (p == null) return { delta: 0, status: 'skip' };
    if (p === D.final.correct) {
      var won = t.chips > 0 ? t.chips * (D.final.winMult - 1) : 100;
      return { delta: won, status: 'win' };
    }
    var keep = Math.floor(t.chips / D.final.loseDiv / 10) * 10;
    return { delta: keep - t.chips, status: 'lose' };
  }

  function ranking() {
    var list = state.teams.map(function (t, i) { return { name: t.name, chips: t.chips, i: i }; });
    list.sort(function (a, b) { return b.chips - a.chips; });
    var n = list.length;
    list.forEach(function (r, k) {
      r.place = (k > 0 && list[k - 1].chips === r.chips) ? list[k - 1].place : k + 1;
      r.points = n - r.place + 1;
    });
    return list;
  }

  function reelsFor(key) {
    var o = D.outcomes[key];
    if (o.reels) return o.reels.slice();
    var r;
    do {
      r = [0, 1, 2].map(function () { return REEL_SYMBOLS[Math.floor(Math.random() * REEL_SYMBOLS.length)]; });
    } while (r[0] === r[1] && r[1] === r[2]);
    return r;
  }

  /* ---------- общие куски разметки ---------- */
  function chipHTML(value, cls) {
    return '<span class="chip ' + (cls || '') + '" data-v="' + value + '"><span>' + value + '</span></span>';
  }
  function cardHTML(i, text, extra) {
    return '<div class="pcard ' + suitClass(i) + ' ' + (extra || '') + '">' +
      '<span class="pc-corner tl">' + (i + 1) + '<i>' + SUITS[i] + '</i></span>' +
      '<span class="pc-suit" aria-hidden="true">' + SUITS[i] + '</span>' +
      '<span class="pc-text">' + esc(text) + '</span>' +
      '<span class="pc-corner br">' + (i + 1) + '<i>' + SUITS[i] + '</i></span>' +
      '</div>';
  }
  function outcomeBadge() {
    if (!state.outcome) return '';
    var o = D.outcomes[state.outcome];
    return '<span class="badge badge-' + state.outcome + '">' + esc(o.label) + ' · ' + esc(o.short) + '</span>';
  }
  function primary(label, action, extra) {
    return '<button class="btn btn-primary" type="button" data-primary data-action="' + action + '" ' + (extra || '') + '>' + label + '</button>';
  }

  /* ---------- табло ---------- */
  function renderScoreboard(animate) {
    var inGame = state.teams.length && ['home', 'setup'].indexOf(state.phase) === -1;
    $score.hidden = !inGame;
    $top.hidden = state.phase === 'home';
    document.body.classList.toggle('in-game', !!inGame);
    if (!inGame) return;
    var vals = state.teams.map(function (t) { return t.chips; });
    var max = Math.max.apply(null, vals);
    var min = Math.min.apply(null, vals);
    $score.innerHTML = state.teams.map(function (t, i) {
      var lead = t.chips === max && max > min ? ' lead' : '';
      return '<div class="score' + lead + '" data-i="' + i + '">' +
        '<span class="score-chip" style="--h:' + (i * 57) + '"></span>' +
        '<span class="score-name">' + esc(t.name) + '</span>' +
        '<span class="score-val" data-target="' + t.chips + '">' + fmt(animate && shown[i] != null ? shown[i] : t.chips) + '</span>' +
        '</div>';
    }).join('');
    state.teams.forEach(function (t, i) {
      var from = shown[i] == null ? t.chips : shown[i];
      shown[i] = t.chips;
      if (animate && from !== t.chips) countTo($score.querySelector('[data-i="' + i + '"] .score-val'), from, t.chips, i);
    });
  }

  function countTo(el, from, to, i) {
    if (!el) return;
    var start = performance.now();
    var dur = 1100;
    var wrap = el.parentNode;
    wrap.classList.add(to > from ? 'up' : 'down');
    var lastStep = -1;
    function step(now) {
      var k = Math.min(1, (now - start) / dur);
      var e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      var s = Math.floor(k * 6);
      if (s !== lastStep && k < 1) { lastStep = s; S.chip(i % 4); }
      if (k < 1) requestAnimationFrame(step);
      else setTimeout(function () { wrap.classList.remove('up', 'down'); }, 600);
    }
    requestAnimationFrame(step);
  }

  function roundPill() {
    var p = state.phase;
    if (['spin', 'question', 'bets', 'reveal'].indexOf(p) > -1) {
      var c = D.categories[D.questions[state.round].cat];
      return 'Раунд ' + (state.round + 1) + ' / ' + D.questions.length + ' · ' + esc(c.name);
    }
    if (p === 'rules') return 'Правила';
    if (p.indexOf('final') === 0) return 'Финал · Ва-банк';
    if (p === 'results') return 'Итоги';
    if (p === 'setup') return 'Настройка';
    return '';
  }

  /* ---------- экраны ---------- */
  var screens = {};

  screens.home = function () {
    var saved = load();
    var canResume = saved && saved.teams && saved.teams.length && ['home', 'setup'].indexOf(saved.phase) === -1;
    return '<section class="screen home">' +
      '<div class="home-bg" aria-hidden="true"><span>Casino</span></div>' +
      '<div class="home-chips" aria-hidden="true">' + chipHTML(500, 'xl red float1') + chipHTML(100, 'lg black float2') + chipHTML(300, 'md cream float3') + '</div>' +
      '<p class="eyebrow">Проектно-исследовательский митап · Тема 2</p>' +
      '<h1 class="logo"><span class="logo-small">Казино</span><span class="logo-big"><em>Клиент</em> в центре</span></h1>' +
      '<p class="lead">Компании ставят на клиента. А вы?</p>' +
      '<div class="actions">' +
      (canResume ? primary('Продолжить игру', 'resume') + '<button class="btn btn-ghost" type="button" data-action="new">Новая игра</button>'
                 : primary('Новая игра', 'new')) +
      '<button class="btn btn-ghost" type="button" data-action="howto">Как играть</button>' +
      '<a class="btn btn-ghost" href="print.html" target="_blank" rel="noopener">Карточки для печати</a>' +
      '</div>' +
      '<p class="hint hide-sm">Enter — дальше · ← — шаг назад · F — полный экран · M — звук</p>' +
      '</section>';
  };

  screens.setup = function () {
    var n = state.teamCount;
    var inputs = '';
    for (var i = 0; i < n; i++) {
      inputs += '<label class="team-input"><span class="score-chip" style="--h:' + (i * 57) + '"></span>' +
        '<input type="text" maxlength="24" data-name="' + i + '" value="' + esc(state.names[i]) + '" aria-label="Название команды ' + (i + 1) + '"></label>';
    }
    return '<section class="screen setup">' +
      '<h2 class="h-serif">Кто садится <em>за стол?</em></h2>' +
      '<div class="felt panel">' +
      '<div class="setup-row"><span class="label">Команд</span>' +
      '<div class="stepper"><button type="button" class="icon-btn" data-action="teams-" aria-label="Меньше команд">−</button>' +
      '<b>' + n + '</b><button type="button" class="icon-btn" data-action="teams+" aria-label="Больше команд">+</button></div></div>' +
      '<div class="team-inputs">' + inputs + '</div>' +
      '<div class="setup-row"><span class="label">Таймер на вопрос</span><div class="seg" role="group">' +
      [10, 15, 20, 30].map(function (s) {
        return '<button type="button" class="' + (state.timerSeconds === s ? 'on' : '') + '" data-action="timer" data-v="' + s + '">' + s + ' с</button>';
      }).join('') + '</div></div>' +
      '<p class="small">У каждой команды на старте ' + fmt(D.startChips) + ' фишек. Счёт ведётся только на экране.</p>' +
      '</div>' +
      '<div class="actions">' + primary('За стол →', 'start') + '</div>' +
      '</section>';
  };

  function rulesBody() {
    var o = D.outcomes;
    function combo(key, reels) {
      return '<div class="combo combo-' + key + '"><div class="mini-reels">' + reels.map(function (r) { return '<span class="sym sym-' + symClass(r) + '">' + r + '</span>'; }).join('') + '</div>' +
        '<div><b>' + esc(o[key].label) + ' ' + esc(o[key].short) + '</b><p>' + esc(o[key].text) + '</p></div></div>';
    }
    return '<ol class="rules">' +
      '<li><span class="rn">01</span><div><b>Автомат</b><p>Перед каждым вопросом ведущая дёргает рычаг — комбинация задаёт ставку раунда.</p></div></li>' +
      '<li><span class="rn">02</span><div><b>Вопрос</b><p>' + D.timerSeconds + ' секунд на обсуждение. Три варианта — три масти.</p></div></li>' +
      '<li><span class="rn">03</span><div><b>Ставка</b><p>По сигналу команда поднимает две карточки: ответ (1 / 2 / 3) и ставку (100 / 300 / 500).</p></div></li>' +
      '<li><span class="rn">04</span><div><b>Ва-банк</b><p>В финале на кону все фишки: угадали — ×2, ошиблись — половина сгорает.</p></div></li>' +
      '</ol>' +
      '<div class="combos">' + combo('jackpot', o.jackpot.reels) + combo('x2', o.x2.reels) + combo('bankrupt', o.bankrupt.reels) + combo('x1', ['♣', '♦', '7']) + '</div>';
  }

  screens.rules = function () {
    return '<section class="screen rules-screen">' +
      '<h2 class="h-serif">Правила <em>заведения</em></h2>' + rulesBody() +
      '<div class="actions">' + primary('Делайте ваши ставки →', 'to-spin') + '</div></section>';
  };

  function symClass(s) {
    return { '♠': 'spade', '♥': 'heart', '♦': 'diamond', '♣': 'club', '7': 'seven', '★': 'star' }[s] || 'x';
  }

  screens.spin = function () {
    var q = D.questions[state.round];
    var c = D.categories[q.cat];
    var done = !!state.outcome;
    var reels = state.reels || ['♠', '♥', '♦'];
    var o = done ? D.outcomes[state.outcome] : null;
    return '<section class="screen spin">' +
      '<div class="spin-head"><p class="eyebrow">Раунд ' + (state.round + 1) + ' из ' + D.questions.length + '</p>' +
      '<h2 class="h-serif">' + esc(c.name) + '</h2><p class="small">' + esc(c.sub) + '</p></div>' +
      '<div class="slot-wrap">' +
      '<div class="slot' + (done ? ' done done-' + state.outcome : '') + '" id="slot">' +
      '<div class="slot-top"><span>Клиент</span><i>в центре</i></div>' +
      '<div class="slot-window">' + [0, 1, 2].map(function (k) {
        return '<div class="reel"><div class="strip" id="strip' + k + '"><span class="sym sym-' + symClass(reels[k]) + '">' + reels[k] + '</span></div></div>';
      }).join('') + '<div class="payline" aria-hidden="true"></div></div>' +
      '<div class="slot-panel"><span class="key"></span><span class="key"></span><span class="key"></span><span class="key"></span><span class="knob"></span><button class="spin-btn" type="button" data-action="pull" aria-label="Крутить"></button></div>' +
      '<div class="slot-tray"><span></span></div>' +
      '</div>' +
      '<button class="lever' + (done ? ' used' : '') + '" type="button" data-action="pull" aria-label="Дёрнуть рычаг" id="lever"><span class="lever-rod"></span><span class="lever-ball"></span></button>' +
      '</div>' +
      '<div class="outcome' + (done ? ' show' : '') + '" id="outcome">' +
      (done ? '<p class="outcome-label">' + esc(o.label) + '</p><p class="outcome-mult">' + esc(o.short) + '</p><p class="small">' + esc(o.text) + '</p>' : '<p class="small">Дёрните рычаг или нажмите Enter</p>') +
      '</div>' +
      '<div class="actions">' + (done ? primary('К вопросу →', 'to-question') : primary('Крутить', 'pull')) + '</div>' +
      '</section>';
  };

  function timerHTML() {
    return '<div class="timer" id="timer"><div class="timer-bar"><i id="timerFill"></i></div><span id="timerNum">' + state.timerSeconds + '</span></div>';
  }

  screens.question = function () {
    var q = D.questions[state.round];
    var c = D.categories[q.cat];
    return '<section class="screen question">' +
      '<div class="q-meta"><span class="tag">' + esc(c.name) + '</span>' + outcomeBadge() + '</div>' +
      '<h2 class="q-text">' + esc(q.q) + '</h2>' +
      '<div class="cards">' + q.options.map(function (t, i) { return cardHTML(i, t, 'deal d' + i); }).join('') + '</div>' +
      timerHTML() +
      '<div class="actions"><button class="btn btn-ghost" type="button" data-action="pause">Пауза · пробел</button>' + primary('Ставки сделаны →', 'to-bets') + '</div>' +
      '</section>';
  };

  function betRow(i, isFinal) {
    var t = state.teams[i];
    var b = isFinal ? null : state.bets[i];
    var pick = isFinal ? state.finalPicks[i] : b.answer;
    var opts = isFinal ? D.final.options : D.questions[state.round].options;
    var html = '<div class="bet-row" data-team="' + i + '">' +
      '<div class="bet-team"><span class="score-chip" style="--h:' + (i * 57) + '"></span><b>' + esc(t.name) + '</b><small>' + fmt(t.chips) + ' фишек</small></div>' +
      '<div class="bet-answers" role="group" aria-label="Ответ команды">' +
      opts.map(function (_, k) {
        return '<button type="button" class="ans ' + suitClass(k) + (pick === k ? ' on' : '') + '" data-action="' + (isFinal ? 'fpick' : 'pick') + '" data-team="' + i + '" data-v="' + k + '">' +
          (k + 1) + '<i>' + SUITS[k] + '</i>' + (isFinal ? '<em>' + (k === 0 ? 'больше' : 'меньше') + '</em>' : '') + '</button>';
      }).join('') + '</div>';
    if (!isFinal) {
      var eff = effectiveBet(t, b.bet);
      var note = t.chips <= 0 ? 'фишка надежды' : (eff < b.bet ? 'ва-банк ' + fmt(eff) : '');
      html += '<div class="bet-chips" role="group" aria-label="Ставка команды">' +
        D.bets.map(function (v) {
          return '<button type="button" class="chip-btn' + (b.bet === v ? ' on' : '') + '" data-action="bet" data-team="' + i + '" data-v="' + v + '">' + chipHTML(v, v === 100 ? 'black' : v === 300 ? 'cream' : 'red') + '</button>';
        }).join('') + '<span class="bet-note">' + note + '</span></div>';
    } else {
      html += '<div class="bet-allin">На кону: <b>' + fmt(t.chips) + '</b></div>';
    }
    return html + '</div>';
  }

  screens.bets = function () {
    var ready = state.bets.filter(function (b) { return b.answer != null; }).length;
    return '<section class="screen bets">' +
      '<div class="q-meta"><span class="tag">Приём ставок</span>' + outcomeBadge() + '</div>' +
      '<h2 class="h-serif small-h">Крупье, <em>огласите ставки</em></h2>' +
      '<div class="felt panel bet-list">' + state.teams.map(function (_, i) { return betRow(i, false); }).join('') + '</div>' +
      '<div class="actions"><span class="small">Ответили: ' + ready + ' из ' + state.teams.length + '. Кто не поднял карточку — пропускает раунд.</span>' +
      primary('Открыть ответ →', 'reveal') + '</div></section>';
  };

  screens.reveal = function () {
    var q = D.questions[state.round];
    var last = state.round === D.questions.length - 1;
    var res = state.deltas;
    return '<section class="screen reveal">' +
      '<div class="q-meta"><span class="tag">Ответ</span>' + outcomeBadge() + '</div>' +
      '<h2 class="q-text sm">' + esc(q.q) + '</h2>' +
      '<div class="cards">' + q.options.map(function (t, i) { return cardHTML(i, t, i === q.correct ? 'win flip' : 'dim'); }).join('') + '</div>' +
      '<p class="why">' + esc(q.why) + '</p>' +
      '<div class="results-line">' + state.teams.map(function (t, i) {
        var r = res[i] || { delta: 0, status: 'skip' };
        var sign = r.delta > 0 ? '+' : r.delta < 0 ? '−' : '';
        return '<div class="res res-' + r.status + '"><span>' + esc(t.name) + '</span><b>' + (r.status === 'skip' ? 'пас' : sign + fmt(Math.abs(r.delta))) + '</b></div>';
      }).join('') + '</div>' +
      '<div class="actions">' + primary(last ? 'Финал: ва-банк →' : 'Следующий раунд →', last ? 'to-final' : 'next') + '</div></section>';
  };

  screens.finalIntro = function () {
    var f = D.final;
    return '<section class="screen final-intro">' +
      '<p class="eyebrow">Финальный раунд</p>' +
      '<h2 class="allin">Ва-банк</h2>' +
      '<p class="final-lead">' + esc(f.lead) + '</p>' +
      '<h3 class="q-text">' + esc(f.q) + '</h3>' +
      '<div class="cards two">' + f.options.map(function (t, i) { return cardHTML(i, t, 'deal d' + i); }).join('') + '</div>' +
      '<p class="small center">На кону все фишки. Угадали — ×' + f.winMult + ', ошиблись — половина сгорает.</p>' +
      timerHTML() +
      '<div class="actions"><button class="btn btn-ghost" type="button" data-action="pause">Пауза · пробел</button>' + primary('Ставки сделаны →', 'to-final-bets') + '</div></section>';
  };

  screens.finalBets = function () {
    return '<section class="screen bets">' +
      '<div class="q-meta"><span class="tag">Ва-банк</span></div>' +
      '<h2 class="h-serif small-h">Больше <em>или меньше?</em></h2>' +
      '<div class="felt panel bet-list">' + state.teams.map(function (_, i) { return betRow(i, true); }).join('') + '</div>' +
      '<div class="actions">' + primary('Открыть карты →', 'final-reveal') + '</div></section>';
  };

  screens.finalReveal = function () {
    var f = D.final;
    return '<section class="screen final-reveal">' +
      '<div class="gap-viz">' +
      '<div class="gap-col"><div class="gap-bar company"><i style="--v:80"></i></div><b>80%</b><span>компаний уверены</span></div>' +
      '<div class="gap-col"><div class="gap-bar client"><i id="clientBar" style="--v:0"></i></div><b class="gap-num" id="gapNum">?</b><span>клиентов согласны</span></div>' +
      '</div>' +
      '<p class="why" id="finalWhy" hidden>' + esc(f.why) + '</p>' +
      '<div class="results-line" id="finalRes" hidden>' + state.teams.map(function (t, i) {
        var r = state.deltas[i] || { delta: 0, status: 'skip' };
        var sign = r.delta > 0 ? '+' : r.delta < 0 ? '−' : '';
        return '<div class="res res-' + r.status + '"><span>' + esc(t.name) + '</span><b>' + (r.status === 'skip' ? 'пас' : sign + fmt(Math.abs(r.delta))) + '</b></div>';
      }).join('') + '</div>' +
      '<div class="actions">' + primary('Итоги →', 'results', 'disabled id="toResults"') + '</div></section>';
  };

  screens.results = function () {
    var r = ranking();
    var podium = r.slice(0, 3);
    var order = podium.length === 3 ? [podium[1], podium[0], podium[2]] : podium;
    return '<section class="screen results">' +
      '<p class="eyebrow">Касса закрыта</p>' +
      '<h2 class="h-serif">Итоги <em>вечера</em></h2>' +
      '<div class="podium">' + order.map(function (p) {
        return '<div class="pod pod-' + p.place + '"><span class="pod-place">' + p.place + '</span>' +
          chipHTML(fmt(p.chips), p.place === 1 ? 'red xl' : p.place === 2 ? 'cream lg' : 'black lg') +
          '<b>' + esc(p.name) + '</b><small>' + p.points + ' ' + plural(p.points, 'балл', 'балла', 'баллов') + ' в рейтинг</small></div>';
      }).join('') + '</div>' +
      '<table class="table"><thead><tr><th>Место</th><th>Команда</th><th>Фишки</th><th>Баллы рейтинга</th></tr></thead><tbody>' +
      r.map(function (p) { return '<tr><td>' + p.place + '</td><td>' + esc(p.name) + '</td><td>' + fmt(p.chips) + '</td><td><b>' + p.points + '</b></td></tr>'; }).join('') +
      '</tbody></table>' +
      '<p class="takeaway">Опытоцентричность — не слоган, а система. Спасибо за игру!</p>' +
      '<div class="actions"><button class="btn btn-ghost" type="button" data-action="new">Новая игра</button>' + primary('На главную', 'home') + '</div></section>';
  };

  function plural(n, a, b, c) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return a;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return b;
    return c;
  }

  /* ---------- рендер ---------- */
  function render(fromBack) {
    stopTimer();
    var fn = screens[state.phase] || screens.home;
    $stage.innerHTML = fn();
    $stage.className = 'stage phase-' + state.phase;
    $pill.innerHTML = roundPill();
    document.getElementById('muteBtn').classList.toggle('off', S.isMuted());
    var animate = !fromBack && (state.phase === 'reveal' || state.phase === 'results');
    renderScoreboard(animate);
    window.scrollTo(0, 0);
    if (!fromBack) afterRender();
    var p = $stage.querySelector('[data-primary]:not([disabled])');
    if (p && window.matchMedia('(hover: hover)').matches) p.focus({ preventScroll: true });
  }

  function afterRender() {
    var p = state.phase;
    if (p === 'question' || p === 'finalIntro') startTimer();
    if (p === 'reveal') {
      var anyWin = state.deltas.some(function (r) { return r.status === 'win'; });
      setTimeout(function () { anyWin ? S.win() : S.lose(); }, 250);
      if (anyWin) burst(14);
    }
    if (p === 'finalReveal') runFinalReveal();
    if (p === 'results') { S.jackpot(); rain(46); }
  }

  /* ---------- таймер ---------- */
  function startTimer() {
    var total = state.timerSeconds;
    timer = { left: total, total: total, paused: false };
    var fill = document.getElementById('timerFill');
    var num = document.getElementById('timerNum');
    var box = document.getElementById('timer');
    var last = Date.now();
    timer.id = setInterval(function () {
      var now = Date.now();
      if (!timer.paused) timer.left -= (now - last) / 1000;
      last = now;
      var left = Math.max(0, timer.left);
      if (fill) fill.style.transform = 'scaleX(' + (left / total) + ')';
      var sec = Math.ceil(left);
      if (num && num.textContent !== String(sec)) {
        num.textContent = sec;
        if (sec <= 5 && sec > 0) { S.countdown(); box.classList.add('hurry'); }
      }
      if (left <= 0) {
        clearInterval(timer.id);
        num.textContent = 'Время!';
        box.classList.add('over');
        S.buzzer();
      }
    }, 100);
  }
  function stopTimer() { if (timer && timer.id) clearInterval(timer.id); timer = null; }
  function togglePause() {
    if (!timer) return;
    timer.paused = !timer.paused;
    var box = document.getElementById('timer');
    if (box) box.classList.toggle('paused', timer.paused);
  }

  /* ---------- автомат ---------- */
  function pull() {
    if (spinning || state.outcome) return;
    spinning = true;
    S.unlock();
    var key = state.deck[state.round % state.deck.length];
    var target = reelsFor(key);
    var lever = document.getElementById('lever');
    if (lever) lever.classList.add('pulled');
    S.lever();
    var slot = document.getElementById('slot');
    slot.classList.add('spinning');

    var stops = 0;
    var tickId = setInterval(S.tick, 90);
    [0, 1, 2].forEach(function (k) {
      var strip = document.getElementById('strip' + k);
      var count = 18 + k * 7;
      var html = '';
      var first = strip.textContent;
      html += '<span class="sym sym-' + symClass(first) + '">' + first + '</span>';
      for (var i = 0; i < count; i++) {
        var s = REEL_SYMBOLS[Math.floor(Math.random() * REEL_SYMBOLS.length)];
        html += '<span class="sym sym-' + symClass(s) + '">' + s + '</span>';
      }
      html += '<span class="sym sym-' + symClass(target[k]) + '">' + target[k] + '</span>';
      strip.innerHTML = html;
      strip.style.transition = 'none';
      strip.style.transform = 'translateY(0)';
      void strip.offsetHeight;
      var dur = 1.3 + k * 0.55;
      strip.style.transition = 'transform ' + dur + 's cubic-bezier(.15,.65,.2,1.04)';
      strip.style.transform = 'translateY(calc(-' + (count + 1) + ' * var(--sym-h)))';
      setTimeout(function () {
        S.reelStop();
        stops++;
        if (stops === 3) {
          clearInterval(tickId);
          finishSpin(key, target);
        }
      }, dur * 1000);
    });
  }

  function finishSpin(key, target) {
    history.push(clone(state));
    state.outcome = key;
    state.reels = target;
    save();
    spinning = false;
    setTimeout(function () {
      if (key === 'jackpot') { S.jackpot(); rain(30); }
      else if (key === 'x2') { S.win(); burst(12); }
      else if (key === 'bankrupt') { S.bankrupt(); }
      else { S.chip(0); }
      render(true);
      var slot = document.getElementById('slot');
      if (slot) slot.classList.add('flash');
    }, 250);
  }

  /* ---------- финал ---------- */
  function runFinalReveal() {
    S.drum();
    var num = document.getElementById('gapNum');
    var bar = document.getElementById('clientBar');
    setTimeout(function () {
      var target = D.final.answer;
      var start = performance.now();
      function step(now) {
        var k = Math.min(1, (now - start) / 900);
        var v = Math.round(target * k);
        num.textContent = v + '%';
        bar.style.setProperty('--v', v);
        if (k < 1) requestAnimationFrame(step);
        else {
          num.classList.add('boom');
          S.bankrupt();
          setTimeout(function () {
            document.getElementById('finalWhy').hidden = false;
            document.getElementById('finalRes').hidden = false;
            document.getElementById('toResults').disabled = false;
            document.getElementById('toResults').focus({ preventScroll: true });
            renderScoreboard(true);
            S.win();
          }, 700);
        }
      }
      requestAnimationFrame(step);
    }, 1100);
  }

  /* ---------- эффекты ---------- */
  function rain(n) {
    var syms = ['♠', '♥', '♦', '♣'];
    for (var i = 0; i < n; i++) {
      var el = document.createElement('span');
      var isChip = Math.random() < 0.55;
      el.className = 'drop ' + (isChip ? 'drop-chip c' + (i % 3) : 'drop-suit ' + (i % 2 ? 'red' : 'cream'));
      if (!isChip) el.textContent = syms[i % 4];
      el.style.left = (Math.random() * 100) + 'vw';
      el.style.animationDelay = (Math.random() * 0.9) + 's';
      el.style.animationDuration = (2.2 + Math.random() * 1.8) + 's';
      el.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
      el.style.setProperty('--s', (0.6 + Math.random() * 0.9).toFixed(2));
      $fx.appendChild(el);
      setTimeout(function (x) { return function () { x.remove(); }; }(el), 5000);
    }
  }
  function burst(n) {
    for (var i = 0; i < n; i++) {
      var el = document.createElement('span');
      el.className = 'spark c' + (i % 3);
      var a = (Math.PI * 2 * i) / n;
      el.style.setProperty('--x', Math.cos(a) * (120 + Math.random() * 140) + 'px');
      el.style.setProperty('--y', Math.sin(a) * (90 + Math.random() * 120) + 'px');
      $fx.appendChild(el);
      setTimeout(function (x) { return function () { x.remove(); }; }(el), 1400);
    }
  }

  /* ---------- модальное окно ---------- */
  function openModal(html) {
    $modal.innerHTML = '<div class="modal-box felt" role="dialog" aria-modal="true">' + html + '</div>';
    $modal.hidden = false;
    var b = $modal.querySelector('button');
    if (b) b.focus();
  }
  function closeModal() { $modal.hidden = true; $modal.innerHTML = ''; }

  /* ---------- действия ---------- */
  var actions = {
    home: function () { closeModal(); stopTimer(); renderHome(); },
    resume: function () { var s = load(); if (s) { state = s; history = []; render(true); } },
    'new': function () { closeModal(); var names = state.names, count = state.teamCount, t = state.timerSeconds; state = freshState(); state.names = names; state.teamCount = count; state.timerSeconds = t; history = []; shown = {}; go('setup'); },
    howto: function () {
      openModal('<h2 class="h-serif">Как <em>играть</em></h2>' + rulesBody() +
        '<div class="actions"><a class="btn btn-ghost" href="print.html" target="_blank" rel="noopener">Карточки для печати</a><button class="btn btn-primary" type="button" data-action="close">Понятно</button></div>');
    },
    close: closeModal,
    'teams-': function () { state.teamCount = Math.max(2, state.teamCount - 1); S.click(); save(); rerenderKeepScroll(); },
    'teams+': function () { state.teamCount = Math.min(6, state.teamCount + 1); S.click(); save(); rerenderKeepScroll(); },
    timer: function (el) { state.timerSeconds = +el.dataset.v; S.click(); save(); rerenderKeepScroll(); },
    start: function () {
      go('rules', function (s) {
        s.teams = [];
        for (var i = 0; i < s.teamCount; i++) s.teams.push({ name: (s.names[i] || ('Команда ' + (i + 1))).trim() || ('Команда ' + (i + 1)), chips: D.startChips });
        s.round = 0; s.outcome = null; s.reels = null; s.deck = shuffle(D.outcomeDeck); s.startedAt = Date.now();
        shown = {};
      });
    },
    'to-spin': function () { go('spin'); },
    pull: pull,
    'to-question': function () { go('question'); },
    pause: togglePause,
    'to-bets': function () {
      go('bets', function (s) {
        s.bets = s.teams.map(function (_, i) { var prev = s.bets[i]; return { answer: null, bet: prev && prev.bet ? prev.bet : 100 }; });
      });
    },
    pick: function (el) { var i = +el.dataset.team, v = +el.dataset.v; var b = state.bets[i]; b.answer = b.answer === v ? null : v; S.click(); save(); rerenderKeepScroll(); },
    bet: function (el) { var i = +el.dataset.team; state.bets[i].bet = +el.dataset.v; S.chip(1); save(); rerenderKeepScroll(); },
    reveal: function () {
      go('reveal', function (s) {
        s.deltas = s.teams.map(function (_, i) { return roundResult(i); });
        s.teams.forEach(function (t, i) { t.chips = Math.max(0, t.chips + s.deltas[i].delta); });
      });
    },
    next: function () { go('spin', function (s) { s.round++; s.outcome = null; s.reels = null; s.bets = s.bets.map(function (b) { return { answer: null, bet: b.bet }; }); }); },
    'to-final': function () { go('finalIntro', function (s) { s.outcome = null; s.finalPicks = s.teams.map(function () { return null; }); }); },
    'to-final-bets': function () { go('finalBets'); },
    fpick: function (el) { var i = +el.dataset.team, v = +el.dataset.v; state.finalPicks[i] = state.finalPicks[i] === v ? null : v; S.click(); save(); rerenderKeepScroll(); },
    'final-reveal': function () {
      go('finalReveal', function (s) {
        s.deltas = s.teams.map(function (_, i) { return finalResult(i); });
        s.teams.forEach(function (t, i) { t.chips = Math.max(0, t.chips + s.deltas[i].delta); });
      });
      // табло обновим после того, как цифра откроется
      state.teams.forEach(function (t, i) { var el = $score.querySelector('[data-i="' + i + '"] .score-val'); if (el) el.textContent = fmt(t.chips - state.deltas[i].delta); shown[i] = t.chips - state.deltas[i].delta; });
    },
    results: function () { go('results'); },
    back: back,
    mute: function () { S.toggle(); document.getElementById('muteBtn').classList.toggle('off', S.isMuted()); },
    fullscreen: function () {
      var d = document;
      if (!d.fullscreenElement) { (d.documentElement.requestFullscreen || function () {}).call(d.documentElement); }
      else if (d.exitFullscreen) d.exitFullscreen();
    }
  };

  function renderHome() {
    var cur = state;
    state = clone(cur);
    state.phase = 'home';
    $stage.innerHTML = screens.home();
    $stage.className = 'stage phase-home';
    renderScoreboard(false);
    state = cur;
    var p = $stage.querySelector('[data-primary]');
    if (p && window.matchMedia('(hover: hover)').matches) p.focus({ preventScroll: true });
  }

  function rerenderKeepScroll() {
    var y = window.scrollY;
    var fn = screens[state.phase];
    $stage.innerHTML = fn();
    var sc = $stage.querySelector('.screen');
    if (sc) sc.classList.add('static');
    window.scrollTo(0, y);
  }

  /* ---------- события ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    S.unlock();
    var a = actions[el.dataset.action];
    if (a) { e.preventDefault(); a(el); }
  });

  $modal.addEventListener('click', function (e) { if (e.target === $modal) closeModal(); });

  document.addEventListener('input', function (e) {
    var i = e.target.dataset && e.target.dataset.name;
    if (i != null) { state.names[+i] = e.target.value; save(); }
  });

  document.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea';
    if (!$modal.hidden && e.key === 'Escape') { closeModal(); return; }
    if (typing && e.key !== 'Enter') return;
    if (e.key === 'Enter' || e.key === 'ArrowRight') {
      if (e.target.matches && e.target.matches('button:not([data-primary]), a') && e.key === 'Enter') return;
      var p = $stage.querySelector('[data-primary]:not([disabled])');
      if (p && $modal.hidden) { e.preventDefault(); p.click(); }
    } else if (e.key === ' ') {
      if (state.phase === 'spin' && !state.outcome) { e.preventDefault(); pull(); }
      else if (timer) { e.preventDefault(); togglePause(); }
    } else if (e.key === 'ArrowLeft' || e.key === 'Backspace') {
      if (state.phase !== 'home' && state.phase !== 'setup') { e.preventDefault(); back(); }
    } else if (e.key === 'm' || e.key === 'M' || e.key === 'ь' || e.key === 'Ь') {
      actions.mute();
    } else if (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А') {
      actions.fullscreen();
    }
  });

  /* ---------- старт ---------- */
  var saved = load();
  state = freshState();
  if (saved) { state.names = saved.names || state.names; state.teamCount = saved.teamCount || 4; state.timerSeconds = saved.timerSeconds || D.timerSeconds; }
  render(true);
  if (saved && saved.teams && saved.teams.length) { /* сохранённую игру можно продолжить с главного экрана */ }
})();

// BotArena app wiring: Arena (live duel), Replay, Leaderboard, Compare, Developer.
// Every screen is driven by the real duel engine in duel-engine.js — the arena
// steps through the same log the replay reopens and the exporter serialises.
(function () {
  'use strict';
  var engine = window.BotArenaEngine;
  var botsApi = window.BotArenaBots;
  var logApi = window.BotArenaLog;
  var leagueApi = window.BotArenaLeague;

  var bots = botsApi.BUILT_IN_BOTS.slice();
  var history = []; // finished duels this session: {duel, hash}

  function $(id) { return document.getElementById(id); }
  function esc(text) {
    return String(text).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function botById(id) { return botsApi.findBotById(bots, id); }
  function botNamesById(duel) {
    var names = {};
    names[duel.botA.id] = duel.botA.name;
    names[duel.botB.id] = duel.botB.name;
    return names;
  }
  function fmt1(n) { return (Math.round(n * 10) / 10).toFixed(1); }
  function signed1(n) { return (n > 0 ? '+' : '') + fmt1(n); }

  // --- Tabs ---------------------------------------------------------------------
  function showScreen(name) {
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.screen === name);
    });
    document.querySelectorAll('.screen').forEach(function (s) {
      s.classList.toggle('active', s.id === 'screen-' + name);
    });
  }
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { showScreen(b.dataset.screen); });
  });
  $('gotoDeveloper').addEventListener('click', function () { showScreen('developer'); });

  // --- Bot pickers ----------------------------------------------------------------
  var pickerIds = ['arenaBotA', 'arenaBotB', 'replayBotA', 'replayBotB', 'compareX', 'compareY'];
  function fillPickers(keep) {
    pickerIds.forEach(function (id) {
      var sel = $(id);
      var value = keep && keep[id] ? keep[id] : sel.value;
      sel.innerHTML = bots.map(function (b) {
        return '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>';
      }).join('');
      if (botById(value)) sel.value = value;
    });
  }

  // --- Arena ----------------------------------------------------------------------
  var arena = { duel: null, hash: '', step: 0, timer: null };

  function capacityBar(capacityLeft, spentThisOrder) {
    var cells = '';
    for (var i = 0; i < engine.START_CAPACITY; i++) {
      var cls = '';
      if (i < capacityLeft) cls = 'on';
      else if (i < capacityLeft + spentThisOrder) cls = 'spent';
      cells += '<i class="' + cls + '"></i>';
    }
    return '<div class="capbar">' + cells + '</div>';
  }

  function renderBotPanel(el, duel, entry, botId, seat) {
    var bot = botById(botId) || { name: botId, tagline: '', color: '#888' };
    var bidInfo = entry ? entry.bids[botId] : null;
    var isWinner = entry && entry.winnerBotId === botId;
    var capacity = entry ? entry.capacityAfter[botId] : engine.START_CAPACITY;
    var spent = isWinner ? entry.size : 0;
    var total = entry ? entry.totalAfter[botId] : 0;
    var bidHtml;
    if (!entry) {
      bidHtml = '<div><div class="bidk">SEALED BID</div><div class="bidv">···</div></div>' +
        '<div class="bidnote">waiting for the first order</div>';
    } else if (bidInfo.bid === null) {
      bidHtml = '<div><div class="bidk">SEALED BID REVEALED</div><div class="bidv">PASS</div></div>' +
        '<div class="bidnote">sat this order out</div>';
    } else {
      var note = bidInfo.valid
        ? '<span class="ok">valid</span> · cost ' + entry.cost + ' · ceiling ' + entry.ceiling
        : '<span class="no">invalid</span> · ' + esc(bidInfo.reason);
      if (isWinner) note += '<br>wins the order, earns <b>+' + entry.profit + ' pts</b>';
      bidHtml = '<div><div class="bidk">SEALED BID REVEALED</div><div class="bidv">' + bidInfo.bid + '</div></div>' +
        '<div class="bidnote">' + note + '</div>';
    }
    el.style.setProperty('--botcolor', bot.color);
    el.innerHTML =
      '<div class="seat">SEAT ' + seat + (seat === 1 ? ' · <span class="tie">wins equal bids</span>' : '') + '</div>' +
      '<div class="botname">' + esc(bot.name) + '</div>' +
      '<div class="bottag">' + esc(bot.tagline) + '</div>' +
      '<div class="scorerow"><div class="score">' + total + '</div>' +
      '<div class="scorelabel">TOTAL<br>POINTS</div>' +
      (isWinner ? '<div class="profitflash">+' + entry.profit + '</div>' : '') + '</div>' +
      '<div class="caprow"><div class="caplabel"><span>CAPACITY LEFT</span><span>' + capacity +
      ' / ' + engine.START_CAPACITY + (spent ? ' (−' + spent + ' this order)' : '') + '</span></div>' +
      capacityBar(capacity, spent) + '</div>' +
      '<div class="bidcard' + (entry ? ' revealed' : '') + (isWinner ? ' winner' : '') + '">' + bidHtml + '</div>';
  }

  function renderArena() {
    var duel = arena.duel;
    if (!duel) return;
    var entry = arena.step > 0 ? duel.entries[arena.step - 1] : null;
    var names = botNamesById(duel);
    $('arenaSeedEcho').textContent = duel.seed;
    $('arenaHash').textContent = '#' + arena.hash;

    // Left panel is always bot A, right panel bot B; seats swap in playing 2.
    var seatOfA = entry ? (entry.seat1BotId === duel.botA.id ? 1 : 2) : 1;
    renderBotPanel($('panelLeft'), duel, entry, duel.botA.id, seatOfA);
    renderBotPanel($('panelRight'), duel, entry, duel.botB.id, seatOfA === 1 ? 2 : 1);
    document.querySelectorAll('.bidcard').forEach(function (c) { c.classList.add('pop'); });

    var card = $('orderCard');
    if (!entry) {
      card.innerHTML = '<div class="playing">READY</div>' +
        '<div class="orderno">30<small> orders ×2</small></div>' +
        '<div class="whywon">Press <b>Play duel</b> or step forward. Both bots hand in a sealed bid ' +
        'on every order; the lowest valid bid wins it.</div>' +
        '<div class="winnerbanner"></div>';
    } else {
      var pips = '';
      for (var i = 0; i < 5; i++) pips += '<i class="' + (i < entry.size ? '' : 'off') + '"></i>';
      var finished = arena.step >= duel.entries.length;
      var banner = '';
      if (finished) {
        banner = duel.winnerBotId === null
          ? '<div class="winnerbanner draw">DUEL DRAWN ' + duel.totals[duel.botA.id] + '–' + duel.totals[duel.botB.id] + '</div>'
          : '<div class="winnerbanner">🏆 ' + esc(names[duel.winnerBotId]) + ' WINS THE DUEL ' +
            duel.totals[duel.botA.id] + '–' + duel.totals[duel.botB.id] + '</div>';
      } else if (entry.winnerBotId) {
        banner = '<div class="winnerbanner">' + esc(names[entry.winnerBotId]) + ' takes it · +' + entry.profit + ' pts</div>';
      } else {
        banner = '<div class="winnerbanner draw">Nobody takes this order</div>';
      }
      card.innerHTML =
        '<div class="playing">PLAYING ' + entry.playing + ' OF 2 · SEATS ' +
        (entry.playing === 1 ? 'AS DRAWN' : 'SWAPPED') + '</div>' +
        '<div class="orderno">Order ' + (entry.orderIndex + 1) + '<small> / 30</small></div>' +
        '<div class="pips">' + pips + '</div>' +
        '<div class="orderfacts"><span>size <b>' + entry.size + '</b></span>' +
        '<span>ceiling <b>' + entry.ceiling + ' pts</b></span>' +
        '<span>cost <b>' + entry.cost + ' pts</b></span></div>' +
        '<div class="whywon">' + esc(logApi.whyOrderWasWonOrLost(entry, names)) + '</div>' + banner;
    }

    // Order queue for the current playing.
    var playing = entry ? entry.playing : 1;
    var queue = '<span class="qlabel">PLAYING ' + playing + '</span>';
    duel.entries.forEach(function (e, idx) {
      if (e.playing !== playing) return;
      var style = '';
      if (idx < arena.step && e.winnerBotId) {
        var winnerBot = botById(e.winnerBotId);
        style = ' style="background:' + (winnerBot ? winnerBot.color : '#888') + '"';
      }
      queue += '<i class="' + (idx === arena.step - 1 ? 'now' : '') + '"' + style +
        ' title="Order ' + (e.orderIndex + 1) + '"></i>';
    });
    $('orderQueue').innerHTML = queue;

    $('duelProgress').style.width = Math.round(arena.step / duel.entries.length * 100) + '%';
    $('stepLabel').textContent = 'step ' + arena.step + ' / ' + duel.entries.length +
      (arena.step >= duel.entries.length ? ' · ' + engine.duelSummaryLine(duel) : '');
    $('stepBack').disabled = arena.step <= 0;
    $('stepFwd').disabled = arena.step >= duel.entries.length;
  }

  function stopArenaTimer() {
    if (arena.timer) { clearInterval(arena.timer); arena.timer = null; }
    $('playPause').textContent = '▶ Play duel';
  }

  function newArenaDuel(stepTo) {
    stopArenaTimer();
    var a = botById($('arenaBotA').value);
    var b = botById($('arenaBotB').value);
    var seed = $('arenaSeed').value.trim() || '4217';
    arena.duel = engine.runDuel(a, b, seed);
    arena.hash = logApi.hashDuelLog(arena.duel);
    arena.step = Math.min(stepTo || 0, arena.duel.entries.length);
    renderArena();
    renderHistory();
  }

  function recordHistoryIfFinished() {
    if (!arena.duel || arena.step < arena.duel.entries.length) return;
    var exists = history.some(function (h) { return h.hash === arena.hash; });
    if (!exists) {
      history.unshift({ duel: arena.duel, hash: arena.hash });
      history = history.slice(0, 6);
      renderHistory();
    }
  }

  function renderHistory() {
    var el = $('duelHistory');
    if (!history.length) {
      el.innerHTML = '<span class="hlabel">FINISHED DUELS</span>' +
        '<span style="color:var(--dim); font-size:13px">play a duel to the end — it lands here, ' +
        'click to replay it from its seed</span>';
      return;
    }
    el.innerHTML = '<span class="hlabel">FINISHED DUELS</span>' + history.map(function (h, i) {
      return '<button class="chip" data-history="' + i + '">' + esc(engine.duelSummaryLine(h.duel)) +
        ' · seed ' + esc(h.duel.seed) + ' · #' + h.hash + '</button>';
    }).join('');
    el.querySelectorAll('[data-history]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var h = history[Number(chip.dataset.history)];
        openReplay(h.duel, 0);
        showScreen('replay');
      });
    });
  }

  $('arenaNew').addEventListener('click', function () { newArenaDuel(0); });
  $('arenaBotA').addEventListener('change', function () { newArenaDuel(0); });
  $('arenaBotB').addEventListener('change', function () { newArenaDuel(0); });
  $('stepFwd').addEventListener('click', function () {
    stopArenaTimer();
    arena.step = Math.min(arena.duel.entries.length, arena.step + 1);
    renderArena(); recordHistoryIfFinished();
  });
  $('stepBack').addEventListener('click', function () {
    stopArenaTimer();
    arena.step = Math.max(0, arena.step - 1);
    renderArena();
  });
  $('restart').addEventListener('click', function () { stopArenaTimer(); arena.step = 0; renderArena(); });
  $('playPause').addEventListener('click', function () {
    if (arena.timer) { stopArenaTimer(); return; }
    if (arena.step >= arena.duel.entries.length) arena.step = 0;
    $('playPause').textContent = '⏸ Pause';
    arena.timer = setInterval(function () {
      arena.step++;
      renderArena();
      if (arena.step >= arena.duel.entries.length) { stopArenaTimer(); recordHistoryIfFinished(); }
    }, Number($('speed').value));
  });
  $('speed').addEventListener('change', function () {
    if (arena.timer) { $('playPause').click(); $('playPause').click(); }
  });

  $('rulesStrip').innerHTML =
    '<b>The duel:</b> 30 delivery orders (size 1–5, ceiling 8–28 pts), each bot starts with ' +
    '<b>24 capacity</b>. Both hand in a <b>sealed bid</b> — valid only above cost ' +
    '(<b>3 pts/unit</b>), at or below the ceiling, with capacity to spare. <b>Lowest valid bid wins</b>; ' +
    'equal bids go to <b>Seat 1</b> (fixed). Winner spends the capacity, earns <b>bid − cost</b>. ' +
    'Then the same 30 orders replay with <b>seats swapped</b> — higher total wins, equal totals draw.';

  // --- Replay ---------------------------------------------------------------------
  var replay = { duel: null, hash: '', step: 0, timer: null };

  function openReplay(duel, stepTo) {
    stopReplayTimer();
    replay.duel = duel;
    replay.hash = logApi.hashDuelLog(duel);
    replay.step = Math.max(0, Math.min(stepTo || 0, duel.entries.length - 1));
    $('replayBotA').value = duel.botA.id;
    $('replayBotB').value = duel.botB.id;
    $('replaySeed').value = duel.seed;
    renderReplay();
  }

  function renderReplay() {
    var duel = replay.duel;
    if (!duel) return;
    var entry = duel.entries[replay.step];
    var names = botNamesById(duel);
    $('replaySeedEcho').textContent = duel.seed;
    $('replayHash').textContent = '#' + replay.hash;
    $('replaySlider').value = replay.step;
    $('replayStepLabel').textContent = 'order ' + (replay.step + 1) + ' / 60 · playing ' + entry.playing +
      ' · ' + engine.duelSummaryLine(duel);

    $('replayWhy').innerHTML = '<b>Playing ' + entry.playing + ', order ' + (entry.orderIndex + 1) +
      ':</b> ' + esc(logApi.whyOrderWasWonOrLost(entry, names));

    function bidFact(botId) {
      var b = entry.bids[botId];
      var seat = entry.seat1BotId === botId ? 1 : 2;
      var value = b.bid === null ? 'PASS' : String(b.bid) + (b.valid ? '' : ' ✗');
      return '<div class="fact"><div class="k">' + esc(names[botId]).toUpperCase() +
        ' · SEAT ' + seat + ' BID</div><div class="v">' + value + '</div>' +
        '<div style="color:var(--muted); font-size:13px">' + esc(b.reason) +
        ' · capacity left ' + entry.capacityAfter[botId] +
        ' · total ' + entry.totalAfter[botId] + '</div></div>';
    }
    $('replayFacts').innerHTML =
      '<div class="fact"><div class="k">ORDER</div><div class="v">size ' + entry.size +
      ' · ceiling ' + entry.ceiling + '</div><div style="color:var(--muted); font-size:13px">' +
      'cost ' + entry.cost + ' pts (3/unit)</div></div>' +
      '<div class="fact"><div class="k">WINNER</div><div class="v">' +
      (entry.winnerBotId ? esc(names[entry.winnerBotId]) + ' +' + entry.profit : 'nobody') +
      '</div><div style="color:var(--muted); font-size:13px">' + esc(entry.why) + '</div></div>' +
      bidFact(duel.botA.id) + bidFact(duel.botB.id);

    $('replayEntries').innerHTML = duel.entries.map(function (e, idx) {
      var b1 = e.bids[e.seat1BotId];
      var b2 = e.bids[e.seat2BotId];
      var fmt = function (b) { return b.bid === null ? 'pass' : b.bid + (b.valid ? '' : '✗'); };
      return '<div data-entry="' + idx + '" class="' + (idx === replay.step ? 'now' : '') + '">' +
        'P' + e.playing + ' #' + String(e.orderIndex + 1).padStart(2, '0') +
        ' sz' + e.size + ' ceil ' + e.ceiling +
        ' · ' + esc(names[e.seat1BotId]) + ' ' + fmt(b1) +
        ' vs ' + esc(names[e.seat2BotId]) + ' ' + fmt(b2) +
        ' → ' + (e.winnerBotId ? esc(names[e.winnerBotId]) + ' +' + e.profit : 'nobody') + '</div>';
    }).join('');
    $('replayEntries').querySelectorAll('[data-entry]').forEach(function (row) {
      row.addEventListener('click', function () {
        stopReplayTimer();
        replay.step = Number(row.dataset.entry);
        renderReplay();
      });
    });
    var now = $('replayEntries').querySelector('.now');
    if (now) now.scrollIntoView({ block: 'nearest' });
  }

  function stopReplayTimer() {
    if (replay.timer) { clearInterval(replay.timer); replay.timer = null; }
    $('replayPlay').textContent = '▶ Play';
  }
  $('replayOpen').addEventListener('click', function () {
    var a = botById($('replayBotA').value);
    var b = botById($('replayBotB').value);
    openReplay(engine.runDuel(a, b, $('replaySeed').value.trim() || '4217'), 0);
  });
  $('replayPrev').addEventListener('click', function () {
    stopReplayTimer(); replay.step = Math.max(0, replay.step - 1); renderReplay();
  });
  $('replayNext').addEventListener('click', function () {
    stopReplayTimer();
    replay.step = Math.min(replay.duel.entries.length - 1, replay.step + 1);
    renderReplay();
  });
  $('replaySlider').addEventListener('input', function () {
    stopReplayTimer(); replay.step = Number($('replaySlider').value); renderReplay();
  });
  $('replayPlay').addEventListener('click', function () {
    if (replay.timer) { stopReplayTimer(); return; }
    if (replay.step >= replay.duel.entries.length - 1) replay.step = 0;
    $('replayPlay').textContent = '⏸ Pause';
    replay.timer = setInterval(function () {
      replay.step++;
      renderReplay();
      if (replay.step >= replay.duel.entries.length - 1) stopReplayTimer();
    }, 700);
  });

  // --- Leaderboard ------------------------------------------------------------------
  function renderLeaderboard() {
    var baseSeed = $('leagueSeed').value.trim() || 'league-1';
    var league = leagueApi.roundRobinLeaderboard(engine, bots, baseSeed);
    $('leagueMeta').textContent = league.duels.length + ' duels · ' + bots.length +
      ' bots · seed “' + baseSeed + '”';
    var rows = league.standings.map(function (s, i) {
      return '<tr class="' + (i === 0 ? 'top' : '') + '"><td>' + (i + 1) + '. ' +
        '<span class="dot" style="background:' + s.color + '"></span><b>' + esc(s.name) + '</b>' +
        ' <span style="color:var(--muted); font-size:13px">' + esc(s.tagline) + '</span></td>' +
        '<td>' + s.played + '</td><td>' + s.wins + '</td><td>' + s.draws + '</td><td>' + s.losses + '</td>' +
        '<td class="pts">' + s.leaguePoints + '</td>' +
        '<td>' + fmt1(s.averageScore) + '</td><td>' + signed1(s.averageMargin) + '</td></tr>';
    }).join('');
    $('leagueTable').innerHTML = '<table><thead><tr><th>Bot</th><th>Played</th><th>W</th><th>D</th>' +
      '<th>L</th><th>League pts</th><th>Avg score</th><th>Avg margin</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>';
    var top = league.standings[0];
    $('leagueNote').innerHTML = '<b>' + esc(top.name) + '</b> leads on ' + top.leaguePoints +
      ' league points (avg score ' + fmt1(top.averageScore) + ' per duel). Every duel is the full ' +
      '30 orders played twice with seats swapped; each pair also meets in both seat orders, so no bot ' +
      'keeps the Seat-1 tie priority. Change the league seed and the whole table recomputes from the engine.';
    $('leagueDuels').innerHTML = '<div class="hlabel" style="font-size:11px; font-weight:900; ' +
      'letter-spacing:1.4px; color:var(--dim); margin-bottom:7px">ALL ' + league.duels.length +
      ' LEAGUE DUELS (BOTH SEAT ORDERS)</div><div class="duelgrid">' +
      league.duels.map(function (d) {
        return '<span>' + esc(engine.duelSummaryLine(d)) + '</span>';
      }).join('') + '</div>';
  }
  $('leagueRun').addEventListener('click', renderLeaderboard);

  // --- Version comparison -------------------------------------------------------------
  function renderCompare() {
    var x = botById($('compareX').value);
    var y = botById($('compareY').value);
    var seeds = $('compareSeeds').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!seeds.length) seeds = ['11'];
    var opponents = bots.filter(function (b) { return b.id !== x.id && b.id !== y.id; }).slice(0, 3);
    var cmp = leagueApi.compareBotVersions(engine, x, y, opponents, seeds);

    function versionCard(run, bot) {
      var t = run.totals;
      return '<div class="card vcard"><div class="vname" style="color:' + bot.color + '">' + esc(bot.name) + '</div>' +
        '<div class="vavg">' + fmt1(t.averageScore) + '</div>' +
        '<div class="vsub">avg score per duel<br>' + t.wins + 'W · ' + t.draws + 'D · ' + t.losses +
        'L over ' + t.played + ' duels<br>avg margin ' + signed1(t.averageMargin) + '</div></div>';
    }
    var delta = cmp.averageScoreDelta;
    var rows = opponents.map(function (opp, i) {
      var rx = cmp.versionX.perOpponent[i];
      var ry = cmp.versionY.perOpponent[i];
      return '<tr><td><b>vs ' + esc(opp.name) + '</b></td>' +
        '<td>' + rx.wins + 'W ' + rx.draws + 'D ' + rx.losses + 'L</td><td>' + fmt1(rx.averageScore) + '</td>' +
        '<td>' + ry.wins + 'W ' + ry.draws + 'D ' + ry.losses + 'L</td><td>' + fmt1(ry.averageScore) + '</td>' +
        '<td class="' + (ry.averageScore - rx.averageScore >= 0 ? 'pos' : 'neg') + '"><b>' +
        signed1(ry.averageScore - rx.averageScore) + '</b></td></tr>';
    }).join('');
    var changed = cmp.changedOrders.slice(0, 4).map(function (c) {
      return '<div><span class="where">vs ' + esc(c.opponentName) + ' · seed ' + esc(c.seed) +
        ' · P' + c.playing + ' order ' + (c.orderIndex + 1) + ' · size ' + c.size +
        ' ceiling ' + c.ceiling + ' cost ' + c.cost + '</span>' +
        '<span>' + esc(x.name) + ': ' + esc(c.versionXOutcome) + ' → ' + esc(y.name) + ': ' +
        esc(c.versionYOutcome) + '</span>' +
        '<span class="delta ' + (c.profitDelta >= 0 ? 'pos' : 'neg') + '">' +
        (c.profitDelta > 0 ? '+' : '') + c.profitDelta + ' pts</span></div>';
    }).join('');

    $('compareOut').innerHTML =
      '<div class="versuscards">' + versionCard(cmp.versionX, x) +
      '<div class="card deltacard"><div style="font-size:11px; letter-spacing:2px; color:var(--dim); font-weight:900">' +
      esc(y.name).toUpperCase() + ' − ' + esc(x.name).toUpperCase() + '</div>' +
      '<div class="d' + (delta < 0 ? ' neg' : '') + '">' + signed1(delta) + '</div>' +
      '<div style="color:var(--muted); font-size:13.5px">avg score per duel<br>same 3 opponents · seeds ' +
      esc(seeds.join(', ')) + '</div></div>' + versionCard(cmp.versionY, y) + '</div>' +
      '<table><thead><tr><th>Opponent (same seeds)</th><th>' + esc(x.name) + ' record</th><th>avg</th>' +
      '<th>' + esc(y.name) + ' record</th><th>avg</th><th>Δ avg</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<h3 style="margin-top:16px; font-size:18px">Orders where the result changed (' +
      cmp.changedOrders.length + ' of ' + (opponents.length * seeds.length * 60) + ', biggest swings first)</h3>' +
      '<div class="changed">' + (changed || '<div>No order changed — the versions bid identically here.</div>') + '</div>';
  }
  $('compareRun').addEventListener('click', renderCompare);
  $('compareX').addEventListener('change', renderCompare);
  $('compareY').addEventListener('change', renderCompare);

  // --- Developer ------------------------------------------------------------------------
  $('interfaceCode').innerHTML =
    '<span class="cm">// A bot is a JavaScript function. It receives the visible</span>\n' +
    '<span class="cm">// state and returns a bid, or null to pass. Bids are sealed:</span>\n' +
    '<span class="cm">// you never see the opponent\'s bid before yours is in.</span>\n' +
    '{\n' +
    '  id: \'my-bot\', name: \'MyBot\',\n' +
    '  bid(state) {\n' +
    '    <span class="cm">// state: { size, ceiling, cost, capacityLeft,</span>\n' +
    '    <span class="cm">//          ordersLeft, score, seat, playing, random }</span>\n' +
    '    if (state.capacityLeft &lt; state.size) return null;\n' +
    '    if (state.ceiling &lt;= state.cost) return null;\n' +
    '    <span class="cm">// valid only if cost &lt; bid &lt;= ceiling;</span>\n' +
    '    <span class="cm">// lowest valid bid wins, equal bids → Seat 1</span>\n' +
    '    return state.cost + 2;\n' +
    '  }\n' +
    '}';

  function syncCustomOutputs() {
    $('customShareOut').textContent = $('customShare').value + '%';
    $('customMinOut').textContent = ($('customMin').value / 10).toFixed(1);
    $('customReserveOut').textContent = $('customReserve').value;
  }
  ['customShare', 'customMin', 'customReserve'].forEach(function (id) {
    $(id).addEventListener('input', syncCustomOutputs);
  });
  syncCustomOutputs();

  $('customCreate').addEventListener('click', function () {
    var name = $('customName').value.trim() || 'MyBot v1';
    var bot = botsApi.makeCustomBotVersion(name, {
      marginShare: Number($('customShare').value) / 100,
      minMarginPerUnit: Number($('customMin').value) / 10,
      reserve: Number($('customReserve').value),
    });
    bots = bots.filter(function (b) { return b.id !== bot.id; });
    bots.push(bot);
    var keep = {};
    pickerIds.forEach(function (id) { keep[id] = $(id).value; });
    keep.compareY = bot.id;
    fillPickers(keep);
    renderLeaderboard();
    renderCompare();
    $('customStatus').className = 'status ok';
    $('customStatus').textContent = '✓ ' + bot.name + ' added — it is now in the arena, leaderboard ' +
      'and version comparison (set as Version Y). Compare it against Taktik v2 on identical seeds.';
  });

  $('exportLog').addEventListener('click', function () {
    $('logJson').value = logApi.exportDuelLogJson(arena.duel);
    $('logStatus').className = 'status ok';
    $('logStatus').textContent = '✓ Exported ' + engine.duelSummaryLine(arena.duel) +
      ' · seed ' + arena.duel.seed + ' · log hash #' + arena.hash + ' (60 entries).';
  });
  $('downloadLog').addEventListener('click', function () {
    if (!$('logJson').value) $('exportLog').click();
    var blob = new Blob([$('logJson').value], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'botarena-duel-seed-' + arena.duel.seed + '-' + arena.hash + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('importLog').addEventListener('click', function () {
    try {
      var duel = logApi.importDuelLogJson($('logJson').value);
      // Imported bots may be custom: make sure the pickers can name them.
      [duel.botA, duel.botB].forEach(function (ref) {
        if (!botById(ref.id)) {
          bots.push({ id: ref.id, name: ref.name, tagline: 'imported from duel log', color: '#9aa8cf',
            bid: function () { return null; } });
        }
      });
      fillPickers({});
      openReplay(duel, 0);
      $('logStatus').className = 'status ' + (duel.hashVerified ? 'ok' : 'err');
      $('logStatus').textContent = duel.hashVerified
        ? '✓ Import verified — recomputed hash #' + duel.logHash + ' matches the log. Opened in Replay.'
        : '⚠ Imported, but the embedded hash did not match the recomputed #' + duel.logHash +
          ' — the log was edited after export. Opened in Replay as-is.';
      showScreen('replay');
    } catch (err) {
      $('logStatus').className = 'status err';
      $('logStatus').textContent = '✗ ' + err.message;
    }
  });

  // --- Boot: a live duel already on stage, every screen computed -------------------------
  fillPickers({
    arenaBotA: 'marge', arenaBotB: 'taktik-v2',
    replayBotA: 'marge', replayBotB: 'taktik-v2',
    compareX: 'taktik-v1', compareY: 'taktik-v2',
  });
  // Mid-duel on an equal-bid order: both sealed bids revealed at 17, and the
  // fixed Seat-1 priority is what decides it — the arena's named mechanic.
  newArenaDuel(10);
  openReplay(arena.duel, 9);
  renderLeaderboard();
  renderCompare();

  // Screenshot / deep-link states: ?shot=arena|replay|leaderboard|compare|developer
  var shot = new URLSearchParams(location.search).get('shot');
  if (shot && document.getElementById('screen-' + shot)) showScreen(shot);
})();

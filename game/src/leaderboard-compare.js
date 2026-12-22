// Leaderboard (round-robin of all built-in bots) and version comparison
// (two versions of a bot against the same opponents on the same seeds).
// Both are computed live by the real duel engine — no hard-coded results.
(function (global) {
  'use strict';

  function emptyStanding(bot) {
    return {
      botId: bot.id, name: bot.name, tagline: bot.tagline, color: bot.color,
      played: 0, wins: 0, draws: 0, losses: 0,
      leaguePoints: 0, scoreFor: 0, scoreAgainst: 0,
      averageScore: 0, averageMargin: 0,
    };
  }

  function recordDuel(standingsById, duel) {
    var a = standingsById[duel.botA.id];
    var b = standingsById[duel.botB.id];
    a.played++; b.played++;
    a.scoreFor += duel.totals[duel.botA.id];
    a.scoreAgainst += duel.totals[duel.botB.id];
    b.scoreFor += duel.totals[duel.botB.id];
    b.scoreAgainst += duel.totals[duel.botA.id];
    if (duel.winnerBotId === null) {
      a.draws++; b.draws++;
      a.leaguePoints += 1; b.leaguePoints += 1;
    } else if (duel.winnerBotId === duel.botA.id) {
      a.wins++; b.losses++; a.leaguePoints += 3;
    } else {
      b.wins++; a.losses++; b.leaguePoints += 3;
    }
  }

  // Every pair meets in both seat orders: duel(A,B) and duel(B,A) on the same
  // seed, so the fixed Seat-1 tie priority is tested from both sides.
  function roundRobinLeaderboard(engine, bots, baseSeed) {
    var standingsById = {};
    bots.forEach(function (bot) { standingsById[bot.id] = emptyStanding(bot); });
    var duels = [];
    for (var i = 0; i < bots.length; i++) {
      for (var j = i + 1; j < bots.length; j++) {
        var seed = String(baseSeed) + '-' + bots[i].id + '-vs-' + bots[j].id;
        var forward = engine.runDuel(bots[i], bots[j], seed);
        var reverse = engine.runDuel(bots[j], bots[i], seed);
        recordDuel(standingsById, forward);
        recordDuel(standingsById, reverse);
        duels.push(forward, reverse);
      }
    }
    var standings = bots.map(function (bot) {
      var s = standingsById[bot.id];
      s.averageScore = s.played ? s.scoreFor / s.played : 0;
      s.averageMargin = s.played ? (s.scoreFor - s.scoreAgainst) / s.played : 0;
      return s;
    });
    standings.sort(function (x, y) {
      return y.leaguePoints - x.leaguePoints ||
        y.averageMargin - x.averageMargin ||
        y.averageScore - x.averageScore ||
        x.name.localeCompare(y.name);
    });
    return { baseSeed: String(baseSeed), standings: standings, duels: duels };
  }

  function summariseVersionRun(engine, version, opponents, seeds) {
    var perOpponent = [];
    var totals = { played: 0, wins: 0, draws: 0, losses: 0, scoreFor: 0, scoreAgainst: 0 };
    var duelsByKey = {};
    opponents.forEach(function (opponent) {
      var row = { opponentId: opponent.id, opponentName: opponent.name, played: 0, wins: 0, draws: 0, losses: 0, scoreFor: 0, scoreAgainst: 0 };
      seeds.forEach(function (seed) {
        var duel = engine.runDuel(version, opponent, seed);
        duelsByKey[opponent.id + '|' + seed] = duel;
        row.played++; totals.played++;
        row.scoreFor += duel.totals[version.id];
        row.scoreAgainst += duel.totals[opponent.id];
        totals.scoreFor += duel.totals[version.id];
        totals.scoreAgainst += duel.totals[opponent.id];
        if (duel.winnerBotId === null) { row.draws++; totals.draws++; }
        else if (duel.winnerBotId === version.id) { row.wins++; totals.wins++; }
        else { row.losses++; totals.losses++; }
      });
      row.averageScore = row.played ? row.scoreFor / row.played : 0;
      perOpponent.push(row);
    });
    totals.averageScore = totals.played ? totals.scoreFor / totals.played : 0;
    totals.averageMargin = totals.played ? (totals.scoreFor - totals.scoreAgainst) / totals.played : 0;
    return { versionId: version.id, versionName: version.name, perOpponent: perOpponent, totals: totals, duelsByKey: duelsByKey };
  }

  function outcomeFor(entry, botId) {
    if (entry.winnerBotId === botId) return 'won +' + entry.profit;
    if (entry.winnerBotId === null) return 'nobody';
    return 'lost';
  }

  // The orders where the result changed between version X and version Y:
  // same opponent, same seed, same order — different winner or profit.
  function changedOrdersBetweenVersions(runX, runY, opponents, seeds) {
    var changed = [];
    opponents.forEach(function (opponent) {
      seeds.forEach(function (seed) {
        var duelX = runX.duelsByKey[opponent.id + '|' + seed];
        var duelY = runY.duelsByKey[opponent.id + '|' + seed];
        for (var k = 0; k < duelX.entries.length; k++) {
          var ex = duelX.entries[k];
          var ey = duelY.entries[k];
          var xWon = ex.winnerBotId === runX.versionId;
          var yWon = ey.winnerBotId === runY.versionId;
          var xProfit = xWon ? ex.profit : 0;
          var yProfit = yWon ? ey.profit : 0;
          if (xWon !== yWon || xProfit !== yProfit) {
            changed.push({
              opponentName: opponent.name,
              seed: seed,
              playing: ex.playing,
              orderIndex: ex.orderIndex,
              size: ex.size,
              ceiling: ex.ceiling,
              cost: ex.cost,
              versionXOutcome: outcomeFor(ex, runX.versionId),
              versionYOutcome: outcomeFor(ey, runY.versionId),
              profitDelta: yProfit - xProfit,
            });
          }
        }
      });
    });
    changed.sort(function (a, b) { return Math.abs(b.profitDelta) - Math.abs(a.profitDelta); });
    return changed;
  }

  function compareBotVersions(engine, versionX, versionY, opponents, seeds) {
    var runX = summariseVersionRun(engine, versionX, opponents, seeds);
    var runY = summariseVersionRun(engine, versionY, opponents, seeds);
    return {
      versionX: runX,
      versionY: runY,
      opponents: opponents.map(function (o) { return { id: o.id, name: o.name }; }),
      seeds: seeds.slice(),
      averageScoreDelta: runY.totals.averageScore - runX.totals.averageScore,
      averageMarginDelta: runY.totals.averageMargin - runX.totals.averageMargin,
      changedOrders: changedOrdersBetweenVersions(runX, runY, opponents, seeds),
    };
  }

  global.BotArenaLeague = {
    roundRobinLeaderboard: roundRobinLeaderboard,
    compareBotVersions: compareBotVersions,
    summariseVersionRun: summariseVersionRun,
    changedOrdersBetweenVersions: changedOrdersBetweenVersions,
  };
})(typeof window !== 'undefined' ? window : globalThis);

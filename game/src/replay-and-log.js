// Replay + duel-log identity: a short hash of the whole log, JSON export and
// import of a full duel, and reopening any finished duel from its seed.
// The hash is computed over a canonical text form of the log, so the live duel,
// its replay and an imported copy all show the identical hash.
(function (global) {
  'use strict';

  function canonicalDuelLogText(duel) {
    var lines = [
      'botarena-duel/1',
      'seed=' + duel.seed,
      'a=' + duel.botA.id,
      'b=' + duel.botB.id,
    ];
    for (var i = 0; i < duel.entries.length; i++) {
      var e = duel.entries[i];
      var b1 = e.bids[e.seat1BotId];
      var b2 = e.bids[e.seat2BotId];
      lines.push([
        e.playing, e.orderIndex, e.size, e.ceiling,
        b1.bid === null ? 'pass' : b1.bid, b1.valid ? 1 : 0,
        b2.bid === null ? 'pass' : b2.bid, b2.valid ? 1 : 0,
        e.winnerBotId === null ? '-' : e.winnerBotId, e.profit,
        e.capacityAfter[e.seat1BotId], e.capacityAfter[e.seat2BotId],
        e.totalAfter[duel.botA.id], e.totalAfter[duel.botB.id],
      ].join(','));
    }
    lines.push('totals=' + duel.totals[duel.botA.id] + ',' + duel.totals[duel.botB.id]);
    return lines.join('\n');
  }

  function hashDuelLog(duel) {
    // cyrb53-style double hash, shown as 13 hex chars — short enough to read
    // in a screenshot, stable across machines and sessions.
    var text = canonicalDuelLogText(duel);
    var h1 = 0xdeadbeef;
    var h2 = 0x41c6ce57;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    var hex = (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
    return hex.slice(0, 13);
  }

  function exportDuelLogJson(duel) {
    var payload = {
      format: 'botarena-duel/1',
      seed: duel.seed,
      botA: duel.botA,
      botB: duel.botB,
      seatPriority: duel.seatPriority,
      orders: duel.orders,
      entries: duel.entries,
      playingScores: duel.playingScores,
      totals: duel.totals,
      winnerBotId: duel.winnerBotId,
      result: duel.result,
      logHash: hashDuelLog(duel),
    };
    return JSON.stringify(payload, null, 2);
  }

  function importDuelLogJson(text) {
    var data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      throw new Error('Not valid JSON: ' + err.message);
    }
    if (!data || data.format !== 'botarena-duel/1') {
      throw new Error('Expected a botarena-duel/1 log (format field missing or different).');
    }
    if (!Array.isArray(data.entries) || data.entries.length !== 60) {
      throw new Error('A full duel log has exactly 60 entries (30 orders, played twice).');
    }
    if (!data.botA || !data.botB || !data.totals || data.seed === undefined) {
      throw new Error('Log is missing seed, bots or totals.');
    }
    var recomputed = hashDuelLog(data);
    data.importedHash = data.logHash || null;
    data.hashVerified = data.logHash === recomputed;
    data.logHash = recomputed;
    return data;
  }

  function reopenDuelFromSeed(engine, bots, botAId, botBId, seed) {
    // Determinism in one line: rebuilding from the seed must reproduce the log.
    var a = bots.findBotById(bots.BUILT_IN_BOTS, botAId);
    var b = bots.findBotById(bots.BUILT_IN_BOTS, botBId);
    if (!a || !b) throw new Error('Unknown bot id for replay: ' + (!a ? botAId : botBId));
    return engine.runDuel(a, b, seed);
  }

  function whyOrderWasWonOrLost(entry, botNamesById) {
    var name = function (id) { return botNamesById[id] || id; };
    var parts = [];
    [entry.seat1BotId, entry.seat2BotId].forEach(function (id, idx) {
      var b = entry.bids[id];
      if (b.bid === null) parts.push(name(id) + ' (Seat ' + (idx + 1) + ') passed');
      else if (!b.valid) parts.push(name(id) + ' bid ' + b.bid + ' — invalid: ' + b.reason);
      else parts.push(name(id) + ' bid ' + b.bid);
    });
    if (entry.winnerBotId === null) {
      parts.push('nobody wins: ' + entry.why);
    } else {
      parts.push(name(entry.winnerBotId) + ' wins: ' + entry.why +
        '; spends ' + entry.size + ' capacity, earns ' + entry.profit +
        ' pts (bid − cost ' + entry.cost + ')');
    }
    return parts.join(' · ');
  }

  global.BotArenaLog = {
    canonicalDuelLogText: canonicalDuelLogText,
    hashDuelLog: hashDuelLog,
    exportDuelLogJson: exportDuelLogJson,
    importDuelLogJson: importDuelLogJson,
    reopenDuelFromSeed: reopenDuelFromSeed,
    whyOrderWasWonOrLost: whyOrderWasWonOrLost,
  };
})(typeof window !== 'undefined' ? window : globalThis);

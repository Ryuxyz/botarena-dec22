// BotArena duel engine: sealed-bid delivery orders, exactly as the brief lays them out.
// A duel is 30 orders (size 1-5, ceiling 8-28 pts). Each bot starts each playing with
// 24 capacity. A bid is valid only above cost (3 pts/unit), at or below the ceiling,
// and with enough capacity left. Lowest valid bid wins; equal bids go to Seat 1
// (fixed seat priority, shown in the UI). The same 30 orders are played twice with
// the seats swapped; higher total wins, equal totals draw. No valid bid: nobody wins.
(function (global) {
  'use strict';

  var ORDERS_PER_DUEL = 30;
  var START_CAPACITY = 24;
  var COST_PER_UNIT = 3;
  var MIN_SIZE = 1;
  var MAX_SIZE = 5;
  var MIN_CEILING = 8;
  var MAX_CEILING = 28;

  // --- Deterministic randomness -------------------------------------------------
  // Everything derives from the seed string, so the same seed and the same two
  // bots always produce exactly the same duel log, on any machine, forever.

  function hashSeedString(text) {
    // FNV-1a over the seed text, finished with a xorshift avalanche.
    var h = 0x811c9dc5;
    var s = String(text);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    return h >>> 0;
  }

  function mulberry32(state) {
    var a = state >>> 0;
    return function nextRandom() {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function deterministicUnitInterval(parts) {
    // One stable pseudo-random number in [0,1) for a tuple of labels. Bots that
    // want randomness get it from here (via state.random), never Math.random(),
    // so a replay can never drift from the live duel.
    return mulberry32(hashSeedString(parts.join('|')))();
  }

  // --- Orders -------------------------------------------------------------------

  function createOrdersFromSeed(seed) {
    var rng = mulberry32(hashSeedString('botarena-orders|' + String(seed)));
    var orders = [];
    for (var i = 0; i < ORDERS_PER_DUEL; i++) {
      var size = MIN_SIZE + Math.floor(rng() * (MAX_SIZE - MIN_SIZE + 1));
      var ceiling = MIN_CEILING + Math.floor(rng() * (MAX_CEILING - MIN_CEILING + 1));
      orders.push({ index: i, size: size, ceiling: ceiling, cost: size * COST_PER_UNIT });
    }
    return orders;
  }

  // --- Bid validation -------------------------------------------------------------

  function validateBid(bid, order, capacityLeft) {
    if (bid === null || bid === undefined || bid === 'pass') {
      return { bid: null, valid: false, passed: true, reason: 'passed' };
    }
    if (typeof bid !== 'number' || !isFinite(bid) || Math.floor(bid) !== bid) {
      return { bid: bid, valid: false, passed: false, reason: 'not a whole number' };
    }
    if (capacityLeft < order.size) {
      return { bid: bid, valid: false, passed: false, reason: 'not enough capacity (' + capacityLeft + ' left, needs ' + order.size + ')' };
    }
    if (bid <= order.cost) {
      return { bid: bid, valid: false, passed: false, reason: 'at or below cost ' + order.cost };
    }
    if (bid > order.ceiling) {
      return { bid: bid, valid: false, passed: false, reason: 'above ceiling ' + order.ceiling };
    }
    return { bid: bid, valid: true, passed: false, reason: 'valid' };
  }

  function decideOrderWinner(seat1, seat2) {
    // seat1 / seat2 are validateBid results. Returns 1, 2 or 0 (nobody), plus why.
    if (!seat1.valid && !seat2.valid) return { winnerSeat: 0, why: 'no valid bid — order goes to nobody' };
    if (seat1.valid && !seat2.valid) return { winnerSeat: 1, why: 'only valid bid' };
    if (!seat1.valid && seat2.valid) return { winnerSeat: 2, why: 'only valid bid' };
    if (seat1.bid < seat2.bid) return { winnerSeat: 1, why: 'lowest valid bid (' + seat1.bid + ' < ' + seat2.bid + ')' };
    if (seat2.bid < seat1.bid) return { winnerSeat: 2, why: 'lowest valid bid (' + seat2.bid + ' < ' + seat1.bid + ')' };
    return { winnerSeat: 1, why: 'equal bids ' + seat1.bid + ' — fixed Seat 1 priority decides' };
  }

  // --- One playing of the 30 orders ------------------------------------------------

  function visibleStateForBot(bot, seat, playing, order, capacityLeft, score, seed) {
    // The bot interface: a bot sees the order, its own capacity and score, how
    // many orders remain, and a deterministic random number for this exact spot.
    // It never sees the opponent's bid — bids are sealed until both are in.
    return {
      botId: bot.id,
      seat: seat,
      playing: playing,
      orderIndex: order.index,
      ordersLeft: ORDERS_PER_DUEL - order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      capacityLeft: capacityLeft,
      score: score,
      seed: String(seed),
      random: deterministicUnitInterval(['bot', bot.id, String(seed), playing, order.index]),
    };
  }

  function askBotForBid(bot, state) {
    try {
      var bid = bot.bid(state);
      return bid === undefined ? null : bid;
    } catch (err) {
      return null; // a crashing bot passes; the log records the pass
    }
  }

  function playOrderSequence(botSeat1, botSeat2, orders, playing, seed, totals) {
    var capacity = {};
    var score = {};
    capacity[botSeat1.id] = START_CAPACITY;
    capacity[botSeat2.id] = START_CAPACITY;
    score[botSeat1.id] = 0;
    score[botSeat2.id] = 0;
    var entries = [];

    for (var i = 0; i < orders.length; i++) {
      var order = orders[i];
      var state1 = visibleStateForBot(botSeat1, 1, playing, order, capacity[botSeat1.id], score[botSeat1.id], seed);
      var state2 = visibleStateForBot(botSeat2, 2, playing, order, capacity[botSeat2.id], score[botSeat2.id], seed);
      // Sealed bids: both are collected before either is revealed or judged.
      var raw1 = askBotForBid(botSeat1, state1);
      var raw2 = askBotForBid(botSeat2, state2);
      var check1 = validateBid(raw1, order, capacity[botSeat1.id]);
      var check2 = validateBid(raw2, order, capacity[botSeat2.id]);
      var decision = decideOrderWinner(check1, check2);

      var winnerId = null;
      var profit = 0;
      if (decision.winnerSeat === 1) winnerId = botSeat1.id;
      if (decision.winnerSeat === 2) winnerId = botSeat2.id;
      if (winnerId !== null) {
        var winningBid = decision.winnerSeat === 1 ? check1.bid : check2.bid;
        profit = winningBid - order.cost;
        capacity[winnerId] -= order.size;
        score[winnerId] += profit;
        totals[winnerId] += profit;
      }

      var bids = {};
      bids[botSeat1.id] = { seat: 1, bid: check1.bid, valid: check1.valid, reason: check1.reason };
      bids[botSeat2.id] = { seat: 2, bid: check2.bid, valid: check2.valid, reason: check2.reason };
      var capacityAfter = {};
      capacityAfter[botSeat1.id] = capacity[botSeat1.id];
      capacityAfter[botSeat2.id] = capacity[botSeat2.id];
      var scoreAfter = {};
      scoreAfter[botSeat1.id] = score[botSeat1.id];
      scoreAfter[botSeat2.id] = score[botSeat2.id];
      var totalAfter = {};
      totalAfter[botSeat1.id] = totals[botSeat1.id];
      totalAfter[botSeat2.id] = totals[botSeat2.id];

      entries.push({
        playing: playing,
        orderIndex: order.index,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        seat1BotId: botSeat1.id,
        seat2BotId: botSeat2.id,
        bids: bids,
        winnerBotId: winnerId,
        profit: profit,
        why: decision.why,
        capacityAfter: capacityAfter,
        scoreAfter: scoreAfter,
        totalAfter: totalAfter,
      });
    }
    return { entries: entries, score: score, capacityLeft: capacity };
  }

  // --- A full duel: same orders twice, seats swapped --------------------------------

  function runDuel(botA, botB, seed) {
    var orders = createOrdersFromSeed(seed);
    var totals = {};
    totals[botA.id] = 0;
    totals[botB.id] = 0;

    var first = playOrderSequence(botA, botB, orders, 1, seed, totals);
    var second = playOrderSequence(botB, botA, orders, 2, seed, totals);

    var winnerBotId = null;
    if (totals[botA.id] > totals[botB.id]) winnerBotId = botA.id;
    if (totals[botB.id] > totals[botA.id]) winnerBotId = botB.id;

    return {
      format: 'botarena-duel/1',
      seed: String(seed),
      botA: { id: botA.id, name: botA.name },
      botB: { id: botB.id, name: botB.name },
      seatPriority: 'Seat 1 wins equal bids (fixed)',
      orders: orders,
      entries: first.entries.concat(second.entries),
      playingScores: [first.score, second.score],
      totals: totals,
      winnerBotId: winnerBotId,
      result: winnerBotId === null ? 'draw' : 'win',
    };
  }

  function duelSummaryLine(duel) {
    var a = duel.botA;
    var b = duel.botB;
    if (duel.winnerBotId === null) {
      return a.name + ' draws ' + b.name + ' ' + duel.totals[a.id] + '–' + duel.totals[b.id];
    }
    var winner = duel.winnerBotId === a.id ? a : b;
    var loser = duel.winnerBotId === a.id ? b : a;
    return winner.name + ' beats ' + loser.name + ' ' +
      duel.totals[winner.id] + '–' + duel.totals[loser.id];
  }

  global.BotArenaEngine = {
    ORDERS_PER_DUEL: ORDERS_PER_DUEL,
    START_CAPACITY: START_CAPACITY,
    COST_PER_UNIT: COST_PER_UNIT,
    hashSeedString: hashSeedString,
    mulberry32: mulberry32,
    deterministicUnitInterval: deterministicUnitInterval,
    createOrdersFromSeed: createOrdersFromSeed,
    validateBid: validateBid,
    decideOrderWinner: decideOrderWinner,
    visibleStateForBot: visibleStateForBot,
    runDuel: runDuel,
    duelSummaryLine: duelSummaryLine,
  };
})(typeof window !== 'undefined' ? window : globalThis);

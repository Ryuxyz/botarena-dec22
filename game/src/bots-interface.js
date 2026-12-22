// Bot interface + the built-in deterministic bots shipped with BotArena.
//
// A bot is a plain object { id, name, tagline, bid(state) }.
// bid(state) returns one hidden whole-number bid, or null to pass.
// state = { botId, seat, playing, orderIndex, ordersLeft, size, ceiling, cost,
//           capacityLeft, score, seed, random }
//   size / ceiling / cost  the order on the table (cost = 3 pts per unit)
//   capacityLeft           your own remaining capacity (starts at 24 per playing)
//   ordersLeft             orders still to come, including this one
//   random                 a deterministic number in [0,1) for this exact spot —
//                          use it instead of Math.random() so replays never drift
// A bid counts only if cost < bid <= ceiling and capacityLeft >= size.
// Lowest valid bid wins the order; equal bids go to Seat 1. The winner spends
// `size` capacity and earns bid - cost. To add a bot: copy one below, give it a
// new id, and add it to BUILT_IN_BOTS — every screen picks it up automatically.
(function (global) {
  'use strict';

  function clampBid(state, wanted) {
    if (state.capacityLeft < state.size) return null;
    var bid = Math.round(wanted);
    if (bid <= state.cost) bid = state.cost + 1;
    if (bid > state.ceiling) return null; // cannot profit at or under the ceiling
    return bid;
  }

  function marginPerUnit(state) {
    return (state.ceiling - state.cost) / state.size;
  }

  // Sprint: bids just above cost to win volume early, before capacity runs out.
  function sprintBid(state) {
    if (state.ceiling <= state.cost) return null;
    var headroom = state.ceiling - state.cost;
    if (marginPerUnit(state) < 0.5) return null;
    return clampBid(state, state.cost + Math.max(1, Math.round(headroom * 0.3)));
  }

  // Marge: bids for margin — only plays when the ceiling leaves real profit,
  // and asks for most of it.
  function margeBid(state) {
    if (marginPerUnit(state) < 1.4) return null;
    var headroom = state.ceiling - state.cost;
    return clampBid(state, state.cost + Math.round(headroom * 0.68));
  }

  // Taktik v1: the cautious first version. Fixed margin target, keeps a big
  // capacity reserve until late, so it often ends a playing with capacity unused.
  function taktikV1Bid(state) {
    var reserve = state.ordersLeft > 8 ? 12 : 4;
    if (state.capacityLeft - state.size < reserve && marginPerUnit(state) < 2.4) return null;
    if (marginPerUnit(state) < 0.7) return null;
    var headroom = state.ceiling - state.cost;
    return clampBid(state, state.cost + Math.round(headroom * 0.42));
  }

  // Taktik v2: adapts to remaining capacity and orders left. When capacity is
  // plentiful relative to the orders remaining it bids keener; when capacity is
  // scarce it charges more per unit and skips thin orders. Late in a playing it
  // spends leftover capacity rather than wasting it.
  function taktikV2Bid(state) {
    if (state.ceiling <= state.cost) return null;
    var capacityPerOrder = state.capacityLeft / Math.max(1, state.ordersLeft);
    var scarcity = capacityPerOrder < 0.8 ? 1 : capacityPerOrder < 1.4 ? 0.5 : 0;
    var late = state.ordersLeft <= 5;
    var minMargin = late ? 0.2 : 1.2 + scarcity * 0.9;
    if (marginPerUnit(state) < minMargin) return null;
    var share = 0.52 + scarcity * 0.18 - (late ? 0.12 : 0);
    var headroom = state.ceiling - state.cost;
    return clampBid(state, state.cost + Math.max(1, Math.round(headroom * share)));
  }

  // Zufall-fix: seeded pseudo-random. Same seed, same bids, every time — the
  // randomness comes from state.random, which the engine derives from the seed.
  function zufallFixBid(state) {
    if (state.ceiling <= state.cost) return null;
    if (state.random < 0.18 || marginPerUnit(state) < 0.6) return null;
    var headroom = state.ceiling - state.cost;
    return clampBid(state, state.cost + 1 + Math.floor(state.random * headroom));
  }

  // Sniper: sits out ordinary orders and strikes only when the ceiling pays
  // at least 2.6 pts of profit per capacity unit.
  function sniperBid(state) {
    if (marginPerUnit(state) < 2.6) return null;
    var headroom = state.ceiling - state.cost;
    return clampBid(state, state.cost + Math.round(headroom * 0.55));
  }

  var BUILT_IN_BOTS = [
    { id: 'sprint', name: 'Sprint', tagline: 'bids low, wins volume', color: '#38e1c6', bid: sprintBid },
    { id: 'marge', name: 'Marge', tagline: 'bids for margin', color: '#ffb454', bid: margeBid },
    { id: 'taktik-v1', name: 'Taktik v1', tagline: 'cautious, big reserve', color: '#8ab4ff', bid: taktikV1Bid },
    { id: 'taktik-v2', name: 'Taktik v2', tagline: 'adapts to capacity + orders left', color: '#4da3ff', bid: taktikV2Bid },
    { id: 'zufall-fix', name: 'Zufall-fix', tagline: 'seeded pseudo-random', color: '#e08aff', bid: zufallFixBid },
    { id: 'sniper', name: 'Sniper', tagline: 'only rich ceilings', color: '#ff6b81', bid: sniperBid },
  ];

  function findBotById(bots, id) {
    for (var i = 0; i < bots.length; i++) if (bots[i].id === id) return bots[i];
    return null;
  }

  // Developer page: build a custom version from three knobs, no code needed.
  // marginShare 0..1 of the headroom to ask for; minMarginPerUnit skips thin
  // orders; reserve keeps capacity back until the last orders.
  function makeCustomBotVersion(name, params) {
    var marginShare = Math.min(0.95, Math.max(0.05, params.marginShare));
    var minMargin = Math.max(0, params.minMarginPerUnit);
    var reserve = Math.max(0, Math.round(params.reserve));
    return {
      id: 'custom-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name: name,
      tagline: 'custom: asks ' + Math.round(marginShare * 100) + '% of headroom, min ' +
        minMargin.toFixed(1) + ' pts/unit, reserve ' + reserve,
      color: '#b6f09c',
      bid: function customBotBid(state) {
        if (state.ceiling <= state.cost) return null;
        var late = state.ordersLeft <= 4;
        if (!late && state.capacityLeft - state.size < reserve) return null;
        if (marginPerUnit(state) < minMargin) return null;
        var headroom = state.ceiling - state.cost;
        return clampBid(state, state.cost + Math.max(1, Math.round(headroom * marginShare)));
      },
    };
  }

  global.BotArenaBots = {
    BUILT_IN_BOTS: BUILT_IN_BOTS,
    findBotById: findBotById,
    makeCustomBotVersion: makeCustomBotVersion,
    sprintBid: sprintBid,
    margeBid: margeBid,
    taktikV1Bid: taktikV1Bid,
    taktikV2Bid: taktikV2Bid,
    zufallFixBid: zufallFixBid,
    sniperBid: sniperBid,
  };
})(typeof window !== 'undefined' ? window : globalThis);

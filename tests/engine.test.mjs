// Headless self-test of the BotArena duel engine (node tests/engine.test.mjs).
// Loads the exact classic scripts the browser loads, then asserts the brief's
// rules: order shape, bid validity, lowest-bid/tie priority, capacity and
// profit accounting, seat-swap fairness, determinism, log hash + JSON
// round-trip, leaderboard shape and version-comparison changed orders.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sandbox = { console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const file of ['duel-engine.js', 'bots-interface.js', 'replay-and-log.js', 'leaderboard-compare.js']) {
  vm.runInContext(readFileSync(join(root, 'game/src', file), 'utf8'), sandbox, { filename: file });
}
const engine = sandbox.BotArenaEngine;
const botsApi = sandbox.BotArenaBots;
const logApi = sandbox.BotArenaLog;
const leagueApi = sandbox.BotArenaLeague;

let checks = 0;
function assert(cond, label) {
  checks++;
  if (!cond) throw new Error('FAIL: ' + label);
  console.log('ok -', label);
}
const bot = (id) => botsApi.findBotById(botsApi.BUILT_IN_BOTS, id);

// Orders: exactly 30, size 1-5, ceiling 8-28, cost 3/unit, same for same seed.
const orders = engine.createOrdersFromSeed('4217');
assert(orders.length === 30, 'duel has exactly 30 orders');
assert(orders.every((o) => o.size >= 1 && o.size <= 5), 'order sizes within 1..5');
assert(orders.every((o) => o.ceiling >= 8 && o.ceiling <= 28), 'ceilings within 8..28');
assert(orders.every((o) => o.cost === o.size * 3), 'cost is 3 pts per unit');
assert(JSON.stringify(orders) === JSON.stringify(engine.createOrdersFromSeed('4217')), 'same seed, same orders');
assert(JSON.stringify(orders) !== JSON.stringify(engine.createOrdersFromSeed('4218')), 'different seed, different orders');

// Bid validity: above cost, at/below ceiling, whole number, enough capacity.
const order = { index: 0, size: 3, ceiling: 20, cost: 9 };
assert(engine.validateBid(9, order, 24).valid === false, 'bid at cost is invalid');
assert(engine.validateBid(10, order, 24).valid === true, 'bid above cost is valid');
assert(engine.validateBid(20, order, 24).valid === true, 'bid at ceiling is valid');
assert(engine.validateBid(21, order, 24).valid === false, 'bid above ceiling is invalid');
assert(engine.validateBid(12.5, order, 24).valid === false, 'non-integer bid is invalid');
assert(engine.validateBid(12, order, 2).valid === false, 'bid without capacity is invalid');
assert(engine.validateBid(null, order, 24).passed === true, 'null is a pass');

// Winner decision: lowest valid wins, equal bids to Seat 1, none valid to nobody.
const v = (bid) => engine.validateBid(bid, order, 24);
assert(engine.decideOrderWinner(v(12), v(15)).winnerSeat === 1, 'lowest valid bid wins (seat 1)');
assert(engine.decideOrderWinner(v(15), v(12)).winnerSeat === 2, 'lowest valid bid wins (seat 2)');
assert(engine.decideOrderWinner(v(12), v(12)).winnerSeat === 1, 'equal bids: fixed Seat 1 priority');
assert(engine.decideOrderWinner(v(null), v(null)).winnerSeat === 0, 'no valid bid goes to nobody');
assert(engine.decideOrderWinner(v(5), v(null)).winnerSeat === 0, 'only-invalid bids go to nobody');

// Full duel accounting for every built-in pairing on several seeds.
for (const seed of ['4217', '11', 'league-1', 'xyz']) {
  for (const a of botsApi.BUILT_IN_BOTS) {
    for (const b of botsApi.BUILT_IN_BOTS) {
      if (a.id === b.id) continue;
      const duel = engine.runDuel(a, b, seed);
      if (duel.entries.length !== 60) throw new Error('duel must have 60 entries');
      for (const playing of [1, 2]) {
        const spent = { [a.id]: 0, [b.id]: 0 };
        const earned = { [a.id]: 0, [b.id]: 0 };
        for (const e of duel.entries.filter((x) => x.playing === playing)) {
          if (e.seat1BotId === e.seat2BotId) throw new Error('seats must differ');
          if (e.winnerBotId) {
            const wb = e.bids[e.winnerBotId];
            if (!wb.valid) throw new Error('winner bid must be valid');
            if (e.profit !== wb.bid - e.cost) throw new Error('profit must be bid - cost');
            spent[e.winnerBotId] += e.size;
            earned[e.winnerBotId] += e.profit;
          } else if (e.profit !== 0) throw new Error('unwon order pays 0');
          for (const id of [a.id, b.id]) {
            if (e.capacityAfter[id] !== 24 - spent[id]) throw new Error('capacity accounting');
            if (e.capacityAfter[id] < 0) throw new Error('capacity never negative');
            if (e.scoreAfter[id] !== earned[id]) throw new Error('score accounting');
          }
        }
      }
      // Seat swap: playing 1 seats are A/B, playing 2 seats are B/A, same orders.
      const p1 = duel.entries.filter((e) => e.playing === 1);
      const p2 = duel.entries.filter((e) => e.playing === 2);
      if (!p1.every((e) => e.seat1BotId === a.id && e.seat2BotId === b.id)) throw new Error('playing 1 seats');
      if (!p2.every((e) => e.seat1BotId === b.id && e.seat2BotId === a.id)) throw new Error('playing 2 seats swapped');
      if (!p1.every((e, i) => e.size === p2[i].size && e.ceiling === p2[i].ceiling)) throw new Error('same orders twice');
      const totalA = duel.playingScores[0][a.id] + duel.playingScores[1][a.id];
      const totalB = duel.playingScores[0][b.id] + duel.playingScores[1][b.id];
      if (duel.totals[a.id] !== totalA || duel.totals[b.id] !== totalB) throw new Error('totals sum playings');
      const expectedWinner = totalA > totalB ? a.id : totalB > totalA ? b.id : null;
      if (duel.winnerBotId !== expectedWinner) throw new Error('higher total wins, equal draws');
    }
  }
}
assert(true, 'all pairings x seeds: accounting, seat swap, totals, winner');

// Determinism + hash + JSON round-trip.
const duel1 = engine.runDuel(bot('sprint'), bot('taktik-v2'), '4217');
const duel2 = engine.runDuel(bot('sprint'), bot('taktik-v2'), '4217');
assert(JSON.stringify(duel1) === JSON.stringify(duel2), 'same seed + bots = identical log');
assert(logApi.hashDuelLog(duel1) === logApi.hashDuelLog(duel2), 'identical log hash');
assert(/^[0-9a-f]{13}$/.test(logApi.hashDuelLog(duel1)), 'short hash shape');
const exported = logApi.exportDuelLogJson(duel1);
const imported = logApi.importDuelLogJson(exported);
assert(imported.hashVerified === true, 'export/import hash verifies');
assert(imported.logHash === logApi.hashDuelLog(duel1), 'imported hash matches live hash');
const tampered = JSON.parse(exported);
tampered.entries[0].profit += 5;
assert(logApi.importDuelLogJson(JSON.stringify(tampered)).hashVerified === false, 'tampered log fails hash');
const reopened = logApi.reopenDuelFromSeed(engine, botsApi, 'sprint', 'taktik-v2', '4217');
assert(logApi.hashDuelLog(reopened) === logApi.hashDuelLog(duel1), 'reopen from seed reproduces hash');
// Zufall-fix is seeded, not Math.random: repeated runs identical.
assert(JSON.stringify(engine.runDuel(bot('zufall-fix'), bot('marge'), '7')) ===
       JSON.stringify(engine.runDuel(bot('zufall-fix'), bot('marge'), '7')), 'Zufall-fix deterministic');

// Leaderboard: each pair both seat orders, points 3/1, sorted.
const league = leagueApi.roundRobinLeaderboard(engine, botsApi.BUILT_IN_BOTS, 'league-1');
const n = botsApi.BUILT_IN_BOTS.length;
assert(league.duels.length === n * (n - 1), 'round-robin plays each pair in both seat orders');
assert(league.standings.every((s) => s.played === 2 * (n - 1)), 'every bot plays 2*(n-1) duels');
assert(league.standings.every((s) => s.leaguePoints === 3 * s.wins + s.draws), 'league points 3/win 1/draw');
assert(league.standings.every((s) => s.wins + s.draws + s.losses === s.played), 'W+D+L = played');
assert(league.standings.every((s, i, arr) => i === 0 || arr[i - 1].leaguePoints >= s.leaguePoints), 'standings sorted by points');
console.log('leaderboard:', league.standings.map((s) => `${s.name} ${s.leaguePoints}pts avg ${s.averageScore.toFixed(1)}`).join(' | '));

// Version comparison: same opponents/seeds, changed orders consistent.
const opponents = [bot('sprint'), bot('marge'), bot('sniper')];
const cmp = leagueApi.compareBotVersions(engine, bot('taktik-v1'), bot('taktik-v2'), opponents, ['11', '23', '37', '42']);
assert(cmp.versionX.totals.played === 12 && cmp.versionY.totals.played === 12, 'both versions play 12 duels');
assert(Math.abs(cmp.averageScoreDelta - (cmp.versionY.totals.averageScore - cmp.versionX.totals.averageScore)) < 1e-9, 'delta is Y-X avg');
assert(cmp.changedOrders.length > 0, 'changed orders found between v1 and v2');
assert(cmp.changedOrders.every((c) => c.profitDelta !== 0 || c.versionXOutcome !== c.versionYOutcome), 'changed orders really changed');
console.log(`compare: Taktik v1 avg ${cmp.versionX.totals.averageScore.toFixed(1)} -> v2 avg ${cmp.versionY.totals.averageScore.toFixed(1)}, ${cmp.changedOrders.length} changed orders`);

// Custom bot version from developer knobs is deterministic and legal.
const custom = botsApi.makeCustomBotVersion('Taktik v3 (mine)', { marginShare: 0.4, minMarginPerUnit: 0.8, reserve: 4 });
const cd1 = engine.runDuel(custom, bot('sprint'), '99');
const cd2 = engine.runDuel(custom, bot('sprint'), '99');
assert(JSON.stringify(cd1) === JSON.stringify(cd2), 'custom version deterministic');

console.log(`\nALL ${checks} CHECKS PASSED`);
console.log('sample duel:', engine.duelSummaryLine(duel1), 'seed 4217 hash #' + logApi.hashDuelLog(duel1));

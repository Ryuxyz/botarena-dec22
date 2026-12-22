# BotArena — a replayable duel arena for autonomous bots

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Ryuxyz/botarena-dec22/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Ryuxyz/botarena-dec22/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Two autonomous bot strategies duel over **sealed-bid delivery orders**. Watch a
duel live, replay a loss order by order, check the round-robin leaderboard, and
compare two versions of your own bot on identical tasks. Fully offline: static
files, no network, no accounts, no tracking.

## How to open the app

```sh
node serve.ts          # then open http://localhost:8080
```

Any static HTTP server over `game/` works the same way. No build step: the
app is plain HTML/CSS/JavaScript under `game/` (`game/index.html` plus the
scripts in `game/src/`).

## The duel

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity units**
  and pays at most **8–28 points** (its price ceiling).
- Each bot starts each playing with **24 capacity units**.
- On every order both bots see the size, the ceiling and their own remaining
  capacity, and hand in one **hidden whole-number bid**, or pass.
- A bid is valid only **above cost (3 points per capacity unit)**, **at or
  below the ceiling**, and with **enough capacity left**.
- The **lowest valid bid wins**; equal bids go to **Seat 1** (fixed seat
  priority, shown in the UI). An order with no valid bid goes to nobody.
- The winner spends the capacity and earns **bid − cost**.
- The same 30 orders are then played again with the **seats swapped**.
  Higher total score wins the duel; equal totals are a draw.

## Screens

1. **Arena** — pick bot A, bot B and a seed; play/pause/step the duel order by
   order with both sealed bids revealed, the winner, capacity bars and the
   running score visible.
2. **Replay** — reopen any finished duel from its seed and step through all 60
   orders, with why each order was won or lost. Seed and duel-log hash are
   shown large.
3. **Leaderboard** — round-robin of all built-in bots, each pair in both seat
   orders: wins/draws/losses, league points (3 per win, 1 per draw) and
   average score.
4. **Compare versions** — version X vs version Y against the same three
   opponents on the same seeds, with the score difference and every order
   where the result changed.
5. **Developer** — the bot interface, a custom-version builder, and JSON
   export/import of a full duel log (import re-verifies the log hash).

## Determinism

The same seed and the same two bots always produce exactly the same duel log.
Orders and every bot's `state.random` are derived from the seed; nothing uses
`Math.random()` or the clock. The replay screen shows the seed and a short
hash of the log so two runs can be compared at a glance.

## Bot interface

A bot is a JavaScript object with a `bid(state)` function. It receives the
visible state and returns one whole-number bid, or `null` to pass:

```js
{
  id: 'my-bot',
  name: 'MyBot',
  tagline: 'what it does',
  color: '#38e1c6',
  bid(state) {
    // state: { size, ceiling, cost, capacityLeft, ordersLeft,
    //          score, seat, playing, orderIndex, seed, random }
    if (state.capacityLeft < state.size) return null;
    if (state.ceiling <= state.cost) return null;
    return state.cost + 2; // valid only if cost < bid <= ceiling
  }
}
```

Bids are sealed: a bot never sees the opponent's bid before its own is in.
Use `state.random` (seeded by the engine for that exact spot) instead of
`Math.random()` so replays stay exact.

## How to add a bot

Copy a bot in `game/src/bots-interface.js`, give it a new `id`, and add it to
`BUILT_IN_BOTS` — the arena, replay, leaderboard and comparison pick it up
automatically. Or use the Developer screen's custom-version builder (ask
share of headroom, minimum profit per unit, capacity reserve) with no code.

Built-in bots: **Sprint** (bids low, wins volume), **Marge** (bids for
margin), **Taktik v1** (cautious, big reserve), **Taktik v2** (adapts to
remaining capacity and orders left), **Zufall-fix** (seeded pseudo-random),
**Sniper** (only rich ceilings).

## Layout

- `game/index.html` — the app shell and styling
- `game/src/duel-engine.js` — orders, bid validation, winner decision, duels
- `game/src/bots-interface.js` — bot interface + built-in bots + custom versions
- `game/src/replay-and-log.js` — log hash, JSON export/import, reopen from seed
- `game/src/leaderboard-compare.js` — round-robin + version comparison
- `game/src/app.js` — screen wiring
- `main.ts` — entry program: copies `game/` + `screenshots/` to `/output` and
  writes `dossier.json` with the vendored make.fun library (`vendor/`)
- `tests/engine.test.mjs` — headless engine self-test: `node tests/engine.test.mjs`

## License

MIT — see `LICENSE`. No third-party libraries are used.

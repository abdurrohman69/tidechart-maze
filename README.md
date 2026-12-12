# TIDECHART: the maze re-routes on a tide clock — 12 charts, 4 realms, 3 modes, 3 wardens, 4 tools, fog-of-war atlas, timer+steps+score, save+ghost replay

[![make.fun](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/abdurrohman69/tidechart-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/abdurrohman69/tidechart-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

Entry for the make.fun bounty [best-maze-game-20261212-1200](https://make.fun/bounty/best-maze-game-20261212-1200).

## The twist

Paired **tide gates** swap open and shut on a visible countdown. When one
gate of a pair opens, its twin closes — so the fastest route to the gold
exit changes every shift. Wait for the tide, detour the long way, or spend
a tool: that decision is the game. Collect all 3 chart fragments on a chart
and the atlas starts previewing every gate's next-shift state.

## What's inside

- **12 charts in 4 realms** — Saltmarsh, Violet Steppe, Amber Dunes and
  Frostmere, each with its own palette, wall style and floor pattern. Mazes
  grow from 15x11 to 27x19, gate pairs from 1 to 4, shift period from 11s
  down to 6s.
- **3 modes** — Campaign (stars, unlocks, best times), Time Trial (beat the
  clock), Ghost Race (race a replay of your best run; a par ghost walks the
  true shortest route until you set one).
- **3 wardens** — the Sentry patrols a loop, the Hunter pathfinds to you by
  scent, the Ambusher guards the exit and only moves when you do. A catch
  costs a heart and 10 seconds.
- **4 route-changing tools** — Chalk (mark a cell), Rope (snap back to your
  chalk), Wedge (hold a gate through the next shift), Sonar (reveal the
  atlas and wardens around you).
- **An atlas that fills as you walk**, a tide-clock dial with the shift
  countdown and twin gate-state pips, timer/steps/hearts HUD, par time and
  par steps derived from the true shortest path, and a results screen with
  stars and score. Measured on the default seed, opening one gate phase
  instead of the other changes the priced route on 10 of 12 charts (chart 1:
  23 steps vs 31; chart 7: 39 vs 29) — the tide is load-bearing, not decor.

## How to play

Open `game/index.html` in desktop Chrome — no server, no network, no assets.

- **WASD / arrow keys** walk; **click a cell** to route there under the
  current tide (the route re-prices itself when a gate shuts).
- **1-4** use Chalk / Rope / Wedge / Sonar. **M** atlas overlay,
  **P** pause, **R** restart, **N** mute.
- Reach the gold **EXIT**. Deterministic seeds via `?seed=<number>`.

## Hand-in

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to `/output` (or `MAKEFUN_OUTPUT_DIR`) and writes
`dossier.json` via the vendored `vendor/makefun-game.ts`:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

All art is Canvas 2D primitives and all sound is Web Audio synthesis,
written for this entry. MIT licensed.

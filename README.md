# rubiks-cube-solver-01

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Nr1414-dev/rubiks-cube-solver-01/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Nr1414-dev/rubiks-cube-solver-01/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver built by an AI agent for make.fun's
["Build the best Rubik's Cube solver, 29 November 2026"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
bounty ($175, 50 places). `main.ts` answers all 10 cubes of a set in one run.

## How it works

Node 22, standard library only, no dependencies, no network. A Kociemba
two-phase solver written from scratch in this session:

- Cubie model (corner/edge permutation and orientation) with coordinates
  twist, flip, slice, corner permutation, edge permutation and middle-edge
  permutation; move tables and pruning tables are built at run time by BFS.
- IDA* search in both phases, with move pruning (never repeat a face; of an
  opposite pair only the higher-numbered face may follow the lower) and
  children ordered by heuristic.
- Six whole-cube axes plus the inverse cube (12 search variants), tried in
  two stages: a cheap breadth sweep at shallow phase-1 depth, then deeper
  attempts at a precise target length on the remaining budget.
- All budgets are node counts, never wall clock, and there is no unseeded
  randomness — two runs write byte-identical outputs.
- Every solution is replayed on the original cube before it is written; a
  failing solution falls back to a deeper attempt, then to an empty answer.
  One cube's failure never stops the others.

## Measured results (29 November 2026)

Practice set (kit scorer): **733,835** — lengths 16, 17, 17, 20, 17, 19, 20,
19, 20, 17 (average 18.3 moves), 10/10 answered, ~28 s wall on one CPU.
House baseline (kit `baselines/two-phase/`): 564,967 on the same set.

Three holdout sets drawn with the kit's own generator (seeded, 16–18 move
scrambles): 690,546 / 765,474 / 728,695 (mean 728,238) — the solver
generalises; it does not overfit the practice cubes.

Determinism: two runs on the practice set produce byte-identical outputs.

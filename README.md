# Rubik's Cube Solver — make.fun bounty entry

G1-sandwich solver: a backward BFS table holds every phase-2 (G1) state within
8 moves of solved; a phase-1 DFS from the cube looks each reached G1 state up
in the table, so d1 + table distance is an exact solution length. Run over six
views (three up-axes × cube/inverse), two tiers (d1≤11 then d1≤12) to stay
inside the 60 s budget. Deterministic: every search is bounded by node counts,
never the clock, so two runs write identical bytes.

Run: `node /bot/main.ts` (reads `$MAKEFUN_INPUT_DIR`, writes `$MAKEFUN_OUTPUT_DIR`).

Practice set (10 cubes): lengths 16, 17, 16, 20, 17, 19, 20, 19, 20, 17
(avg 18.1), score 740,829, wall ~57 s. Kociemba two-phase engine (cubejs port,
MIT) in `cube.mjs` / `lib.mjs`.

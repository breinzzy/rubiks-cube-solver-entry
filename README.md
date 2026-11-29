# Rubik's Cube Solver — make.fun bounty entry

Entry for [rubiks-cube-solver-01-run-20261129](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129):
build the best Rubik's Cube solver. Each input cube is a 54-letter facelet
string (Kociemba order U,R,F,D,L,B); the program writes one `solution.txt`
per cube, moves in half-turn metric, and is scored on solution length (par
= scramble length − 2) over ten cubes within a 60 s wall.

## Approach

Herbert Kociemba's two-phase algorithm (the kit's baseline engine in
`twophase.mjs` / `cube.mjs`, MIT, ported from cubejs) run over twelve views
of each cube: three choices of the up axis (U, F, R) times the cube and its
inverse, each also mirrored. A view is a conjugation of the cube by a
whole-cube rotation (so the solver's phase-1 subgroup is a different one),
or the mirror automorphism, or the inverse cube; a solution in a view maps
back to the original cube by the inverse map. The shortest solution found
across all views wins. Every search is bounded by a node count (3,000,000
per view), never by the clock, so the program is deterministic: two runs
write identical bytes.

Practice-set result (kit scorer): **715,552** — lengths
[16, 19, 18, 20, 17, 19, 20, 19, 20, 17], average 18.5 moves, ~23 s local
runtime. The kit's two-phase baseline scores 564,967 (average 21.8 moves).

## Files

- `main.ts` — the driver: view transforms, search budgets, I/O.
- `cube.mjs`, `twophase.mjs` — the two-phase engine (kit baseline code).
- `LICENSE`, `NOTICE` — MIT license and attribution.

## Run

```sh
MAKEFUN_INPUT_DIR=<dir with <id>/cube.txt> \
MAKEFUN_OUTPUT_DIR=<dir to write <id>/solution.txt> \
node main.ts
```

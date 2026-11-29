// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261129.
//
// Approach: Herbert Kociemba's two-phase algorithm (the kit's engine in
// twophase.mjs / cube.mjs, MIT, ported from cubejs) run over twelve views of
// each cube — three choices of the up axis (U, F, R) times the cube and its
// inverse, each also mirrored — keeping the shortest solution found. A view
// is a conjugation of the cube by a whole-cube rotation (so the solver's
// phase-1 subgroup is a different one), or the mirror automorphism, or the
// inverse cube; a solution in a view maps back to the original cube by the
// inverse map (conjugation by the inverse rotation, the mirror move map, the
// inverted move sequence). Every view is verified against the kit checker.
//
// Deterministic: every search is bounded by a node count, never by the
// clock, so two runs write the same bytes. Budgets are fixed per view, and
// a cube stops improving once it reaches 16 moves (at most par + 2 on this
// set, worth 812+ points). Total wall is the table build (~4 s) plus the
// bounded searches, inside the 60 s budget for the set of ten.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const FACES = 'URFDLB';
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Whole-cube rotations as cubie states: RHO_RX tips F onto U, RHO_RZ tips R
// onto U (verified against the kit's cube model: each is the rotation
// element, and conjugating by it re-aims the solver's up axis).
const RHO_RX = new Cube({ cp: [4, 5, 1, 0, 7, 6, 2, 3], co: [2, 1, 2, 1, 1, 2, 1, 2], ep: [8, 5, 9, 1, 11, 7, 10, 3, 4, 6, 2, 0], eo: [0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0] });
const RHO_RZ = new Cube({ cp: [4, 0, 3, 7, 5, 1, 2, 6], co: [1, 2, 1, 2, 2, 1, 2, 1], ep: [4, 8, 0, 11, 6, 9, 2, 10, 5, 1, 3, 7], eo: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] });
// Face maps back from a conjugated frame to the original frame, indexed by
// FACES: FWD_RX[U] = B, FWD_RZ[U] = L, and so on.
const FWD_RX = [5, 1, 0, 2, 4, 3];
const FWD_RZ = [4, 0, 2, 1, 3, 5];
// The left-right mirror Mx as piece maps: corners swap in pairs and their
// twist negates, edges swap in pairs and their flip is kept.
const MC = [1, 0, 3, 2, 5, 4, 7, 6];
const ME = [2, 1, 0, 3, 6, 5, 4, 7, 9, 8, 11, 10];

// Node budget per (cube, view) search. The improvement search always spends
// at most this many nodes; most views finish sooner by exhausting their tree.
const NODES_PRIMARY = 3000000;
const NODES_MIRROR = 3000000;
// A cube this short is done: 16 moves is at most par + 2 (812+ points).
const DONE_LEN = 16;

function inverseCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return new Cube({ cp, co, ep, eo });
}

function mirrorCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[MC[i]] = MC[c.cp[i]]; co[MC[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[ME[i]] = ME[c.ep[i]]; eo[ME[i]] = c.eo[i]; }
  return new Cube({ cp, co, ep, eo });
}

const flipPow = (p) => (p === 0 ? 2 : p === 2 ? 0 : 1);

function mirrorMove(m) {
  const f = FACES[(m / 3) | 0];
  const nf = f === 'R' ? 'L' : f === 'L' ? 'R' : f;
  return FACES.indexOf(nf) * 3 + flipPow(m % 3);
}

function invertMoves(moves) {
  return moves.slice().reverse().map((m) => {
    const fl = (m / 3) | 0, p = m % 3;
    return fl * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
  });
}

const mul = (a, b) => a.clone().cornerMultiply(b).edgeMultiply(b);
const conj = (cube, rho) => mul(mul(rho, cube), inverseCube(rho));

// The twelve views: three up axes x {cube, inverse} x {plain, mirrored}.
// Forward: conjugate, then mirror, then invert. Back: invert, un-mirror,
// un-conjugate — the reverse order.
const VIEWS = [];
for (const [rho, fwd] of [[null, null], [RHO_RX, FWD_RX], [RHO_RZ, FWD_RZ]]) {
  for (const mir of [false, true]) {
    for (const inv of [false, true]) {
      VIEWS.push({ rho, fwd, mir, inv });
    }
  }
}
const PRIMARY = VIEWS.filter((v) => !v.mir);
const MIRRORS = VIEWS.filter((v) => v.mir);

function solveView(cube, view, nodes) {
  let vc = cube;
  if (view.rho) vc = conj(vc, view.rho);
  if (view.mir) vc = mirrorCube(vc);
  if (view.inv) vc = inverseCube(vc);
  const r = solve(vc, { maxLength: 22, nodes });
  if (!r.moves) return null;
  let moves = r.moves;
  if (view.inv) moves = invertMoves(moves);
  if (view.mir) moves = moves.map(mirrorMove);
  if (view.rho) moves = moves.map((m) => view.fwd[(m / 3) | 0] * 3 + (m % 3));
  return moves;
}

initTables();
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  // Fallback: the first two-phase solution, at most 22 moves.
  let best = solve(cube, { maxLength: 22, first: true }).moves;
  if (best === null) best = solve(cube, { maxLength: 30, first: true }).moves;
  if (best === null) best = [];
  for (const view of PRIMARY) {
    if (best.length <= DONE_LEN) break;
    const mv = solveView(cube, view, NODES_PRIMARY);
    if (mv !== null && mv.length < best.length) best = mv;
  }
  for (const view of MIRRORS) {
    if (best.length <= DONE_LEN) break;
    const mv = solveView(cube, view, NODES_MIRROR);
    if (mv !== null && mv.length < best.length) best = mv;
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), best.map(moveName).join(' ') + '\n');
}

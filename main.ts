// Rubik's Cube solver v2 — G1-sandwich (meet-in-the-middle through the phase-2
// subgroup), multi-view. A backward BFS table holds every G1 state within
// phase-2 distance 8 of solved; a phase-1 DFS from the cube looks each reached
// G1 state up in the table, so d1 + tableDist is an exact solution length.
// Two tiers keep it inside 60 s: d1<=11 over 6 views first, then d1<=12 over
// the 3 most promising views (id, id+inv, rz) for cubes still above 17.
// Deterministic: node counts bound every search, never the clock.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, buildG1Table, sandwich } from './lib.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const RHO_RX = new Cube({ cp: [4, 5, 1, 0, 7, 6, 2, 3], co: [2, 1, 2, 1, 1, 2, 1, 2], ep: [8, 5, 9, 1, 11, 7, 10, 3, 4, 6, 2, 0], eo: [0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0] });
const RHO_RZ = new Cube({ cp: [4, 0, 3, 7, 5, 1, 2, 6], co: [1, 2, 1, 2, 2, 1, 2, 1], ep: [4, 8, 0, 11, 6, 9, 2, 10, 5, 1, 3, 7], eo: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] });
const FWD_RX = [5, 1, 0, 2, 4, 3];
const FWD_RZ = [4, 0, 2, 1, 3, 5];

function inverseCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return new Cube({ cp, co, ep, eo });
}
function invertMoves(moves) {
  return moves.slice().reverse().map((m) => {
    const fl = (m / 3) | 0, p = m % 3;
    return fl * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
  });
}
const mul = (a, b) => a.clone().cornerMultiply(b).edgeMultiply(b);
const conj = (cube, rho) => mul(mul(rho, cube), inverseCube(rho));

// Six primary views: three up-axes x {cube, inverse}. Tier 2 tries the three
// most promising first (id, id+inv, rz).
const VIEWS = [];
for (const [rho, fwd] of [[null, null], [RHO_RX, FWD_RX], [RHO_RZ, FWD_RZ]]) {
  for (const inv of [false, true]) VIEWS.push({ rho, fwd, inv });
}
const VIEWS2 = [VIEWS[0], VIEWS[1], VIEWS[4]];

initTables();
const table = buildG1Table(8);
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  let best = null;
  let bestLen = 99;
  const runView = (view, d1max) => {
    let vc = cube;
    if (view.rho) vc = conj(vc, view.rho);
    if (view.inv) vc = inverseCube(vc);
    const r = sandwich(vc, table, d1max);
    if (r.moves && r.moves.length < bestLen) {
      let mv = r.moves;
      if (view.inv) mv = invertMoves(mv);
      if (view.rho) mv = mv.map((m) => view.fwd[(m / 3) | 0] * 3 + (m % 3));
      best = mv;
      bestLen = mv.length;
    }
  };
  for (const v of VIEWS) { if (bestLen <= 17) break; runView(v, 11); }
  if (bestLen > 17) {
    for (const v of VIEWS2) { if (bestLen <= 17) break; runView(v, 12); }
  }
  if (best === null) best = [];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), best.map(moveName).join(' ') + '\n');
}

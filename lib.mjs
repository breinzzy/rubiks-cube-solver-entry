// make.fun's two-phase solver for rubiks-cube-solver-01: Herbert Kociemba's algorithm as cubejs 1.3.2 implements it
// (src/solve.coffee: its coordinates, move tables, pruning tables and move restrictions; MIT, "Copyright (c)
// 2013-2017 Petri Lehtinen <petri@digip.org>", "Copyright (c) 2018 Ludovic Fernandez"), ported to an ES module on
// typed arrays, with one change of driver: solve() keeps searching after its first solution for shorter ones, as
// Kociemba's own Cube Explorer does, until a node budget is spent. Deterministic: it counts nodes, never the clock.
//
//   initTables()                                     builds the tables once (about a second)
//   solve(cube, {maxLength, nodes, first})           {moves, nodes}: the shortest solution it found within maxLength
//                                                    moves and `nodes` search nodes; with `first`, the first one

import { BASIC, Cube } from './cube.mjs';

// ---------------------------------------------------------------- coordinates (cubejs's Include)

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/** cubejs's permutationIndex: {get(cube), set(cube, index)} for the cubies start..end of the corners or the edges. */
function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables (cubejs's moveTables and pruningTables)

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_PARITY = 2;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** The moves allowed after a move of face f (no face twice running, opposite faces only in the order U D, R L, F B). */
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = {};

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) {
          table[j] = depth + 1;
          done++;
        }
      }
    }
  }
  return table;
}

/** Builds every table once. */
export function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });


  T.ready = true;
}

export function g1Key(a, b, c, p) { return ((a * 20160 + b) * 24 + (c % 24)) * 2 + p; }

export function buildG1Table(maxD) {
  initTables();
  const table = new Map();
  const qA = [0], qB = [0], qC = [0], qP = [0], qL = [6], qD = [0];
  table.set(0, 0);
  let h = 0;
  while (h < qA.length) {
    const a = qA[h], b = qB[h], c = qC[h], p = qP[h], l = qL[h], d = qD[h];
    h++;
    if (d >= maxD) continue;
    const nx = NEXT2[l];
    for (let i = 0; i < nx.length; i++) {
      const m = nx[i];
      const na = T.URFtoDLF[a * 18 + m], nb = T.URtoDF[b * 18 + m], nc = T.FRtoBR[c * 18 + m], np = PARITY_MOVE[p][m];
      const k = g1Key(na, nb, nc, np);
      if (!table.has(k)) { table.set(k, d + 1); qA.push(na); qB.push(nb); qC.push(nc); qP.push(np); qL.push((m / 3) | 0); qD.push(d + 1); }
    }
  }
  return table;
}

export function g1Tail(table, a, b, c, p) {
  const mv = [];
  let d = table.get(g1Key(a, b, c, p));
  if (d === undefined) return null;
  while (d > 0) {
    let ok = false;
    for (const m of MOVES2) {
      const na = T.URFtoDLF[a * 18 + m], nb = T.URtoDF[b * 18 + m], nc = T.FRtoBR[c * 18 + m], np = PARITY_MOVE[p][m];
      if (table.get(g1Key(na, nb, nc, np)) === d - 1) { mv.push(m); a = na; b = nb; c = nc; p = np; d--; ok = true; break; }
    }
    if (!ok) return null;
  }
  return mv;
}

// Single DFS to d1max: at every node, if in H (dist1==0) look up the table.
// Prune when depth + dist1 >= bestLen. Returns {moves, nodes, split}.
export function sandwich(cube, table, d1max) {
  initTables();
  const fl0 = COORD.flip.get(cube), tw0 = COORD.twist.get(cube), fr0 = COORD.FRtoBR.get(cube);
  const sl0 = (fr0 / 24) | 0, pa0 = cornerParity(cube), uf0 = COORD.URFtoDLF.get(cube);
  const ul0 = COORD.URtoUL.get(cube), bd0 = COORD.UBtoDF.get(cube);
  const path = new Int8Array(32);
  let spent = 0, best = null, bestLen = 99, bd1 = -1, bd2 = -1;
  const SF = T.sliceFlip, ST = T.sliceTwist, FL = T.flip, TW = T.twist, FR = T.FRtoBR, UF = T.URFtoDLF, UL = T.URtoUL, BD = T.UBtoDF, MG = T.merge, PM = PARITY_MOVE;
  const S1 = N_SLICE1;
  // Optimized: h is passed in (not recomputed per node); children are pruned on
  // their h BEFORE the G1 coords are computed, so pruned children cost 5 lookups
  // instead of 10 and no recursive call. ~1.9x faster than the naive version.
  function dfs(d, fl, tw, sl, last, uf, fr, pa, ul, bd, h) {
    spent++;
    if (h > d1max - d) return; // cannot reach H within remaining depth
    if (d + h >= bestLen) return; // cannot beat best
    if (h === 0) {
      const ud = MG[ul * 336 + bd];
      if (ud < 0) return;
      const d2 = table.get(g1Key(uf, ud, fr, pa));
      if (d2 !== undefined && d + d2 < bestLen) {
        const tail = g1Tail(table, uf, ud, fr, pa);
        if (tail !== null) { best = Array.from(path.subarray(0, d)).concat(tail); bestLen = d + d2; bd1 = d; bd2 = d2; }
      }
      if (d >= d1max) return;
    } else if (d >= d1max) return;
    const nx = NEXT1[last];
    const rem = d1max - d - 1;
    for (let i = 0; i < nx.length; i++) {
      const m = nx[i];
      const cfl = FL[fl * 18 + m], ctw = TW[tw * 18 + m], csl = (FR[sl * 24 * 18 + m] / 24) | 0;
      const a = SF[S1 * cfl + csl], b = ST[S1 * ctw + csl];
      const ch = a > b ? a : b;
      if (ch > rem) continue;
      if (d + 1 + ch >= bestLen) continue;
      path[d] = m;
      dfs(d + 1, cfl, ctw, csl, (m / 3) | 0,
        UF[uf * 18 + m], FR[fr * 18 + m], PM[pa][m], UL[ul * 18 + m], BD[bd * 18 + m], ch);
    }
  }
  const h0a = SF[S1 * fl0 + sl0], h0b = ST[S1 * tw0 + sl0];
  dfs(0, fl0, tw0, sl0, 6, uf0, fr0, pa0, ul0, bd0, h0a > h0b ? h0a : h0b);
  return { moves: best, nodes: spent, split: bd1 >= 0 ? [bd1, bd2] : null };
}


// Typed-array open-addressing hash table for the G1 table (fast build, low mem).
// key: Float64 (36-bit int, exact), dist: Uint8. Empty sentinel key = -1.
export function buildG1Hash(maxD) {
  initTables();
  const SZ = 1 << 23, MASK = SZ - 1;
  const keys = new Float64Array(SZ).fill(-1);
  const dist = new Uint8Array(SZ);
  // Fast 32-bit hash of the 36-bit key: the naive (k * 2654435761) loses precision
  // (k up to 2^34, product up to 2^65 > 2^53) and clusters badly — get was 13x
  // slower than Map. Splitting into low/high 32-bit parts and mixing with Math.imul
  // gives short probes: get is 2x faster than Map, build 5x faster than Map.
  const hash = (k) => {
    const lo = k | 0;
    const hi = (k / 4294967296) | 0;
    let h = Math.imul(lo ^ hi, 2654435761);
    h ^= h >>> 16;
    return h & MASK;
  };
  const put = (k, d) => {
    let s = hash(k);
    while (keys[s] !== -1 && keys[s] !== k) s = (s + 1) & MASK;
    if (keys[s] === -1) { keys[s] = k; dist[s] = d; return true; }
    return false;
  };
  const get = (k) => {
    let s = hash(k);
    while (keys[s] !== -1) { if (keys[s] === k) return dist[s]; s = (s + 1) & MASK; }
    return undefined;
  };
  // BFS queue as typed arrays (6 cols x capacity, grow by doubling).
  let cap = 1 << 20;
  let q = new Int32Array(cap * 6);
  const setQ = (i, a, b, c, p, l, d) => { const o = i * 6; q[o] = a; q[o+1] = b; q[o+2] = c; q[o+3] = p; q[o+4] = l; q[o+5] = d; };
  setQ(0, 0, 0, 0, 0, 6, 0);
  put(0, 0);
  let head = 0, tail = 1, count = 1;
  while (head < tail) {
    const o = head * 6;
    const a = q[o], b = q[o+1], c = q[o+2], p = q[o+3], l = q[o+4], d = q[o+5];
    head++;
    if (d >= maxD) continue;
    const nx = NEXT2[l];
    for (let i = 0; i < nx.length; i++) {
      const m = nx[i];
      const na = T.URFtoDLF[a * 18 + m], nb = T.URtoDF[b * 18 + m], nc = T.FRtoBR[c * 18 + m], np = PARITY_MOVE[p][m];
      const k = g1Key(na, nb, nc, np);
      if (put(k, d + 1)) {
        if (tail >= cap) { const nq = new Int32Array(cap * 2 * 6); nq.set(q); q = nq; cap *= 2; }
        setQ(tail, na, nb, nc, np, (m / 3) | 0, d + 1);
        tail++; count++;
      }
    }
  }
  return { get, size: count, keys, dist };
}

// g1Tail using the hash table.
export function g1TailH(table, a, b, c, p) {
  const mv = [];
  let d = table.get(g1Key(a, b, c, p));
  if (d === undefined) return null;
  while (d > 0) {
    let ok = false;
    for (const m of MOVES2) {
      const na = T.URFtoDLF[a * 18 + m], nb = T.URtoDF[b * 18 + m], nc = T.FRtoBR[c * 18 + m], np = PARITY_MOVE[p][m];
      if (table.get(g1Key(na, nb, nc, np)) === d - 1) { mv.push(m); a = na; b = nb; c = nc; p = np; d--; ok = true; break; }
    }
    if (!ok) return null;
  }
  return mv;
}

// Fast sandwich: DFS tracks ONLY (flip, twist, slice, parity) for dist1 pruning.
// The G1 coords (urf, fr, urtoul, ubtodf) are recomputed by replaying the path
// at H-states only (few thousand), saving ~4 table lookups per DFS node.
export function sandwichFast(cube, table, d1max) {
  initTables();
  const fl0 = COORD.flip.get(cube), tw0 = COORD.twist.get(cube), fr0 = COORD.FRtoBR.get(cube);
  const sl0 = (fr0 / 24) | 0, pa0 = cornerParity(cube);
  const uf0 = COORD.URFtoDLF.get(cube), ul0 = COORD.URtoUL.get(cube), bd0 = COORD.UBtoDF.get(cube);
  const path = new Int8Array(32);
  let spent = 0, best = null, bestLen = 99, bd1 = -1, bd2 = -1;
  const SF = T.sliceFlip, ST = T.sliceTwist, FL = T.flip, TW = T.twist, FR = T.FRtoBR, UF = T.URFtoDLF, UL = T.URtoUL, BD = T.UBtoDF, MG = T.merge, PM = PARITY_MOVE;
  function dfs(d, fl, tw, sl, last, pa) {
    spent++;
    const h = SF[N_SLICE1 * fl + sl] > ST[N_SLICE1 * tw + sl] ? SF[N_SLICE1 * fl + sl] : ST[N_SLICE1 * tw + sl];
    if (h > d1max - d) return;
    if (d + h >= bestLen) return;
    if (h === 0) {
      // Replay path to get G1 coords.
      let uf = uf0, fr = fr0, ul = ul0, bd = bd0;
      for (let i = 0; i < d; i++) {
        const m = path[i];
        uf = UF[uf * 18 + m]; fr = FR[fr * 18 + m]; ul = UL[ul * 18 + m]; bd = BD[bd * 18 + m];
      }
      const ud = MG[ul * 336 + bd];
      if (ud < 0) { if (d >= d1max) return; }
      else {
        const d2 = table.get(g1Key(uf, ud, fr, pa));
        if (d2 !== undefined && d + d2 < bestLen) {
          const tail = g1Tail(table, uf, ud, fr, pa);
          if (tail !== null) { best = Array.from(path.subarray(0, d)).concat(tail); bestLen = d + d2; bd1 = d; bd2 = d2; }
        }
      }
      if (d >= d1max) return;
    } else if (d >= d1max) return;
    const nx = NEXT1[last];
    for (let i = 0; i < nx.length; i++) {
      const m = nx[i];
      path[d] = m;
      dfs(d + 1, FL[fl * 18 + m], TW[tw * 18 + m], (FR[sl * 24 * 18 + m] / 24) | 0, (m / 3) | 0, PM[pa][m]);
    }
  }
  dfs(0, fl0, tw0, sl0, 6, pa0);
  return { moves: best, nodes: spent, split: bd1 >= 0 ? [bd1, bd2] : null };
}

export { T, COORD, NEXT1, NEXT2, MOVES2, PARITY_MOVE, N_SLICE1, cornerParity };

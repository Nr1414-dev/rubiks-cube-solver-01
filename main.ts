// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261129.
// Kociemba two-phase, written from scratch in this session: cubie model,
// twist/flip/slice + corner/edge permutation coordinates, move tables and
// pruning tables generated at run time by BFS, IDA* search in both phases,
// three whole-cube axis pairs plus the inverse cube (six search variants —
// one ordering per axis-pair class), node-count budgets only
// (no clock, no unseeded random) so two runs are byte-identical.
// Node 22, standard library only, no network, no npm.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cube geometry (the competition's own definitions, from the kit's
// generator/subject/cube.mjs header): faces U R F D L B, facelet string in
// Kociemba order, 18 moves, face * 3 + power (0 = quarter CW, 1 = half,
// 2 = quarter CCW). A move is a quarter turn of a face as seen from outside.
// ---------------------------------------------------------------------------
const FACES = 'URFDLB';
const FACE_IDX = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };
// Corner positions URF UFL ULB UBR DFR DLF DBL DRB; edge positions
// UR UF UL UB DR DF DL DB FR FL BL BR.
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];
// Facelet indices of each corner / edge position (Kociemba net).
const FL = (face, n) => 9 * FACE_IDX[face] + n - 1;
const CORNER_FACELET = [
  [FL('U', 9), FL('R', 1), FL('F', 3)], [FL('U', 7), FL('F', 1), FL('L', 3)],
  [FL('U', 1), FL('L', 1), FL('B', 3)], [FL('U', 3), FL('B', 1), FL('R', 3)],
  [FL('D', 3), FL('F', 9), FL('R', 7)], [FL('D', 1), FL('L', 9), FL('F', 7)],
  [FL('D', 7), FL('B', 9), FL('L', 7)], [FL('D', 9), FL('R', 9), FL('B', 7)],
];
const EDGE_FACELET = [
  [FL('U', 6), FL('R', 2)], [FL('U', 8), FL('F', 2)], [FL('U', 4), FL('L', 2)], [FL('U', 2), FL('B', 2)],
  [FL('D', 6), FL('R', 8)], [FL('D', 2), FL('F', 8)], [FL('D', 4), FL('L', 8)], [FL('D', 8), FL('B', 8)],
  [FL('F', 6), FL('R', 4)], [FL('F', 4), FL('L', 6)], [FL('B', 6), FL('L', 4)], [FL('B', 4), FL('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
const MOVE_NAME = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// Opposite face of f (U<->D, R<->L, F<->B).
const OPP = [3, 4, 5, 0, 1, 2];

// A cubie cube: cp/co (8 corners), ep/eo (12 edges). Plain arrays.
function solvedCubie() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function cloneCubie(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
// Apply one quarter turn of `face` to cubie c in place (this = this * move).
function quarterTurn(c, face) {
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  const mcp = BASIC_CP[face]; const mco = BASIC_CO[face];
  const mep = BASIC_EP[face]; const meo = BASIC_EO[face];
  for (let i = 0; i < 8; i++) { const s = mcp[i]; cp[i] = c.cp[s]; co[i] = (c.co[s] + mco[i]) % 3; }
  for (let i = 0; i < 12; i++) { const s = mep[i]; ep[i] = c.ep[s]; eo[i] = (c.eo[s] + meo[i]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  return c;
}
// Apply move number m (face*3+power) to cubie c in place.
function applyMove(c, m) {
  const face = (m / 3) | 0; const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) quarterTurn(c, face);
  return c;
}
function applyMoves(c, moves) { for (const m of moves) applyMove(c, m); return c; }
function isSolvedCubie(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
function invertMove(m) { const p = m % 3; return p === 1 ? m : (m - p) + (2 - p); }
function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) out[i] = invertMove(moves[moves.length - 1 - i]);
  return out;
}
// Inverse cube: the cube that undoes c.
function invertCubie(c) {
  const out = solvedCubie();
  for (let i = 0; i < 8; i++) { out.cp[c.cp[i]] = i; out.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { out.ep[c.ep[i]] = i; out.eo[c.ep[i]] = c.eo[i]; }
  return out;
}
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++)
    out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++)
    out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
// Parse a 54-letter facelet string to a cubie, or null when it names no cube.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCubie();
  const seenC = new Set(); const seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// ---------------------------------------------------------------------------
// Two-phase coordinates. twist in [0,2187), flip in [0,2048), slice in
// [0,495) (rank of the 4 middle-edge slots; solved = 494), corner perm in
// [0,40320), UD-edge perm in [0,40320), middle-edge perm in [0,24).
// ---------------------------------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= 12; k++) BINOM[n][k] = (k < 0 || k > n) ? 0 : (k === 0 || k === n) ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k];
}
function encodeTwist(c) {
  let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + c.co[i]; return t;
}
function decodeTwist(t, c) {
  let sum = 0;
  for (let i = 0; i < 7; i++) { c.co[i] = t % 3; sum += c.co[i]; t = (t / 3) | 0; }
  c.co[7] = (3 - (sum % 3)) % 3;
}
function encodeFlip(c) {
  let f = 0; for (let i = 10; i >= 0; i--) f = f * 2 + c.eo[i]; return f;
}
function decodeFlip(f, c) {
  let sum = 0;
  for (let i = 0; i < 11; i++) { c.eo[i] = f & 1; sum += c.eo[i]; f >>= 1; }
  c.eo[11] = sum % 2;
}
function encodeSlice(c) {
  // Rank of the subset {i : ep[i] >= 8} (the 4 middle edges) among 12 slots.
  let rank = 0; let j = 0;
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) { rank += BINOM[i][j + 1]; j++; }
  return rank;
}
function decodeSlice(s, c) {
  // Unrank: find the 4 slots holding middle edges 8..11.
  const slots = [];
  let r = s;
  for (let j = 3; j >= 0; j--) {
    let p = j;
    while (p + 1 <= 11 && BINOM[p + 1][j + 1] <= r) p++;
    slots.push(p); r -= BINOM[p][j + 1];
  }
  slots.sort((a, b) => a - b);
  let mi = 0; let ui = 0;
  for (let i = 0; i < 12; i++) {
    if (mi < 4 && slots[mi] === i) { c.ep[i] = 8 + mi; mi++; }
    else { c.ep[i] = ui; ui++; }
    c.eo[i] = 0;
  }
}
function lehmerEncode(perm, n) {
  let code = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (perm[j] < perm[i]) smaller++;
    code += smaller * FACT[n - 1 - i];
  }
  return code;
}
function lehmerDecode(code, n, out) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (code / f) | 0; code %= f;
    out[i] = avail.splice(d, 1)[0];
  }
}
function encodeCPerm(c) { return lehmerEncode(c.cp, 8); }
function decodeCPerm(p, c) {
  lehmerDecode(p, 8, c.cp);
  for (let i = 0; i < 8; i++) c.co[i] = 0;
}
function encodeEPerm(c) { return lehmerEncode(c.ep.slice(0, 8), 8); }
function decodeEPerm(p, c) {
  lehmerDecode(p, 8, c.ep);
  for (let i = 8; i < 12; i++) c.ep[i] = i;
  for (let i = 0; i < 12; i++) c.eo[i] = 0;
}
function encodeMPerm(c) {
  const m = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  return lehmerEncode(m, 4);
}
function decodeMPerm(p, c) {
  const m = [0, 0, 0, 0];
  lehmerDecode(p, 4, m);
  for (let i = 0; i < 8; i++) c.ep[i] = i;
  for (let i = 0; i < 4; i++) c.ep[8 + i] = 8 + m[i];
  for (let i = 0; i < 12; i++) c.eo[i] = 0;
}
const SLICE_SOLVED = 494; // rank of slots {8,9,10,11}

// Move tables: coordAfter[coord * 18 + move]. Built by decoding a cubie
// with that coordinate (everything else solved), applying the move, and
// re-encoding. This is the definition of the tables, computed at run time.
// NOTE: edgePerm/mPerm tables are only built for the 10 phase-2 moves: for
// the other 8 moves the coordinates are not defined (see the note above
// the edge stack). Entries for other moves stay 0 and are never read.
function buildMoveTable(size, decode, encode, moves) {
  const tab = new Int32Array(size * 18);
  for (let v = 0; v < size; v++) {
    const s = solvedCubie();
    decode(v, s);
    for (const m of moves) {
      const t = cloneCubie(s);
      applyMove(t, m);
      tab[v * 18 + m] = encode(t);
    }
  }
  return tab;
}
let TWIST_MOVE; let FLIP_MOVE; let SLICE_MOVE;
let CPERM_MOVE; let EPERM_MOVE; let MPERM_MOVE;
function buildTables() {
  TWIST_MOVE = buildMoveTable(2187, decodeTwist, encodeTwist, ALL18);
  FLIP_MOVE = buildMoveTable(2048, decodeFlip, encodeFlip, ALL18);
  SLICE_MOVE = buildMoveTable(495, decodeSlice, encodeSlice, ALL18);
  CPERM_MOVE = buildMoveTable(40320, decodeCPerm, encodeCPerm, ALL18);
  EPERM_MOVE = buildMoveTable(40320, decodeEPerm, encodeEPerm, P2MOVES);
  MPERM_MOVE = buildMoveTable(24, decodeMPerm, encodeMPerm, P2MOVES);
}

// ---------------------------------------------------------------------------
// Pruning tables, generated at run time by BFS from the solved state.
// Phase 1: (twist,slice) and (flip,slice). Phase 2: (cornerPerm,mPerm)
// and (edgePerm,mPerm). Values are exact BFS distances (Int8).
// ---------------------------------------------------------------------------
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U/D any power, R/L/F/B half
const ALL18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
function buildPrun(sizeA, sizeB, moveA, moveB, moves, startA, startB) {
  const total = sizeA * sizeB;
  const tab = new Int8Array(total);
  for (let i = 0; i < total; i++) tab[i] = -1;
  const queue = new Int32Array(total);
  let head = 0; let tail = 0;
  const start = startA * sizeB + startB;
  tab[start] = 0; queue[tail++] = start;
  while (head < tail) {
    const idx = queue[head++];
    const d = tab[idx];
    const a = (idx / sizeB) | 0; const b = idx % sizeB;
    for (let k = 0; k < moves.length; k++) {
      const m = moves[k];
      const na = moveA[a * 18 + m];
      const nb = moveB[b * 18 + m];
      const ni = na * sizeB + nb;
      if (tab[ni] < 0) { tab[ni] = d + 1; queue[tail++] = ni; }
    }
  }
  return tab;
}
let TWIST_SLICE_PRUN; let FLIP_SLICE_PRUN; let CPERM_PRUN; let EPERM_PRUN;
function buildPruning() {
  TWIST_SLICE_PRUN = buildPrun(2187, 495, TWIST_MOVE, SLICE_MOVE, ALL18, 0, SLICE_SOLVED);
  FLIP_SLICE_PRUN = buildPrun(2048, 495, FLIP_MOVE, SLICE_MOVE, ALL18, 0, SLICE_SOLVED);
  CPERM_PRUN = buildPrun(40320, 24, CPERM_MOVE, MPERM_MOVE, P2MOVES, 0, 0);
  EPERM_PRUN = buildPrun(40320, 24, EPERM_MOVE, MPERM_MOVE, P2MOVES, 0, 0);
}

// ---------------------------------------------------------------------------
// IDA* search. All budgets are node counts (never the clock), so the search
// is fully deterministic. Move pruning: never repeat a face, and of an
// opposite pair only the higher-numbered face may follow the lower one
// (U then D is allowed, D then U is the same state reached another way).
// ---------------------------------------------------------------------------
let gNodes = 0; let gLimit = 0; let gAbort = false;
// Per-call phase-2 budget: a single G1 state whose phase-2 search fails
// must not eat the whole attempt budget. When a phase-2 call exceeds its
// sub-budget it aborts only that call (gD2Abort), and phase 1 moves on to
// the next G1 state. A phase-2 call that can succeed normally needs only
// a few thousand nodes (measured: mean ~2.7k, max ~19k on random G1 cubes).
const DFS2_SUB_BUDGET = 30000;
let gD2Limit = 0; let gD2Abort = false;
const gPath1 = new Int8Array(32);
const gPath2 = new Int8Array(32);
let gFound1Len = 0; let gFound2Len = 0;
// Depth-indexed scratch for ordering child moves by heuristic (smallest
// first). Deterministic: ties keep the fixed move order. Phase 1 and phase 2
// MUST have separate scratch: phase 2 runs inside phase 1's loop, so sharing
// one array would let a phase-2 call overwrite phase 1's ordering list
// while phase 1 is still iterating over it.
const ORD1_H = []; const ORD1_M = []; const ORD2_H = []; const ORD2_M = [];
for (let d = 0; d < 33; d++) {
  ORD1_H.push(new Int8Array(18)); ORD1_M.push(new Int8Array(18));
  ORD2_H.push(new Int8Array(18)); ORD2_M.push(new Int8Array(18));
}
// Lehmer code of n values read from an Int8Array at offset off, with no
// allocation (subtracting a constant from all values preserves order, so
// the middle-edge values 8..11 read at offset 8 encode directly).
function lehmerEncodeView(a, off, n) {
  let code = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    const v = a[off + i];
    for (let j = i + 1; j < n; j++) if (a[off + j] < v) smaller++;
    code += smaller * FACT[n - 1 - i];
  }
  return code;
}

function dfs2(cp, ep, mp, depth, maxD, prevFace) {
  if (gAbort || gD2Abort) return false;
  gNodes++;
  if (gNodes > gLimit) { gAbort = true; return false; }
  if (gNodes > gD2Limit) { gD2Abort = true; return false; }
  const h = Math.max(CPERM_PRUN[cp * 24 + mp], EPERM_PRUN[ep * 24 + mp]);
  if (h === 0) { gFound2Len = depth; return true; }
  if (depth + h > maxD) return false;
  if (depth === maxD) return false;
  // Order the phase-2 moves by the child's heuristic, smallest first.
  const oh = ORD2_H[depth]; const om = ORD2_M[depth];
  let n = 0;
  for (let k = 0; k < P2MOVES.length; k++) {
    const m = P2MOVES[k];
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && f === OPP[prevFace] && f < prevFace) continue;
    const ncp = CPERM_MOVE[cp * 18 + m];
    const nep = EPERM_MOVE[ep * 18 + m];
    const nmp = MPERM_MOVE[mp * 18 + m];
    const ch = Math.max(CPERM_PRUN[ncp * 24 + nmp], EPERM_PRUN[nep * 24 + nmp]);
    if (depth + 1 + ch > maxD) continue;
    // Insertion sort by ch (stable: equal keys keep move order).
    let j = n;
    while (j > 0 && oh[j - 1] > ch) { oh[j] = oh[j - 1]; om[j] = om[j - 1]; j--; }
    oh[j] = ch; om[j] = m; n++;
  }
  for (let k = 0; k < n; k++) {
    const m = om[k];
    const f = (m / 3) | 0;
    gPath2[depth] = m;
    if (dfs2(CPERM_MOVE[cp * 18 + m], EPERM_MOVE[ep * 18 + m], MPERM_MOVE[mp * 18 + m], depth + 1, maxD, f)) return true;
    if (gAbort || gD2Abort) return false;
  }
  return false;
}

// Edge-permutation move tables for the FULL 18 moves are NOT defined: outside
// G1 a middle edge can sit in a UD slot, so (edgePerm, mPerm) is meaningless
// there. Phase 1 therefore tracks the edge cubies directly (ep/eo arrays),
// and only reads edgePerm/mPerm once the cube is in G1, where they are
// well-defined. The tables below give, for each of the 18 moves, where each
// edge slot's cubie comes from and whether its orientation flips.
const EP_SRC = []; const EO_FLIP = [];
for (let m = 0; m < 18; m++) {
  const c = solvedCubie();
  applyMove(c, m);
  EP_SRC[m] = c.ep.slice();
  EO_FLIP[m] = c.eo.slice();
}
// The phase-1 DFS does NOT maintain the edge arrays per child: that costs
// ~50 operations per child and dominates the search. Instead, when a G1
// node is reached, the edge state is recovered by replaying the current
// phase-1 path (gPath1) from the attempt's starting cube. G1 nodes are a
// minority of the tree, so replay is far cheaper than per-child updates.
const gBaseEp = new Int8Array(12); const gBaseEo = new Int8Array(12);
const gReplayEp = new Int8Array(12); const gReplayEo = new Int8Array(12);
const gTmpEp = new Int8Array(12); const gTmpEo = new Int8Array(12);

function dfs1(tw, fl, sl, cp, depth, maxD1, totalLimit, prevFace) {
  if (gAbort) return false;
  gNodes++;
  if (gNodes > gLimit) { gAbort = true; return false; }
  const h1 = Math.max(TWIST_SLICE_PRUN[tw * 495 + sl], FLIP_SLICE_PRUN[fl * 495 + sl]);
  if (depth + h1 > maxD1) return false;
  if (h1 === 0) {
    // In G1: the UD slots hold exactly the UD edges, so edgePerm/mPerm read
    // off the replayed edge state are well-defined here.
    for (let i = 0; i < 12; i++) { gReplayEp[i] = gBaseEp[i]; gReplayEo[i] = gBaseEo[i]; }
    for (let d = 0; d < depth; d++) {
      const m = gPath1[d];
      const src = EP_SRC[m]; const flp = EO_FLIP[m];
      for (let i = 0; i < 12; i++) { gTmpEp[i] = gReplayEp[i]; gTmpEo[i] = gReplayEo[i]; }
      for (let i = 0; i < 12; i++) { gReplayEp[i] = gTmpEp[src[i]]; gReplayEo[i] = gTmpEo[src[i]] ^ flp[i]; }
    }
    const ep = lehmerEncodeView(gReplayEp, 0, 8);
    const mp = lehmerEncodeView(gReplayEp, 8, 4);
    const rem = totalLimit - depth;
    if (rem >= 0) {
      gD2Limit = gNodes + DFS2_SUB_BUDGET; gD2Abort = false;
      if (dfs2(cp, ep, mp, 0, rem, -1)) { gFound1Len = depth; return true; }
      gD2Abort = false; // a failed/aborted phase-2 call must not poison later ones
    }
    if (gAbort) return false;
    if (depth === maxD1) return false;
  }
  if (depth === maxD1) return false;
  // Order the child moves by the child's phase-1 heuristic, smallest first.
  const oh = ORD1_H[depth]; const om = ORD1_M[depth];
  let n = 0;
  for (let f = 0; f < 6; f++) {
    if (f === prevFace) continue;
    if (prevFace >= 0 && f === OPP[prevFace] && f < prevFace) continue;
    for (let p = 0; p < 3; p++) {
      const m = f * 3 + p;
      const ntw = TWIST_MOVE[tw * 18 + m];
      const nfl = FLIP_MOVE[fl * 18 + m];
      const nsl = SLICE_MOVE[sl * 18 + m];
      const ch = Math.max(TWIST_SLICE_PRUN[ntw * 495 + nsl], FLIP_SLICE_PRUN[nfl * 495 + nsl]);
      if (depth + 1 + ch > maxD1) continue;
      let j = n;
      while (j > 0 && oh[j - 1] > ch) { oh[j] = oh[j - 1]; om[j] = om[j - 1]; j--; }
      oh[j] = ch; om[j] = m; n++;
    }
  }
  for (let k = 0; k < n; k++) {
    const m = om[k];
    const f = (m / 3) | 0;
    gPath1[depth] = m;
    if (dfs1(TWIST_MOVE[tw * 18 + m], FLIP_MOVE[fl * 18 + m], SLICE_MOVE[sl * 18 + m],
      CPERM_MOVE[cp * 18 + m], depth + 1, maxD1, totalLimit, f)) return true;
    if (gAbort) return false;
  }
  return false;
}

// One bounded two-phase attempt on a cubie. Always returns the nodes spent;
// `moves` is null when no solution of length <= totalLimit was found in budget.
// Seeds the phase-1 edge stack from the cubie before searching.
function attempt(cube, totalLimit, maxD1, nodeBudget) {
  gNodes = 0; gLimit = nodeBudget; gAbort = false;
  gFound1Len = 0; gFound2Len = 0;
  for (let i = 0; i < 12; i++) { gBaseEp[i] = cube.ep[i]; gBaseEo[i] = cube.eo[i]; }
  const ok = dfs1(encodeTwist(cube), encodeFlip(cube), encodeSlice(cube),
    encodeCPerm(cube), 0, Math.min(totalLimit, maxD1), totalLimit, -1);
  const spent = gNodes;
  if (!ok) return { moves: null, nodes: spent, aborted: gAbort };
  const moves = [];
  for (let i = 0; i < gFound1Len; i++) moves.push(gPath1[i]);
  for (let i = 0; i < gFound2Len; i++) moves.push(gPath2[i]);
  return { moves, nodes: spent, aborted: gAbort, p1: gFound1Len };
}

// ---------------------------------------------------------------------------
// Whole-cube rotations (six axes). A facelet is located by its 3D position
// and outward normal; a rotation is fixed by which old face becomes U and
// which becomes F. The maps are computed from the geometry at run time, so
// no hand-written permutation can silently be a reflection.
// ---------------------------------------------------------------------------
const FACE_NORMAL = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] };
const FACE_OF_NORMAL = { '1,0,0': 'R', '-1,0,0': 'L', '0,1,0': 'U', '0,-1,0': 'D', '0,0,1': 'F', '0,0,-1': 'B' };
function faceletPos(face, r, c) {
  if (face === 'U') return [c - 1, 1, r - 1];
  if (face === 'D') return [c - 1, -1, 1 - r];
  if (face === 'F') return [c - 1, 1 - r, 1];
  if (face === 'B') return [1 - c, 1 - r, -1];
  if (face === 'R') return [1, 1 - r, 1 - c];
  return [-1, 1 - r, c - 1]; // L
}
const FACELET_POS = []; const FACELET_NORM = []; const FACELET_KEY = new Map();
for (let fi = 0; fi < 6; fi++) {
  const face = FACES[fi];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const idx = fi * 9 + r * 3 + c;
    const p = faceletPos(face, r, c);
    const n = FACE_NORMAL[face];
    FACELET_POS[idx] = p; FACELET_NORM[idx] = n;
    FACELET_KEY.set(p.join(',') + '|' + n.join(','), idx);
  }
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function makeAxis(up, front) {
  const a = FACE_NORMAL[up]; const b = FACE_NORMAL[front];
  const c3 = cross3(a, b); // normal that rotates onto +x (R)
  const perm = new Array(54); // perm[newIdx] = oldIdx
  for (let i = 0; i < 54; i++) {
    const p = FACELET_POS[i]; const n = FACELET_NORM[i];
    const p2 = [dot3(p, c3), dot3(p, a), dot3(p, b)];
    const n2 = [dot3(n, c3), dot3(n, a), dot3(n, b)];
    const j = FACELET_KEY.get(p2.join(',') + '|' + n2.join(','));
    if (j === undefined) throw new Error('rotation geometry has no image facelet');
    perm[j] = i;
  }
  const rFace = FACE_OF_NORMAL[c3.join(',')];
  const moveMap = { U: up, F: front, R: rFace, D: FACES[OPP[FACE_IDX[up]]], B: FACES[OPP[FACE_IDX[front]]], L: FACES[OPP[FACE_IDX[rFace]]] };
  // Relabel colours: a facelet whose colour was the old face `f` now sits on
  // the face the rotation carries `f` to, so its letter becomes that face.
  // moveMap maps new face -> old face; relabel is its inverse (old -> new).
  const relabel = {};
  for (const nf of ['U', 'R', 'F', 'D', 'L', 'B']) relabel[moveMap[nf]] = nf;
  return { perm, moveMap, relabel };
}
// Six axes: which old face is up, and which is front. (U,F) is the identity.
const AXES = [makeAxis('U', 'F'), makeAxis('D', 'F'), makeAxis('F', 'D'), makeAxis('B', 'U'), makeAxis('R', 'F'), makeAxis('L', 'F')];
function transformFacelets(s, axis) {
  const out = new Array(54);
  for (let j = 0; j < 54; j++) out[j] = axis.relabel[s[axis.perm[j]]];
  return out.join('');
}
function mapMovesBack(moves, axis) {
  return moves.map((m) => {
    const newFace = FACES[(m / 3) | 0];
    const oldFace = axis.moveMap[newFace];
    return FACE_IDX[oldFace] * 3 + (m % 3);
  });
}

// ---------------------------------------------------------------------------
// Per-cube solving. Two stages, all budgets in node counts:
//  Stage 1 (cheap breadth): 6 variants (3 axis pairs x {cube, inverse})
//    tried at short totals with shallow phase-1 depth. Exhaustion at depth
//    10 costs ~15-60k nodes, at depth 11 ~70-400k, so a full sweep is
//    affordable and usually finds 16-19 move solutions.
//  Stage 2 (deep): the best 1-2 variants per cube at phase-1 depth 12,
//    for cubes still at 19+ moves. Worst cubes first.
//  Fallback: a deep single-axis attempt, then an empty (format-valid) answer.
// ---------------------------------------------------------------------------
const STAGE1_PAIRS = [[15, 10, 150000], [16, 10, 150000], [17, 11, 400000], [18, 11, 400000], [19, 11, 400000], [20, 11, 400000]];
const TOTAL_NODE_BUDGET = 70000000;
const STAGE1_CUBE_CAP = 5000000;
const STAGE2_CUBE_CAP = 10000000;
const STAGE2_ATTEMPT_BUDGET = 3000000;
const FALLBACK_TOTAL = 26;
const FALLBACK_MAXD1 = 15;
const FALLBACK_BUDGET = 3000000;

// Six search variants for one cube: three whole-cube axis pairs, each on
// the cube and on its inverse (a solution of the inverse, inverted, solves
// the cube, and its search tree is different). Only ONE ordering per
// axis pair is tried (axes 0, 2, 4): the two orderings of a pair have
// identical exhaustion node counts and identical found/not-found on every
// cube measured, so the second ordering only doubles the sweep cost.
// The three axis pairs x {cube, inverse} are the six genuinely different
// searches; a rotation or reflection can add no new one at a fixed
// (total, phase-1 depth), because the move pruning is complete and the
// pruning tables are exact BFS distances.
function buildVariants(cube) {
  const variants = [];
  const facelets = toFacelets(cube);
  const invFacelets = toFacelets(invertCubie(cube));
  for (let ai = 0; ai < AXES.length; ai++) {
    if (ai % 2 === 1) continue; // one ordering per axis-pair class
    const axis = AXES[ai];
    const tc = fromFacelets(transformFacelets(facelets, axis));
    if (tc) variants.push({ cube: tc, mapBack: (mv) => mapMovesBack(mv, axis), axis: ai, inv: false });
    const ti = fromFacelets(transformFacelets(invFacelets, axis));
    if (ti) variants.push({ cube: ti, mapBack: (mv) => invertMoves(mapMovesBack(mv, axis)), axis: ai, inv: true });
  }
  return variants;
}

// Try the (total, maxD1, budget) pairs in order on one variant. Pairs with
// total >= bestLen cannot improve the incumbent and are skipped. Returns
// {moves|null, spent, variantBest, p1} where variantBest is this variant's
// shortest solution length (Infinity when it found none) and p1 is the
// phase-1 length of that solution (0 when none): a solution whose p1 sits
// at the depth cap is the best hint that a deeper phase 1 may shorten it.
function solveVariant(v, pairs, bestLen, budgetLeft) {
  let spent = 0;
  let variantBest = Infinity;
  let bestMoves = null;
  let bestP1 = 0;
  for (const [total, maxD1, bud] of pairs) {
    if (total >= bestLen) break;
    if (budgetLeft - spent <= 20000) break;
    const per = Math.min(bud, budgetLeft - spent);
    const r = attempt(v.cube, total, maxD1, per);
    spent += r.nodes;
    if (r.moves) {
      const mv = v.mapBack(r.moves);
      if (mv.length < variantBest) { variantBest = mv.length; bestMoves = mv; bestP1 = r.p1 || 0; }
      break; // first success at increasing totals is this variant's minimum
    }
  }
  return { moves: bestMoves, spent, variantBest, p1: bestP1 };
}

// Stage 1 for one cube: cheap sweep over all variants. `cap` is this
// cube's fair share of the remaining budget: the caller sizes it as the
// remaining budget divided by the cubes still to go, so a long first cube
// can never starve the later ones (a cube left with no answer scores 0).
function stage1(cube, cap) {
  const variants = buildVariants(cube);
  let best = null; let bestLen = Infinity; let spent = 0;
  const order = [];
  for (const v of variants) {
    if (bestLen <= 15) break;
    if (spent >= cap) break;
    const r = solveVariant(v, STAGE1_PAIRS, bestLen, cap - spent);
    spent += r.spent;
    order.push({ v, len: r.variantBest, p1: r.p1 });
    if (r.moves && r.moves.length < bestLen) { bestLen = r.moves.length; best = r.moves; }
  }
  return { best, bestLen, spent, order };
}

// Stage 2 for one cube: deepen at phase-1 depth 12 with a PRECISE target:
// attempt(bestLen - 1, 12) finds a solution of length <= bestLen - 1 or
// exhausts; a larger target would return the first (possibly longer)
// solution instead. One attempt per variant, 3M nodes each: exhaustion at
// depth 12 costs at most ~2.8M, so an attempt either finds the improvement
// or proves it does not exist at this depth for that variant.
// Variant order: variants that found a stage-1 solution first, shortest
// first, then the ones that found nothing (a no-solution variant can still
// be the winner — i002's 17 came from one — so they are tried, last).
function stage2(cube, best, bestLen, order, budgetLeft) {
  let spent = 0;
  const cap = Math.min(STAGE2_CUBE_CAP, budgetLeft);
  // Creation order: the stage-1 per-variant lengths are NOT a reliable
  // ranking (a variant tried after the incumbent improved never gets its
  // own length recorded — its pairs are cut off — so len-order would bury
  // late winners). Winners are spread over all 6 variants.
  for (const { v } of order) {
    if (v.axis % 2 === 1) continue; // one ordering per axis-pair class
    // Floor 16 (not 17): a cube that just improved to 17 may improve again
    // to 16 in the same pass; the per-cube cap bounds the cost. 15 is not
    // chased: depth-12 ceiling probes show no 15 exists for a 16-cube.
    if (bestLen <= 16) break;
    if (spent >= cap) break;
    const per = Math.min(STAGE2_ATTEMPT_BUDGET, cap - spent);
    const r = attempt(v.cube, bestLen - 1, 12, per);
    spent += r.nodes;
    if (r.moves) {
      const mv = v.mapBack(r.moves);
      if (mv.length < bestLen) { bestLen = mv.length; best = mv; }
      // Re-try the SAME variant at the new lower target while it keeps
      // finding: the class that just found is the cheapest path to a second
      // improvement (a 16 lives on the same variant as its 17, and that
      // variant is never revisited by a single-pass loop). The re-try is
      // bounded by the floor and the global budget, not the per-cube cap,
      // so a late find still gets its re-try.
      while (bestLen > 16) {
        if (budgetLeft - spent <= 20000) break;
        const per2 = Math.min(STAGE2_ATTEMPT_BUDGET, budgetLeft - spent);
        const r2 = attempt(v.cube, bestLen - 1, 12, per2);
        spent += r2.nodes;
        if (!r2.moves) break;
        const mv2 = v.mapBack(r2.moves);
        if (mv2.length >= bestLen) break;
        bestLen = mv2.length; best = mv2;
      }
      // Stop this cube after the finder re-try: the remaining variants are
      // "cold" and the budget is better spent on other cubes' first
      // improvements.
      break;
    }
  }
  return { best, bestLen, spent };
}

// Rescue for a cube with no stage-1 solution at all: try depth 12 on the
// variants in creation order until one answers, then fall back further.
function rescue(cube, order, budgetLeft) {
  let spent = 0;
  for (const { v } of order) {
    if (budgetLeft - spent <= 20000) break;
    const r = attempt(v.cube, 20, 12, Math.min(1500000, budgetLeft - spent));
    spent += r.nodes;
    if (r.moves) return { moves: v.mapBack(r.moves), spent };
  }
  return { moves: null, spent };
}

// ---------------------------------------------------------------------------
// Driver. Guards:
//  G1 input validation — a cube.txt that names no cube never crashes the
//     run; that instance gets an empty (format-valid) answer instead.
//  G2 replay verification — every solution is replayed on the original
//     cube before it is written; a failing solution falls back to a
//     deeper single-axis attempt, then to an empty answer.
//  G3 output checks — the output directory is created per instance, the
//     file is at most 1024 bytes and holds only valid move tokens.
//  G4 per-instance isolation — an exception while solving one cube never
//     stops the others; every input id still gets an output file.
// ---------------------------------------------------------------------------
function main() {
  buildTables();
  buildPruning();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  let ids = [];
  try { ids = readdirSync(I).sort(); } catch { ids = []; }
  const results = [];
  let remaining = TOTAL_NODE_BUDGET;
  for (let idx = 0; idx < ids.length; idx++) {
    const id = ids[idx];
    let cube = null;
    try {
      const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
      cube = fromFacelets(facelets); // G1: null when the input names no cube
    } catch { cube = null; }
    let best = null; let bestLen = Infinity; let order = [];
    if (cube) {
      try {
        // Fair share: never spend more than remaining / cubes-still-to-go,
        // so the last cube is guaranteed the same share as the first.
        const cubesLeft = ids.length - idx;
        const cap = Math.max(200000, Math.min(STAGE1_CUBE_CAP, Math.floor(remaining / cubesLeft)));
        const s1 = stage1(cube, cap);
        best = s1.best; bestLen = s1.bestLen; order = s1.order; remaining -= s1.spent;
        // No stage-1 answer: leave best null; the rescue pass below tries
        // depth 12 before the last-resort fallback runs.
      } catch { best = null; bestLen = Infinity; }
    }
    results.push({ id, cube, best, bestLen, order });
  }
  // Rescue first: cubes with no answer at all get depth-12 attempts, then
  // the last-resort fallback (a 26-move single-axis attempt, then empty).
  const nulls = results.filter((r) => r.cube && !r.best);
  for (let ni = 0; ni < nulls.length; ni++) {
    const r = nulls[ni];
    // Fair share among the cubes still needing rescue.
    const cap = Math.max(200000, Math.floor(remaining / (nulls.length - ni)));
    try {
      const rc = rescue(r.cube, r.order, cap);
      remaining -= rc.spent;
      if (rc.moves) { r.best = rc.moves; r.bestLen = rc.moves.length; continue; }
      const tc = fromFacelets(transformFacelets(toFacelets(r.cube), AXES[0]));
      if (tc) {
        const fb = attempt(tc, FALLBACK_TOTAL, FALLBACK_MAXD1, Math.min(FALLBACK_BUDGET, remaining));
        remaining -= fb.nodes;
        if (fb.moves) { r.best = mapMovesBack(fb.moves, AXES[0]); r.bestLen = r.best.length; }
      }
    } catch { /* G4: keep the empty answer */ }
  }
  // Stage 2: spend the remaining global budget on the cubes where one
  // shorter move is worth the most points — shortest solutions first
  // (an 18->17 move gains more than a 20->19 move at the same par).
  const worst = results.filter((r) => r.cube && r.best).sort((a, b) => a.bestLen - b.bestLen);
  for (const r of worst) {
    if (remaining <= 20000) break;
    if (r.bestLen <= 17) continue;
    try {
      const s2 = stage2(r.cube, r.best, r.bestLen, r.order, remaining);
      r.best = s2.best; r.bestLen = s2.bestLen; remaining -= s2.spent;
    } catch { /* G4: keep the stage-1 answer */ }
  }
  // Write outputs, each verified by replay before it is written (G2/G3).
  for (const r of results) {
    let text = '\n';
    if (r.cube && r.best) {
      const moves = r.best;
      const check = cloneCubie(r.cube);
      applyMoves(check, moves);
      const okFormat = moves.length > 0 && moves.length <= 40 &&
        moves.every((m) => m >= 0 && m < 18);
      if (okFormat && isSolvedCubie(check)) {
        text = moves.map(MOVE_NAME).join(' ') + '\n';
      } else {
        text = '\n'; // G2: never write a solution that does not solve the cube
      }
    }
    if (text.length > 1024) text = '\n'; // G3: output size cap
    try {
      mkdirSync(join(O, r.id), { recursive: true });
      writeFileSync(join(O, r.id, 'solution.txt'), text, 'utf8');
    } catch { /* G4: best effort; a missing file scores 0 for that cube only */ }
  }
}

main();

import { mulberry32 } from './random';
import { scoreLayout } from './score';
import { createSplitter, type Splitter } from './split';
import type { CataloguePart, PlacedPart, Preference } from './types';

export interface TilerGrid {
  cols: number;
  rows: number;
  /** Parts already in place (frame and mounts). Every other cell must be filled. */
  fixed: PlacedPart[];
}

export interface TilerOptions {
  prefer: Preference;
  seed: number;
  passes?: number;
}

/** Fills the open cells. Swappable, e.g. for an ILP solver. */
export type Tiler = (
  grid: TilerGrid,
  pieces: CataloguePart[],
  options: TilerOptions,
) => PlacedPart[];

export const DEFAULT_PASSES = 200;
/** Factor for a piece whose width or height spoils the best split of its run. */
const BAD_SPLIT = 0.5;
const STANDARD_BONUS = 1.1;

interface PassParams {
  jitter: number;
  verticalSeam: number;
  horizontalSeam: number;
}

const sizeKey = (w: number, h: number) => `${w}x${h}`;

function runPass(
  grid: TilerGrid,
  fixedCells: Uint8Array,
  pieces: CataloguePart[],
  splitter: Splitter,
  avoidMini: boolean,
  params: PassParams,
  random: () => number,
): PlacedPart[] {
  const { cols, rows } = grid;
  const filled = fixedCells.slice();
  // owner is only compared between neighbours, to spot seams that a new piece would extend.
  const owner = new Int16Array(cols * rows).fill(-1);
  const placed: PlacedPart[] = [];

  for (let i = 0; i < filled.length; i++) {
    if (filled[i]) continue;
    const x = i % cols;
    const y = (i - x) / cols;
    let runW = 0;
    while (x + runW < cols && !filled[i + runW]) runW++;
    let runH = 0;
    while (y + runH < rows && !filled[i + runH * cols]) runH++;

    const fits = (w: number, h: number) => {
      if (w > runW || h > runH) return false;
      for (let dy = 1; dy < h; dy++)
        for (let dx = 1; dx < w; dx++) if (filled[i + dy * cols + dx]) return false;
      return true;
    };

    let best: CataloguePart | undefined;
    let bestScore = -Infinity;
    let bestIsStandard = false;
    for (const piece of pieces) {
      const { wCells: w, hCells: h } = piece;
      if (!fits(w, h)) continue;
      const standard = piece.set === 'standard';
      if (avoidMini && bestIsStandard && !standard) continue;
      let score = w * h * (1 + params.jitter * random());
      if (!splitter.isOptimalStart(runW, w)) score *= BAD_SPLIT;
      if (!splitter.isOptimalStart(runH, h)) score *= BAD_SPLIT;
      if (standard) score *= STANDARD_BONUS;
      // Would the right edge continue a vertical seam above, or the bottom edge one from the left?
      const above = i + w - cols;
      if (w < runW && owner[above] !== owner[above - 1]) score *= 1 - params.verticalSeam;
      const left = i + h * cols - 1;
      if (h < runH && owner[left] !== owner[left - cols]) score *= 1 - params.horizontalSeam;
      if (score > bestScore || (avoidMini && standard && !bestIsStandard)) {
        best = piece;
        bestScore = score;
        bestIsStandard = standard;
      }
    }
    if (!best) throw new Error(`No piece fits at (${x}, ${y})`);
    for (let dy = 0; dy < best.hCells; dy++) {
      const start = i + dy * cols;
      filled.fill(1, start, start + best.wCells);
      owner.fill(placed.length, start, start + best.wCells);
    }
    placed.push({ partId: best.id, x, y, w: best.wCells, h: best.hCells, rotated: false });
  }
  return placed;
}

/** Joins neighbouring pieces whose union is itself a catalogue piece. */
export function mergePieces(parts: PlacedPart[], bySize: Map<string, CataloguePart>): PlacedPart[] {
  const result = [...parts];
  for (let i = 0; i < result.length; i++) {
    for (let j = 0; j < result.length; j++) {
      const a = result[i]!;
      const b = result[j]!;
      const right = b.x === a.x + a.w && b.y === a.y && b.h === a.h;
      const below = b.y === a.y + a.h && b.x === a.x && b.w === a.w;
      if (!right && !below) continue;
      const w = right ? a.w + b.w : a.w;
      const h = below ? a.h + b.h : a.h;
      const union = bySize.get(sizeKey(w, h));
      if (!union) continue;
      result[i] = { partId: union.id, x: a.x, y: a.y, w, h, rotated: false };
      result.splice(j, 1);
      i = -1;
      break;
    }
  }
  return result;
}

/** Randomised greedy fill; the best of several seeded passes wins. */
export const greedyTiler: Tiler = (grid, pieces, options) => {
  const { cols, rows, fixed } = grid;
  const allowed = pieces
    .filter((p) => options.prefer !== 'mini-only' || p.set === 'mini')
    .sort((a, b) => b.wCells * b.hCells - a.wCells * a.hCells || a.id.localeCompare(b.id, 'en'));
  const avoidMini = options.prefer === 'standard-only';
  const splitter = createSplitter(
    allowed.map((p) => p.wCells),
    avoidMini,
  );
  const bySize = new Map(allowed.map((p) => [sizeKey(p.wCells, p.hCells), p]));
  const miniIds = new Set([...allowed.filter((p) => p.set === 'mini')].map((p) => p.id));

  const fixedCells = new Uint8Array(cols * rows);
  for (const p of fixed)
    for (let y = p.y; y < p.y + p.h; y++) fixedCells.fill(1, y * cols + p.x, y * cols + p.x + p.w);

  const random = mulberry32(options.seed);
  const passes = options.passes ?? DEFAULT_PASSES;
  let best: PlacedPart[] = [];
  let bestRank = Infinity;
  for (let pass = 0; pass < passes; pass++) {
    const params: PassParams =
      pass === 0
        ? { jitter: 0, verticalSeam: 0, horizontalSeam: 0 }
        : {
            jitter: random() * 0.4,
            verticalSeam: random() * 0.4,
            horizontalSeam: random() * 0.4,
          };
    const parts = mergePieces(
      runPass(grid, fixedCells, allowed, splitter, avoidMini, params, random),
      bySize,
    );
    const score = scoreLayout(cols, rows, [...fixed, ...parts], (id) => miniIds.has(id));
    // Standard-only asks for as few mini pieces as possible before anything else.
    const rank = score.total + (avoidMini ? score.miniParts * 1_000_000 : 0);
    if (rank < bestRank) {
      best = parts;
      bestRank = rank;
    }
  }
  return best;
};

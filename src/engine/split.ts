/** Cost of covering a run with pieces. Piece count dominates, then avoid 1-cell, then mini pieces. */
const PIECE = 1000;
const ONE_CELL = 10;
const MINI = 1;
/** With standard-only, any mini piece costs more than a whole run of standard pieces. */
const MINI_WHEN_AVOIDED = 1_000_000;

export const isStandardLength = (length: number) => length >= 5;

export interface Splitter {
  /** Best pieces for a run, longest first. */
  split(length: number): number[];
  /** True if starting a run with this piece can still give the best split. */
  isOptimalStart(length: number, piece: number): boolean;
}

export function createSplitter(lengths: number[], avoidMini = false): Splitter {
  const sorted = [...new Set(lengths)].sort((a, b) => b - a);
  const pieceCost = (n: number) =>
    PIECE +
    (n === 1 ? ONE_CELL : 0) +
    (isStandardLength(n) ? 0 : avoidMini ? MINI_WHEN_AVOIDED : MINI);

  const best: { cost: number; piece: number }[] = [{ cost: 0, piece: 0 }];
  const solve = (length: number) => {
    for (let n = best.length; n <= length; n++) {
      let entry = { cost: Infinity, piece: 0 };
      for (const piece of sorted) {
        const rest = best[n - piece];
        if (!rest) continue;
        const cost = rest.cost + pieceCost(piece);
        if (cost < entry.cost) entry = { cost, piece };
      }
      best.push(entry);
    }
    return best[length]!;
  };

  return {
    split(length) {
      const pieces: number[] = [];
      for (let rest = length; rest > 0;) {
        const { piece } = solve(rest);
        if (!piece) throw new Error(`Cannot split a run of ${length} cells`);
        pieces.push(piece);
        rest -= piece;
      }
      return pieces.sort((a, b) => b - a);
    },
    isOptimalStart(length, piece) {
      if (piece > length) return false;
      return solve(length - piece).cost + pieceCost(piece) === solve(length).cost;
    },
  };
}

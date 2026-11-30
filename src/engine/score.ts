import type { LayoutScore, PlacedPart } from './types';

export const SCORE_WEIGHTS = { part: 100, connector: 1, seam: 50, mini: 5 };

/** Index of the part covering each cell (row-major), or -1. */
export function ownerGrid(cols: number, rows: number, parts: PlacedPart[]): Int16Array {
  const owner = new Int16Array(cols * rows).fill(-1);
  parts.forEach((p, i) => {
    for (let y = p.y; y < p.y + p.h; y++) owner.fill(i, y * cols + p.x, y * cols + p.x + p.w);
  });
  return owner;
}

/** Nodes where at least two parts meet: the simple rule that matches the notch data. */
function countSeamNodes(cols: number, rows: number, owner: Int16Array): number {
  let count = 0;
  for (let y = 1; y < rows; y++) {
    for (let x = 1; x < cols; x++) {
      const i = y * cols + x;
      const a = owner[i];
      if (owner[i - 1] !== a || owner[i - cols] !== a || owner[i - cols - 1] !== a) count++;
    }
  }
  return count;
}

/**
 * Longest seam along interior grid lines, as a share of the board. The lines just inside the frame
 * are skipped: the frame always makes those a full seam.
 */
function longestSeam(lines: number, length: number, differs: (line: number, i: number) => boolean) {
  let longest = 0;
  for (let line = 2; line <= lines - 2; line++) {
    for (let i = 0, run = 0; i < length; i++) {
      run = differs(line, i) ? run + 1 : 0;
      if (run > longest) longest = run;
    }
  }
  return longest / length;
}

/** `spacerNodes` is the number of seam nodes filled by spacers instead of connectors. */
export function scoreLayout(
  cols: number,
  rows: number,
  parts: PlacedPart[],
  isMini: (partId: string) => boolean,
  spacerNodes = 0,
): LayoutScore {
  const owner = ownerGrid(cols, rows, parts);
  const connectors = countSeamNodes(cols, rows, owner) - spacerNodes;
  const seamVertical = longestSeam(
    cols,
    rows,
    (x, y) => owner[y * cols + x] !== owner[y * cols + x - 1],
  );
  const seamHorizontal = longestSeam(
    rows,
    cols,
    (y, x) => owner[y * cols + x] !== owner[(y - 1) * cols + x],
  );
  const miniParts = parts.filter((p) => isMini(p.partId)).length;
  return {
    parts: parts.length,
    connectors,
    seamVertical,
    seamHorizontal,
    miniParts,
    total:
      parts.length * SCORE_WEIGHTS.part +
      connectors * SCORE_WEIGHTS.connector +
      (seamVertical + seamHorizontal) * SCORE_WEIGHTS.seam +
      miniParts * SCORE_WEIGHTS.mini,
  };
}

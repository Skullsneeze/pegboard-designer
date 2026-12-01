import { cornerPlacement, findPart } from './parts';
import { createSplitter } from './split';
import type { BoardSpec, CataloguePart, Cell, PlacedPart } from './types';

/** Corners and edge pieces. Mounts and fixed pieces are left open; they also split the edge runs. */
export function buildFrame(
  spec: BoardSpec,
  catalogue: CataloguePart[],
  fixed: PlacedPart[] = [],
): PlacedPart[] {
  const { cols, rows, prefer } = spec;
  const mounts = new Set(spec.mounts.map((m) => `${m.x},${m.y}`));
  const isMount = (c: Cell) => mounts.has(`${c.x},${c.y}`);
  const taken = new Set(mounts);
  for (const p of fixed)
    for (let y = p.y; y < p.y + p.h; y++)
      for (let x = p.x; x < p.x + p.w; x++) taken.add(`${x},${y}`);
  const isTaken = (c: Cell) => taken.has(`${c.x},${c.y}`);
  const parts: PlacedPart[] = [];

  for (const y of [0, rows - 1]) {
    for (const x of [0, cols - 1]) {
      if (isMount({ x, y })) continue;
      const { variant, rotated } = cornerPlacement(cols, rows, x, y);
      const part = findPart(catalogue, 'corner', { variant, prefer });
      parts.push({ partId: part.id, x, y, w: 1, h: 1, rotated });
    }
  }

  const addEdge = (horizontal: boolean, line: number, far: boolean) => {
    const role = horizontal ? 'edge-tb' : 'edge-side';
    const byLength = new Map<number, CataloguePart>();
    for (const part of catalogue) {
      if (part.role !== role || (prefer === 'mini-only' && part.set !== 'mini')) continue;
      byLength.set(horizontal ? part.wCells : part.hCells, part);
    }
    const splitter = createSplitter([...byLength.keys()], prefer === 'standard-only');
    const cellAt = (i: number): Cell => (horizontal ? { x: i, y: line } : { x: line, y: i });
    const end = (horizontal ? cols : rows) - 1;

    let start = 1;
    for (let i = 1; i <= end; i++) {
      if (i < end && !isTaken(cellAt(i))) continue;
      const pieces = splitter.split(i - start);
      // Opposite edges run in reverse order so their seams don't line up.
      if (far) pieces.reverse();
      for (const length of pieces) {
        parts.push({
          partId: byLength.get(length)!.id,
          ...cellAt(start),
          w: horizontal ? length : 1,
          h: horizontal ? 1 : length,
          rotated: far,
        });
        start += length;
      }
      start = i + 1;
    }
  };
  addEdge(true, 0, false);
  addEdge(true, rows - 1, true);
  addEdge(false, 0, false);
  addEdge(false, cols - 1, true);
  return parts;
}

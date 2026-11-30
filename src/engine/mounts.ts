import { cellRole, G, spacerNodes, type CellRole } from './grid';
import { cornerPlacement, findPart } from './parts';
import type {
  BoardSpec,
  CataloguePart,
  Cell,
  PartRole,
  PlacedPart,
  PlacedSpacer,
  Warning,
} from './types';

// ASSUMPTION(Q5): the real span limit is unknown; this only drives suggestions.
export const DEFAULT_MAX_SPAN_MM = 600;

// ASSUMPTION(Q4): mounts can replace any edge cell and any field cell.
// ASSUMPTION(Q6): the far-side piece is the same part turned 180°.
const MOUNT_PARTS: Record<CellRole, { mount: PartRole; spacer: PartRole; rotated: boolean }> = {
  corner: { mount: 'mount-corner', spacer: 'spacer-corner', rotated: false },
  'edge-top': { mount: 'mount-tb', spacer: 'spacer-edge', rotated: false },
  'edge-bottom': { mount: 'mount-tb', spacer: 'spacer-edge', rotated: true },
  'edge-left': { mount: 'mount-side', spacer: 'spacer-edge', rotated: false },
  'edge-right': { mount: 'mount-side', spacer: 'spacer-edge', rotated: true },
  field: { mount: 'mount-mid', spacer: 'spacer-mid', rotated: false },
};

export function buildMounts(
  spec: BoardSpec,
  catalogue: CataloguePart[],
): { parts: PlacedPart[]; spacers: PlacedSpacer[] } {
  const { cols, rows } = spec;
  const parts: PlacedPart[] = [];
  const spacers: PlacedSpacer[] = [];
  for (const { x, y } of spec.mounts) {
    const role = cellRole(cols, rows, { x, y });
    const entry = MOUNT_PARTS[role];
    const placement =
      role === 'corner'
        ? cornerPlacement(cols, rows, x, y)
        : { variant: undefined, rotated: entry.rotated };
    const mount = findPart(catalogue, entry.mount, { variant: placement.variant });
    parts.push({ partId: mount.id, x, y, w: 1, h: 1, rotated: placement.rotated });
    spacers.push({
      partId: findPart(catalogue, entry.spacer).id,
      mount: { x, y },
      nodes: spacerNodes(cols, rows, { x, y }),
    });
  }
  return { parts, spacers };
}

export function defaultMounts(cols: number, rows: number): Cell[] {
  return [
    { x: 0, y: 0 },
    { x: cols - 1, y: 0 },
    { x: 0, y: rows - 1 },
    { x: cols - 1, y: rows - 1 },
  ];
}

function positions(cells: number, maxSpanMm: number): number[] {
  const last = cells - 1;
  const span = Math.max(2, Math.floor(maxSpanMm / G));
  // At least 2 cells apart, otherwise spacers would need the same grid point.
  const intervals = Math.max(1, Math.min(Math.ceil(last / span), Math.floor(last / 2)));
  return Array.from({ length: intervals + 1 }, (_, i) => Math.round((i * last) / intervals));
}

/** A regular grid of mounts with no gap wider than `maxSpanMm` where the board allows it. */
export function suggestMounts(cols: number, rows: number, maxSpanMm = DEFAULT_MAX_SPAN_MM): Cell[] {
  return positions(rows, maxSpanMm).flatMap((y) =>
    positions(cols, maxSpanMm).map((x) => ({ x, y })),
  );
}

/** Corners plus the edge mounts of `suggestMounts`; nothing in the field. */
export function perimeterMounts(
  cols: number,
  rows: number,
  maxSpanMm = DEFAULT_MAX_SPAN_MM,
): Cell[] {
  return suggestMounts(cols, rows, maxSpanMm).filter((c) => cellRole(cols, rows, c) !== 'field');
}

/** Drops mounts that are outside the board, repeated or too close to an earlier one. */
export function keepBuildable(cols: number, rows: number, mounts: Cell[]): Cell[] {
  const used = new Set<string>();
  return mounts.filter((cell) => {
    if (cell.x < 0 || cell.y < 0 || cell.x >= cols || cell.y >= rows) return false;
    const nodes = spacerNodes(cols, rows, cell).map((n) => `${n.x},${n.y}`);
    if (nodes.some((n) => used.has(n))) return false;
    nodes.forEach((n) => used.add(n));
    return true;
  });
}

/** Carries mounts over to a new board size. Mounts on the right and bottom edges stay there. */
export function resizeMounts(
  mounts: Cell[],
  from: { cols: number; rows: number },
  to: { cols: number; rows: number },
): Cell[] {
  const moved = mounts.map(({ x, y }) => ({
    x: x === from.cols - 1 ? to.cols - 1 : x,
    y: y === from.rows - 1 ? to.rows - 1 : y,
  }));
  const isCorner = (c: Cell) => cellRole(to.cols, to.rows, c) === 'corner';
  // Corners first, so they win when the board shrinks onto other mounts.
  return keepBuildable(to.cols, to.rows, [
    ...moved.filter((c) => isCorner(c)),
    ...moved.filter((c) => !isCorner(c)),
  ]);
}

/** Hints where mounts are further apart than `maxSpanMm`. Not a load rating. */
export function spanWarnings(
  { cols, rows, mounts }: Pick<BoardSpec, 'cols' | 'rows' | 'mounts'>,
  maxSpanMm: number,
): Warning[] {
  if (!mounts.length) return [];
  const warnings: Warning[] = [];

  const sides: [string, number, number[]][] = [
    ['top', cols, mounts.filter((m) => m.y === 0).map((m) => m.x)],
    ['bottom', cols, mounts.filter((m) => m.y === rows - 1).map((m) => m.x)],
    ['left', rows, mounts.filter((m) => m.x === 0).map((m) => m.y)],
    ['right', rows, mounts.filter((m) => m.x === cols - 1).map((m) => m.y)],
  ];
  const wide = sides.flatMap(([side, length, at]) => {
    const stops = [...new Set([0, ...at, length - 1])].sort((a, b) => a - b);
    const gap = Math.max(...stops.map((s, i) => s - (stops[i - 1] ?? 0))) * G;
    return gap > maxSpanMm ? [`${side} ${gap} mm`] : [];
  });
  if (wide.length)
    warnings.push({
      code: 'span',
      message: `Edge gaps over ${maxSpanMm} mm: ${wide.join(', ')}`,
    });

  // In a grid of mounts exactly maxSpan apart, the furthest point is maxSpan / √2 away.
  let furthest = 0;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++)
      furthest = Math.max(furthest, Math.min(...mounts.map((m) => Math.hypot(m.x - x, m.y - y))));
  const reach = maxSpanMm / Math.SQRT2;
  if (furthest * G > reach + G / 2)
    warnings.push({
      code: 'span',
      message: `Part of the board is ${Math.round(furthest * G)} mm from the nearest mount (about ${Math.round(reach)} mm fits the limit)`,
    });
  return warnings;
}

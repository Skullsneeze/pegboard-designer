import { cellRole, G, spacerNodes, type CellRole } from './grid';
import { cornerPlacement, findPart } from './parts';
import type { BoardSpec, CataloguePart, Cell, PartRole, PlacedPart, PlacedSpacer } from './types';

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

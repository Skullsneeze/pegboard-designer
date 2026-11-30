import type { BoardSpec, Cell, Warning } from './types';

/** Grid unit in mm. All part footprints are multiples of this. */
export const G = 40;
export const MIN_CELLS = 3;
export const DEFAULT_MAX_CELLS = 60;

export type CellRole = 'corner' | 'edge-top' | 'edge-bottom' | 'edge-left' | 'edge-right' | 'field';

export class LayoutError extends Error {
  constructor(readonly issues: string[]) {
    super(issues.join('\n'));
    this.name = 'LayoutError';
  }
}

export function cellRole(cols: number, rows: number, { x, y }: Cell): CellRole {
  const vertical = x === 0 || x === cols - 1;
  const horizontal = y === 0 || y === rows - 1;
  if (vertical && horizontal) return 'corner';
  if (y === 0) return 'edge-top';
  if (y === rows - 1) return 'edge-bottom';
  if (x === 0) return 'edge-left';
  if (x === cols - 1) return 'edge-right';
  return 'field';
}

/** The interior grid nodes a mount's spacer plugs into: 1 for corners, 2 for edges, 4 for field. */
export function spacerNodes(cols: number, rows: number, { x, y }: Cell): Cell[] {
  return [
    { x, y },
    { x: x + 1, y },
    { x, y: y + 1 },
    { x: x + 1, y: y + 1 },
  ].filter((n) => n.x > 0 && n.x < cols && n.y > 0 && n.y < rows);
}

/** Returns every problem that makes the spec unbuildable. */
export function validateSpec(spec: BoardSpec, maxCells = DEFAULT_MAX_CELLS): string[] {
  const { cols, rows, mounts } = spec;
  const issues: string[] = [];
  for (const [name, n] of [
    ['cols', cols],
    ['rows', rows],
  ] as const) {
    if (!Number.isInteger(n) || n < MIN_CELLS || n > maxCells)
      issues.push(`${name} must be a whole number from ${MIN_CELLS} to ${maxCells}, got ${n}`);
  }
  if (issues.length) return issues;

  const cells = new Set<string>();
  const nodeOwner = new Map<string, Cell>();
  for (const mount of mounts) {
    const { x, y } = mount;
    const at = `(${x}, ${y})`;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= cols || y >= rows) {
      issues.push(`Mount ${at} is outside the board`);
      continue;
    }
    if (cells.has(at)) {
      issues.push(`Duplicate mount ${at}`);
      continue;
    }
    cells.add(at);
    const clashes = new Set<string>();
    for (const node of spacerNodes(cols, rows, mount)) {
      const key = `${node.x},${node.y}`;
      const other = nodeOwner.get(key);
      if (other) clashes.add(`(${other.x}, ${other.y})`);
      else nodeOwner.set(key, mount);
    }
    for (const other of clashes)
      issues.push(
        `Mounts ${other} and ${at} are too close: their spacers need the same grid point`,
      );
  }
  return issues;
}

/** Rounds a size in mm to the nearest whole number of cells. */
export function cellsFromMm(
  widthMm: number,
  heightMm: number,
): { cols: number; rows: number; warnings: Warning[] } {
  const cols = Math.round(widthMm / G);
  const rows = Math.round(heightMm / G);
  const exact = cols * G === widthMm && rows * G === heightMm;
  return {
    cols,
    rows,
    warnings: exact
      ? []
      : [
          {
            code: 'rounded',
            message: `${widthMm} × ${heightMm} mm rounded to ${cols * G} × ${rows * G} mm`,
          },
        ],
  };
}

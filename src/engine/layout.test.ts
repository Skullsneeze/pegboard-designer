import { describe, expect, it } from 'vitest';
import { catalogue, getPart } from '../catalogue';
import { absoluteNotches } from './connectors';
import {
  cellRole,
  cellsFromMm,
  defaultMounts,
  G,
  generateLayout,
  LayoutError,
  spacerNodes,
  suggestMounts,
  validateSpec,
  type BoardSpec,
  type Cell,
  type Layout,
  type Preference,
} from './index';
import { mulberry32 } from './random';
import { ownerGrid } from './score';

const PREFERENCES: Preference[] = ['fewest-parts', 'standard-only', 'mini-only'];

/** Random mounts that keep to the rules. */
function randomMounts(cols: number, rows: number, random: () => number): Cell[] {
  const mounts: Cell[] = [];
  const used = new Set<string>();
  for (let i = 0; i < 8; i++) {
    const cell = { x: Math.floor(random() * cols), y: Math.floor(random() * rows) };
    const nodes = spacerNodes(cols, rows, cell).map((n) => `${n.x},${n.y}`);
    if (nodes.some((n) => used.has(n))) continue;
    nodes.forEach((n) => used.add(n));
    mounts.push(cell);
  }
  return mounts;
}

function checkLayout(layout: Layout) {
  const { cols, rows, mounts } = layout.spec;
  const coverage = new Uint8Array(cols * rows);
  const mountCells = new Set(mounts.map((m) => `${m.x},${m.y}`));

  for (const p of layout.parts) {
    const part = getPart(p.partId);
    expect([p.w, p.h]).toEqual([part.wCells, part.hCells]);
    expect(p.x >= 0 && p.y >= 0 && p.x + p.w <= cols && p.y + p.h <= rows).toBe(true);
    for (let y = p.y; y < p.y + p.h; y++) {
      for (let x = p.x; x < p.x + p.w; x++) {
        coverage[y * cols + x]!++;
        const role = cellRole(cols, rows, { x, y });
        const kind =
          role === 'edge-top' || role === 'edge-bottom'
            ? 'edge-tb'
            : role === 'edge-left' || role === 'edge-right'
              ? 'edge-side'
              : role;
        const mountKind = {
          field: 'mount-mid',
          corner: 'mount-corner',
          'edge-tb': 'mount-tb',
          'edge-side': 'mount-side',
        }[kind];
        expect(part.role).toBe(mountCells.has(`${x},${y}`) ? mountKind : kind);
      }
    }
  }
  expect(coverage.every((n) => n === 1)).toBe(true);
  expect(layout.spacers).toHaveLength(mounts.length);

  // No notch may open onto the outer border, and every one meets a neighbour.
  const claims = new Map<string, number>();
  for (const p of layout.parts) {
    for (const { xMm, yMm } of absoluteNotches(p, getPart(p.partId))) {
      expect(xMm > 0 && yMm > 0 && xMm < cols * G && yMm < rows * G).toBe(true);
      claims.set(`${xMm},${yMm}`, (claims.get(`${xMm},${yMm}`) ?? 0) + 1);
    }
  }
  expect([...claims.values()].every((n) => n >= 2)).toBe(true);

  // Notch-derived connectors match the plain rule: every interior node where parts meet.
  const owner = ownerGrid(cols, rows, layout.parts);
  const spacerKeys = new Set(
    layout.spacers.flatMap((s) => s.nodes.map((n) => `${n.x * G},${n.y * G}`)),
  );
  const naive: string[] = [];
  for (let y = 1; y < rows; y++)
    for (let x = 1; x < cols; x++) {
      const i = y * cols + x;
      const owners = new Set([owner[i], owner[i - 1], owner[i - cols], owner[i - cols - 1]]);
      const key = `${x * G},${y * G}`;
      if (owners.size > 1 && !spacerKeys.has(key)) naive.push(key);
    }
  expect(layout.connectors.map((c) => `${c.xMm},${c.yMm}`)).toEqual(naive);
  expect(layout.score.connectors).toBe(layout.connectors.length);
  for (const key of spacerKeys) expect(claims.has(key)).toBe(true);
}

describe('generateLayout', () => {
  it('builds valid layouts for many sizes and random mounts', () => {
    const random = mulberry32(42);
    for (let cols = 3; cols <= 30; cols += 3) {
      for (let rows = 3; rows <= 20; rows += 2) {
        for (const prefer of PREFERENCES) {
          const mounts = randomMounts(cols, rows, random);
          checkLayout(
            generateLayout({ cols, rows, mounts, prefer, seed: cols }, catalogue, { passes: 5 }),
          );
        }
      }
    }
  });

  it('is deterministic for a seed', () => {
    const spec: BoardSpec = {
      cols: 25,
      rows: 17,
      mounts: suggestMounts(25, 17),
      prefer: 'fewest-parts',
      seed: 7,
    };
    expect(generateLayout(spec, catalogue)).toEqual(generateLayout(spec, catalogue));
  });

  it('reaches the smallest possible part count on a plain board', () => {
    const { parts } = generateLayout(
      { cols: 25, rows: 17, mounts: defaultMounts(25, 17), prefer: 'fewest-parts' },
      catalogue,
    );
    // Field 23 × 15: 4 × 3. Edges: 4 + 4 + 3 + 3. Corners: 4.
    expect(parts).toHaveLength(30);
  });

  it('uses two of each corner hand, turned 180° at the bottom', () => {
    const { parts } = generateLayout(
      { cols: 5, rows: 4, mounts: [], prefer: 'fewest-parts' },
      catalogue,
    );
    const corner = (x: number, y: number) => {
      const p = parts.find((q) => q.x === x && q.y === y)!;
      return [p.partId, p.rotated];
    };
    expect(corner(0, 0)).toEqual(['std-corner-1', false]);
    expect(corner(4, 0)).toEqual(['std-corner-2', false]);
    expect(corner(0, 3)).toEqual(['std-corner-2', true]);
    expect(corner(4, 3)).toEqual(['std-corner-1', true]);
  });

  it('replaces 1, 2 or 4 connectors per mount', () => {
    const spec = (mounts: Cell[]): BoardSpec => ({
      cols: 9,
      rows: 9,
      mounts,
      prefer: 'fewest-parts',
    });
    const { spacers, connectors } = generateLayout(
      spec([
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 4 },
      ]),
      catalogue,
    );
    expect(spacers.map((s) => s.nodes.length)).toEqual([1, 2, 4]);
    const keys = new Set(connectors.map((c) => `${c.xMm / G},${c.yMm / G}`));
    for (const n of spacers.flatMap((s) => s.nodes)) expect(keys.has(`${n.x},${n.y}`)).toBe(false);
  });

  it('keeps to the preferred set', () => {
    const base = { cols: 14, rows: 13, mounts: defaultMounts(14, 13) };
    const mini = generateLayout({ ...base, prefer: 'mini-only' }, catalogue);
    expect(mini.parts.every((p) => getPart(p.partId).set !== 'standard')).toBe(true);
    const std = generateLayout({ ...base, prefer: 'standard-only' }, catalogue);
    expect(std.parts.every((p) => getPart(p.partId).set !== 'mini')).toBe(true);
    expect(std.warnings).toEqual([]);
    const small = generateLayout(
      { cols: 5, rows: 5, mounts: [], prefer: 'standard-only' },
      catalogue,
    );
    expect(small.warnings.map((w) => w.code)).toEqual(['no-mounts', 'mini-fallback']);
  });

  it('rejects specs that cannot be built', () => {
    const issues = (cols: number, rows: number, mounts: Cell[]) =>
      validateSpec({ cols, rows, mounts, prefer: 'fewest-parts' });
    expect(issues(2, 5, [])).toHaveLength(1);
    expect(issues(61, 5, [])).toHaveLength(1);
    expect(issues(5, NaN, [])).toHaveLength(1);
    expect(issues(5, 5, [{ x: 5, y: 0 }])[0]).toContain('outside');
    expect(
      issues(5, 5, [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ])[0],
    ).toContain('Duplicate');
    // Corner next to edge, and diagonal mid mounts, share a grid point.
    expect(
      issues(5, 5, [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ])[0],
    ).toContain('too close');
    expect(
      issues(9, 9, [
        { x: 3, y: 3 },
        { x: 4, y: 4 },
      ])[0],
    ).toContain('too close');
    expect(
      issues(9, 9, [
        { x: 3, y: 3 },
        { x: 5, y: 3 },
      ]),
    ).toEqual([]);
    expect(() =>
      generateLayout({ cols: 2, rows: 2, mounts: [], prefer: 'fewest-parts' }, catalogue),
    ).toThrow(LayoutError);
  });
});

describe('helpers', () => {
  it('rounds mm to cells and says so', () => {
    expect(cellsFromMm(1000, 680)).toEqual({ cols: 25, rows: 17, warnings: [] });
    expect(cellsFromMm(290, 275)).toMatchObject({
      cols: 7,
      rows: 7,
      warnings: [{ code: 'rounded' }],
    });
  });

  it('suggests buildable mounts within the span', () => {
    for (let cols = 3; cols <= 60; cols++) {
      for (const span of [80, 300, 600]) {
        const mounts = suggestMounts(cols, 10, span);
        expect(validateSpec({ cols, rows: 10, mounts, prefer: 'fewest-parts' })).toEqual([]);
        const xs = [...new Set(mounts.map((m) => m.x))];
        if (span > 80)
          for (let i = 1; i < xs.length; i++)
            expect((xs[i]! - xs[i - 1]!) * G).toBeLessThanOrEqual(span);
      }
    }
  });
});

describe('golden layouts', () => {
  it.each([
    [280, 280],
    [400, 400],
    [520, 400],
    [600, 800],
    [760, 560],
    [1000, 680],
    [1200, 800],
    [1240, 360],
    [1600, 1000],
    [2400, 120],
  ])('%i × %i', (width, height) => {
    const { cols, rows } = cellsFromMm(width, height);
    const layout = generateLayout(
      { cols, rows, mounts: defaultMounts(cols, rows), prefer: 'fewest-parts', seed: 1 },
      catalogue,
    );
    checkLayout(layout);
    expect({
      parts: layout.parts.map((p) => `${p.partId} @${p.x},${p.y}${p.rotated ? ' r' : ''}`),
      connectors: layout.connectors.length,
      score: Number(layout.score.total.toFixed(3)),
    }).toMatchSnapshot();
  });
});

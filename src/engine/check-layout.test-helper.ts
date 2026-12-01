// Test helper: every rule a finished layout must obey.
import { expect } from 'vitest';
import { getPart } from '../catalogue';
import { absoluteNotches } from './connectors';
import { cellRole, G } from './grid';
import { ownerGrid } from './score';
import type { Layout } from './types';

export function checkLayout(layout: Layout) {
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

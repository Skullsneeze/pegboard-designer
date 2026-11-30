import { expect, it } from 'vitest';
import { catalogue, getPart } from '../catalogue';
import {
  bomToCsv,
  bomToMarkdown,
  buildBom,
  defaultMounts,
  generateLayout,
  partCodes,
  perimeterMounts,
  spanWarnings,
  suggestMounts,
} from './index';
import { createSplitter } from './split';
import { mergePieces } from './tiler';

it('splits edges into the fewest pieces', () => {
  const { split, isOptimalStart } = createSplitter([1, 2, 3, 4, 5, 6]);
  expect(split(12)).toEqual([6, 6]);
  expect(split(11)).toEqual([6, 5]);
  expect(split(0)).toEqual([]);
  expect(split(7)).toEqual([5, 2]); // not 6 + 1
  expect(isOptimalStart(11, 5)).toBe(true);
  expect(isOptimalStart(11, 4)).toBe(false);
});

it('avoids mini lengths when asked', () => {
  const { split } = createSplitter([1, 2, 3, 4, 5, 6], true);
  expect(split(15)).toEqual([5, 5, 5]);
  expect(split(20)).toEqual([5, 5, 5, 5]);
  expect(split(3)).toEqual([3]);
});

it('merges neighbours whose union is a catalogue piece', () => {
  const bySize = new Map(
    catalogue.filter((p) => p.role === 'field').map((p) => [`${p.wCells}x${p.hCells}`, p]),
  );
  const piece = (x: number, y: number, w: number, h: number) => ({
    partId: bySize.get(`${w}x${h}`)!.id,
    x,
    y,
    w,
    h,
    rotated: false,
  });
  expect(mergePieces([piece(0, 0, 2, 3), piece(2, 0, 3, 3)], bySize)).toEqual([piece(0, 0, 5, 3)]);
  expect(mergePieces([piece(0, 3, 2, 2), piece(0, 0, 2, 3)], bySize)).toEqual([piece(0, 0, 2, 5)]);
  expect(mergePieces([piece(0, 0, 6, 6), piece(6, 0, 6, 6)], bySize)).toHaveLength(2);
});

it('counts shared plates once', () => {
  const layout = generateLayout(
    { cols: 7, rows: 7, mounts: defaultMounts(7, 7), prefer: 'fewest-parts' },
    catalogue,
  );
  const bom = buildBom(layout, catalogue);
  const qty = Object.fromEntries(bom.lines.map((l) => [l.part.id, l.qty]));
  expect(qty).toEqual({
    'mnt-mount-corner-1': 2,
    'mnt-mount-corner-2': 2,
    'mnt-spacer-corner': 4,
    'std-field-200x200': 1,
    'std-edge-tb-200': 2,
    'std-edge-side-200': 2,
    'std-connector': 16,
  });
  // Corner mounts 1, spacers 1, field 1, edges 2 + 2, connectors 1.
  expect(bom.plates).toBe(8);
  const cm3 = bom.lines.reduce((n, l) => n + (getPart(l.part.id).volumeMm3 / 1000) * l.qty, 0);
  expect(bom.estimatedGrams).toBeCloseTo(cm3 * 1.27 * 0.45);
});

it('exports the parts list', () => {
  const layout = generateLayout(
    { cols: 9, rows: 9, mounts: [{ x: 4, y: 0 }], prefer: 'fewest-parts' },
    catalogue,
  );
  const bom = buildBom(layout, catalogue);
  expect([...partCodes(bom).values()].slice(0, 3)).toEqual(['A', 'B', 'C']);
  const csv = bomToCsv(bom).trimEnd().split('\r\n');
  expect(csv).toHaveLength(bom.lines.length + 1);
  // A plate name with a comma is quoted.
  expect(csv.some((l) => l.includes('"side, top & bottom module distance connector x4"'))).toBe(
    true,
  );
  expect(bomToMarkdown(bom, 'Test')).toContain(`${bom.plates} plates`);
});

it('warns about wide spans only', () => {
  for (const [cols, rows] of [
    [10, 10],
    [40, 25],
    [60, 60],
    [60, 3],
  ] as const)
    expect(spanWarnings({ cols, rows, mounts: suggestMounts(cols, rows, 600) }, 600)).toEqual([]);
  const corners = spanWarnings({ cols: 25, rows: 10, mounts: defaultMounts(25, 10) }, 600);
  expect(corners).toHaveLength(2);
  expect(corners[0]!.message).toBe('Edge gaps over 600 mm: top 960 mm, bottom 960 mm');
  expect(corners[1]!.message).toContain('nearest mount');
  const ring = spanWarnings({ cols: 40, rows: 40, mounts: perimeterMounts(40, 40, 600) }, 600);
  expect(ring).toHaveLength(1);
  expect(ring[0]!.message).toContain('nearest mount');
});

import { expect, it } from 'vitest';
import { catalogue } from '../catalogue';
import { checkLayout } from './check-layout.test-helper';
import {
  defaultMounts,
  generateLayout,
  mergeRects,
  pieceFor,
  possibleCuts,
  usablePieces,
  type BoardSpec,
  type Rect,
} from './index';
import { mulberry32 } from './random';

const board = { cols: 14, rows: 12, mounts: defaultMounts(14, 12) };
const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

it('finds the part for an area', () => {
  expect(pieceFor(rect(1, 1, 6, 5), board, catalogue)?.partId).toBe('std-field-240x200');
  expect(pieceFor(rect(1, 11, 4, 1), board, catalogue)).toMatchObject({
    partId: 'mini-edge-tb-160',
    rotated: true,
  });
  expect(pieceFor(rect(13, 1, 1, 6), board, catalogue)).toMatchObject({
    partId: 'std-edge-side-240',
    rotated: true,
  });
  for (const bad of [
    rect(0, 0, 1, 1), // corner
    rect(0, 0, 3, 1), // corner and edge
    rect(1, 0, 2, 2), // edge and field
    rect(0, 1, 2, 2),
    rect(12, 5, 2, 2),
    rect(1, 1, 7, 2), // too long
    rect(10, 1, 6, 2), // off the board
    rect(1, 1, 0, 2),
    rect(1.5, 1, 2, 2),
  ])
    expect(pieceFor(bad, board, catalogue)).toBeNull();
  const withMount = { ...board, mounts: [{ x: 3, y: 3 }] };
  expect(pieceFor(rect(2, 2, 3, 3), withMount, catalogue)).toBeNull();
});

it('merges only what makes one part', () => {
  const merge = (...rects: Rect[]) => mergeRects(rects, board, catalogue);
  expect(merge(rect(1, 1, 2, 3), rect(3, 1, 4, 3))).toEqual({ rect: rect(1, 1, 6, 3) });
  expect(merge(rect(1, 1, 2, 2), rect(3, 1, 2, 2), rect(1, 3, 4, 1))).toEqual({
    rect: rect(1, 1, 4, 3),
  });
  expect(merge(rect(1, 1, 2, 3))).toHaveProperty('issue');
  expect(merge(rect(1, 1, 2, 3), rect(3, 1, 2, 2))).toHaveProperty('issue');
  expect(merge(rect(1, 1, 4, 3), rect(5, 1, 4, 3))).toEqual({
    issue: 'There is no 320 × 120 mm part.',
  });
  expect(merge(rect(1, 0, 4, 1), rect(1, 1, 4, 2))).toEqual({
    issue: 'Edge and field parts stay separate.',
  });
});

it('lists cuts', () => {
  expect(possibleCuts(rect(1, 1, 6, 5), board, catalogue)).toHaveLength(9);
  expect(possibleCuts(rect(1, 0, 3, 1), board, catalogue)).toEqual([
    { direction: 'vertical', at: 1 },
    { direction: 'vertical', at: 2 },
  ]);
  expect(possibleCuts(rect(1, 1, 1, 1), board, catalogue)).toEqual([]);
});

it('keeps fixed pieces and fills in around them', () => {
  const random = mulberry32(9);
  const pick = (n: number) => Math.floor(random() * n);
  for (let i = 0; i < 60; i++) {
    const cols = 5 + pick(20);
    const rows = 5 + pick(14);
    const spec: BoardSpec = {
      cols,
      rows,
      mounts: defaultMounts(cols, rows),
      prefer: 'fewest-parts',
    };
    const tries = Array.from({ length: 40 }, () =>
      rect(pick(cols), pick(rows), 1 + pick(6), 1 + pick(6)),
    );
    // Some along the edges, too.
    tries.push(
      rect(1 + pick(3), 0, 2, 1),
      rect(2, rows - 1, 1, 1),
      rect(0, 2, 1, 2),
      rect(cols - 1, 1, 1, 1),
    );
    const pieces = usablePieces(tries, spec, catalogue);
    expect(pieces.length).toBeGreaterThan(3);
    const layout = generateLayout({ ...spec, pieces }, catalogue, { passes: 3 });
    checkLayout(layout);
    for (const p of pieces) expect(layout.parts).toContainEqual(expect.objectContaining(p));
  }
});

it('refuses fixed pieces that clash', () => {
  const spec: BoardSpec = { ...board, prefer: 'fewest-parts' };
  for (const pieces of [[rect(0, 0, 2, 2)], [rect(1, 1, 3, 3), rect(2, 2, 3, 3)]])
    expect(() => generateLayout({ ...spec, pieces }, catalogue)).toThrow('fixed parts');
});

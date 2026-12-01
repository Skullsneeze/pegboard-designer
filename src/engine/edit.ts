import { cellRole, G } from './grid';
import type { BoardSpec, CataloguePart, PlacedPart, Rect } from './types';

type Board = Pick<BoardSpec, 'cols' | 'rows' | 'mounts'>;

export const rectKey = ({ x, y, w, h }: Rect) => `${x},${y},${w},${h}`;

/** Copies just the position, for storing. */
export const toRect = ({ x, y, w, h }: Rect): Rect => ({ x, y, w, h });

/**
 * The field or edge part that fills this rectangle, or null if there is none: it leaves the board,
 * crosses from edge to field, covers a corner or mount, or isn't a catalogue size.
 */
export function pieceFor(rect: Rect, board: Board, catalogue: CataloguePart[]): PlacedPart | null {
  const { x, y, w, h } = rect;
  if (![x, y, w, h].every(Number.isInteger) || w < 1 || h < 1) return null;
  if (x < 0 || y < 0 || x + w > board.cols || y + h > board.rows) return null;
  const role = cellRole(board.cols, board.rows, rect);
  // Roles only change at the frame, so the opposite corner settles the whole rectangle.
  if (cellRole(board.cols, board.rows, { x: x + w - 1, y: y + h - 1 }) !== role) return null;
  if (role === 'corner') return null;
  if (board.mounts.some((m) => m.x >= x && m.x < x + w && m.y >= y && m.y < y + h)) return null;

  const partRole =
    role === 'field'
      ? 'field'
      : role === 'edge-top' || role === 'edge-bottom'
        ? 'edge-tb'
        : 'edge-side';
  const part = catalogue.find((p) => p.role === partRole && p.wCells === w && p.hCells === h);
  const rotated = role === 'edge-bottom' || role === 'edge-right';
  return part ? { partId: part.id, x, y, w, h, rotated } : null;
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Keeps the rectangles that still fit the board. Earlier ones win where they overlap. */
export function usablePieces(rects: Rect[], board: Board, catalogue: CataloguePart[]): Rect[] {
  const kept: Rect[] = [];
  for (const rect of rects) {
    if (pieceFor(rect, board, catalogue) && !kept.some((k) => overlaps(k, rect)))
      kept.push(toRect(rect));
  }
  return kept;
}

export type MergeResult = { rect: Rect } | { issue: string };

/** The rectangle that two or more parts form together, if it is a single catalogue part. */
export function mergeRects(rects: Rect[], board: Board, catalogue: CataloguePart[]): MergeResult {
  if (rects.length < 2) return { issue: 'Select two or more parts to merge.' };
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const w = Math.max(...rects.map((r) => r.x + r.w)) - x;
  const h = Math.max(...rects.map((r) => r.y + r.h)) - y;
  const area = rects.reduce((sum, r) => sum + r.w * r.h, 0);
  if (area !== w * h) return { issue: "These parts don't form a rectangle together." };
  const rect = { x, y, w, h };
  if (pieceFor(rect, board, catalogue)) return { rect };
  return {
    issue:
      cellRole(board.cols, board.rows, { x, y }) ===
      cellRole(board.cols, board.rows, { x: x + w - 1, y: y + h - 1 })
        ? `There is no ${w * G} × ${h * G} mm part.`
        : 'Edge and field parts stay separate.',
  };
}

export interface Cut {
  direction: 'vertical' | 'horizontal';
  /** Cells left of or above the cut. */
  at: number;
}

/** Every straight cut that leaves two catalogue parts. */
export function possibleCuts(rect: Rect, board: Board, catalogue: CataloguePart[]): Cut[] {
  const cuts: Cut[] = [];
  for (let at = 1; at < rect.w; at++) cuts.push({ direction: 'vertical', at });
  for (let at = 1; at < rect.h; at++) cuts.push({ direction: 'horizontal', at });
  return cuts.filter((cut) => cutRect(rect, cut).every((r) => pieceFor(r, board, catalogue)));
}

export function cutRect({ x, y, w, h }: Rect, { direction, at }: Cut): [Rect, Rect] {
  return direction === 'vertical'
    ? [
        { x, y, w: at, h },
        { x: x + at, y, w: w - at, h },
      ]
    : [
        { x, y, w, h: at },
        { x, y: y + at, w, h: h - at },
      ];
}

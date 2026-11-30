import { G } from './grid';
import type { CataloguePart, Cell, Notch, PlacedPart, PlacedSpacer } from './types';

/** Notch position in part-local mm, x right and y down, before rotation. */
function notchPoint({ edge, offsetMm }: Notch, w: number, h: number): [number, number] {
  switch (edge) {
    case 'top':
      return [offsetMm, 0];
    case 'right':
      return [w, offsetMm];
    case 'bottom':
      return [w - offsetMm, h];
    case 'left':
      return [0, h - offsetMm];
  }
}

/** Distinct notch points of a placed part in board mm. A corner pocket counts once. */
export function absoluteNotches(
  placed: PlacedPart,
  part: CataloguePart,
): { xMm: number; yMm: number }[] {
  const points = new Map<string, { xMm: number; yMm: number }>();
  for (const notch of part.notches) {
    const [x, y] = notchPoint(notch, part.wMm, part.hMm);
    const xMm = placed.x * G + (placed.rotated ? part.wMm - x : x);
    const yMm = placed.y * G + (placed.rotated ? part.hMm - y : y);
    points.set(`${xMm},${yMm}`, { xMm, yMm });
  }
  return [...points.values()];
}

/** A connector goes wherever two or more parts share a notch point, unless a spacer sits there. */
export function placeConnectors(
  parts: PlacedPart[],
  spacers: PlacedSpacer[],
  partById: (id: string) => CataloguePart,
): { xMm: number; yMm: number }[] {
  const claims = new Map<string, { xMm: number; yMm: number; count: number }>();
  for (const placed of parts) {
    for (const point of absoluteNotches(placed, partById(placed.partId))) {
      const key = `${point.xMm},${point.yMm}`;
      const claim = claims.get(key);
      if (claim) claim.count++;
      else claims.set(key, { ...point, count: 1 });
    }
  }
  const taken = new Set(spacers.flatMap((s) => s.nodes.map((n: Cell) => `${n.x * G},${n.y * G}`)));
  return [...claims.entries()]
    .filter(([key, claim]) => claim.count >= 2 && !taken.has(key))
    .map(([, { xMm, yMm }]) => ({ xMm, yMm }))
    .sort((a, b) => a.yMm - b.yMm || a.xMm - b.xMm);
}

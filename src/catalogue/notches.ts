import type { Edge, Notch } from '../engine/types';
import { bounds, isSolidAt, sliceY, type Mesh, type Point2 } from '../threemf/geometry';

const PROBE_STEP_MM = 20;
/** Distance in from the edge. */
const PROBE_DEPTH_MM = 3;
/** Distance to either side of the seam point, clear of the connector's centre and lip. */
const PROBE_SIDE_MM = 5;

/**
 * Finds connector pockets. Seen from the front (low Y): X runs right, Z runs up.
 *
 * Pockets are blind: open at mid-thickness but closed at the front face. Accessory slots also break
 * the outline (halfway along each cell) but go right through, so they are open at both heights.
 */
export function detectNotches(mesh: Mesh, mirrored = false): Notch[] {
  const { min, max, size } = bounds(mesh);
  // Nudged off the exact planes so a slice never passes through a vertex.
  const middle = sliceY(mesh, min[1] + size[1] * 0.5 + 1e-4);
  const front = sliceY(mesh, min[1] + size[1] * 0.2 + 1e-4);
  const [w, , h] = size;

  const isPocket = (x: number, y: number) => {
    const p: Point2 = [mirrored ? max[0] - x : min[0] + x, max[2] - y];
    return !isSolidAt(middle, p) && isSolidAt(front, p);
  };

  /** Clockwise offset and inward depth → part-local front view (x right, y down). */
  const locate: Record<Edge, (offset: number, depth: number) => [number, number]> = {
    top: (o, d) => [o, d],
    right: (o, d) => [w - d, o],
    bottom: (o, d) => [w - o, h - d],
    left: (o, d) => [d, h - o],
  };

  const notches: Notch[] = [];
  for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
    const length = Math.round(edge === 'top' || edge === 'bottom' ? w : h);
    for (let offset = 0; offset <= length; offset += PROBE_STEP_MM) {
      const open = [offset - PROBE_SIDE_MM, offset + PROBE_SIDE_MM]
        .filter((o) => o > 0 && o < length)
        .map((o) => isPocket(...locate[edge](o, PROBE_DEPTH_MM)));
      if (open.every(Boolean)) notches.push({ edge, offsetMm: offset });
      else if (open.some(Boolean)) throw new Error(`Half a notch at ${edge} ${offset} mm`);
    }
  }
  return notches;
}

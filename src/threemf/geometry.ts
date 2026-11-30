export type Vec3 = [number, number, number];
export type Point2 = [number, number];

/** 3MF affine transform: 12 numbers, row-vector convention, translation last. */
export type Transform = number[];

export interface Mesh {
  vertices: Vec3[];
  triangles: Vec3[];
}

export const IDENTITY: Transform = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

export function parseTransform(text: string | undefined): Transform {
  if (!text) return IDENTITY;
  const t = text.trim().split(/\s+/).map(Number);
  if (t.length !== 12 || t.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid 3MF transform: "${text}"`);
  }
  return t;
}

export function applyTransform(t: Transform, [x, y, z]: Vec3): Vec3 {
  const m = (i: number) => t[i]!;
  return [
    x * m(0) + y * m(3) + z * m(6) + m(9),
    x * m(1) + y * m(4) + z * m(7) + m(10),
    x * m(2) + y * m(5) + z * m(8) + m(11),
  ];
}

/** The transform that applies `first`, then `second`. */
export function compose(first: Transform, second: Transform): Transform {
  const origin = applyTransform(second, [0, 0, 0]);
  const rotate = (v: Vec3): number[] => applyTransform(second, v).map((n, i) => n - origin[i]!);
  const row = (i: number): Vec3 => [first[i]!, first[i + 1]!, first[i + 2]!];
  return [
    ...rotate(row(0)),
    ...rotate(row(3)),
    ...rotate(row(6)),
    ...applyTransform(second, row(9)),
  ];
}

export function determinant(t: Transform): number {
  const m = (i: number) => t[i]!;
  return (
    m(0) * (m(4) * m(8) - m(5) * m(7)) -
    m(1) * (m(3) * m(8) - m(5) * m(6)) +
    m(2) * (m(3) * m(7) - m(4) * m(6))
  );
}

export function bounds(mesh: Mesh): { min: Vec3; max: Vec3; size: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const v of mesh.vertices) {
    for (const i of [0, 1, 2] as const) {
      min[i] = Math.min(min[i], v[i]);
      max[i] = Math.max(max[i], v[i]);
    }
  }
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

function corners(mesh: Mesh, [a, b, c]: Vec3): [Vec3, Vec3, Vec3] {
  return [mesh.vertices[a]!, mesh.vertices[b]!, mesh.vertices[c]!];
}

/** Solid volume as modelled; negative if the triangles face inwards. */
export function signedVolume(mesh: Mesh): number {
  let six = 0;
  for (const tri of mesh.triangles) {
    const [a, b, c] = corners(mesh, tri);
    six +=
      a[0] * (b[1] * c[2] - b[2] * c[1]) -
      a[1] * (b[0] * c[2] - b[2] * c[0]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return six / 6;
}

/** Solid volume after a transform, ignoring mirroring. */
export function volume(mesh: Mesh, transform: Transform = IDENTITY): number {
  return Math.abs(signedVolume(mesh) * determinant(transform));
}

/** True if every edge is shared by exactly two triangles (vertices already merged). */
export function isWatertight(mesh: Mesh): boolean {
  const count = new Map<string, number>();
  for (const [a, b, c] of mesh.triangles) {
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const key = p < q ? `${p}_${q}` : `${q}_${p}`;
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  return [...count.values()].every((n) => n === 2);
}

/** Cross-section at height `y`, as XZ line segments. `y` must not coincide with a vertex. */
export function sliceY(mesh: Mesh, y: number): [Point2, Point2][] {
  const segments: [Point2, Point2][] = [];
  for (const tri of mesh.triangles) {
    const [a, b, c] = corners(mesh, tri);
    const hits: Point2[] = [];
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const dp = p[1] - y;
      const dq = q[1] - y;
      if (dp * dq < 0) {
        const s = dp / (dp - dq);
        hits.push([p[0] + s * (q[0] - p[0]), p[2] + s * (q[2] - p[2])]);
      }
    }
    if (hits.length === 2) segments.push([hits[0]!, hits[1]!]);
  }
  return segments;
}

/** Even-odd test: is the point inside the sliced material? */
export function isSolidAt(segments: [Point2, Point2][], [x, z]: Point2): boolean {
  let inside = false;
  for (const [a, b] of segments) {
    if (a[1] > z !== b[1] > z) {
      if (a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) > x) inside = !inside;
    }
  }
  return inside;
}

/**
 * A copy of the mesh with rotation and mirroring applied, resting on Z = 0 and centred on X and Y.
 * Triangles are flipped when mirrored, so the result is a normal outward-facing solid.
 */
export function bakeMesh(mesh: Mesh, transform: Transform): Mesh {
  const turned: Mesh = {
    vertices: mesh.vertices.map((v) => applyTransform(transform, v)),
    triangles:
      determinant(transform) < 0
        ? mesh.triangles.map(([a, b, c]): Vec3 => [a, c, b])
        : mesh.triangles,
  };
  const { min, max } = bounds(turned);
  const cx = (min[0] + max[0]) / 2;
  const cy = (min[1] + max[1]) / 2;
  return {
    vertices: turned.vertices.map(([x, y, z]): Vec3 => [x - cx, y - cy, z - min[2]]),
    triangles: turned.triangles,
  };
}

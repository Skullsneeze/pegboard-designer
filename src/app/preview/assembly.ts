import { cellRole, G, type CataloguePart, type Layout } from '../../engine';
import { bounds, type Mesh, type Vec3 } from '../../threemf/geometry';

/**
 * Where everything sits in 3D. Scene axes in mm: X right, Y up, Z towards the viewer. The board's
 * top-left corner is the origin and its front face is at Z = 0.
 */

export const BOARD_THICKNESS = 5.25;
/** Pockets stop this far behind the front face. */
export const POCKET_FLOOR = 1.75;
export const SPACER_LENGTH = 23.5;
/** The wall, where the spacers end. */
export const WALL_Z = -(POCKET_FLOOR + SPACER_LENGTH);

export type Kind = 'board' | 'connector' | 'spacer';

export interface Placement {
  partId: string;
  kind: Kind;
  /** Scene position of the part's own origin (see `toScene`). */
  x: number;
  y: number;
  /** Anticlockwise quarter turns, seen from the front. */
  turns: number;
}

/** Anticlockwise from the top or top-left, the direction spacers face by default. */
const SPACER_TURNS = { 'edge-top': 0, 'edge-left': 1, 'edge-bottom': 2, 'edge-right': 3, field: 0 };

export function assemble(layout: Layout): Placement[] {
  const { cols, rows } = layout.spec;
  const board = layout.parts.map((p): Placement => ({
    partId: p.partId,
    kind: 'board',
    x: (p.x + p.w / 2) * G,
    y: -(p.y + p.h / 2) * G,
    turns: p.rotated ? 2 : 0,
  }));
  const connectors = layout.connectors.map((c): Placement => ({
    partId: layout.connectorPartId,
    kind: 'connector',
    x: c.xMm,
    y: -c.yMm,
    turns: 0,
  }));
  const spacers = layout.spacers.map((s): Placement => {
    const mean = (pick: (n: { x: number; y: number }) => number) =>
      (s.nodes.reduce((sum, n) => sum + pick(n), 0) / s.nodes.length) * G;
    const role = cellRole(cols, rows, s.mount);
    const right = s.mount.x > 0;
    const bottom = s.mount.y > 0;
    const turns =
      role === 'corner' ? (right ? (bottom ? 2 : 3) : bottom ? 1 : 0) : SPACER_TURNS[role];
    return { partId: s.partId, kind: 'spacer', x: mean((n) => n.x), y: -mean((n) => n.y), turns };
  });
  return [...board, ...connectors, ...spacers];
}

export function kindOf(part: CataloguePart): Kind {
  if (part.role === 'connector') return 'connector';
  return part.role.startsWith('spacer-') ? 'spacer' : 'board';
}

const quarterTurn = ([x, y, z]: Vec3): Vec3 => [-y, x, z];

/**
 * Turns a mesh from how it is printed (resting on Z = 0) to how it is mounted. Board parts and
 * connectors are centred on their own middle, spacers on the middle of their plugs.
 */
export function toScene(mesh: Mesh, kind: Kind): Mesh {
  if (kind !== 'spacer') {
    // Printed face down, so roll over. Connectors rest on the pocket floor.
    const back = kind === 'connector' ? POCKET_FLOOR : 0;
    return {
      ...mesh,
      vertices: mesh.vertices.map(([x, y, z]): Vec3 => [x, -y, -z - back]),
    };
  }

  // Spacers are printed standing on the wall end with the plugs on top.
  const { max } = bounds(mesh);
  const top = bounds({
    vertices: mesh.vertices.filter((v) => v[2] > max[2] - 0.1),
    triangles: [],
  });
  const px = (top.min[0] + top.max[0]) / 2;
  const py = (top.min[1] + top.max[1]) / 2;
  let vertices = mesh.vertices.map(([x, y, z]): Vec3 => [x - px, y - py, z + WALL_Z]);

  // Face the body up (edge) or up and left (corner). The mid spacer is centred already.
  const reach = () => {
    const { min: lo, max: hi } = bounds({ vertices, triangles: [] });
    return { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2 };
  };
  if (Math.hypot(reach().x, reach().y) > 1) {
    for (let i = 0; i < 4 && !(reach().y > 1 && reach().x < 1); i++)
      vertices = vertices.map(quarterTurn);
  }
  return { vertices, triangles: mesh.triangles };
}

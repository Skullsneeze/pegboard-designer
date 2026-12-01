import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assemble, kindOf, toScene, WALL_Z, type Placement } from '../src/app/preview/assembly';
import { catalogue, getPart } from '../src/catalogue';
import { G, generateLayout } from '../src/engine';
import {
  bounds,
  isSolidAt,
  sliceY,
  type Mesh,
  type Point2,
  type Vec3,
} from '../src/threemf/geometry';
import { readProject, type Project } from '../src/threemf/parse';
import { loadPart, matchSource } from '../src/threemf/source';
import { hasSources, sourcePaths } from './extract-catalogue';

describe.skipIf(!hasSources())('3D assembly of the real parts', () => {
  it('fits together without collisions', async () => {
    const projects = new Map<string, Project>();
    for (const path of sourcePaths()) {
      const project = await readProject(readFileSync(path));
      projects.set(matchSource(project, catalogue)!, project);
    }
    const { layout, placements } = (() => {
      const layout = generateLayout(
        {
          cols: 12,
          rows: 11,
          // Every corner, every side and a mid mount.
          mounts: [
            [0, 0],
            [11, 0],
            [0, 10],
            [11, 10],
            [5, 0],
            [5, 10],
            [0, 5],
            [11, 5],
            [5, 5],
          ].map(([x, y]) => ({ x: x!, y: y! })),
          prefer: 'fewest-parts',
        },
        catalogue,
      );
      return { layout, placements: assemble(layout) };
    })();

    const meshes = new Map<string, Mesh>();
    for (const { partId } of placements) {
      if (meshes.has(partId)) continue;
      const part = getPart(partId);
      const { mesh } = await loadPart(projects.get(part.sourceFile)!, part);
      meshes.set(partId, toScene(mesh, kindOf(part)));
    }

    // Slice in Z by swapping axes, in each part's own coordinates.
    const slices = new Map<string, [Point2, Point2][]>();
    const slice = (partId: string, z: number) => {
      const key = `${partId}@${z}`;
      if (!slices.has(key)) {
        const mesh = meshes.get(partId)!;
        const swapped = mesh.vertices.map(([x, y, vz]): Vec3 => [x, vz, y]);
        slices.set(key, sliceY({ ...mesh, vertices: swapped }, z));
      }
      return slices.get(key)!;
    };
    const solid = (p: Placement, x: number, y: number, z: number) => {
      let local: Point2 = [x - p.x, y - p.y];
      for (let i = 0; i < p.turns; i++) local = [local[1], -local[0]];
      return isSolidAt(slice(p.partId, z), local);
    };
    const boards = placements.filter((p) => p.kind === 'board');
    const boardAt = (x: number, y: number) =>
      boards.filter((p) => {
        const part = getPart(p.partId);
        return Math.abs(x - p.x) < part.wMm / 2 && Math.abs(y - p.y) < part.hMm / 2;
      });

    const STEP = 0.5;
    for (const p of placements.filter((q) => q.kind !== 'board')) {
      for (const z of [-2.01, -3.41, -5.01]) {
        let overlap = 0;
        let area = 0;
        for (let dx = -40.13; dx < 40; dx += STEP) {
          for (let dy = -40.17; dy < 40; dy += STEP) {
            if (!solid(p, p.x + dx, p.y + dy, z)) continue;
            area += STEP * STEP;
            if (boardAt(p.x + dx, p.y + dy).some((b) => solid(b, p.x + dx, p.y + dy, z)))
              overlap += STEP * STEP;
          }
        }
        expect(area, `${p.partId} reaches into the pocket`).toBeGreaterThan(250);
        // The models touch without clearance, so allow a sliver along the outline.
        expect(overlap / area, `${p.partId} at ${p.x},${p.y} z ${z}`).toBeLessThan(0.02);
      }
    }

    // The screw passes through each mount and its spacer.
    for (const spacer of layout.spacers) {
      const x = (spacer.mount.x + 0.5) * G;
      const y = -(spacer.mount.y + 0.5) * G;
      for (const z of [-0.91, -3.41])
        for (const b of boardAt(x, y)) expect(solid(b, x, y, z)).toBe(false);
      const placed = placements.filter((p) => p.kind === 'spacer' && p.partId === spacer.partId);
      for (const z of [-8.01, -20.01]) {
        for (const p of placed) expect(solid(p, x, y, z)).toBe(false);
        // Solid material surrounds the hole, so this really is the screw tube.
        expect(
          placed.some((p) => solid(p, x + 5.5, y + 0.1, z) && solid(p, x - 5.5, y + 0.1, z)),
        ).toBe(true);
      }
    }
    for (const p of placements.filter((q) => q.kind === 'spacer'))
      expect(bounds(meshes.get(p.partId)!).min[2]).toBeCloseTo(WALL_Z, 2);
  }, 60_000);
});

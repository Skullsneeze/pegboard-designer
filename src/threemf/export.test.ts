import { describe, expect, it } from 'vitest';
import { arrange, BED_MM } from './arrange';
import {
  bakeMesh,
  bounds,
  isWatertight,
  signedVolume,
  type Mesh,
  type Transform,
  type Vec3,
} from './geometry';
import { readCore3mf, readProject } from './parse';
import { write3mf } from './write';
import { writeBambu } from './write-bambu';

/** A right-angled wedge: no symmetry, so mirroring shows. */
const wedge: Mesh = {
  vertices: [
    [0, 0, 0],
    [4, 0, 0],
    [0, 2, 0],
    [0, 0, 1],
    [4, 0, 1],
    [0, 2, 1],
  ] as Vec3[],
  triangles: [
    [0, 2, 1],
    [3, 4, 5],
    [0, 1, 4],
    [0, 4, 3],
    [1, 2, 5],
    [1, 5, 4],
    [2, 0, 3],
    [2, 3, 5],
  ] as Vec3[],
};
const mirrorAndStand: Transform = [-1, 0, 0, 0, 0, 1, 0, -1, 0, 9, 9, 9];

it('bakes a mirrored mesh into a normal solid on the bed', () => {
  expect(signedVolume(wedge)).toBeCloseTo(4);
  const baked = bakeMesh(wedge, mirrorAndStand);
  expect(signedVolume(baked)).toBeCloseTo(4);
  expect(isWatertight(baked)).toBe(true);
  const { min, max } = bounds(baked);
  expect(min[2]).toBe(0);
  expect(min[0]).toBeCloseTo(-max[0]);
  expect(min[1]).toBeCloseTo(-max[1]);
});

it('round-trips through a file', async () => {
  const copies = [
    { x: 10, y: 20, bed: 0 },
    { x: -1.5, y: 0, bed: 1 },
  ];
  const data = await write3mf({
    title: 'A & B',
    objects: [{ name: 'A <1>', mesh: wedge, copies, overrides: {} }],
  });
  const [object] = await readCore3mf(data);
  expect(object!.name).toBe('A <1>');
  expect(object!.mesh).toEqual(wedge);
  expect(object!.copies.map((t) => [t[9], t[10], t[11]])).toEqual([
    [10, 20, 0],
    [-1.5, 0, 0],
  ]);
});

it('round-trips a Bambu Studio project', async () => {
  const data = await writeBambu({
    title: 'A & B',
    objects: [
      {
        name: 'A wedge',
        mesh: wedge,
        copies: [
          { x: 10, y: 20, bed: 1 },
          { x: 30, y: 40, bed: 0 },
        ],
        overrides: { xy_hole_compensation: '0.1' },
      },
      { name: 'B wedge', mesh: wedge, copies: [{ x: 1, y: 2, bed: 1 }], overrides: {} },
    ],
    application: 'BambuStudio-02.05.00.66',
    settings: { layer_height: '0.24', wipe_tower_x: ['15', '165', '165'] },
    plateNames: ['A & x1', 'A x1, B x1'],
  });
  const project = await readProject(data);
  expect(project.application).toBe('BambuStudio-02.05.00.66');
  expect(project.plates.map((p) => p.name)).toEqual(['A & x1', 'A x1, B x1']);
  const at = project.plates.map((p) => p.parts.map((q) => [q.transform[9], q.transform[10]]));
  expect(at).toEqual([
    [[30, 40]],
    [
      [10, 20],
      [1, 2],
    ],
  ]);
  expect(project.plates[1]!.parts.map((p) => p.overrides)).toEqual([
    { xy_hole_compensation: '0.1' },
    {},
  ]);
  expect(await project.loadMesh(project.plates[0]!.parts[0]!.meshKey)).toEqual(wedge);
  expect(await project.loadSettings()).toEqual({
    layer_height: '0.24',
    wipe_tower_x: ['15', '15'],
  });
});

describe('arrange', () => {
  it('keeps items on their bed and apart', () => {
    const sizes = [
      [240, 240],
      [240, 40],
      [40, 200],
      [20, 20],
      [60, 60],
      [120, 160],
    ] as const;
    const items = sizes.flatMap(([width, depth], i) =>
      Array.from({ length: 3 + i * 7 }, () => ({ key: `${width}x${depth}`, width, depth })),
    );
    const { placements, beds } = arrange(items);
    expect(placements).toHaveLength(items.length);
    const boxes = placements.map((p) => {
      const [w, d] = p.key.split('x').map(Number) as [number, number];
      const columns = Math.ceil(Math.sqrt(beds));
      const left = (p.bed % columns) * BED_MM * 1.2;
      const bottom = -Math.floor(p.bed / columns) * BED_MM * 1.2;
      const box = { l: p.x - w / 2, r: p.x + w / 2, b: p.y - d / 2, t: p.y + d / 2 };
      expect(box.l).toBeGreaterThanOrEqual(left);
      expect(box.r).toBeLessThanOrEqual(left + BED_MM);
      expect(box.b).toBeGreaterThanOrEqual(bottom);
      expect(box.t).toBeLessThanOrEqual(bottom + BED_MM);
      return box;
    });
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => {
        expect(a.l < b.r && b.l < a.r && a.b < b.t && b.b < a.t).toBe(false);
      }),
    );
  });

  it('refuses parts larger than the bed', () => {
    expect(() => arrange([{ key: 'big', width: 260, depth: 10 }])).toThrow('big');
  });
});

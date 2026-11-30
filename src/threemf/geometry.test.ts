import { expect, it } from 'vitest';
import {
  applyTransform,
  compose,
  determinant,
  isSolidAt,
  isWatertight,
  sliceY,
  volume,
  type Mesh,
  type Transform,
  type Vec3,
} from './geometry';

const box: Mesh = {
  vertices: [0, 1].flatMap((x) =>
    [0, 1].flatMap((y) => [0, 1].map((z): Vec3 => [x * 2, y * 3, z * 4])),
  ),
  triangles: [
    [0, 1, 3],
    [0, 3, 2],
    [4, 6, 7],
    [4, 7, 5],
    [0, 4, 5],
    [0, 5, 1],
    [2, 3, 7],
    [2, 7, 6],
    [0, 2, 6],
    [0, 6, 4],
    [1, 5, 7],
    [1, 7, 3],
  ],
};
const mirrorX: Transform = [-1, 0, 0, 0, 1, 0, 0, 0, 1, 5, 0, 0];
const lieFlat: Transform = [1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 7, 0];

it('measures volume, also when mirrored', () => {
  expect(isWatertight(box)).toBe(true);
  expect(volume(box)).toBeCloseTo(24);
  expect(determinant(mirrorX)).toBe(-1);
  expect(volume(box, mirrorX)).toBeCloseTo(24);
});

it('composes transforms in order', () => {
  const p: Vec3 = [1, 2, 3];
  expect(applyTransform(compose(mirrorX, lieFlat), p)).toEqual(
    applyTransform(lieFlat, applyTransform(mirrorX, p)),
  );
});

it('slices and tests points', () => {
  const section = sliceY(box, 1.5);
  expect(isSolidAt(section, [1, 2])).toBe(true);
  expect(isSolidAt(section, [3, 2])).toBe(false);
});

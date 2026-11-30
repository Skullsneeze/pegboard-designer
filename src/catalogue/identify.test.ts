import { expect, it } from 'vitest';
import { identifyPlate } from './identify';

it('reads plate names', () => {
  expect(identifyPlate('standard', 'module 200x240')).toMatchObject({
    role: 'field',
    wMm: 200,
    hMm: 240,
  });
  expect(identifyPlate('mini', 'top & bottom module 80x40')).toMatchObject({
    role: 'edge-tb',
    wMm: 80,
  });
  expect(identifyPlate('mini', 'corner module 2')).toMatchObject({ role: 'corner', variant: '2' });
  expect(identifyPlate('mounting', 'corner module distance connector x 4')).toEqual({
    role: 'spacer-corner',
    count: 4,
  });
  expect(identifyPlate('mounting', 'side, top & bottom module distance connector x4').role).toBe(
    'spacer-edge',
  );
});

it('fails on unknown names', () => {
  expect(() => identifyPlate('mini', 'mystery plate')).toThrow('mystery plate');
  expect(() => identifyPlate('mounting', 'module 40x40')).toThrow();
});

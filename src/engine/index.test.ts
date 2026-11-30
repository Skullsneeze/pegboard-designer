import { expect, it } from 'vitest';
import { G } from './index';

it('uses a 40 mm grid', () => {
  expect(G).toBe(40);
});

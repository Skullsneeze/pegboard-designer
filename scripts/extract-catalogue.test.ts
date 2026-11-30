import { expect, it } from 'vitest';
import { catalogue } from '../src/catalogue';
import { extractCatalogue, hasSources } from './extract-catalogue';

it.skipIf(!hasSources())(
  'reproduces the committed catalogue without warnings',
  async () => {
    const warnings: string[] = [];
    expect(await extractCatalogue((m) => warnings.push(m))).toEqual(catalogue);
    expect(warnings).toEqual([]);
  },
  30_000,
);

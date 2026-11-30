import type { CataloguePart, PartRole, PartVariant, Preference } from './types';

/** Finds the one part with a role, taking duplicates (std/mini) by preference. */
export function findPart(
  catalogue: CataloguePart[],
  role: PartRole,
  options: { variant?: PartVariant; prefer?: Preference } = {},
): CataloguePart {
  const matches = catalogue.filter(
    (p) => p.role === role && (!options.variant || p.variant === options.variant),
  );
  const wanted = options.prefer === 'mini-only' ? 'mini' : 'standard';
  const part = matches.find((p) => p.set === wanted) ?? matches[0];
  if (!part) throw new Error(`The catalogue has no ${role} part`);
  return part;
}

/** Corner parts are handed: variant 1 fits top-left, variant 2 top-right; the others are rotated. */
export function cornerPlacement(
  cols: number,
  rows: number,
  x: number,
  y: number,
): { variant: PartVariant; rotated: boolean } {
  const right = x === cols - 1;
  const bottom = y === rows - 1;
  return { variant: right === bottom ? '1' : '2', rotated: bottom };
}

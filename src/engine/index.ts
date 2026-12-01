import { placeConnectors } from './connectors';
import { pieceFor, usablePieces } from './edit';
import { buildFrame } from './frame';
import { LayoutError, validateSpec } from './grid';
import { buildMounts } from './mounts';
import { findPart } from './parts';
import { scoreLayout } from './score';
import { greedyTiler, type Tiler } from './tiler';
import type { BoardSpec, CataloguePart, Layout, Warning } from './types';

export * from './bom';
export * from './edit';
export * from './grid';
export * from './mounts';
export * from './types';

export interface GenerateOptions {
  tiler?: Tiler;
  passes?: number;
  maxCells?: number;
}

/** Works out a complete layout. Throws `LayoutError` if the spec can't be built. */
export function generateLayout(
  spec: BoardSpec,
  catalogue: CataloguePart[],
  options: GenerateOptions = {},
): Layout {
  const issues = validateSpec(spec, options.maxCells);
  if (issues.length) throw new LayoutError(issues);

  const { cols, rows, prefer } = spec;
  const byId = new Map(catalogue.map((p) => [p.id, p]));
  const partById = (id: string): CataloguePart => {
    const part = byId.get(id);
    if (!part) throw new Error(`Unknown part ${id}`);
    return part;
  };

  const wanted = spec.pieces ?? [];
  if (usablePieces(wanted, spec, catalogue).length !== wanted.length)
    throw new LayoutError(['Some fixed parts overlap or don’t fit the board']);
  const pieces = wanted.map((rect) => pieceFor(rect, spec, catalogue)!);

  const mounts = buildMounts(spec, catalogue);
  const fixed = [...buildFrame(spec, catalogue, pieces), ...mounts.parts, ...pieces];
  const tile = options.tiler ?? greedyTiler;
  // ASSUMPTION(Q7): the 40 mm grid keeps the slot pattern continuous, so any offset is allowed.
  const field = tile(
    { cols, rows, fixed },
    catalogue.filter((p) => p.role === 'field'),
    { prefer, seed: spec.seed ?? 1, passes: options.passes },
  );
  const parts = [...fixed, ...field];

  const isMini = (id: string) => partById(id).set === 'mini';
  const warnings: Warning[] = [];
  if (!spec.mounts.length) warnings.push({ code: 'no-mounts', message: 'The board has no mounts' });
  const miniUsed = parts.filter((p) => isMini(p.partId)).length;
  if (prefer === 'standard-only' && miniUsed) {
    warnings.push({
      code: 'mini-fallback',
      message: `${miniUsed} mini part(s) used where standard parts don't fit`,
    });
  }
  const spacerNodeCount = mounts.spacers.reduce((n, s) => n + s.nodes.length, 0);
  return {
    spec,
    parts,
    spacers: mounts.spacers,
    connectors: placeConnectors(parts, mounts.spacers, partById),
    connectorPartId: findPart(catalogue, 'connector', { prefer }).id,
    warnings,
    score: scoreLayout(cols, rows, parts, isMini, spacerNodeCount),
  };
}

import type { CataloguePart, Layout } from './types';

export interface EstimateOptions {
  densityGPerCm3: number;
  /** Share of the solid volume that is actually printed (2 walls, 15% infill). */
  infillFactor: number;
  hoursPerGram: number;
}

/** Rough figures, not tuned against real prints yet. */
export const DEFAULT_ESTIMATE: EstimateOptions = {
  densityGPerCm3: 1.27,
  infillFactor: 0.45,
  hoursPerGram: 0.05,
};

export interface BomLine {
  part: CataloguePart;
  qty: number;
  /** Plates to print for this line alone; see `Bom.plates` for the total. */
  plates: number;
  sourceFile: string;
  plate: number;
}

export interface Bom {
  lines: BomLine[];
  boardParts: number;
  spacers: number;
  connectors: number;
  /** Parts that come off the same plate (left and right corner mounts) are printed together. */
  plates: number;
  estimatedGrams: number;
  estimatedHours: number;
}

export function buildBom(
  layout: Layout,
  catalogue: CataloguePart[],
  estimate: EstimateOptions = DEFAULT_ESTIMATE,
): Bom {
  const quantities = new Map<string, number>();
  const add = (id: string, n = 1) => quantities.set(id, (quantities.get(id) ?? 0) + n);
  for (const p of layout.parts) add(p.partId);
  for (const s of layout.spacers) add(s.partId);
  if (layout.connectors.length) add(layout.connectorPartId, layout.connectors.length);

  const lines = catalogue.flatMap((part): BomLine[] => {
    const qty = quantities.get(part.id);
    if (!qty) return [];
    const { sourceFile, plate } = part;
    return [{ part, qty, plates: Math.ceil(qty / part.perPlate), sourceFile, plate }];
  });
  lines.sort((a, b) => a.sourceFile.localeCompare(b.sourceFile, 'en') || a.plate - b.plate);

  const perPlate = new Map<string, number>();
  for (const line of lines) {
    const key = `${line.sourceFile}#${line.plate}`;
    perPlate.set(key, Math.max(perPlate.get(key) ?? 0, line.plates));
  }
  const solidCm3 = lines.reduce((sum, l) => sum + (l.part.volumeMm3 / 1000) * l.qty, 0);
  const estimatedGrams = solidCm3 * estimate.densityGPerCm3 * estimate.infillFactor;
  return {
    lines,
    boardParts: layout.parts.length,
    spacers: layout.spacers.length,
    connectors: layout.connectors.length,
    plates: [...perPlate.values()].reduce((a, b) => a + b, 0),
    estimatedGrams,
    estimatedHours: estimatedGrams * estimate.hoursPerGram,
  };
}

import type { CataloguePart, Layout } from './types';

export interface EstimateOptions {
  densityGPerCm3: number;
  /** Share of the solid volume that is actually printed (2 walls, 15% infill). */
  infillFactor: number;
  hoursPerGram: number;
}

/** Fitted to Bambu Studio slices of 1000 × 680 mm boards with the original profile (P2S, PETG). */
export const DEFAULT_ESTIMATE: EstimateOptions = {
  densityGPerCm3: 1.27,
  infillFactor: 0.5,
  hoursPerGram: 0.026,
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

/** Short codes for the drawing and the parts list: A, B, … Z, AA, … in parts-list order. */
export function partCodes(bom: Bom): Map<string, string> {
  const code = (i: number): string =>
    (i >= 26 ? code(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
  return new Map(bom.lines.map((line, i) => [line.part.id, code(i)]));
}

const exportRows = (bom: Bom) => {
  const codes = partCodes(bom);
  return bom.lines.map((l) => [
    codes.get(l.part.id)!,
    l.part.id,
    l.sourceFile,
    String(l.plate),
    l.part.plateName,
    String(l.qty),
    String(l.plates),
  ]);
};

const EXPORT_HEADER = [
  'Code',
  'Part',
  'Source file',
  'Plate',
  'Plate name',
  'Qty',
  'Plates to print',
];

export function bomToMarkdown(bom: Bom, title: string): string {
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [
    `## ${title}`,
    '',
    row(EXPORT_HEADER),
    row(EXPORT_HEADER.map(() => '---')),
    ...exportRows(bom).map(row),
    '',
    `${bom.boardParts} board parts, ${bom.connectors} connectors, ${bom.spacers} spacers. ${bom.plates} plates when printed from the original files; parts that share a plate are counted once.`,
    '',
  ].join('\n');
}

export function bomToCsv(bom: Bom): string {
  const cell = (text: string) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  return (
    [EXPORT_HEADER, ...exportRows(bom)].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
  );
}

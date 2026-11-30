import { partCodes, type Bom } from '../engine/bom';
import { arrangeBom, type Placement } from './arrange';
import { bounds } from './geometry';
import type { Project } from './parse';
import { loadPart } from './source';
import { write3mf, type WriteObject } from './write';
import { writeBambu } from './write-bambu';

export type ExportFormat = 'bambu' | 'standard';

export interface ExportResult {
  data: Uint8Array<ArrayBuffer>;
  beds: number;
  /** Printer the project is set up for (Bambu format only). */
  printer?: string;
  /** Per-object settings the file can't hold (standard format only), per part code. */
  lostSettings: { code: string; overrides: Record<string, string> }[];
}

export const requiredSources = (bom: Bom) => [...new Set(bom.lines.map((l) => l.sourceFile))];

function plateNames(placements: Placement[], beds: number, codes: Map<string, string>): string[] {
  return Array.from({ length: beds }, (_, bed) => {
    const counts = new Map<string, number>();
    for (const p of placements) if (p.bed === bed) counts.set(p.key, (counts.get(p.key) ?? 0) + 1);
    const single = counts.size === 1;
    return [...counts]
      .map(([id, n]) => `${codes.get(id)}${single ? ` ${id}` : ''} x${n}`)
      .join(', ');
  });
}

/** Builds one 3MF with every part in the parts list, in the right quantity. */
export async function exportBom(
  bom: Bom,
  title: string,
  projects: ReadonlyMap<string, Project>,
  format: ExportFormat,
): Promise<ExportResult> {
  const codes = partCodes(bom);
  const objects = new Map<string, WriteObject>();
  for (const { part, sourceFile } of bom.lines) {
    const project = projects.get(sourceFile);
    if (!project) throw new Error(`Add ${sourceFile} first`);
    const { mesh, overrides } = await loadPart(project, part);
    const { size } = bounds(mesh);
    if (Math.abs(size[0] - part.wMm) > 0.1 || Math.abs(size[1] - part.hMm) > 0.1)
      throw new Error(`${part.id} has an unexpected size`);
    objects.set(part.id, { name: `${codes.get(part.id)} ${part.id}`, mesh, copies: [], overrides });
  }
  const { placements, beds } = arrangeBom(bom);
  for (const { key, x, y, bed } of placements) objects.get(key)!.copies.push({ x, y, bed });

  const contents = { title, objects: [...objects.values()] };
  if (format === 'standard') {
    const lostSettings = [...objects].flatMap(([id, { overrides }]) =>
      Object.keys(overrides).length ? [{ code: codes.get(id)!, overrides }] : [],
    );
    return { data: await write3mf(contents), beds, lostSettings };
  }
  const project = projects.get(requiredSources(bom)[0] ?? '');
  if (!project) throw new Error('The parts list is empty');
  const settings = await project.loadSettings();
  const data = await writeBambu({
    ...contents,
    application: project.application,
    settings,
    plateNames: plateNames(placements, beds, codes),
  });
  const printer = typeof settings.printer_model === 'string' ? settings.printer_model : undefined;
  return { data, beds, printer, lostSettings: [] };
}

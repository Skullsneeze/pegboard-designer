import { partCodes, type Bom } from '../engine/bom';
import { arrange } from './arrange';
import { bounds } from './geometry';
import type { Project } from './parse';
import { loadPartMesh } from './source';
import { write3mf, type WriteObject } from './write';

export const requiredSources = (bom: Bom) => [...new Set(bom.lines.map((l) => l.sourceFile))];

/** Builds one 3MF with every part in the parts list, in the right quantity. */
export async function exportBom(
  bom: Bom,
  title: string,
  projects: ReadonlyMap<string, Project>,
): Promise<{ data: Uint8Array<ArrayBuffer>; beds: number }> {
  const codes = partCodes(bom);
  const objects = new Map<string, WriteObject>();
  const items: { key: string; width: number; depth: number }[] = [];
  for (const { part, qty, sourceFile } of bom.lines) {
    const project = projects.get(sourceFile);
    if (!project) throw new Error(`Add ${sourceFile} first`);
    const mesh = await loadPartMesh(project, part);
    const { size } = bounds(mesh);
    objects.set(part.id, { name: `${codes.get(part.id)} ${part.id}`, mesh, copies: [] });
    for (let i = 0; i < qty; i++) items.push({ key: part.id, width: size[0], depth: size[1] });
  }
  const { placements, beds } = arrange(items);
  for (const { key, x, y } of placements) objects.get(key)!.copies.push({ x, y });
  return { data: await write3mf({ title, objects: [...objects.values()] }), beds };
}

import type { CataloguePart } from '../engine/types';
import { bakeMesh, determinant, signedVolume, type Mesh } from './geometry';
import type { Project } from './parse';

/** Recognises an original file by its plates, whatever the file is called now. */
export function matchSource(project: Project, catalogue: CataloguePart[]): string | null {
  const names = new Map(project.plates.map((p) => [p.id, p.name]));
  for (const file of new Set(catalogue.map((p) => p.sourceFile))) {
    const parts = catalogue.filter((p) => p.sourceFile === file);
    if (parts.every((p) => names.get(p.plate) === p.plateName)) return file;
  }
  return null;
}

export interface SourcePart {
  /** As it should be printed, resting on Z = 0. */
  mesh: Mesh;
  overrides: Record<string, string>;
}

/** One catalogue part, taken from its original file. */
export async function loadPart(project: Project, part: CataloguePart): Promise<SourcePart> {
  const plate = project.plates.find((p) => p.id === part.plate);
  const mirrored = part.variant === '2';
  const source = plate?.parts.find((p) => determinant(p.transform) < 0 === mirrored);
  if (!source) throw new Error(`${part.id} isn't on plate ${part.plate} of ${part.sourceFile}`);
  const mesh = bakeMesh(await project.loadMesh(source.meshKey), source.transform);
  const volume = signedVolume(mesh);
  if (Math.abs(volume - part.volumeMm3) > Math.max(0.1, part.volumeMm3 * 1e-3))
    throw new Error(
      `${part.id} differs from the catalogue. Is ${part.sourceFile} a different version?`,
    );
  return { mesh, overrides: source.overrides };
}

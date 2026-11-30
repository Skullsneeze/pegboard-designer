import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { catalogue } from '../src/catalogue';
import { buildBom, generateLayout, partCodes, suggestMounts } from '../src/engine';
import { exportBom, requiredSources } from '../src/threemf/export';
import { isWatertight, signedVolume } from '../src/threemf/geometry';
import { readCore3mf, readProject, type Project } from '../src/threemf/parse';
import { loadPartMesh, matchSource } from '../src/threemf/source';
import { hasSources, sourcePaths } from './extract-catalogue';

describe.skipIf(!hasSources())('export from the original files', () => {
  async function loadAll() {
    const projects = new Map<string, Project>();
    for (const path of sourcePaths()) {
      const project = await readProject(readFileSync(path));
      projects.set(matchSource(project, catalogue)!, project);
    }
    return projects;
  }

  it('recognises each file by its contents', async () => {
    const projects = await loadAll();
    expect([...projects.keys()].sort()).toEqual(
      [...new Set(catalogue.map((p) => p.sourceFile))].sort(),
    );
    const [project] = projects.values();
    expect(matchSource({ ...project!, plates: project!.plates.slice(1) }, catalogue)).toBeNull();
  });

  it('loads every catalogue part lying flat', async () => {
    const projects = await loadAll();
    for (const part of catalogue) {
      const mesh = await loadPartMesh(projects.get(part.sourceFile)!, part);
      expect(isWatertight(mesh), part.id).toBe(true);
      const height = Math.max(...mesh.vertices.map((v) => v[2]));
      const expected = part.wCells ? 5.25 : part.role === 'connector' ? 3.5 : 23.5;
      expect(height, part.id).toBeCloseTo(expected, 2);
    }
  }, 30_000);

  it.each(['fewest-parts', 'mini-only'] as const)(
    'matches the parts list (%s)',
    async (prefer) => {
      const layout = generateLayout(
        { cols: 25, rows: 17, mounts: suggestMounts(25, 17), prefer },
        catalogue,
      );
      const bom = buildBom(layout, catalogue);
      const projects = await loadAll();
      const { data } = await exportBom(bom, 'Test', projects);
      const objects = await readCore3mf(data);
      const codes = partCodes(bom);
      expect(objects.map((o) => [o.name, o.copies.length])).toEqual(
        bom.lines.map((l) => [`${codes.get(l.part.id)} ${l.part.id}`, l.qty]),
      );
      objects.forEach((object, i) => {
        const { part } = bom.lines[i]!;
        expect(isWatertight(object.mesh), part.id).toBe(true);
        expect(Math.abs(signedVolume(object.mesh) / part.volumeMm3 - 1)).toBeLessThan(1e-3);
      });

      const missing = new Map(projects);
      missing.delete(requiredSources(bom)[0]!);
      await expect(exportBom(bom, 'Test', missing)).rejects.toThrow('Add ');
    },
    30_000,
  );
});

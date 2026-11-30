import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { identifyPlate, type PlateIdentity } from '../src/catalogue/identify';
import { detectNotches } from '../src/catalogue/notches';
import type { CataloguePart, Notch, PartSet, PartVariant } from '../src/engine/types';
import { bounds, determinant, isWatertight, volume } from '../src/threemf/geometry';
import { readProject, type Plate, type PlatePart, type Project } from '../src/threemf/parse';

const G = 40;
const BOARD_THICKNESS_MM = 5.25;
const TOLERANCE_MM = 0.05;

const path = (relative: string) => fileURLToPath(new URL(`../${relative}`, import.meta.url));

const SOURCES: { set: PartSet; prefix: string; file: string }[] = [
  { set: 'standard', prefix: 'std', file: 'SKADIS_modular_board_3.0_standard_comp.3mf' },
  { set: 'mini', prefix: 'mini', file: 'SKADIS_modular_board_3.0_mini_comp.3mf' },
  { set: 'mounting', prefix: 'mnt', file: 'SKADIS_modular_board_3.0_mounting.3mf' },
];

export const sourcePaths = () => SOURCES.map((s) => path(`source-3mf/${s.file}`));
export const hasSources = () => sourcePaths().every((p) => existsSync(p));

const round = (n: number, digits: number) => Number(n.toFixed(digits));
const near = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE_MM;

function partId(prefix: string, { role, wMm, hMm }: PlateIdentity, variant?: PartVariant): string {
  const size =
    role === 'field'
      ? `-${wMm}x${hMm}`
      : role === 'edge-tb'
        ? `-${wMm}`
        : role === 'edge-side'
          ? `-${hMm}`
          : '';
  return `${prefix}-${role}${size}${variant ? `-${variant}` : ''}`;
}

async function buildPart(
  source: (typeof SOURCES)[number],
  project: Project,
  plate: Plate,
  identity: PlateIdentity,
  parts: PlatePart[],
  variant: PartVariant | undefined,
  log: (message: string) => void,
): Promise<CataloguePart> {
  const id = partId(source.prefix, identity, variant);
  const [first] = parts;
  if (!first) throw new Error(`${id}: no parts`);
  if (parts.some((p) => p.meshKey !== first.meshKey)) throw new Error(`${id}: mixed meshes`);

  const { transform } = first;
  const mesh = await project.loadMesh(first.meshKey);
  const det = determinant(transform);
  if (Math.abs(Math.abs(det) - 1) > 1e-4) throw new Error(`${id}: scaled transform (${det})`);
  if (!isWatertight(mesh)) log(`${id}: mesh is not watertight`);

  const { size } = bounds(mesh);
  const occupiesBoard = identity.wMm !== undefined && identity.hMm !== undefined;
  if (occupiesBoard) {
    if (
      near(size[0], identity.hMm!) &&
      near(size[2], identity.wMm!) &&
      identity.wMm !== identity.hMm
    )
      log(`${id}: mesh is ${size[0]}x${size[2]}, swapped against the plate name`);
    else if (!near(size[0], identity.wMm!) || !near(size[2], identity.hMm!))
      throw new Error(`${id}: mesh is ${size[0]}x${size[2]}, plate says "${plate.name}"`);
    if (!near(size[1], BOARD_THICKNESS_MM)) throw new Error(`${id}: thickness ${size[1]}`);
  }

  const wMm = identity.wMm ?? Math.round(size[0]);
  const hMm = identity.hMm ?? Math.round(size[2]);
  return {
    id,
    set: source.set,
    role: identity.role,
    wMm,
    hMm,
    wCells: occupiesBoard ? wMm / G : 0,
    hCells: occupiesBoard ? hMm / G : 0,
    plate: plate.id,
    plateName: plate.name,
    sourceFile: source.file,
    perPlate: parts.length,
    volumeMm3: round(volume(mesh, transform), 1),
    notches: occupiesBoard ? detectNotches(mesh, det < 0) : [],
    ...(variant && { variant }),
  };
}

export async function extractCatalogue(
  log: (message: string) => void = () => {},
): Promise<CataloguePart[]> {
  const catalogue: CataloguePart[] = [];
  for (const source of SOURCES) {
    const project = await readProject(readFileSync(path(`source-3mf/${source.file}`)));
    for (const plate of project.plates) {
      const identity = identifyPlate(source.set, plate.name);
      if (plate.parts.length !== identity.count)
        throw new Error(`"${plate.name}" holds ${plate.parts.length} parts`);

      const normal = plate.parts.filter((p) => determinant(p.transform) > 0);
      const mirrored = plate.parts.filter((p) => determinant(p.transform) < 0);
      const handed = identity.role === 'corner' || identity.role === 'mount-corner';
      if (!handed) {
        if (mirrored.length) throw new Error(`"${plate.name}" has unexpected mirrored parts`);
        catalogue.push(await buildPart(source, project, plate, identity, normal, undefined, log));
        continue;
      }
      if (
        identity.variant &&
        plate.parts.length !== (identity.variant === '2' ? mirrored : normal).length
      )
        throw new Error(`"${plate.name}" does not have the expected handedness`);
      if (normal.length)
        catalogue.push(await buildPart(source, project, plate, identity, normal, '1', log));
      if (mirrored.length)
        catalogue.push(await buildPart(source, project, plate, identity, mirrored, '2', log));
    }
  }

  const overrides = JSON.parse(
    readFileSync(path('src/catalogue/notches.override.json'), 'utf8'),
  ) as Record<string, Notch[]>;
  for (const [id, notches] of Object.entries(overrides)) {
    const part = catalogue.find((p) => p.id === id);
    if (!part) throw new Error(`notches.override.json: unknown part ${id}`);
    part.notches = notches;
  }

  const ids = new Set(catalogue.map((p) => p.id));
  if (ids.size !== catalogue.length) throw new Error('Duplicate part ids');
  return catalogue.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

async function main() {
  if (!hasSources()) throw new Error('Put the three original 3MF files in source-3mf/ first.');
  const catalogue = await extractCatalogue((message) => console.warn(`! ${message}`));
  console.table(
    catalogue.map((p) => ({
      id: p.id,
      size: `${p.wMm}x${p.hMm}`,
      perPlate: p.perPlate,
      cm3: round(p.volumeMm3 / 1000, 2),
      ...Object.fromEntries(
        (['top', 'right', 'bottom', 'left'] as const).map((edge) => [
          edge,
          p.notches
            .filter((n) => n.edge === edge)
            .map((n) => n.offsetMm)
            .join(' '),
        ]),
      ),
    })),
  );
  writeFileSync(path('src/catalogue/catalogue.json'), `${JSON.stringify(catalogue, null, 1)}\n`);
  console.log(`Wrote ${catalogue.length} parts.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();

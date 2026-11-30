import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import {
  cellsFromMm,
  DEFAULT_MAX_CELLS,
  DEFAULT_MAX_SPAN_MM,
  defaultMounts,
  G,
  keepBuildable,
  MIN_CELLS,
  perimeterMounts,
  resizeMounts,
  suggestMounts,
  validateSpec,
  type BoardSpec,
  type Cell,
  type Preference,
} from '../../engine';

export type MountMode = 'corners' | 'edges' | 'auto' | 'custom';

/** Everything the user chooses. Pure data: this is what links and files store. */
export interface Design {
  widthMm: number;
  heightMm: number;
  mountMode: MountMode;
  maxSpanMm: number;
  /** Only used when mountMode is 'custom'. */
  customMounts: Cell[];
  prefer: Preference;
  seed: number;
}

export const MIN_MM = MIN_CELLS * G;
export const MAX_MM = DEFAULT_MAX_CELLS * G;
export const MIN_SPAN_MM = 2 * G;
const MAX_SEED = 0xffffffff;
const FORMAT_VERSION = 1;

const MOUNT_MODES: MountMode[] = ['corners', 'edges', 'auto', 'custom'];
const PREFERENCES: Preference[] = ['fewest-parts', 'standard-only', 'mini-only'];

export const defaultDesign = (): Design => ({
  widthMm: 1000,
  heightMm: 680,
  mountMode: 'corners',
  maxSpanMm: DEFAULT_MAX_SPAN_MM,
  customMounts: [],
  prefer: 'fewest-parts',
  seed: 1,
});

export const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(n)));

export const designCells = (design: Design) => cellsFromMm(design.widthMm, design.heightMm);

export function activeMounts(design: Design): Cell[] {
  const { cols, rows } = designCells(design);
  switch (design.mountMode) {
    case 'corners':
      return defaultMounts(cols, rows);
    case 'edges':
      return perimeterMounts(cols, rows, design.maxSpanMm);
    case 'auto':
      return suggestMounts(cols, rows, design.maxSpanMm);
    case 'custom':
      return design.customMounts;
  }
}

export function designToSpec(design: Design): BoardSpec {
  const { cols, rows } = designCells(design);
  return { cols, rows, mounts: activeMounts(design), prefer: design.prefer, seed: design.seed };
}

/** Changes the size. Custom mounts move along with the edges. */
export function withSize(design: Design, widthMm: number, heightMm: number): Design {
  const next = {
    ...design,
    widthMm: clamp(widthMm, MIN_MM, MAX_MM),
    heightMm: clamp(heightMm, MIN_MM, MAX_MM),
  };
  if (design.mountMode === 'custom')
    next.customMounts = resizeMounts(design.customMounts, designCells(design), designCells(next));
  return next;
}

/** Switching to custom starts from the mounts currently shown. */
export function withMountMode(design: Design, mountMode: MountMode): Design {
  return { ...design, mountMode, customMounts: mountMode === 'custom' ? activeMounts(design) : [] };
}

/** Adds or removes a mount. Returns the reason if it can't be placed. */
export function toggleMount(design: Design, cell: Cell): { design: Design; issue?: string } {
  const mounts = activeMounts(design);
  const rest = mounts.filter((m) => m.x !== cell.x || m.y !== cell.y);
  const customMounts = rest.length < mounts.length ? rest : [...mounts, cell];
  const next: Design = { ...design, mountMode: 'custom', customMounts };
  const [issue] = validateSpec(designToSpec(next));
  if (!issue) return { design: next };
  return {
    design,
    issue: issue.includes('too close')
      ? 'No room for a mount here: its spacer needs a grid point that another mount already uses.'
      : issue,
  };
}

/** Checks untrusted data (a link or a file). Returns null if it isn't a design. */
export function parseDesign(data: unknown): Design | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.version !== FORMAT_VERSION) return null;
  const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!isNumber(d.widthMm) || !isNumber(d.heightMm) || !isNumber(d.maxSpanMm) || !isNumber(d.seed))
    return null;
  if (!MOUNT_MODES.includes(d.mountMode as MountMode)) return null;
  if (!PREFERENCES.includes(d.prefer as Preference)) return null;
  if (!Array.isArray(d.customMounts)) return null;
  const isCell = (c: unknown): c is Cell =>
    typeof c === 'object' &&
    c !== null &&
    Number.isInteger((c as Cell).x) &&
    Number.isInteger((c as Cell).y);
  if (!d.customMounts.every(isCell)) return null;

  const design: Design = {
    widthMm: clamp(d.widthMm, MIN_MM, MAX_MM),
    heightMm: clamp(d.heightMm, MIN_MM, MAX_MM),
    mountMode: d.mountMode as MountMode,
    maxSpanMm: clamp(d.maxSpanMm, MIN_SPAN_MM, MAX_MM),
    customMounts: [],
    prefer: d.prefer as Preference,
    seed: clamp(d.seed, 0, MAX_SEED),
  };
  if (design.mountMode === 'custom') {
    const { cols, rows } = designCells(design);
    const cells = (d.customMounts as Cell[]).map(({ x, y }) => ({ x, y }));
    design.customMounts = keepBuildable(cols, rows, cells);
  }
  return design;
}

export const designToJson = (design: Design) =>
  JSON.stringify({ version: FORMAT_VERSION, ...design }, null, 2);

export function designFromJson(text: string): Design | null {
  try {
    return parseDesign(JSON.parse(text));
  } catch {
    return null;
  }
}

const HASH_PREFIX = '#d=';

export const designToHash = (design: Design) =>
  HASH_PREFIX +
  compressToEncodedURIComponent(JSON.stringify({ version: FORMAT_VERSION, ...design }));

export function designFromHash(hash: string): Design | null {
  if (!hash.startsWith(HASH_PREFIX)) return null;
  return designFromJson(decompressFromEncodedURIComponent(hash.slice(HASH_PREFIX.length)) ?? '');
}

export const randomSeed = () => Math.floor(Math.random() * MAX_SEED);

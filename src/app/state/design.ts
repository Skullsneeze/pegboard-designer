import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import {
  cellRole,
  cellsFromMm,
  cutRect,
  DEFAULT_MAX_CELLS,
  DEFAULT_MAX_SPAN_MM,
  defaultMounts,
  G,
  keepBuildable,
  mergeRects,
  MIN_CELLS,
  perimeterMounts,
  possibleCuts,
  rectKey,
  resizeMounts,
  toRect,
  suggestMounts,
  usablePieces,
  validateSpec,
  type BoardSpec,
  type Cell,
  type Cut,
  type Layout,
  type Preference,
  type Rect,
} from '../../engine';
import { catalogue } from '../../catalogue';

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
  /** Parts the user merged, split or locked. They survive shuffling. */
  locked: Rect[];
  /** The other parts as they were at the last edit, so editing one part leaves the rest alone. */
  frozen: Rect[];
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
  locked: [],
  frozen: [],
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
  const pieces = [...design.locked, ...design.frozen];
  return {
    cols,
    rows,
    mounts: activeMounts(design),
    prefer: design.prefer,
    seed: design.seed,
    ...(pieces.length && { pieces }),
  };
}

/** After any change but an edit: re-tile around the locked parts that still fit. */
export function relayout(design: Design): Design {
  const board = { ...designCells(design), mounts: activeMounts(design) };
  return { ...design, locked: usablePieces(design.locked, board, catalogue), frozen: [] };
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
  return relayout(next);
}

/** Switching to custom starts from the mounts currently shown. */
export function withMountMode(design: Design, mountMode: MountMode): Design {
  return relayout({
    ...design,
    mountMode,
    customMounts: mountMode === 'custom' ? activeMounts(design) : [],
  });
}

/** Adds or removes a mount. Returns the reason if it can't be placed. */
export function toggleMount(design: Design, cell: Cell): { design: Design; issue?: string } {
  const mounts = activeMounts(design);
  const rest = mounts.filter((m) => m.x !== cell.x || m.y !== cell.y);
  const customMounts = rest.length < mounts.length ? rest : [...mounts, cell];
  const next = relayout({ ...design, mountMode: 'custom', customMounts });
  const [issue] = validateSpec(designToSpec(next));
  if (!issue) return { design: next };
  return {
    design,
    issue: issue.includes('too close')
      ? 'No room for a mount here: its spacer needs a grid point that another mount already uses.'
      : issue,
  };
}

type EditResult = { design: Design; issue?: string };

export const isEditable = (layout: Layout, rect: Rect) => {
  const { cols, rows, mounts } = layout.spec;
  return (
    cellRole(cols, rows, rect) !== 'corner' && !mounts.some((m) => m.x === rect.x && m.y === rect.y)
  );
};

/** Swaps some parts of the current layout for others and keeps everything else in place. */
function replaceParts(design: Design, layout: Layout, remove: Rect[], add: Rect[]): Design {
  const removed = new Set(remove.map(rectKey));
  const locked = [...design.locked.filter((l) => !removed.has(rectKey(l))), ...add].map(toRect);
  const lockedKeys = new Set(locked.map(rectKey));
  const frozen = layout.parts
    .filter((p) => isEditable(layout, p))
    .filter((p) => !removed.has(rectKey(p)) && !lockedKeys.has(rectKey(p)))
    .map(toRect);
  return { ...design, locked, frozen };
}

export function mergeParts(design: Design, layout: Layout, rects: Rect[]): EditResult {
  const result = mergeRects(rects, layout.spec, catalogue);
  if ('issue' in result) return { design, issue: result.issue };
  return { design: replaceParts(design, layout, rects, [result.rect]) };
}

export function splitPart(design: Design, layout: Layout, rect: Rect, cut: Cut): EditResult {
  const allowed = possibleCuts(rect, layout.spec, catalogue).some(
    (c) => c.direction === cut.direction && c.at === cut.at,
  );
  if (!allowed) return { design, issue: "This part can't be split there." };
  return { design: replaceParts(design, layout, [rect], cutRect(rect, cut)) };
}

/** Locks the parts, or unlocks them if they are all locked already. */
export function toggleLock(design: Design, layout: Layout, rects: Rect[]): Design {
  const lockedKeys = new Set(design.locked.map(rectKey));
  if (rects.every((r) => lockedKeys.has(rectKey(r)))) {
    const keys = new Set(rects.map(rectKey));
    const locked = design.locked.filter((l) => !keys.has(rectKey(l)));
    return { ...design, locked, frozen: [...design.frozen, ...rects.map(toRect)] };
  }
  return replaceParts(design, layout, rects, rects);
}

export const clearEdits = (design: Design): Design => ({ ...design, locked: [], frozen: [] });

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
  // Stored as [x, y, w, h]; files from before manual edits don't have them.
  const readRects = (value: unknown): Rect[] | null => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > DEFAULT_MAX_CELLS ** 2) return null;
    const ok = value.every(
      (r) => Array.isArray(r) && r.length === 4 && r.every((n) => Number.isInteger(n)),
    );
    return ok ? (value as number[][]).map(([x, y, w, h]) => ({ x, y, w, h }) as Rect) : null;
  };
  const locked = readRects(d.locked);
  const frozen = readRects(d.frozen);
  if (!locked || !frozen) return null;

  const design: Design = {
    widthMm: clamp(d.widthMm, MIN_MM, MAX_MM),
    heightMm: clamp(d.heightMm, MIN_MM, MAX_MM),
    mountMode: d.mountMode as MountMode,
    maxSpanMm: clamp(d.maxSpanMm, MIN_SPAN_MM, MAX_MM),
    customMounts: [],
    prefer: d.prefer as Preference,
    seed: clamp(d.seed, 0, MAX_SEED),
    locked: [],
    frozen: [],
  };
  if (design.mountMode === 'custom') {
    const { cols, rows } = designCells(design);
    const cells = (d.customMounts as Cell[]).map(({ x, y }) => ({ x, y }));
    design.customMounts = keepBuildable(cols, rows, cells);
  }
  const board = { ...designCells(design), mounts: activeMounts(design) };
  const usable = usablePieces([...locked, ...frozen], board, catalogue);
  const lockedKeys = new Set(locked.map(rectKey));
  design.locked = usable.filter((r) => lockedKeys.has(rectKey(r)));
  design.frozen = usable.filter((r) => !lockedKeys.has(rectKey(r)));
  return design;
}

function toStored({ locked, frozen, ...rest }: Design) {
  const pack = (rects: Rect[]) => rects.map(({ x, y, w, h }) => [x, y, w, h]);
  return { version: FORMAT_VERSION, ...rest, locked: pack(locked), frozen: pack(frozen) };
}

export const designToJson = (design: Design) => JSON.stringify(toStored(design));

export function designFromJson(text: string): Design | null {
  try {
    return parseDesign(JSON.parse(text));
  } catch {
    return null;
  }
}

const HASH_PREFIX = '#d=';

export const designToHash = (design: Design) =>
  HASH_PREFIX + compressToEncodedURIComponent(JSON.stringify(toStored(design)));

export function designFromHash(hash: string): Design | null {
  if (!hash.startsWith(HASH_PREFIX)) return null;
  return designFromJson(decompressFromEncodedURIComponent(hash.slice(HASH_PREFIX.length)) ?? '');
}

export const randomSeed = () => Math.floor(Math.random() * MAX_SEED);

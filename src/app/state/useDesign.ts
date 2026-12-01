import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import { catalogue } from '../../catalogue';
import {
  buildBom,
  generateLayout,
  partCodes,
  spanWarnings,
  type Cell,
  type Cut,
  type Rect,
} from '../../engine';
import {
  clamp,
  clearEdits,
  defaultDesign,
  designCells,
  designFromHash,
  designFromJson,
  designToHash,
  designToSpec,
  MAX_MM,
  mergeParts,
  MIN_SPAN_MM,
  randomSeed,
  relayout,
  splitPart,
  toggleLock,
  toggleMount,
  withMountMode,
  withSize,
  type Design,
  type MountMode,
} from './design';

export const DEBOUNCE_MS = 60;

export function useDesign(initial: Design = defaultDesign()) {
  const design = shallowRef(initial);
  /** The last thing that didn't work, until the next change. */
  const notice = shallowRef('');
  const firstSpec = designToSpec(initial);
  const layout = shallowRef(generateLayout(firstSpec, catalogue));
  /** The spec of the current design; `layout` follows it after a short delay. */
  const specOf = shallowRef(firstSpec);

  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(
    design,
    (next) => {
      clearTimeout(timer);
      const spec = designToSpec(next);
      specOf.value = spec;
      timer = setTimeout(() => {
        layout.value = generateLayout(spec, catalogue);
      }, DEBOUNCE_MS);
    },
    { flush: 'sync' },
  );
  onScopeDispose(() => clearTimeout(timer));

  const bom = computed(() => buildBom(layout.value, catalogue));
  const codes = computed(() => partCodes(bom.value));
  const cells = computed(() => designCells(design.value));
  const warnings = computed(() => [
    ...cells.value.warnings,
    ...layout.value.warnings,
    ...spanWarnings(layout.value.spec, design.value.maxSpanMm),
  ]);

  function update(next: Design) {
    notice.value = '';
    design.value = next;
  }
  /** Changes that re-tile the board; says so if edits or mounts were lost. */
  function retile(next: Design) {
    const edits = design.value.locked.length - next.locked.length;
    const mounts =
      next.mountMode === 'custom' && design.value.mountMode === 'custom'
        ? design.value.customMounts.length - next.customMounts.length
        : 0;
    update(next);
    const lost = [
      ...(edits > 0 ? [`${edits} locked part${edits > 1 ? 's' : ''}`] : []),
      ...(mounts > 0 ? [`${mounts} mount${mounts > 1 ? 's' : ''}`] : []),
    ];
    if (lost.length) notice.value = `Removed ${lost.join(' and ')} that no longer fit.`;
  }
  const patch = (part: Partial<Design>) => retile(relayout({ ...design.value, ...part }));
  function applyEdit(result: { design: Design; issue?: string }) {
    if (result.issue) notice.value = result.issue;
    else update(result.design);
  }
  // Edits act on what's on screen, so wait until the layout has caught up.
  const settled = () => layout.value.spec === specOf.value;

  return {
    design,
    layout,
    bom,
    codes,
    cells,
    warnings,
    notice,
    load: update,
    setSize: (w: number, h: number) => retile(withSize(design.value, w, h)),
    setMountMode: (mode: MountMode) => retile(withMountMode(design.value, mode)),
    setPrefer: (prefer: Design['prefer']) => patch({ prefer }),
    setSpan: (mm: number) => patch({ maxSpanMm: clamp(mm, MIN_SPAN_MM, MAX_MM) }),
    merge: (rects: Rect[]) => {
      if (settled()) applyEdit(mergeParts(design.value, layout.value, rects));
    },
    split: (rect: Rect, cut: Cut) => {
      if (settled()) applyEdit(splitPart(design.value, layout.value, rect, cut));
    },
    toggleLock: (rects: Rect[]) => {
      if (settled()) update(toggleLock(design.value, layout.value, rects));
    },
    clearEdits: () => update(clearEdits(design.value)),
    shuffle: () => patch({ seed: randomSeed() }),
    toggle(cell: Cell) {
      const result = toggleMount(design.value, cell);
      if (result.issue) notice.value = result.issue;
      else retile(result.design);
    },
    importJson(text: string) {
      const imported = designFromJson(text);
      if (imported) update(imported);
      else notice.value = "That file isn't a saved design.";
    },
  };
}

export type DesignStore = ReturnType<typeof useDesign>;

/** Keeps the URL in step with the design. Call from the browser only. */
export function syncHash(store: DesignStore) {
  const read = () => {
    const fromHash = designFromHash(location.hash);
    if (fromHash) store.load(fromHash);
    else if (location.hash) store.notice.value = "This link doesn't contain a valid design.";
  };
  read();
  watch(store.design, (d) => history.replaceState(null, '', designToHash(d)));
  window.addEventListener('hashchange', read);
  onScopeDispose(() => window.removeEventListener('hashchange', read));
}

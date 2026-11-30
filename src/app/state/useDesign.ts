import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import { catalogue } from '../../catalogue';
import { buildBom, generateLayout, partCodes, spanWarnings, type Cell } from '../../engine';
import {
  clamp,
  defaultDesign,
  designCells,
  designFromHash,
  designFromJson,
  designToHash,
  designToSpec,
  MAX_MM,
  MIN_SPAN_MM,
  randomSeed,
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
  const layout = shallowRef(generateLayout(designToSpec(initial), catalogue));

  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(design, (next) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      layout.value = generateLayout(designToSpec(next), catalogue);
    }, DEBOUNCE_MS);
  });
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
  const patch = (part: Partial<Design>) => update({ ...design.value, ...part });

  return {
    design,
    layout,
    bom,
    codes,
    cells,
    warnings,
    notice,
    load: update,
    setSize: (w: number, h: number) => update(withSize(design.value, w, h)),
    setMountMode: (mode: MountMode) => update(withMountMode(design.value, mode)),
    setPrefer: (prefer: Design['prefer']) => patch({ prefer }),
    setSpan: (mm: number) => patch({ maxSpanMm: clamp(mm, MIN_SPAN_MM, MAX_MM) }),
    shuffle: () => patch({ seed: randomSeed() }),
    toggle(cell: Cell) {
      const result = toggleMount(design.value, cell);
      update(result.design);
      notice.value = result.issue ?? '';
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

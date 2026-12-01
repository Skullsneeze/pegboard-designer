<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue';
import { G, rectKey, toRect, type Cell, type Rect } from '../engine';
import BoardCanvas, { type EditMode } from './components/BoardCanvas.vue';
import BomPanel from './components/BomPanel.vue';
import ControlsPanel from './components/ControlsPanel.vue';
import EditBar from './components/EditBar.vue';
import ExportPanel from './components/ExportPanel.vue';
import WarningsList from './components/WarningsList.vue';
import { download } from './download';
import { designToJson, isEditable } from './state/design';
import { syncHash, useDesign } from './state/useDesign';
import { useSources } from './state/useSources';

// three.js is large, so it only loads when someone opens the preview.
const BoardPreview = defineAsyncComponent(() => import('./components/BoardPreview.vue'));

const store = useDesign();
if (typeof window !== 'undefined') syncHash(store);

const { design, layout, bom, codes, warnings, notice } = store;

const sources = useSources();
const view = ref<'drawing' | '3d'>('drawing');
const mode = ref<EditMode>('mounts');
const selection = shallowRef<Rect[]>([]);
watch([layout, mode], () => (selection.value = []));
const edited = computed(() => design.value.locked.length + design.value.frozen.length > 0);

function onCell(cell: Cell) {
  if (mode.value === 'mounts') {
    store.toggle(cell);
    return;
  }
  const part = layout.value.parts.find(
    (p) => cell.x >= p.x && cell.x < p.x + p.w && cell.y >= p.y && cell.y < p.y + p.h,
  );
  if (!part) return;
  notice.value = isEditable(layout.value, part) ? '' : "Corners and mounts can't be edited.";
  if (notice.value) return;
  const key = rectKey(part);
  const rest = selection.value.filter((r) => rectKey(r) !== key);
  selection.value =
    rest.length < selection.value.length ? rest : [...selection.value, toRect(part)];
}
const title = computed(
  () => `Pegboard ${layout.value.spec.cols * G} × ${layout.value.spec.rows * G} mm`,
);

const fileInput = ref<HTMLInputElement>();
const shareLabel = ref('Copy link');

async function share() {
  try {
    await navigator.clipboard.writeText(location.href);
    shareLabel.value = 'Link copied';
  } catch {
    shareLabel.value = 'Copy it from the address bar';
  }
  setTimeout(() => (shareLabel.value = 'Copy link'), 2500);
}

async function openFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) store.importJson(await file.text());
  input.value = '';
}

const save = () => download('pegboard.json', designToJson(store.design.value), 'application/json');
const print = () => window.print();
</script>

<template>
  <div class="app">
    <header class="head">
      <h1>Modular Pegboard Designer</h1>
      <a class="taco" href="https://buymeacoffee.com/skullsneeze" target="_blank" rel="noopener">
        <span aria-hidden="true">🌮</span> Buy me a taco
      </a>
      <button type="button" class="primary" @click="share">{{ shareLabel }}</button>
      <button type="button" @click="save">Save file</button>
      <button type="button" @click="fileInput?.click()">Open file</button>
      <button type="button" @click="print">Print</button>
      <input
        ref="fileInput"
        type="file"
        accept=".json,application/json"
        hidden
        @change="openFile"
      />
    </header>
    <aside class="controls">
      <ControlsPanel :store="store" />
      <WarningsList :warnings="warnings" :notice="notice" />
    </aside>
    <main class="board">
      <h1 class="print-only">{{ title }}</h1>
      <div class="view-switch screen-only" role="group" aria-label="View">
        <button type="button" :aria-pressed="view === 'drawing'" @click="view = 'drawing'">
          Drawing
        </button>
        <button type="button" :aria-pressed="view === '3d'" @click="view = '3d'">3D</button>
      </div>
      <BoardPreview
        v-if="view === '3d'"
        class="screen-only"
        :layout="layout"
        :projects="sources.projects.value"
      />
      <BoardCanvas
        v-show="view === 'drawing'"
        class="drawing"
        :layout="layout"
        :codes="codes"
        :mode="mode"
        :selection="selection"
        :locked="design.locked"
        @cell="onCell"
        @mode="mode = $event"
      >
        <EditBar
          v-if="mode === 'parts'"
          :layout="layout"
          :selection="selection"
          :locked="design.locked"
          :edited="edited"
          @merge="store.merge(selection)"
          @split="store.split(selection[0]!, $event)"
          @lock="store.toggleLock(selection)"
          @clear="store.clearEdits"
        />
      </BoardCanvas>
    </main>
    <section class="bom">
      <BomPanel :bom="bom" :codes="codes" :title="title" />
      <ExportPanel :bom="bom" :title="title" :sources="sources" />
    </section>
    <footer class="foot">
      For the
      <a
        href="https://makerworld.com/en/models/2572477-ikea-skadis-modular-pegboard-3-0"
        target="_blank"
        rel="noopener"
        >modular pegboard 3.0 models</a
      >
      by AdamKozakGrafika. This is an independent project.
    </footer>
  </div>
</template>

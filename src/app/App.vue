<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { G } from '../engine';
import BoardCanvas from './components/BoardCanvas.vue';
import BomPanel from './components/BomPanel.vue';
import ControlsPanel from './components/ControlsPanel.vue';
import ExportPanel from './components/ExportPanel.vue';
import WarningsList from './components/WarningsList.vue';
import { download } from './download';
import { designToJson } from './state/design';
import { syncHash, useDesign } from './state/useDesign';

const store = useDesign();
if (typeof window !== 'undefined') syncHash(store);

const { layout, bom, codes, warnings, notice } = store;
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
onMounted(() => (document.title = 'SKÅDIS modular board designer'));
</script>

<template>
  <div class="app">
    <header class="head">
      <h1>SKÅDIS modular board designer</h1>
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
      <BoardCanvas :layout="layout" :codes="codes" @toggle="store.toggle" />
    </main>
    <section class="bom">
      <BomPanel :bom="bom" :codes="codes" :title="title" />
      <ExportPanel :bom="bom" :title="title" />
    </section>
    <footer class="foot">
      For the “IKEA Skadis modular pegboard 3.0” model by AdamKozakGrafika. Not affiliated with
      IKEA.
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { catalogue } from '../../catalogue';
import type { Bom } from '../../engine';
import type { Project } from '../../threemf/parse';
import { download } from '../download';

const props = defineProps<{ bom: Bom; title: string }>();

const files = [...new Set(catalogue.map((p) => p.sourceFile))].sort();
const projects = shallowRef<ReadonlyMap<string, Project>>(new Map());
const busy = ref('');
const message = ref('');
const dragging = ref(false);
const input = ref<HTMLInputElement>();

const needed = computed(() => new Set(props.bom.lines.map((l) => l.sourceFile)));
const missing = computed(() => [...needed.value].filter((f) => !projects.value.has(f)));
const status = (file: string) =>
  projects.value.has(file) ? 'added' : needed.value.has(file) ? 'needed' : 'not needed';

async function add(list: FileList | null | undefined) {
  const added = [...(list ?? [])];
  if (!added.length) return;
  message.value = '';
  busy.value = 'Reading files…';
  const problems: string[] = [];
  try {
    const [{ readProject }, { matchSource }] = await Promise.all([
      import('../../threemf/parse'),
      import('../../threemf/source'),
    ]);
    for (const file of added) {
      try {
        const project = await readProject(await file.arrayBuffer());
        const source = matchSource(project, catalogue);
        if (source) projects.value = new Map(projects.value).set(source, project);
        else problems.push(`${file.name} isn't one of the three original files.`);
      } catch {
        problems.push(`${file.name} can't be read as a Bambu Studio 3MF.`);
      }
    }
  } catch {
    problems.push("Couldn't load the 3MF reader. Reload the page and try again.");
  }
  busy.value = '';
  message.value = problems.join(' ');
}

async function save() {
  message.value = '';
  busy.value = 'Building the 3MF…';
  try {
    const { exportBom } = await import('../../threemf/export');
    const { data, beds } = await exportBom(props.bom, props.title, projects.value);
    const size = props.title.match(/\d+/g)?.join('x') ?? '';
    download(`pegboard-${size}.3mf`, data, 'model/3mf');
    message.value = `Saved. The parts are spread over ${beds} areas of 256 × 256 mm; arrange them in your slicer before printing.`;
  } catch (error) {
    message.value = (error as Error).message;
  }
  busy.value = '';
}

function pick(event: Event) {
  const el = event.target as HTMLInputElement;
  void add(el.files).then(() => (el.value = ''));
}

// Files can be dropped anywhere on the page.
const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
function onDragOver(event: DragEvent) {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragging.value = true;
}
function onDragLeave(event: DragEvent) {
  if (!event.relatedTarget) dragging.value = false;
}
function onDrop(event: DragEvent) {
  dragging.value = false;
  if (!hasFiles(event)) return;
  event.preventDefault();
  void add(event.dataTransfer?.files);
}
onMounted(() => {
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);
});
onBeforeUnmount(() => {
  window.removeEventListener('dragover', onDragOver);
  window.removeEventListener('dragleave', onDragLeave);
  window.removeEventListener('drop', onDrop);
});
</script>

<template>
  <div class="export screen-only" :class="{ dragging }">
    <h2>Print file</h2>
    <p class="muted">
      Drop the original 3MF files on this page to get one file with every part. They stay in your
      browser.
    </p>
    <ul>
      <li v-for="file in files" :key="file" :class="{ added: projects.has(file) }">
        <span>{{ file }}</span>
        <span class="status">{{ status(file) }}</span>
      </li>
    </ul>
    <p class="actions">
      <button type="button" :disabled="!!busy" @click="input?.click()">Add 3MF files</button>
      <button type="button" class="primary" :disabled="!!busy || missing.length > 0" @click="save">
        Save print file
      </button>
    </p>
    <p aria-live="polite">{{ busy || message }}</p>
    <input ref="input" type="file" accept=".3mf" multiple hidden @change="pick" />
  </div>
</template>

<style scoped>
.export {
  margin-top: 24px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
}
.dragging {
  outline: 2px dashed var(--accent);
  outline-offset: 6px;
}
ul {
  margin: 8px 0;
  padding: 0;
  list-style: none;
  font-size: 13px;
}
li {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 3px 0;
  overflow-wrap: anywhere;
}
.status {
  color: var(--muted);
  white-space: nowrap;
}
.added .status {
  color: var(--accent);
  font-weight: 600;
}
.actions {
  display: flex;
  gap: 8px;
  margin: 10px 0;
}
button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>

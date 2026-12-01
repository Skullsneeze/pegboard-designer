<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { getPart } from '../../catalogue';
import { G, type Layout } from '../../engine';
import type { Mesh } from '../../threemf/geometry';
import type { Project } from '../../threemf/parse';
import { kindOf, toScene } from '../preview/assembly';
import { PreviewScene, type Colors } from '../preview/scene';

const props = defineProps<{ layout: Layout; projects: ReadonlyMap<string, Project> }>();

const canvas = ref<HTMLCanvasElement>();
const error = ref('');
const loading = ref(false);
let scene: PreviewScene | null = null;

const partIds = computed(() => {
  const { parts, spacers, connectors, connectorPartId } = props.layout;
  return new Set([
    ...parts.map((p) => p.partId),
    ...spacers.map((s) => s.partId),
    ...(connectors.length ? [connectorPartId] : []),
  ]);
});
const simplified = computed(() =>
  [...partIds.value].some((id) => !props.projects.has(getPart(id).sourceFile)),
);

function readColors(): Colors {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    standard: token('--part-standard'),
    mini: token('--part-mini'),
    edge: token('--part-edge'),
    mount: token('--part-mount'),
    hardware: token('--part-hardware'),
    wall: token('--wall'),
    line: token('--part-line'),
  };
}

// Converted models stay cached per file, so redrawing after a change is quick.
const cache = new Map<string, { project: Project; mesh: Mesh }>();
let turn = 0;

async function draw() {
  if (!scene) return;
  const mine = ++turn;
  const { layout, projects } = props;
  const meshes = new Map<string, Mesh>();
  error.value = '';
  try {
    for (const id of partIds.value) {
      const part = getPart(id);
      const project = projects.get(part.sourceFile);
      if (!project) continue;
      let entry = cache.get(id);
      if (entry?.project !== project) {
        loading.value = true;
        const { loadPart } = await import('../../threemf/source');
        const { mesh } = await loadPart(project, part);
        // Something changed while loading; that redraw takes over.
        if (mine !== turn) return;
        entry = { project, mesh: toScene(mesh, kindOf(part)) };
        cache.set(id, entry);
      }
      meshes.set(id, entry.mesh);
    }
  } catch (e) {
    error.value = (e as Error).message;
  }
  if (mine !== turn) return;
  loading.value = false;
  scene.show(layout, meshes);
}

let observer: ResizeObserver | null = null;
const scheme =
  typeof window === 'undefined' ? null : window.matchMedia('(prefers-color-scheme: dark)');
const recolor = () => scene?.setColors(readColors());

onMounted(() => {
  const el = canvas.value!;
  try {
    scene = new PreviewScene(el, readColors());
  } catch {
    error.value = "This browser can't show 3D (WebGL is off or unavailable).";
    return;
  }
  observer = new ResizeObserver(() => scene?.resize(el.clientWidth, el.clientHeight));
  observer.observe(el);
  scheme?.addEventListener('change', recolor);
  void draw();
});
watch(() => [props.layout, props.projects], draw);
onBeforeUnmount(() => {
  turn++;
  observer?.disconnect();
  scheme?.removeEventListener('change', recolor);
  scene?.dispose();
  scene = null;
});

const label = computed(
  () =>
    `3D preview of the ${props.layout.spec.cols * G} by ${props.layout.spec.rows * G} mm board. Drag to turn it.`,
);
</script>

<template>
  <div class="preview">
    <div class="toolbar">
      <button type="button" @click="scene?.look('front')">Front</button>
      <button type="button" @click="scene?.look('angle')">Angle</button>
      <button type="button" @click="scene?.look('back')">Back</button>
      <span class="muted" aria-live="polite">
        <template v-if="error">{{ error }}</template>
        <template v-else-if="loading">Loading models…</template>
        <template v-else-if="simplified">
          Simplified parts. Add the original 3MF files to see the real models.
        </template>
        <template v-else>Drag to turn, scroll to zoom, right-drag to move.</template>
      </span>
    </div>
    <div class="stage">
      <canvas ref="canvas" role="img" :aria-label="label" />
    </div>
  </div>
</template>

<style scoped>
.preview {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  font-size: 13px;
}
.toolbar .muted {
  margin-left: 8px;
}
.stage {
  position: relative;
  flex: 1;
  min-height: 0;
}
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  cursor: grab;
}
</style>

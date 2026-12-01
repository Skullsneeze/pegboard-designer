<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { getPart } from '../../catalogue';
import { G, type Cell, type Layout, type PlacedPart, type Rect } from '../../engine';

export type EditMode = 'mounts' | 'parts';

const props = defineProps<{
  layout: Layout;
  codes: Map<string, string>;
  mode: EditMode;
  selection: Rect[];
  locked: Rect[];
}>();
const emit = defineEmits<{ cell: [cell: Cell]; mode: [mode: EditMode] }>();

/** Room around the board for the dimension lines. */
const MARGIN = 70;
const MIN_VIEW = 160;
const DRAG_PX = 4;

const svg = ref<SVGSVGElement>();
const showSlots = ref(true);
const cols = computed(() => props.layout.spec.cols);
const rows = computed(() => props.layout.spec.rows);
const width = computed(() => cols.value * G);
const height = computed(() => rows.value * G);
const bigDim = computed(() => Math.max(14, Math.max(width.value, height.value) / 50));

// --- view ---
const fitView = () => ({
  x: -MARGIN,
  y: -MARGIN,
  w: width.value + 2 * MARGIN,
  h: height.value + 2 * MARGIN,
});
const view = ref(fitView());
const fit = () => (view.value = fitView());
watch([width, height], fit);

// Always print the whole board, whatever is zoomed in on screen.
let screenView = view.value;
function beforePrint() {
  screenView = view.value;
  fit();
}
function afterPrint() {
  view.value = screenView;
}
onMounted(() => {
  window.addEventListener('beforeprint', beforePrint);
  window.addEventListener('afterprint', afterPrint);
});
onBeforeUnmount(() => {
  window.removeEventListener('beforeprint', beforePrint);
  window.removeEventListener('afterprint', afterPrint);
});

function zoom(factor: number, cx?: number, cy?: number) {
  const v = view.value;
  const limit = fitView();
  const scale = Math.min(Math.max(factor, MIN_VIEW / Math.min(v.w, v.h)), (2 * limit.w) / v.w);
  const px = cx ?? v.x + v.w / 2;
  const py = cy ?? v.y + v.h / 2;
  view.value = {
    x: px - (px - v.x) * scale,
    y: py - (py - v.y) * scale,
    w: v.w * scale,
    h: v.h * scale,
  };
}

function toBoard(event: { clientX: number; clientY: number }): { x: number; y: number } | null {
  const matrix = svg.value?.getScreenCTM();
  if (!matrix) return null;
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  return { x: p.x, y: p.y };
}

function onWheel(event: WheelEvent) {
  const p = toBoard(event);
  if (p) zoom(Math.exp(event.deltaY * 0.0015), p.x, p.y);
}

// --- pointer: drag pans, click toggles a mount ---
let press: { x: number; y: number; moved: boolean } | null = null;
const hover = ref<{ part: PlacedPart; left: number; top: number } | null>(null);

function cellAt(event: PointerEvent): Cell | null {
  const p = toBoard(event);
  if (!p) return null;
  const cell = { x: Math.floor(p.x / G), y: Math.floor(p.y / G) };
  const inside = cell.x >= 0 && cell.y >= 0 && cell.x < cols.value && cell.y < rows.value;
  return inside ? cell : null;
}

const partAt = ({ x, y }: Cell) =>
  props.layout.parts.find((p) => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);

function onDown(event: PointerEvent) {
  if (event.button === 0) press = { x: event.clientX, y: event.clientY, moved: false };
}

function onMove(event: PointerEvent) {
  if (press && event.pointerType !== 'touch' && event.buttons & 1) {
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (press.moved || Math.hypot(dx, dy) > DRAG_PX) {
      if (!press.moved) svg.value?.setPointerCapture(event.pointerId);
      const scale = svg.value?.getScreenCTM()?.a ?? 1;
      view.value = { ...view.value, x: view.value.x - dx / scale, y: view.value.y - dy / scale };
      press = { x: event.clientX, y: event.clientY, moved: true };
      hover.value = null;
      return;
    }
  }
  const cell = event.pointerType === 'touch' ? null : cellAt(event);
  const part = cell && partAt(cell);
  const box = svg.value?.parentElement?.getBoundingClientRect();
  hover.value =
    part && box ? { part, left: event.clientX - box.left, top: event.clientY - box.top } : null;
}

function onUp(event: PointerEvent) {
  const clicked = press && !press.moved;
  press = null;
  const cell = clicked ? cellAt(event) : null;
  if (cell) emit('cell', cell);
}

function onLeave() {
  hover.value = null;
}

function onCancel() {
  press = null;
}

// --- keyboard: arrows move a cursor, Enter or Space toggles ---
const cursor = ref<Cell>({ x: 0, y: 0 });
const focused = ref(false);
watch([cols, rows], () => {
  cursor.value = {
    x: Math.min(cursor.value.x, cols.value - 1),
    y: Math.min(cursor.value.y, rows.value - 1),
  };
});

function onKey(event: KeyboardEvent) {
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  const move = moves[event.key];
  if (move) {
    cursor.value = {
      x: Math.min(Math.max(cursor.value.x + move[0], 0), cols.value - 1),
      y: Math.min(Math.max(cursor.value.y + move[1], 0), rows.value - 1),
    };
  } else if (event.key === 'Enter' || event.key === ' ') emit('cell', cursor.value);
  else if (event.key === '+' || event.key === '=') zoom(0.8);
  else if (event.key === '-') zoom(1.25);
  else if (event.key === '0') fit();
  else return;
  event.preventDefault();
}

function kind(placed: PlacedPart): string {
  const { role, set } = getPart(placed.partId);
  if (role.startsWith('mount-')) return 'mount';
  return role === 'field' ? set : 'edge';
}

const sizeLabel = (p: PlacedPart) => `${p.w * G} × ${p.h * G} mm`;
const labelSize = (p: PlacedPart) => Math.min(28, 14 + 2 * Math.min(p.w, p.h));

const spacerNodes = computed(() => props.layout.spacers.flatMap((s) => s.nodes));
const legend = [
  ['standard', 'Standard'],
  ['mini', 'Mini'],
  ['edge', 'Edge and corner'],
  ['mount', 'Mount'],
] as const;
</script>

<template>
  <div class="canvas">
    <div class="toolbar screen-only">
      <span class="modes" role="group" aria-label="Clicking the board edits">
        <button type="button" :aria-pressed="mode === 'mounts'" @click="emit('mode', 'mounts')">
          Edit mounts
        </button>
        <button type="button" :aria-pressed="mode === 'parts'" @click="emit('mode', 'parts')">
          Edit parts
        </button>
      </span>
      <span v-for="[id, label] in legend" :key="id" class="key">
        <i :class="['swatch', id]" />{{ label }}
      </span>
      <span class="key"><i class="dot" />Connector</span>
      <span class="key"><i class="square" />Spacer</span>
      <span v-if="locked.length" class="key"><i class="lock-key" />Locked</span>
      <label class="key"><input v-model="showSlots" type="checkbox" />Slots</label>
      <span class="zoom">
        <button type="button" aria-label="Zoom in" @click="zoom(0.8)">+</button>
        <button type="button" aria-label="Zoom out" @click="zoom(1.25)">−</button>
        <button type="button" @click="fit">Fit</button>
      </span>
    </div>
    <slot />

    <svg
      ref="svg"
      :viewBox="`${view.x} ${view.y} ${view.w} ${view.h}`"
      tabindex="0"
      role="application"
      :aria-label="`Board seen from the front, ${width} by ${height} mm. Arrow keys move, Enter ${mode === 'mounts' ? 'adds or removes a mount' : 'selects a part'}.`"
      @wheel.prevent="onWheel"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointerleave="onLeave"
      @pointercancel="onCancel"
      @keydown="onKey"
      @focus="focused = svg?.matches(':focus-visible') ?? false"
      @blur="focused = false"
    >
      <defs>
        <pattern id="slots" :width="G" :height="G" patternUnits="userSpaceOnUse">
          <rect
            v-for="[x, y] in [
              [20, 0],
              [20, 40],
              [0, 20],
              [40, 20],
            ]"
            :key="`${x},${y}`"
            :x="x! - 2.5"
            :y="y! - 7.5"
            width="5"
            height="15"
            rx="2.5"
            class="slot"
          />
        </pattern>
      </defs>

      <g class="parts">
        <rect
          v-for="p in layout.parts"
          :key="`${p.x},${p.y}`"
          :x="p.x * G"
          :y="p.y * G"
          :width="p.w * G"
          :height="p.h * G"
          :class="['part', kind(p), { hover: hover?.part === p }]"
        />
      </g>
      <!-- Inset: the outer border has no slots. -->
      <rect
        v-if="showSlots"
        x="8"
        y="8"
        :width="width - 16"
        :height="height - 16"
        fill="url(#slots)"
        class="plain"
      />
      <g class="hardware plain">
        <circle
          v-for="c in layout.connectors"
          :key="`${c.xMm},${c.yMm}`"
          :cx="c.xMm"
          :cy="c.yMm"
          r="3.5"
        />
        <rect
          v-for="n in spacerNodes"
          :key="`${n.x},${n.y}`"
          :x="n.x * G - 6"
          :y="n.y * G - 6"
          width="12"
          height="12"
          class="spacer"
        />
        <g v-for="m in layout.spec.mounts" :key="`${m.x},${m.y}`" class="screw">
          <circle :cx="m.x * G + 20" :cy="m.y * G + 20" r="7" />
          <path :d="`M${m.x * G + 16} ${m.y * G + 20}h8m-4-4v8`" />
        </g>
      </g>
      <g class="plain">
        <rect
          v-for="r in locked"
          :key="`${r.x},${r.y}`"
          :x="r.x * G + 5"
          :y="r.y * G + 5"
          :width="r.w * G - 10"
          :height="r.h * G - 10"
          class="locked"
        />
        <rect
          v-for="r in selection"
          :key="`${r.x},${r.y}`"
          :x="r.x * G + 2"
          :y="r.y * G + 2"
          :width="r.w * G - 4"
          :height="r.h * G - 4"
          class="selected screen-only"
        />
      </g>
      <g class="labels plain">
        <template v-for="p in layout.parts" :key="`${p.x},${p.y}`">
          <text
            :x="p.x * G + (kind(p) === 'mount' ? 20 : (p.w * G) / 2)"
            :y="p.y * G + (kind(p) === 'mount' ? 33 : (p.h * G) / 2)"
            :class="['label', kind(p)]"
            :font-size="kind(p) === 'mount' ? 11 : labelSize(p)"
          >
            {{ codes.get(p.partId) }}
          </text>
        </template>
      </g>
      <g class="dims plain" :font-size="bigDim">
        <path
          :d="`M0 -14V-30M${width} -14V-30M0 -22H${width}M-14 0H-30M-14 ${height}H-30M-22 0V${height}`"
        />
        <text :x="width / 2" y="-34">{{ width }} mm</text>
        <text :transform="`translate(-34 ${height / 2}) rotate(-90)`">{{ height }} mm</text>
      </g>
      <rect
        v-if="focused"
        :x="cursor.x * G + 2"
        :y="cursor.y * G + 2"
        width="36"
        height="36"
        class="cursor plain screen-only"
      />
    </svg>

    <div
      v-if="hover"
      class="tooltip screen-only"
      :style="{ left: `${hover.left}px`, top: `${hover.top}px` }"
    >
      <strong>{{ codes.get(hover.part.partId) }}</strong> {{ hover.part.partId }}<br />
      {{ sizeLabel(hover.part) }}<template v-if="hover.part.rotated">, turned 180°</template>
    </div>
  </div>
</template>

<style scoped>
.canvas {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
  padding: 8px 14px;
  font-size: 13px;
}
.key {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.modes {
  display: inline-flex;
}
.modes button {
  border-radius: 4px 0 0 4px;
}
.modes button + button {
  margin-left: -1px;
  border-radius: 0 4px 4px 0;
}
.modes [aria-pressed='true'] {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-text);
}
.lock-key {
  width: 13px;
  height: 13px;
  border: 2px dashed var(--part-line);
}
.locked {
  fill: none;
  stroke: var(--part-line);
  stroke-width: 2;
  stroke-dasharray: 7 5;
}
.selected {
  fill: var(--accent);
  fill-opacity: 0.18;
  stroke: var(--accent);
  stroke-width: 5;
}
.zoom {
  display: inline-flex;
  gap: 4px;
  margin-left: auto;
}
.swatch {
  width: 13px;
  height: 13px;
  border: 1px solid var(--part-line);
}
.swatch.standard {
  background: var(--part-standard);
}
.swatch.mini {
  background: var(--part-mini);
}
.swatch.edge {
  background: var(--part-edge);
}
.swatch.mount {
  background: var(--part-mount);
}
.dot,
.square {
  width: 8px;
  height: 8px;
  background: var(--hardware);
}
.dot {
  border-radius: 50%;
}
.square {
  background: none;
  border: 2px solid var(--hardware);
}
svg {
  flex: 1;
  min-height: 0;
  width: 100%;
  cursor: pointer;
  user-select: none;
}
svg:focus {
  outline: none;
}
svg:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.plain {
  pointer-events: none;
}
.part {
  stroke: var(--part-line);
  stroke-width: 1.2;
}
.part.standard {
  fill: var(--part-standard);
}
.part.mini {
  fill: var(--part-mini);
}
.part.edge {
  fill: var(--part-edge);
}
.part.mount {
  fill: var(--part-mount);
}
.part.hover {
  stroke: var(--accent);
  stroke-width: 3;
}
.slot {
  fill: var(--slot);
}
.hardware {
  fill: var(--hardware);
}
.spacer,
.screw {
  fill: none;
  stroke: var(--hardware);
  stroke-width: 2.5;
}
.screw {
  stroke-width: 1.5;
}
.label {
  font-weight: 650;
  text-anchor: middle;
  dominant-baseline: central;
  fill: var(--part-text);
  paint-order: stroke;
  stroke-width: 6px;
  stroke-linejoin: round;
}
.label.standard {
  stroke: var(--part-standard);
}
.label.mini {
  stroke: var(--part-mini);
}
.label.edge {
  stroke: var(--part-edge);
}
.label.mount {
  stroke: var(--part-mount);
  stroke-width: 2px;
}
.dims {
  fill: var(--muted);
}
.dims text {
  text-anchor: middle;
}
.dims path {
  fill: none;
  stroke: var(--muted);
  stroke-width: 1.2;
}
.cursor {
  fill: none;
  stroke: var(--accent);
  stroke-width: 4;
}
.tooltip {
  position: absolute;
  z-index: 1;
  padding: 5px 9px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--panel);
  font-size: 13px;
  pointer-events: none;
  white-space: nowrap;
  transform: translate(14px, 14px);
}
@media print {
  .locked {
    display: none;
  }
  .canvas {
    display: block;
  }
  svg {
    height: auto;
    max-height: 120mm;
  }
}
</style>

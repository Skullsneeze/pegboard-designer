<script setup lang="ts">
import { G } from '../../engine';
import { MAX_MM, MIN_MM, MIN_SPAN_MM, type Design, type MountMode } from '../state/design';
import type { DesignStore } from '../state/useDesign';

const props = defineProps<{ store: DesignStore }>();
const { design, cells, notice } = props.store;

const mountModes: [MountMode, string][] = [
  ['corners', 'Corners'],
  ['edges', 'Corners and edges'],
  ['auto', 'Automatic, by span'],
  ['custom', 'Custom'],
];
const preferences: [Design['prefer'], string][] = [
  ['fewest-parts', 'Fewest parts'],
  ['standard-only', 'Standard modules only'],
  ['mini-only', 'Mini modules only'],
];

/** Applies a number on change; an empty or limited entry shows the value actually used. */
function commit(event: Event, read: () => number, apply: (n: number) => void) {
  const input = event.target as HTMLInputElement;
  const typed = input.valueAsNumber;
  if (Number.isFinite(typed)) apply(typed);
  const used = read();
  input.value = String(used);
  if (Number.isFinite(typed) && Math.round(typed) !== used)
    notice.value = `${typed} mm is outside the allowed ${input.min}–${input.max} mm.`;
}
const value = (event: Event) => (event.target as HTMLSelectElement).value;
</script>

<template>
  <form @submit.prevent>
    <div class="pair">
      <label>
        Width (mm)
        <input
          type="number"
          :min="MIN_MM"
          :max="MAX_MM"
          :step="G"
          :value="design.widthMm"
          @change="
            commit(
              $event,
              () => design.widthMm,
              (n) => store.setSize(n, design.heightMm),
            )
          "
        />
      </label>
      <label>
        Height (mm)
        <input
          type="number"
          :min="MIN_MM"
          :max="MAX_MM"
          :step="G"
          :value="design.heightMm"
          @change="
            commit(
              $event,
              () => design.heightMm,
              (n) => store.setSize(design.widthMm, n),
            )
          "
        />
      </label>
    </div>
    <p class="muted">
      <template v-if="cells.warnings.length">Rounds to </template>
      {{ cells.cols * G }} × {{ cells.rows * G }} mm, {{ cells.cols }} × {{ cells.rows }} cells
    </p>

    <label>
      Mounts
      <select :value="design.mountMode" @change="store.setMountMode(value($event) as MountMode)">
        <option v-for="[id, label] in mountModes" :key="id" :value="id">{{ label }}</option>
      </select>
    </label>
    <p class="muted">Choose Edit mounts and click a cell to add or remove one.</p>

    <label>
      Largest gap between mounts (mm)
      <input
        type="number"
        :min="MIN_SPAN_MM"
        :max="MAX_MM"
        :step="G"
        :value="design.maxSpanMm"
        @change="commit($event, () => design.maxSpanMm, store.setSpan)"
      />
    </label>
    <p class="muted">A rule of thumb, not a load rating.</p>

    <label>
      Modules
      <select :value="design.prefer" @change="store.setPrefer(value($event) as Design['prefer'])">
        <option v-for="[id, label] in preferences" :key="id" :value="id">{{ label }}</option>
      </select>
    </label>

    <button type="button" @click="store.shuffle">Shuffle layout</button>
    <p class="muted">Seed {{ design.seed }}. Locked parts stay where they are.</p>
  </form>
</template>

<style scoped>
form {
  display: grid;
  gap: 6px;
}
label {
  display: grid;
  gap: 3px;
  font-weight: 600;
}
input,
select {
  width: 100%;
  font-weight: 400;
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.muted {
  margin-bottom: 10px;
  font-size: 13px;
}
</style>

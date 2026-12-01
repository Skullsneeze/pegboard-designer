<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { catalogue } from '../../catalogue';
import {
  G,
  mergeRects,
  possibleCuts,
  rectKey,
  type Cut,
  type Layout,
  type Rect,
} from '../../engine';

const props = defineProps<{ layout: Layout; selection: Rect[]; locked: Rect[]; edited: boolean }>();
const emit = defineEmits<{
  merge: [];
  split: [cut: Cut];
  lock: [];
  clear: [];
}>();

const single = computed(() => (props.selection.length === 1 ? props.selection[0]! : null));
const cuts = computed(() =>
  single.value ? possibleCuts(single.value, props.layout.spec, catalogue) : [],
);
const cutIndex = ref(0);
watch(cuts, (list) => {
  // Start from the cut nearest the middle.
  const { w = 0, h = 0 } = single.value ?? {};
  const off = (c: Cut) => Math.abs(c.at - (c.direction === 'vertical' ? w : h) / 2);
  cutIndex.value = list.reduce((best, c, i) => (off(c) < off(list[best]!) ? i : best), 0);
});

function cutLabel({ direction, at }: Cut): string {
  const { w, h } = single.value!;
  const total = direction === 'vertical' ? w : h;
  const sides = direction === 'vertical' ? 'left and right' : 'top and bottom';
  return `${at * G} + ${(total - at) * G} mm, ${sides}`;
}

const merge = computed(() => mergeRects(props.selection, props.layout.spec, catalogue));
const lockedKeys = computed(() => new Set(props.locked.map(rectKey)));
const allLocked = computed(() => props.selection.every((r) => lockedKeys.value.has(rectKey(r))));
</script>

<template>
  <div class="bar screen-only" aria-live="polite">
    <span v-if="!selection.length">Select a part to split or lock it, or several to merge.</span>
    <template v-else>
      <strong>{{ selection.length }} selected</strong>
      <template v-if="single">
        <template v-if="cuts.length">
          <select v-model.number="cutIndex" aria-label="Where to split">
            <option v-for="(cut, i) in cuts" :key="i" :value="i">{{ cutLabel(cut) }}</option>
          </select>
          <button type="button" @click="emit('split', cuts[cutIndex]!)">Split</button>
        </template>
        <span v-else class="muted">Too small to split.</span>
      </template>
      <template v-else>
        <button type="button" :disabled="'issue' in merge" @click="emit('merge')">Merge</button>
        <span v-if="'issue' in merge" class="muted">{{ merge.issue }}</span>
      </template>
      <button type="button" @click="emit('lock')">{{ allLocked ? 'Unlock' : 'Lock' }}</button>
    </template>
    <button v-if="edited" type="button" class="clear" @click="emit('clear')">
      Undo all part edits
    </button>
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-height: 50px;
  padding: 8px 14px;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: var(--panel);
}
.clear {
  margin-left: auto;
}
</style>

<script setup lang="ts">
import type { Warning } from '../../engine';

defineProps<{ warnings: Warning[]; notice: string }>();
</script>

<template>
  <div class="warnings" aria-live="polite">
    <p v-if="notice" class="notice">{{ notice }}</p>
    <ul v-if="warnings.length">
      <li v-for="w in warnings" :key="w.message">{{ w.message }}</li>
    </ul>
  </div>
</template>

<style scoped>
.warnings {
  margin-top: 16px;
}
.notice,
li {
  margin-bottom: 6px;
  padding: 7px 10px;
  border-radius: 4px;
  background: var(--warn-bg);
  color: var(--warn-text);
}
.notice {
  font-weight: 600;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>

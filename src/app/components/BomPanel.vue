<script setup lang="ts">
import { computed, ref } from 'vue';
import { bomToCsv, bomToMarkdown, type Bom, type BomLine } from '../../engine';
import { arrangeBom } from '../../threemf/arrange';
import { download } from '../download';

const props = defineProps<{ bom: Bom; codes: Map<string, string>; title: string }>();

const packedPlates = computed(() => arrangeBom(props.bom).beds);

const groups = computed(() => {
  const byFile = new Map<string, BomLine[]>();
  for (const line of props.bom.lines)
    byFile.set(line.sourceFile, [...(byFile.get(line.sourceFile) ?? []), line]);
  return [...byFile];
});

/** The line above prints from the same plate, so that plate already covers this one. */
const sharesPlate = (lines: BomLine[], i: number) =>
  i > 0 && lines[i - 1]!.plate === lines[i]!.plate;

const copyLabel = ref('Copy as Markdown');
async function copy() {
  try {
    await navigator.clipboard.writeText(bomToMarkdown(props.bom, props.title));
    copyLabel.value = 'Copied';
  } catch {
    copyLabel.value = "Couldn't copy";
  }
  setTimeout(() => (copyLabel.value = 'Copy as Markdown'), 2500);
}
const csv = () => download('pegboard-parts.csv', bomToCsv(props.bom), 'text/csv');
</script>

<template>
  <h2>Parts list</h2>
  <p class="totals">
    {{ bom.boardParts }} board parts, {{ bom.connectors }} connectors, {{ bom.spacers }} spacers
  </p>
  <dl>
    <div>
      <dt>Plates in one print file</dt>
      <dd>{{ packedPlates }}</dd>
    </div>
    <div>
      <dt>Plates from the original files</dt>
      <dd>{{ bom.plates }}</dd>
    </div>
  </dl>
  <p class="muted">
    Roughly {{ Math.round(bom.estimatedGrams) }} g of filament and
    {{ Math.round(bom.estimatedHours) }} hours of printing (estimate).
  </p>
  <p class="actions screen-only">
    <button type="button" @click="copy">{{ copyLabel }}</button>
    <button type="button" @click="csv">Download CSV</button>
  </p>
  <table v-for="[file, lines] in groups" :key="file">
    <caption>
      {{
        file
      }}
    </caption>
    <thead>
      <tr>
        <th>Code</th>
        <th>Plate</th>
        <th class="num">Qty</th>
        <th class="num">Prints</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="(line, i) in lines" :key="line.part.id">
        <td>
          <strong>{{ codes.get(line.part.id) }}</strong>
        </td>
        <td>
          {{ line.plate }}. {{ line.part.plateName }}
          <span v-if="line.part.role === 'mount-corner'" class="muted">
            ({{ line.part.variant === '2' ? 'mirrored' : 'normal' }})
          </span>
        </td>
        <td class="num">{{ line.qty }}</td>
        <td class="num">{{ sharesPlate(lines, i) ? 'same' : line.plates }}</td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
.totals {
  margin-top: 4px;
}
dl {
  margin: 8px 0;
}
dl div {
  display: flex;
  justify-content: space-between;
  padding: 2px 6px 2px 0;
}
dd {
  margin: 0;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.actions {
  display: flex;
  gap: 8px;
  margin: 10px 0;
}
table {
  width: 100%;
  margin-top: 14px;
  border-collapse: collapse;
}
caption {
  padding-bottom: 4px;
  text-align: left;
  font-size: 12px;
  color: var(--muted);
  overflow-wrap: anywhere;
}
th,
td {
  padding: 4px 6px;
  text-align: left;
  vertical-align: top;
  border-bottom: 1px solid var(--line);
}
th {
  font-size: 12px;
  font-weight: 600;
}
.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
@media print {
  tr {
    break-inside: avoid;
  }
  table {
    margin-top: 8px;
    font-size: 11px;
  }
  th,
  td {
    padding: 2px 6px;
  }
}
</style>

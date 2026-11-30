import { parseArgs } from 'node:util';
import { catalogue } from '../catalogue';
import {
  buildBom,
  cellsFromMm,
  DEFAULT_MAX_SPAN_MM,
  defaultMounts,
  G,
  generateLayout,
  LayoutError,
  suggestMounts,
  type Cell,
  type Layout,
  type Preference,
} from '../engine';
import { arrangeBom } from '../threemf/arrange';
import { ownerGrid } from '../engine/score';

const USAGE = `Usage: pnpm layout <width>x<height> [options]   (mm)
  --mounts corners|auto|none   default: corners
  --span <mm>                  largest gap for --mounts auto (default ${DEFAULT_MAX_SPAN_MM})
  --prefer fewest-parts|standard-only|mini-only
  --seed <n>                   default: 1`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Cells with part borders; o = connector, S = spacer, M = mount screw. */
function ascii(layout: Layout): string {
  const { cols, rows } = layout.spec;
  const owner = ownerGrid(cols, rows, layout.parts);
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= cols || y >= rows ? -1 : owner[y * cols + x]!;
  const node = new Map<string, string>();
  for (const c of layout.connectors) node.set(`${c.xMm / G},${c.yMm / G}`, 'o');
  for (const s of layout.spacers) for (const n of s.nodes) node.set(`${n.x},${n.y}`, 'S');
  const mounts = new Set(layout.spec.mounts.map((m) => `${m.x},${m.y}`));

  const lines: string[] = [];
  for (let y = 0; y <= rows; y++) {
    let border = '';
    let body = '';
    for (let x = 0; x <= cols; x++) {
      const here = at(x, y);
      const isSeam = new Set([here, at(x - 1, y), at(x, y - 1), at(x - 1, y - 1)]).size > 1;
      border += node.get(`${x},${y}`) ?? (isSeam ? '+' : ' ');
      if (x < cols) border += here !== at(x, y - 1) ? '---' : '   ';
      body += here !== at(x - 1, y) ? '|' : ' ';
      const part = layout.parts[here];
      const isOrigin = part && part.x === x && part.y === y;
      if (x < cols)
        body += mounts.has(`${x},${y}`) ? ' M ' : isOrigin ? `${part.w}x${part.h}` : '   ';
    }
    lines.push(border);
    if (y < rows) lines.push(body);
  }
  return lines.join('\n');
}

const { values, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        mounts: { type: 'string', default: 'corners' },
        span: { type: 'string', default: String(DEFAULT_MAX_SPAN_MM) },
        prefer: { type: 'string', default: 'fewest-parts' },
        seed: { type: 'string', default: '1' },
      },
    });
  } catch (error) {
    return fail(`${(error as Error).message}\n${USAGE}`);
  }
})();

const size = positionals[0]?.match(/^(\d+)x(\d+)$/);
if (!size || positionals.length !== 1) fail(USAGE);
if (!['fewest-parts', 'standard-only', 'mini-only'].includes(values.prefer)) fail(USAGE);
const seed = Number(values.seed);
const span = Number(values.span);
if (!Number.isInteger(seed) || !(span > 0)) fail(USAGE);

const { cols, rows, warnings } = cellsFromMm(Number(size[1]), Number(size[2]));
const mountPresets: Record<string, () => Cell[]> = {
  corners: () => defaultMounts(cols, rows),
  auto: () => suggestMounts(cols, rows, span),
  none: () => [],
};
const mounts = mountPresets[values.mounts];
if (!mounts) fail(USAGE);

try {
  const spec = { cols, rows, mounts: mounts(), prefer: values.prefer as Preference, seed };
  const started = performance.now();
  const layout = generateLayout(spec, catalogue);
  const elapsed = performance.now() - started;
  const bom = buildBom(layout, catalogue);

  console.log(`\n${cols * G} × ${rows * G} mm (${cols} × ${rows} cells)\n`);
  console.log(ascii(layout));
  console.log('\no connector   S spacer   M mount\n');
  console.table(
    bom.lines.map((l) => ({
      part: l.part.id,
      qty: l.qty,
      plates: l.plates,
      plate: `${l.part.set} #${l.plate} ${l.part.plateName}`,
    })),
  );
  console.log(
    `${bom.boardParts} board parts, ${bom.connectors} connectors, ${bom.spacers} spacers, ${bom.plates} plates from the original files, ${arrangeBom(bom).beds} in one print file`,
  );
  console.log(
    `Estimate: ${Math.round(bom.estimatedGrams)} g, ${Math.round(bom.estimatedHours)} h (rough)`,
  );
  const s = layout.score;
  console.log(
    `Score ${s.total.toFixed(1)} (seams: vertical ${Math.round(s.seamVertical * 100)}%, horizontal ${Math.round(s.seamHorizontal * 100)}%; ${s.miniParts} mini parts) in ${elapsed.toFixed(0)} ms`,
  );
  for (const w of [...warnings, ...layout.warnings]) console.log(`! ${w.message}`);
} catch (error) {
  if (error instanceof LayoutError) fail(error.message);
  throw error;
}

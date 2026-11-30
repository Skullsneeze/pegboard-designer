import type { Bom } from '../engine/bom';

/** Usable square of a 256 mm bed, leaving a small margin for skirts. */
export const BED_MM = 256;
const USABLE_MM = 250;
const GAP_MM = 4;
/** Bambu Studio's own distance between plates. */
const BED_PITCH_MM = BED_MM * 1.2;

export interface ArrangeItem {
  key: string;
  width: number;
  depth: number;
}

export interface Placement {
  key: string;
  bed: number;
  /** Centre of the item. */
  x: number;
  y: number;
}

/** Packs items in rows onto as many beds as needed. Beds are laid out as in Bambu Studio. */
export function arrange(items: ArrangeItem[]): { placements: Placement[]; beds: number } {
  const sorted = [...items].sort(
    (a, b) => b.depth - a.depth || b.width - a.width || a.key.localeCompare(b.key, 'en'),
  );
  interface Row {
    bed: number;
    y: number;
    depth: number;
    used: number;
  }
  const rows: Row[] = [];
  const bedDepth: number[] = [];
  const local: Placement[] = [];

  for (const { key, width, depth } of sorted) {
    if (width > USABLE_MM || depth > USABLE_MM)
      throw new Error(`${key} (${width} × ${depth} mm) doesn't fit a ${BED_MM} mm bed`);
    let row = rows.find((r) => r.depth >= depth && r.used + width <= USABLE_MM);
    if (!row) {
      let bed = bedDepth.findIndex((used) => used + depth <= USABLE_MM);
      if (bed < 0) bed = bedDepth.push(0) - 1;
      row = { bed, y: bedDepth[bed]!, depth, used: 0 };
      bedDepth[bed]! += depth + GAP_MM;
      rows.push(row);
    }
    local.push({ key, bed: row.bed, x: row.used + width / 2, y: row.y + depth / 2 });
    row.used += width + GAP_MM;
  }

  const beds = bedDepth.length;
  const columns = Math.ceil(Math.sqrt(beds));
  const usedWidth = bedDepth.map((_, bed) =>
    Math.max(...rows.filter((r) => r.bed === bed).map((r) => r.used - GAP_MM)),
  );
  // Centre what's on each bed.
  const placements = local.map((p) => ({
    ...p,
    x: p.x + (BED_MM - usedWidth[p.bed]!) / 2 + (p.bed % columns) * BED_PITCH_MM,
    y:
      p.y + (BED_MM - (bedDepth[p.bed]! - GAP_MM)) / 2 - Math.floor(p.bed / columns) * BED_PITCH_MM,
  }));
  return { placements, beds };
}

/** Where every part in a parts list goes. Parts are printed in their board orientation. */
export const arrangeBom = (bom: Bom) =>
  arrange(
    bom.lines.flatMap(({ part, qty }) =>
      Array.from({ length: qty }, () => ({ key: part.id, width: part.wMm, depth: part.hMm })),
    ),
  );

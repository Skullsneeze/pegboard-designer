export type PartRole =
  | 'field'
  | 'edge-tb'
  | 'edge-side'
  | 'corner'
  | 'mount-corner'
  | 'mount-side'
  | 'mount-tb'
  | 'mount-mid'
  | 'spacer-corner'
  | 'spacer-edge'
  | 'spacer-mid'
  | 'connector';

export type PartSet = 'standard' | 'mini' | 'mounting';

export type Edge = 'top' | 'right' | 'bottom' | 'left';

/**
 * A connector pocket on a part's edge. `offsetMm` runs clockwise as seen from the front: top from
 * its left end, right from its top end, bottom from its right end, left from its bottom end.
 * A pocket in a part's corner is listed on both edges that meet there.
 */
export interface Notch {
  edge: Edge;
  offsetMm: number;
}

/** Handed parts: '1' is the mesh as modelled (top-left, rotated 180° bottom-right), '2' its mirror. */
export type PartVariant = '1' | '2';

export interface CataloguePart {
  id: string;
  set: PartSet;
  role: PartRole;
  /** Footprint on the board in mm, seen from the front. */
  wMm: number;
  hMm: number;
  /** Cells occupied on the board; 0 for connectors and spacers. */
  wCells: number;
  hCells: number;
  plate: number;
  plateName: string;
  sourceFile: string;
  /** Copies of this exact part (and variant) on one plate. */
  perPlate: number;
  /** Solid volume of a single part. */
  volumeMm3: number;
  notches: Notch[];
  variant?: PartVariant;
}

export interface Cell {
  x: number;
  y: number;
}

/** An area in cells. */
export interface Rect extends Cell {
  w: number;
  h: number;
}

export type Preference = 'fewest-parts' | 'standard-only' | 'mini-only';

export interface BoardSpec {
  cols: number;
  rows: number;
  mounts: Cell[];
  prefer: Preference;
  seed?: number;
  /** Field and edge parts to use as they are; the rest is filled in around them. */
  pieces?: Rect[];
}

export interface PlacedPart extends Rect {
  partId: string;
  /** Turned 180° against the catalogue orientation. */
  rotated: boolean;
}

/** A wall spacer behind a mount. It replaces the connectors at `nodes` (grid coordinates). */
export interface PlacedSpacer {
  partId: string;
  mount: Cell;
  nodes: Cell[];
}

export type WarningCode = 'rounded' | 'no-mounts' | 'mini-fallback' | 'span';

export interface Warning {
  code: WarningCode;
  message: string;
}

export interface LayoutScore {
  parts: number;
  connectors: number;
  /** Longest straight interior seam as a share of the board, 0–1. */
  seamVertical: number;
  seamHorizontal: number;
  miniParts: number;
  /** Weighted sum; lower is better. */
  total: number;
}

export interface Layout {
  spec: BoardSpec;
  parts: PlacedPart[];
  spacers: PlacedSpacer[];
  connectors: { xMm: number; yMm: number }[];
  connectorPartId: string;
  warnings: Warning[];
  score: LayoutScore;
}

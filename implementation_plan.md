# Modular Pegboard Designer — Implementation Plan

> Hand-off document for a Claude Code session. Work through the milestones in order. Each milestone ends with a **checkpoint**: run the tests, commit, summarise what was built, and stop for review before starting the next one.

## 0. Context

A browser app for designing a wall pegboard built from the 3D-printable **"IKEA Skadis modular pegboard 3.0"** system (MakerWorld, designer AdamKozakGrafika, *Standard Digital File License*). The user enters a size (later: draws a shape) and picks mounting points. The app works out a layout of printable modules, places connectors and wall mounts, and outputs a parts list (and later a print-ready 3MF).

**Decisions already made**
- Stack: **Vue 3 + Vite + TypeScript**, frontend only, static hosting. No backend.
- Tests: **Vitest**. Lint/format: ESLint + Prettier.
- Package manager: **pnpm**, as a single package (no monorepo).
- Source 3MF files are **not committed**. They live in a gitignored `source-3mf/` folder. Only the derived `catalogue.json` (dimensions, notches, volumes; no meshes) is committed.
- The author agreed to the app with user-supplied 3MF files (see Q1). Model files are never bundled or hosted.

## 1. Source files

Put these three Bambu Studio project files (each a zip) in `source-3mf/`:

| File | Contents |
|---|---|
| `SKADIS_modular_board_3.0_standard_comp.3mf` | 27 plates. Field modules N×200, N×240, 200×N, 240×N (N = 40…240); top/bottom edges 200×40, 240×40; side edges 40×200, 40×240; "corner module", "corner module 2"; "connectors x25" |
| `SKADIS_modular_board_3.0_mini_comp.3mf` | 27 plates. Field modules for every W,H ∈ {40,80,120,160}; top/bottom edges 40/80/120/160 × 40; side edges 40 × 40/80/120/160; corner module (2 variants); connectors x25 |
| `SKADIS_modular_board_3.0_mounting.3mf` | 7 plates. "corner mounts x4", "side mounts x2", "top & bottom mounts x2", "mid board mount x1" (all 40×40 with a 5 mm screw hole); "corner module distance connector x 4", "side, top & bottom module distance connector x4", "mid board module distance connector x1" (wall spacers, 23.5 mm deep) |

**Known facts about the 3MF structure** (checked by hand, re-verify in code):
- `Metadata/model_settings.config` (XML): `<object id>` entries with a `name` metadata key, and `<plate>` entries with `plater_id`, `plater_name` and one or more `<model_instance>` → `object_id`. **Plate names are the most reliable source of part identity and size.** The `&` in names is XML-escaped.
- `3D/3dmodel.model`: top-level objects that reference meshes in `3D/Objects/object_N.model` through `<components>` (`p:path` + `objectid` + `transform`). Object ids in model_settings refer to the top-level ids, not the mesh file ids.
- Some objects are assemblies (named "Montaż") with several parts, e.g. the connector plate and the spacer plates.
- In mesh space the boards are **X × Y(thickness 5.2) × Z**. Project onto the **XZ plane** to get the 2D outline. Connectors are 20 × 3.5 × 20.
- All field and edge parts are 5.25 mm thick.
- Connectors and spacers carry per-object slicer settings (`xy_contour_compensation` −0.05, `xy_hole_compensation` 0.1). The meshes have no clearance, so these make them fit. A plain 3MF cannot hold them.

## 2. Domain model (in brief)

- **Grid unit** `G = 40 mm`. Everything snaps to it. Store lengths internally as integer mm. Grid coordinates are integer cells; the origin is the top-left, with x to the right and y down.
- A **board** is a set of occupied cells. In milestones 1–3 it is always a rectangle `cols × rows` (cols, rows ≥ 3).
- **Cell roles** (rectangle): the 4 corner cells → `corner`; the rest of the outer ring → `edge-top | edge-bottom | edge-left | edge-right`; the interior → `field`.
- **Mounts** occupy one cell and replace the piece that would sit there:
  - corner cell → corner mount
  - edge cell → side mount (left/right) or top/bottom mount
  - field cell → mid-board mount
  - Each mount adds **one matching wall spacer** to the parts list.
  - The default is 4 corner mounts.
- **Placed part**: `{ partId, x, y, w, h }` in cells.
- **Connector**: placed at seam points where both neighbouring parts have a notch (worked out from the catalogue's notch data, see M1).

```ts
// src/engine/types.ts (target shape; adjust if needed)
export type PartRole =
  | 'field' | 'edge-tb' | 'edge-side' | 'corner'
  | 'mount-corner' | 'mount-side' | 'mount-tb' | 'mount-mid'
  | 'spacer-corner' | 'spacer-edge' | 'spacer-mid' | 'connector';

export interface CataloguePart {
  id: string;            // e.g. "std-field-200x240", "mini-edge-tb-80", "mnt-mount-corner"
  set: 'standard' | 'mini' | 'mounting';
  role: PartRole;
  wMm: number; hMm: number;      // footprint as placed on the board (from plate name, verified by bbox)
  wCells: number; hCells: number;
  plate: number; plateName: string; sourceFile: string;
  perPlate: number;               // e.g. 25 for connectors, 4 for corner mounts, 1 for modules
  volumeMm3: number;              // per single part
  notches: Notch[];               // connector notches, in part-local mm
  outline?: [number, number][];   // simplified 2D outline for the SVG view (optional)
  variant?: string;               // "corner module" vs "corner module 2"
}
export interface Notch { edge: 'top' | 'right' | 'bottom' | 'left'; offsetMm: number } // distance along that edge from its start (top-left going clockwise)

export interface BoardSpec {
  cols: number; rows: number;
  mounts: { x: number; y: number }[];         // cells
  prefer: 'fewest-parts' | 'standard-only' | 'mini-only';
  seed?: number;
}
export interface Layout {
  spec: BoardSpec;
  parts: PlacedPart[];
  connectors: { xMm: number; yMm: number }[];
  warnings: Warning[];
  score: LayoutScore;
}
```

## 3. Repository layout

```
/
├─ CLAUDE.md                     # short project rules (see §8)
├─ IMPLEMENTATION_PLAN.md        # this file
├─ source-3mf/                   # GITIGNORED – the 3 original 3MFs
├─ scripts/
│  └─ extract-catalogue.ts       # run with tsx; reads source-3mf → src/catalogue/catalogue.json
├─ src/
│  ├─ catalogue/
│  │  ├─ catalogue.json          # generated, committed
│  │  ├─ notches.override.json   # hand fixes if notch detection gets something wrong
│  │  └─ index.ts                # typed loader + lookups
│  ├─ engine/                    # PURE TS – no Vue, no DOM imports (enforce with ESLint)
│  │  ├─ types.ts
│  │  ├─ grid.ts                 # cell roles, validation
│  │  ├─ frame.ts                # corners + edge splitting
│  │  ├─ tiler.ts                # field filling
│  │  ├─ connectors.ts
│  │  ├─ mounts.ts
│  │  ├─ score.ts
│  │  ├─ bom.ts                  # parts list + print estimates
│  │  └─ index.ts                # generateLayout(spec, catalogue): Layout
│  ├─ threemf/                   # M3: browser 3MF reader/writer (JSZip)
│  ├─ cli/layout.ts              # M1: `pnpm layout 1000x680` → ASCII layout + BOM
│  ├─ app/                       # Vue UI
│  │  ├─ App.vue
│  │  ├─ components/ (BoardCanvas.vue, ControlsPanel.vue, BomPanel.vue, ...)
│  │  └─ state/ (useDesign.ts – reactive store + URL sync)
│  └─ main.ts
└─ tests/ (or co-located *.test.ts)
```

Dependencies: `vue`, `jszip`, `fast-xml-parser`, `lz-string` (URL state). Dev: `vite`, `@vitejs/plugin-vue`, `typescript`, `vitest`, `tsx`, `eslint`, `prettier`. Add nothing else without a reason.

---

## M0 — Scaffold

**Tasks**
- [ ] Vite + Vue + TS project with pnpm. Scripts: `dev`, `build`, `test`, `lint`, `extract`, `layout`.
- [ ] `.gitignore` includes `source-3mf/`, `*.3mf` (except under `tests/fixtures/` if ever needed), `dist/`.
- [ ] ESLint rule (`no-restricted-imports`) that blocks `vue` and DOM globals in `src/engine/**`.
- [ ] Write `CLAUDE.md` (§8).
- [ ] An empty Vitest test that passes.

**Checkpoint:** `pnpm test && pnpm lint && pnpm build` all pass.

---

## M1 — Catalogue extraction

`scripts/extract-catalogue.ts` (Node, run with `pnpm extract`):

1. Open each 3MF with JSZip. Parse `model_settings.config` and `3D/3dmodel.model` with fast-xml-parser.
2. For each **plate**, read `plater_name` and map it to part definitions with regexes:
   - `^module (\d+)x(\d+)$` → field W×H
   - `^top & bottom module (\d+)x40$` → edge-tb (length W)
   - `^side module 40x(\d+)$` → edge-side (length H)
   - `^corner module( 2)?$` → corner, variant 1/2
   - `^connectors x(\d+)$` → connector, perPlate = n
   - mounting file: `corner mounts x4`, `side mounts x2`, `top & bottom mounts x2`, `mid board mount x1`, `corner module distance connector x 4`, `side, top & bottom module distance connector x4`, `mid board module distance connector x1`
   - **Fail loudly** on any plate name that doesn't match.
3. Resolve each plate's object(s) → components → mesh file. Compute:
   - bounding box (assert that the XZ extents match the W×H from the name, allowing a swap; log any swap), and that thickness ≈ 5.2 for boards
   - volume (signed tetrahedron sum over triangles, applying component transforms)
   - `perPlate` = number of instances/parts on that plate
4. **Notch detection** (field, edge, corner and mount parts):
   - Slice the mesh at mid-thickness (Y = centre) → line segments in XZ → build closed polygon(s).
   - Rasterise the outer polygon at 0.5 mm resolution.
   - For each edge, probe candidate positions every 20 mm (including the corners at 0 and the full length) at a depth of ~2–4 mm in from the bounding edge. A point outside the polygon there means a **notch**.
   - Write `notches` in part-local coordinates. Merge in `notches.override.json` last.
   - Print a per-part summary table (id, size, notch count per edge) so it can be checked by eye.
5. Optional: a simplified outline (Douglas–Peucker, ~0.3 mm tolerance) for prettier SVG rendering.
6. Write `src/catalogue/catalogue.json`, sorted and stable (so diffs are clean).

**Tests**
- Extraction tests are **skipped when `source-3mf/` is missing** (CI has no files).
- Catalogue tests always run against the committed JSON:
  - Every field size that should exist does: the standard set (N×200, N×240, 200×N, 240×N) and the mini set (all of 40–160²).
  - Edge lengths {40,80,120,160,200,240} exist for both tb and side.
  - Corner, connector, 4 mount types and 3 spacer types exist.
  - Notch positions are symmetric where expected (sanity check), and every field part has at least one notch per edge.

**Checkpoint:** show the summary table, the notch counts for 3–4 representative parts, and any bbox/name swaps. **Stop and ask the user to confirm the notch pattern** against a printed part or the photos before going on.

---

## M2 — Layout engine + CLI (rectangles)

### 2.1 Grid & validation (`grid.ts`)
- `cols, rows ≥ 3`. Max size is configurable (default 60×60 cells = 2.4 m).
- Assign roles. Validate mounts: inside the board, no duplicates, role-compatible. Two mounts whose spacers need the same grid node are an error (this covers neighbouring and diagonal mounts).

### 2.2 Frame (`frame.ts`)
- The 4 corners: a corner mount if that cell has a mount, otherwise a corner module. Both are handed: variant 1 at top-left/bottom-right, variant 2 at top-right/bottom-left (see §9 Q3).
- For each edge run (length = cols−2 or rows−2): mount cells split the run into segments. Split each segment into edge pieces with a **DP over lengths {6,5,4,3,2,1} cells**. The cost is the number of pieces, with a tiebreak favouring standard pieces (6, 5) and avoiding 1-cell pieces. With `prefer = 'standard-only'`, use only 5 and 6 where the length allows and fall back to mini otherwise (with a warning).
- Optional stagger: offset the split on opposite edges so edge seams don't line up with each other.

### 2.3 Field tiler (`tiler.ts`)
The interior is `(cols−2) × (rows−2)` cells, with mid-board mount cells reserved.

Piece set (in cells): standard `(n,5) (n,6) (5,n) (6,n)` for n = 1…6; mini `(a,b)` for a,b ∈ 1…4. Filter by `prefer`.

Algorithm — **randomised greedy + best-of-N**, deterministic through the seed:
1. Scan cells in row-major order. At the first empty cell, list the candidate pieces that fit (in bounds, no overlap, no reserved cells).
2. Score each candidate: larger area is better; standard is preferred over mini; there is a penalty if its edges would extend an existing seam line (straight seams through the whole board are weak); a small random jitter.
3. Pick the best candidate (or sample from the top-k) and repeat. Because a 1×1 piece always fits, this always finishes.
4. Run N passes (default 200, seeded RNG such as mulberry32) and keep the layout with the best `score`.
5. Post-pass: try merging adjacent piece pairs into a single catalogue piece when the union is a valid rectangle.

`score.ts` — a lexicographic or weighted sum: (1) total part count, (2) connector count, (3) length of the longest continuous straight seam ÷ board size, (4) number of mini parts. Expose the weights as constants.

Keep the tiler behind an interface (`Tiler = (grid, pieces, opts) => PlacedPart[]`) so an ILP version (highs-js in a Worker) can be swapped in later.

### 2.4 Connectors (`connectors.ts`)
- Convert each placed part's notches to absolute mm positions.
- A connector goes at every absolute point claimed by **2 or more** parts (seam points; points where 3–4 parts meet still count once). A notch on the outer border with no neighbour gets no connector.
- If detection showed notches on a regular 40 mm pitch, a quick test checks that results match the naive "every seam grid node" rule for simple layouts.

### 2.5 Mounts & spacers (`mounts.ts`)
- Map each mount cell to its mount part plus its spacer part. A spacer **replaces the connectors** at the nodes it plugs into: corner 1, edge 2, mid 4.
- Helpers: `defaultMounts(cols, rows)` (the 4 corners) and `suggestMounts(cols, rows, maxSpanMm)` (adds side and mid mounts so no span exceeds maxSpanMm; default 600 mm, configurable — the real limit is unknown).

### 2.6 BOM & estimates (`bom.ts`)
- Group by part id → `{ part, qty, plates: ceil(qty / perPlate), sourceFile, plate }`.
- Totals: parts, connectors, plates, filament grams (`volume × 1.27 g/cm³ × qty`, where the volume is the solid mesh volume; add a configurable infill factor, ~0.45 by default, since the source profiles use 2 walls and 15% infill — label it as an estimate), and a rough print time (`grams × h/g` constant, to be tuned later).

### 2.7 CLI (`pnpm layout 1000x680 --mounts corners --seed 1`)
Input is in mm and rounded to the nearest 40 (warn about rounding). Output: an ASCII grid with part labels, a BOM table and the score.

**Tests (Vitest)**
- Property tests over many sizes (3×3 … 30×20) and random mounts: every board cell is covered exactly once (except reserved mid-mount cells, which are covered by the mount); every placed part exists in the catalogue; every part's role matches its cells' roles; mounts are present; spacers count = mounts count.
- Determinism: the same spec and seed give an identical layout.
- Golden snapshots for ~10 reference sizes (e.g. 280×280, 520×400, 1000×680, 1200×800, 1600×1000).
- Edge DP: a length of 12 cells gives 2 pieces (6+6), and 11 gives 2 (6+5).

**Checkpoint:** CLI output for 3 sizes, test summary, and the timing for a 1.6×1.0 m board (target < 300 ms for N = 200).

---

## M3 — Web UI (Vue)

**State** (`useDesign.ts`): a reactive `BoardSpec`. `layout` is computed by calling `generateLayout` (debounced; move it to a Web Worker only if it measures > 100 ms). Sync the spec to `location.hash` with lz-string so designs can be shared. Add JSON export/import.

**Components**
- `ControlsPanel` — width and height in mm (number inputs, step 40, showing "rounds to …"), mount preset (corners / corners + edges / auto by span / custom), preference (fewest parts / standard only / mini only), seed with a "shuffle layout" button.
- `BoardCanvas` (SVG, viewBox in mm) — parts as rectangles (or catalogue outlines), coloured by set (standard / mini / edge / mount); seams; connector dots; mounts with a screw-hole symbol; an optional SKÅDIS slot overlay; dimension lines; hover tooltip with part id and size. Click a cell to toggle a mount (with role-appropriate validation). Zoom/pan through the viewBox.
- `BomPanel` — a table grouped by source file → plate → qty → plates to print. Totals and estimates. Copy as Markdown / download CSV.
- `WarningsList` — e.g. rounding applied, span between mounts above the limit, mini fallback used.
- Print view (`@media print`): an assembly sheet with the board drawing (every part labelled with a short id) and the BOM.

Design: clean, tool-like, light/dark aware. Keep it to one page.

**Manual edits (stretch for M3, otherwise M5):** select 2+ adjacent parts → "merge" if the union is a catalogue part; select a part → "split" into smaller valid pieces. Store edits as overrides on top of the generated layout (`locked parts` that the tiler respects).

**Tests:** component smoke tests (optional), the URL round-trip, and an engine-integration test for the store.

**Checkpoint:** `pnpm dev` running; screenshots of 2 designs; a share link that round-trips.

---

## M4 — 3MF export (local-file mode)

Because the meshes aren't bundled, the user drops the three original 3MFs onto the page. They are parsed **in the browser** (JSZip) and never uploaded.

1. `threemf/read.ts`: reuse the extraction logic (refactor M1's shared parsing into `src/threemf/parse.ts` so the script and the browser use the same code). Get each catalogue part's mesh and its as-printed transform (lying flat) from the source build items.
2. `threemf/write.ts`: produce a **standard 3MF core** file containing one object per needed part type and build items for each copy, laid out in rows (simple grid spacing, within a 256×256 bed per virtual group). The user re-arranges and slices in Bambu Studio/OrcaSlicer.
3. Stretch: Bambu-flavoured output with named plates per part type (write `Metadata/model_settings.config` with plates), copying the print profile from the source `project_settings.config`.
4. Validate by round-tripping: parse the exported file with our own reader; object count and volume per part match the BOM.

**Checkpoint:** the exported file opens and slices in Bambu Studio (manual check by the user).

---

## M5 — Shapes, polish, extras (after review)

- **Polyomino boards:** a paint/erase cells tool and presets (L, U, T, rectangle with cut-out). Frame roles come from neighbour masks: outer corner (2 orthogonal neighbours missing), edge (1 missing), inner corner (an empty diagonal with both orthogonal neighbours present). **Blocked on how inner corners are built** (§9).
- ~~Manual merge / split / lock of parts (moved from M3).~~ Done.
- An ILP tiler for "optimise" mode.
- ~~A 3D preview with three.js (boxes first; real meshes in local-file mode).~~ Done.
- Weight/load hints once the author gives guidance.
- Deployment: GitHub Pages or Netlify via CI (`pnpm test && pnpm build`).

---

## 7. Definition of done (per milestone)
- `pnpm lint && pnpm test && pnpm build` pass.
- No engine code imports Vue or the DOM.
- New logic has unit tests; any golden snapshot changes are explained in the commit message.
- Commit per milestone with a clear message; summarise and stop at the checkpoint.

## 8. CLAUDE.md (create in M0)

```md
# Modular Pegboard Designer
- Vue 3 + Vite + TS, pnpm, Vitest. Frontend only.
- Units: integer mm internally; grid unit G = 40 mm. Grid origin top-left, x right, y down.
- src/engine is pure TS: no Vue/DOM imports. All layout logic lives there and is unit-tested.
- Never commit files from source-3mf/ or any *.3mf. Only src/catalogue/catalogue.json is derived and committed.
- Regenerate the catalogue with `pnpm extract` (needs source-3mf/). Don't hand-edit catalogue.json; use notches.override.json.
- Determinism: anything random takes a seed.
- Commands: pnpm dev | test | lint | build | extract | layout <WxH>
- Follow IMPLEMENTATION_PLAN.md milestone by milestone; stop at each checkpoint.
```

## 9. Open questions & assumptions

Proceed with the **assumption** shown; flag it in the code with `// ASSUMPTION(Qn)`.

| # | Question (for the user or the model's author) | Assumption until answered |
|---|---|---|
| Q1 | Permission to open-source and to bundle meshes? | **Answered by the author:** model files must not be bundled or hosted (MakerWorld Exclusive Model Program). Users download the 3MFs from MakerWorld and load them in the app, which links to the model page and credits the designer |
| Q2 | Exact connector placement rule | **Confirmed:** connector wherever ≥ 2 parts share a notch point, except where a spacer takes that node |
| Q3 | Difference between "corner module" and "corner module 2" | **Resolved:** variant 2 is the mirror image of variant 1 (same mesh, X scale −1). Variant 1 = top-left, and bottom-right when rotated 180°; variant 2 = top-right and bottom-left. The same applies to corner mounts. Two of each per rectangle. Confirmed by the user, seen from the smooth front face |
| Q4 | Can side / top-bottom mounts replace any 40 mm edge segment? Can mid mounts go in any field cell? | Yes to both |
| Q5 | Max span between mounts / load rating | 600 mm default for suggestions, configurable, shown as a hint only |
| Q6 | Are edge and corner pieces orientation-specific (e.g. a top edge differs from a bottom edge, or needs rotating)? | One part per role, rotated 180° for the opposite side; the BOM counts it under one id |
| Q7 | Does the Skådis slot pattern need to be continuous across seams (affecting allowed offsets)? | Yes. The 40 mm grid guarantees this, so there are no extra constraints |

If extraction (M1) shows something that contradicts these assumptions or the facts in §1, **stop and report** rather than working around it.

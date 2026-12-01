# Modular Pegboard Designer
- Vue 3 + Vite + TS, pnpm, Vitest. Frontend only.
- Units: integer mm internally; grid unit G = 40 mm. Grid origin top-left, x right, y down.
- src/engine is pure TS: no Vue/DOM imports. All layout logic lives there and is unit-tested.
- Never commit files from source-3mf/ or any *.3mf. Only src/catalogue/catalogue.json is derived and committed.
- Regenerate the catalogue with `pnpm extract` (needs source-3mf/). Don't hand-edit catalogue.json; use notches.override.json.
- Determinism: anything random takes a seed.
- Commands: pnpm dev | test | lint | build | extract | layout <WxH>
- Follow implementation_plan.md milestone by milestone; stop at each checkpoint.

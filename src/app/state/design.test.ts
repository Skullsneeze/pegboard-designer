import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { validateSpec } from '../../engine';
import {
  activeMounts,
  defaultDesign,
  designFromHash,
  designFromJson,
  designToHash,
  designToJson,
  designToSpec,
  parseDesign,
  toggleMount,
  withMountMode,
  withSize,
  type Design,
} from './design';
import { DEBOUNCE_MS, useDesign } from './useDesign';

const custom: Design = {
  ...withMountMode({ ...defaultDesign(), prefer: 'mini-only', seed: 4294967295 }, 'custom'),
  customMounts: [
    { x: 0, y: 0 },
    { x: 12, y: 8 },
  ],
};

describe('sharing', () => {
  it('round-trips through the URL and JSON', () => {
    for (const design of [defaultDesign(), custom, { ...defaultDesign(), widthMm: 990 }]) {
      expect(designFromHash(designToHash(design))).toEqual(design);
      expect(designFromJson(designToJson(design))).toEqual(design);
    }
  });

  it('refuses anything else', () => {
    for (const hash of ['', '#', '#d=', '#d=garbage!!', '#other'])
      expect(designFromHash(hash)).toBeNull();
    for (const text of ['', 'null', '[]', '{}', '{"version":2}'])
      expect(designFromJson(text)).toBeNull();
    const valid = JSON.parse(designToJson(custom)) as Record<string, unknown>;
    for (const bad of [
      { widthMm: '1000' },
      { heightMm: null },
      { mountMode: 'x' },
      { prefer: 'x' },
      { customMounts: [{ x: 0.5, y: 0 }] },
      { customMounts: {} },
    ])
      expect(parseDesign({ ...valid, ...bad })).toBeNull();
  });

  it('repairs values that are out of range', () => {
    const valid = JSON.parse(designToJson(custom)) as Record<string, unknown>;
    const design = parseDesign({
      ...valid,
      widthMm: 9e9,
      heightMm: 1,
      customMounts: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 99, y: 0 },
      ],
    })!;
    expect([design.widthMm, design.heightMm]).toEqual([2400, 120]);
    expect(design.customMounts).toEqual([{ x: 0, y: 0 }]);
    expect(validateSpec(designToSpec(design))).toEqual([]);
  });
});

describe('mounts', () => {
  it('builds every preset at any size', () => {
    for (const mountMode of ['corners', 'edges', 'auto'] as const)
      for (let mm = 120; mm <= 2400; mm += 120)
        expect(
          validateSpec(
            designToSpec({ ...defaultDesign(), mountMode, widthMm: mm, heightMm: 2520 - mm }),
          ),
        ).toEqual([]);
  });

  it('toggles, and explains when there is no room', () => {
    const added = toggleMount(defaultDesign(), { x: 12, y: 0 });
    expect(added.design.mountMode).toBe('custom');
    expect(added.design.customMounts).toHaveLength(5);
    expect(activeMounts(toggleMount(added.design, { x: 12, y: 0 }).design)).toHaveLength(4);
    const refused = toggleMount(defaultDesign(), { x: 1, y: 0 });
    expect(refused.issue).toContain('No room');
    expect(refused.design).toEqual(defaultDesign());
  });

  it('keeps custom mounts on their edges when resizing', () => {
    const start = withMountMode(defaultDesign(), 'custom');
    const wide = withSize(start, 1600, 1000);
    expect(activeMounts(wide)).toEqual(
      activeMounts({ ...defaultDesign(), widthMm: 1600, heightMm: 1000 }),
    );
    const tiny = withSize(toggleMount(start, { x: 12, y: 8 }).design, 120, 120);
    expect(tiny.customMounts).toHaveLength(4);
    expect(validateSpec(designToSpec(tiny))).toEqual([]);
  });
});

it('recomputes the layout, parts list and warnings after a change', async () => {
  vi.useFakeTimers();
  const scope = effectScope();
  const store = scope.run(() => useDesign())!;
  expect(store.layout.value.spec.cols).toBe(25);
  store.setSize(290, 280);
  await nextTick();
  await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
  expect(store.layout.value.spec).toMatchObject({ cols: 7, rows: 7 });
  expect(store.bom.value.plates).toBe(8);
  expect(store.warnings.value.map((w) => w.code)).toEqual(['rounded']);
  store.toggle({ x: 1, y: 0 });
  expect(store.notice.value).toContain('No room');
  store.importJson('nope');
  expect(store.notice.value).toContain("isn't a saved design");
  scope.stop();
  vi.useRealTimers();
});

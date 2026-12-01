import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { catalogue } from '../../catalogue';
import { generateLayout, rectKey, toRect, validateSpec } from '../../engine';
import {
  activeMounts,
  clearEdits,
  defaultDesign,
  designFromHash,
  designFromJson,
  designToHash,
  designToJson,
  designToSpec,
  mergeParts,
  parseDesign,
  relayout,
  splitPart,
  toggleLock,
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

describe('manual edits', () => {
  const start = defaultDesign();
  const layoutOf = (d: Design) => generateLayout(designToSpec(d), catalogue);
  const layout = layoutOf(start);
  const part = layout.parts.find((p) => p.w === 6 && p.h === 5 && p.x > 0)!;
  const rects = (d: Design) => layoutOf(d).parts.map(rectKey).sort();

  it('splits one part, leaves the rest, and merges back', () => {
    const split = splitPart(start, layout, part, { direction: 'vertical', at: 2 }).design;
    const others = rects(start).filter((k) => k !== rectKey(part));
    expect(rects(split)).toHaveLength(others.length + 2);
    expect(rects(split)).toEqual(expect.arrayContaining(others));
    const merged = mergeParts(split, layoutOf(split), split.locked).design;
    expect(rects(merged)).toEqual(rects(start));
    expect(merged.locked).toEqual([toRect(part)]);
    expect(rects(clearEdits(split))).toEqual(rects(start));
  });

  it('refuses impossible edits without changing anything', () => {
    const bad = splitPart(start, layout, part, { direction: 'vertical', at: 6 });
    expect(bad.issue).toBeTruthy();
    expect(bad.design).toBe(start);
    expect(mergeParts(start, layout, [part]).issue).toBeTruthy();
  });

  it('keeps locked parts through shuffles and drops those that stop fitting', () => {
    const split = splitPart(start, layout, part, { direction: 'horizontal', at: 1 }).design;
    for (const seed of [2, 3, 4]) {
      const shuffled = relayout({ ...split, seed });
      expect(shuffled.frozen).toEqual([]);
      expect(rects(shuffled)).toEqual(expect.arrayContaining(split.locked.map(rectKey)));
    }
    expect(withSize(split, 120, 120).locked).toEqual([]);
    const onTop = toggleMount(split, { x: part.x + 2, y: part.y + 2 }).design;
    expect(onTop.locked).toHaveLength(1);
  });

  it('locks and unlocks in place', () => {
    const locked = toggleLock(start, layout, [part]);
    expect(locked.locked).toEqual([toRect(part)]);
    const unlocked = toggleLock(locked, layoutOf(locked), [part]);
    expect(unlocked.locked).toEqual([]);
    expect(rects(unlocked)).toEqual(rects(start));
  });

  it('round-trips, stays short enough to share, and reads older files', () => {
    const big = { ...start, widthMm: 2400, heightMm: 2400, mountMode: 'auto' as const };
    const bigLayout = layoutOf(big);
    const edited = toggleLock(big, bigLayout, [
      bigLayout.parts.find((p) => p.w === 6 && p.h === 6)!,
    ]);
    expect(designFromHash(designToHash(edited))).toEqual(edited);
    expect(designFromJson(designToJson(edited))).toEqual(edited);
    expect(designToHash(edited).length).toBeLessThan(4000);
    const old = JSON.parse(designToJson(start)) as Record<string, unknown>;
    delete old.locked;
    delete old.frozen;
    expect(parseDesign(old)).toEqual(start);
    expect(parseDesign({ ...old, locked: [[1, 1, 2]] })).toBeNull();
    expect(
      parseDesign({
        ...old,
        locked: [
          [0, 0, 5, 5],
          [1, 1, 2, 2],
          [2, 2, 2, 2],
        ],
      })!.locked,
    ).toEqual([{ x: 1, y: 1, w: 2, h: 2 }]);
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

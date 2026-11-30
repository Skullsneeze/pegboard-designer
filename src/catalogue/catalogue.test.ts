import { describe, expect, it } from 'vitest';
import type { CataloguePart, Edge } from '../engine/types';
import { catalogue, getPart, partsByRole } from './index';

const offsets = (part: CataloguePart, edge: Edge) =>
  part.notches.filter((n) => n.edge === edge).map((n) => n.offsetMm);
const every40 = (length: number) => Array.from({ length: length / 40 + 1 }, (_, i) => i * 40);
const sizes = (parts: CataloguePart[]) => parts.map((p) => `${p.wMm}x${p.hMm}`).sort();

describe('completeness', () => {
  it('has every field size', () => {
    const all = [40, 80, 120, 160, 200, 240];
    const expected = all.flatMap((w) => all.map((h) => ({ w, h, std: Math.max(w, h) >= 200 })));
    for (const [set, std] of [
      ['standard', true],
      ['mini', false],
    ] as const) {
      expect(sizes(partsByRole('field').filter((p) => p.set === set))).toEqual(
        expected
          .filter((e) => e.std === std)
          .map((e) => `${e.w}x${e.h}`)
          .sort(),
      );
    }
  });

  it.each(['edge-tb', 'edge-side'] as const)('has every %s length', (role) => {
    const lengths = partsByRole(role).map((p) => (role === 'edge-tb' ? p.wMm : p.hMm));
    expect(lengths.sort((a, b) => a - b)).toEqual([40, 80, 120, 160, 200, 240]);
  });

  it('has the remaining roles', () => {
    for (const role of ['connector', 'mount-side', 'mount-tb', 'mount-mid'] as const)
      expect(partsByRole(role).length).toBeGreaterThan(0);
    for (const role of ['spacer-corner', 'spacer-edge', 'spacer-mid'] as const)
      expect(partsByRole(role)).toHaveLength(1);
  });

  it('has both hands of each corner part', () => {
    for (const id of ['std-corner', 'mini-corner', 'mnt-mount-corner'])
      expect([getPart(`${id}-1`).variant, getPart(`${id}-2`).variant]).toEqual(['1', '2']);
  });

  it('counts parts per plate', () => {
    expect(getPart('std-connector').perPlate).toBe(25);
    expect(getPart('mnt-spacer-edge').perPlate).toBe(4);
    expect(getPart('mnt-mount-corner-1').perPlate).toBe(2);
    expect(getPart('mnt-mount-corner-2').perPlate).toBe(2);
  });

  it('has a positive volume below the bounding volume for every board part', () => {
    for (const p of catalogue) {
      expect(p.volumeMm3).toBeGreaterThan(0);
      if (p.wCells) expect(p.volumeMm3).toBeLessThan(p.wMm * p.hMm * 5.25);
    }
  });
});

describe('notches', () => {
  it('puts field notches at every 40 mm on all edges', () => {
    for (const p of [...partsByRole('field'), ...partsByRole('mount-mid')]) {
      for (const edge of ['top', 'bottom'] as const)
        expect(offsets(p, edge), p.id).toEqual(every40(p.wMm));
      for (const edge of ['left', 'right'] as const)
        expect(offsets(p, edge), p.id).toEqual(every40(p.hMm));
    }
  });

  it('gives edge parts a smooth outer edge and a notched inner edge', () => {
    for (const p of [...partsByRole('edge-tb'), ...partsByRole('mount-tb')]) {
      expect(offsets(p, 'top'), p.id).toEqual([]);
      expect(offsets(p, 'bottom'), p.id).toEqual(every40(p.wMm));
    }
    for (const p of [...partsByRole('edge-side'), ...partsByRole('mount-side')]) {
      expect(offsets(p, 'left'), p.id).toEqual([]);
      expect(offsets(p, 'right'), p.id).toEqual(every40(p.hMm));
    }
  });

  it('gives corners one notch, mirrored between the variants', () => {
    for (const p of [...partsByRole('corner'), ...partsByRole('mount-corner')]) {
      expect(p.notches, p.id).toEqual(
        p.variant === '1'
          ? [
              { edge: 'right', offsetMm: 40 },
              { edge: 'bottom', offsetMm: 0 },
            ]
          : [
              { edge: 'bottom', offsetMm: 40 },
              { edge: 'left', offsetMm: 0 },
            ],
      );
    }
  });
});

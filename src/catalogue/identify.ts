import type { PartRole, PartSet, PartVariant } from '../engine/types';

export interface PlateIdentity {
  role: PartRole;
  /** Expected footprint, when the plate name states one. */
  wMm?: number;
  hMm?: number;
  /** Expected number of parts on the plate. */
  count: number;
  variant?: PartVariant;
}

const MOUNTING_ROLES: Record<string, PartRole> = {
  'corner mounts': 'mount-corner',
  'side mounts': 'mount-side',
  'top & bottom mounts': 'mount-tb',
  'mid board mount': 'mount-mid',
  'corner module distance connector': 'spacer-corner',
  'side, top & bottom module distance connector': 'spacer-edge',
  'mid board module distance connector': 'spacer-mid',
};

/** Maps a plate name to a part. Throws on anything unknown. */
export function identifyPlate(set: PartSet, name: string): PlateIdentity {
  const n = name.trim();
  let m: RegExpMatchArray | null;
  if (set === 'mounting') {
    m = n.match(/^(.+?) ?x ?(\d+)$/);
    const role = m && MOUNTING_ROLES[m[1]!];
    if (m && role) {
      const isMount = role.startsWith('mount-');
      return { role, count: Number(m[2]), ...(isMount && { wMm: 40, hMm: 40 }) };
    }
  } else {
    if ((m = n.match(/^module (\d+)x(\d+)$/)))
      return { role: 'field', wMm: Number(m[1]), hMm: Number(m[2]), count: 1 };
    if ((m = n.match(/^top & bottom module (\d+)x40$/)))
      return { role: 'edge-tb', wMm: Number(m[1]), hMm: 40, count: 1 };
    if ((m = n.match(/^side module 40x(\d+)$/)))
      return { role: 'edge-side', wMm: 40, hMm: Number(m[1]), count: 1 };
    if ((m = n.match(/^corner module( 2)?$/)))
      return { role: 'corner', wMm: 40, hMm: 40, count: 1, variant: m[1] ? '2' : '1' };
    if ((m = n.match(/^connectors x(\d+)$/))) return { role: 'connector', count: Number(m[1]) };
  }
  throw new Error(`Unrecognised plate name in ${set} set: "${name}"`);
}

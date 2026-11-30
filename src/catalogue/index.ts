import type { CataloguePart, PartRole } from '../engine/types';
import data from './catalogue.json';

export const catalogue = data as CataloguePart[];

const byId = new Map(catalogue.map((part) => [part.id, part]));

export function getPart(id: string): CataloguePart {
  const part = byId.get(id);
  if (!part) throw new Error(`Unknown part: ${id}`);
  return part;
}

export const partsByRole = (role: PartRole) => catalogue.filter((part) => part.role === role);

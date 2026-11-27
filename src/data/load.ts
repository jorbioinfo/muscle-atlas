import groups from '../../data/groups.json';
import muscles from '../../data/muscles.json';
import { buildCatalog } from './catalog.ts';
import type { Catalog, Group, Muscle } from './types.ts';

export function loadCatalog(): Catalog {
  return buildCatalog(muscles as Muscle[], groups as Group[]);
}

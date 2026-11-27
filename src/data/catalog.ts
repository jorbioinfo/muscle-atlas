import type { Catalog, Group, MeshHit, Muscle, Region, Release, Side } from './types.ts';

const SIDES: Side[] = ['L', 'R', 'M'];

/** Pure: builds lookup indexes over already-loaded data. Throws on inconsistent input. */
export function buildCatalog(muscles: Muscle[], groups: Group[]): Catalog {
  const byIdMap = new Map<string, Muscle>();
  const meshMap = new Map<string, MeshHit>();
  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const maxLayer = new Map<Region, number>();

  for (const m of muscles) {
    if (byIdMap.has(m.id)) throw new Error(`duplicate muscle id ${m.id}`);
    byIdMap.set(m.id, m);
    maxLayer.set(m.region, Math.max(maxLayer.get(m.region) ?? 1, m.layer));

    for (const side of SIDES) {
      for (const node of m.meshes[side] ?? []) {
        const prev = meshMap.get(node);
        if (prev) throw new Error(`mesh ${node} claimed by ${prev.muscle.id} and ${m.id}`);
        meshMap.set(node, { muscle: m, side });
      }
    }
    for (const part of m.parts ?? []) {
      for (const side of SIDES) {
        for (const node of part.meshes[side] ?? []) {
          const hit = meshMap.get(node);
          if (!hit || hit.muscle !== m || hit.side !== side) {
            throw new Error(`part mesh ${node} (${side}) of ${m.id} is not in its meshes`);
          }
          if (hit.part) throw new Error(`mesh ${node} of ${m.id} is listed in two parts`);
          hit.part = { nameEn: part.nameEn, nameZh: part.nameZh };
        }
      }
    }
  }

  function revealOf(m: Muscle): number {
    const max = maxLayer.get(m.region) ?? 1;
    return max <= 1 ? 1 : (m.layer - 1) / (max - 1);
  }

  return {
    muscles,
    groups,
    byId: (id) => byIdMap.get(id),
    byMesh: (nodeName) => meshMap.get(nodeName),
    depthOf(m) {
      return m.floor ? 1 : revealOf(m);
    },
    revealOf,
    infoFor(m) {
      const g = groupMap.get(m.group);
      const release: Release | null = m.release ?? g?.release ?? null;
      return { actions: m.actions ?? g?.actions ?? '', release };
    },
  };
}

export type Side = 'L' | 'R' | 'M'; // M = 正中、不分側
/** Body area; layers are numbered per area so one slider peels every area to its deepest layer. */
export type Region =
  | 'head' | 'neck' | 'chest-abdomen' | 'back'
  | 'shoulder' | 'upper-arm' | 'forearm' | 'hand'
  | 'hip' | 'thigh' | 'leg' | 'foot';

export interface Release {
  stretch: string;
  pressure: string;
  caution?: string;
}

/** A named head / part / belly of one muscle (or a connective structure merged into it). */
export interface MusclePart {
  nameEn: string;
  nameZh: string | null;
  meshes: Partial<Record<Side, string[]>>;
}

export interface Muscle {
  id: string; // e.g. 'flexor-digitorum-profundus' (no side)
  nameEn: string; // TA2 English name, verbatim
  nameZh: string | null; // null when no reliable Taiwan term
  /** Search-only colloquial Taiwan terms (足底筋膜, 闊背肌…); never shown as a label. */
  aliases?: string[];
  standardId?: string; // 'TA2:<TA2ID>'
  kind: 'muscle' | 'connective';
  group: string; // Group.id, exactly one
  region: Region;
  layer: number; // 1 = most superficial; consecutive integers per area (region)
  /**
   * Lies on bone and hides nothing revealed after it (measured by tools/audit-cover.mjs): it never
   * fades, so every body part still shows its bone-adjacent muscles at the end of the slider.
   * Muscles only, and only above their area's deepest layer (that layer never fades anyway).
   */
  floor?: boolean;
  meshes: Partial<Record<Side, string[]>>; // glb node names incl. 'm:' prefix
  parts?: MusclePart[];
  actions?: string; // individual; falls back to the group's
  release?: Release; // individual; falls back to the group's
}

export interface Group {
  id: string;
  nameZh: string;
  actions: string;
  release: Release | null;
}

export interface MeshHit {
  muscle: Muscle;
  side: Side;
  part?: { nameEn: string; nameZh: string | null };
}

export interface Catalog {
  muscles: Muscle[];
  groups: Group[];
  byId(id: string): Muscle | undefined;
  byMesh(nodeName: string): MeshHit | undefined;
  /**
   * Where the slider fades `m`: 1 (never) for a floor entry, otherwise `revealOf(m)`.
   * The scene (opacity, picking) uses this.
   */
  depthOf(m: Muscle): number;
  /**
   * (layer-1)/(max layer in region - 1), 1 when the region has a single layer, floor or not: the
   * slider position at which `m` is just uncovered. Search and list picks glide the slider here.
   */
  revealOf(m: Muscle): number;
  /** Individual content first, otherwise the group's. */
  infoFor(m: Muscle): { actions: string; release: Release | null };
}

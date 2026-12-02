import * as THREE from 'three';
import type { Catalog } from '../data/types.ts';
import { visualFor, type VisualState } from './apply.ts';
import type { BodyModel } from './model.ts';
import { DECOR_LAYER, type Viewer } from './viewer.ts';

/** Pointer travel beyond this (CSS px) between down and up is a drag, never a click. */
export const DRAG_THRESHOLD_PX = 4;

/** A finger wobbles more than a mouse: a tap may travel this far and still select. */
export const TOUCH_TAP_THRESHOLD_PX = 10;

export function isClick(
  down: { x: number; y: number },
  up: { x: number; y: number },
  pointerType = 'mouse',
): boolean {
  const limit = pointerType === 'touch' ? TOUCH_TAP_THRESHOLD_PX : DRAG_THRESHOLD_PX;
  return Math.hypot(up.x - down.x, up.y - down.y) <= limit;
}

/** Only a mouse or pen hovers: a finger never shows the hover highlight or tooltip. */
export function hoversWith(pointerType: string): boolean {
  return pointerType !== 'touch';
}

/** Only a plain primary-button press can become a pick; modified presses pan in OrbitControls. */
export function isPickClick(
  e: Pick<PointerEvent, 'button' | 'isPrimary' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
): boolean {
  return e.isPrimary && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey;
}

/** Pick ids are packed into 8-bit RGB; 0 is the background / a non-pickable occluder. */
export function idToRgb(id: number): [number, number, number] {
  return [(id >> 16) & 0xff, (id >> 8) & 0xff, id & 0xff];
}
export function rgbToId(r: number, g: number, b: number): number {
  return (r << 16) | (g << 8) | b;
}

/**
 * Swaps the scene into its id-pass form: pickable muscle meshes get their id material
 * (`pickMats[i]` for `model.entries[i]`), non-pickable ones and depth twins are hidden,
 * occluders (bones) get `occluderMat`. Returns a function restoring everything.
 */
export function preparePickPass(
  model: BodyModel,
  catalog: Catalog,
  state: VisualState,
  pickMats: THREE.Material[],
  occluderMat: THREE.Material,
): () => void {
  const savedMat = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const savedVis = new Map<THREE.Object3D, boolean>();
  model.entries.forEach((e, i) => {
    const v = visualFor(e.key, catalog.depthOf(e.muscle), state);
    for (const mesh of e.meshes) {
      savedMat.set(mesh, mesh.material);
      savedVis.set(mesh, mesh.visible);
      mesh.material = pickMats[i]!;
      mesh.visible = v.pickable;
    }
    for (const p of e.proxies) {
      savedVis.set(p, p.visible);
      p.visible = false;
    }
  });
  for (const mesh of model.occluders) {
    savedMat.set(mesh, mesh.material);
    mesh.material = occluderMat;
  }
  return () => {
    savedMat.forEach((m, mesh) => (mesh.material = m));
    savedVis.forEach((v, o) => (o.visible = v));
  };
}

/**
 * Pure: whether what can be picked under a resting pointer may have changed between two states
 * (slider, solo, heat or selection). A hover change alone never counts: re-picking on it would loop.
 */
export function hoverNeedsRecheck(prev: VisualState, next: VisualState): boolean {
  return (
    prev.slider !== next.slider ||
    prev.solo !== next.solo ||
    prev.heat !== next.heat ||
    prev.selected.length !== next.selected.length ||
    prev.selected.some((k, i) => next.selected[i] !== k)
  );
}

export interface Picker {
  /** Key of the pickable muscle under a client-space point, or null. */
  pickAt(clientX: number, clientY: number): Promise<string | null>;
  /** Compiles the id-pass programs now (call during loading) so the first hover doesn't hitch. */
  warmUp(): void;
  /** Forgets the current hover (the highlight changed) and re-evaluates it under the pointer. */
  refreshHover(): void;
  /**
   * Re-evaluates the hover under a resting pointer without forgetting it first (slider, solo or
   * selection changed): at most one pick per frame, and the hover only changes when the pick
   * lands, so the tooltip never blinks during a slider glide or key auto-repeat.
   */
  recheckHover(): void;
  /**
   * Pickable pixels of `keys` a small id pass sees from each eye position (looking at `target`),
   * for `state` (e.g. the slider position a pick is gliding to): what the user would see from there.
   */
  countVisible(keys: readonly string[], state: VisualState, eyes: readonly THREE.Vector3[], target: THREE.Vector3): Promise<number[]>;
  dispose(): void;
}

/** Size of the id pass that judges from which side a selection is seen (cheap, a few ms for 4 views). */
const PROBE_W = 128;
const PROBE_H = 96;

/**
 * GPU id-pass picking: renders only pickable muscle meshes (flat id colours) plus bones as a
 * black occluder into a 1×1 target restricted to the pixel under the cursor, then reads it back.
 * Frustum culling against that one-pixel frustum keeps the pass tiny; peeled-away muscles
 * (opacity ≤ 0.5) are simply not drawn, so the visible muscle underneath is what gets hit.
 */
export function createPicker(
  viewer: Viewer,
  model: BodyModel,
  catalog: Catalog,
  getState: () => VisualState,
  on: {
    /** `node`: glb node name (`userData.src`) under the pointer, resolved only for muscles with named parts. */
    hover(key: string | null, node: string | null): void;
    select(key: string | null): void;
  },
  interactive = () => true,
): Picker {
  const { renderer, scene, camera, controls } = viewer;
  const canvas = renderer.domElement;
  const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });

  const entries = model.entries;
  const pickMats = entries.map((e, i) => {
    const [r, g, b] = idToRgb(i + 1);
    const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    m.color.setRGB(r / 255, g / 255, b / 255, THREE.LinearSRGBColorSpace);
    m.name = `pick:${e.key}`;
    return m;
  });
  const occluderMat = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false });
  const clear = new THREE.Color();
  const probe = new THREE.WebGLRenderTarget(PROBE_W, PROBE_H, { depthBuffer: true });
  const probeCam = new THREE.PerspectiveCamera();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  /**
   * Which glb node of an already-picked entry lies under the pointer. Only run for muscles with
   * named parts, against that entry's few meshes: the id pass already proved it is the front-most
   * visible muscle there, so its nearest ray hit is the part the user sees.
   */
  function partNodeAt(key: string, clientX: number, clientY: number): string | null {
    const entry = entries.find((e) => e.key === key);
    if (!entry?.muscle.parts?.length) return null;
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(entry.meshes, false)[0];
    for (let o: THREE.Object3D | null = hit?.object ?? null; o; o = o.parent) {
      if (typeof o.userData.src === 'string') return o.userData.src as string;
    }
    return null;
  }

  function renderIdPixel(x: number, y: number) {
    const restore = preparePickPass(model, catalog, getState(), pickMats, occluderMat);
    const bg = scene.background;
    const prevTarget = renderer.getRenderTarget();
    renderer.getClearColor(clear);
    const prevAlpha = renderer.getClearAlpha();
    try {
      scene.background = null;
      camera.layers.disable(DECOR_LAYER); // the contact shadow is not a pick target
      camera.setViewOffset(canvas.clientWidth, canvas.clientHeight, Math.floor(x), Math.floor(y), 1, 1);
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
    } finally {
      camera.clearViewOffset();
      camera.layers.enable(DECOR_LAYER);
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(clear, prevAlpha);
      scene.background = bg;
      restore();
    }
  }

  function decode(pixel: Uint8Array): string | null {
    const id = rgbToId(pixel[0]!, pixel[1]!, pixel[2]!);
    return id > 0 ? (entries[id - 1]?.key ?? null) : null;
  }

  async function readPickAt(clientX: number, clientY: number): Promise<string | null> {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
    renderIdPixel(x, y);
    const pixel = new Uint8Array(4); // per call: a hover and a click read-back may overlap
    await renderer.readRenderTargetPixelsAsync(target, 0, 0, 1, 1, pixel);
    return decode(pixel);
  }

  // --- pointer handling ---------------------------------------------------------------------
  const pointers = new Set<number>();
  let down: { x: number; y: number; id: number; type: string } | null = null;
  let dragging = false;
  let hoverPos: { x: number; y: number } | null = null;
  let hoverFrame = 0;
  let hoverDirty = false;
  let picking = false;
  let lastHover: string | null = null;
  let lastNode: string | null = null;
  let disposed = false;
  let pickRevision = 0;
  let clickRevision = 0;

  async function pickAt(x: number, y: number): Promise<string | null> {
    while (!disposed) {
      const revision = pickRevision;
      const key = await readPickAt(x, y);
      if (revision === pickRevision) return key;
    }
    return null;
  }

  const setHover = (key: string | null, node: string | null = null) => {
    if (key === lastHover && node === lastNode) return;
    lastHover = key;
    lastNode = node;
    canvas.style.cursor = key ? 'pointer' : '';
    on.hover(key, node);
  };

  /** Re-evaluates the hover under the pointer at most once per frame (pointer or camera moved). */
  function scheduleHover() {
    hoverDirty = true;
    if (hoverFrame || picking || disposed || !interactive()) return;
    hoverFrame = requestAnimationFrame(async () => {
      hoverFrame = 0;
      const pos = hoverPos;
      if (!pos || pointers.size || disposed || !interactive()) return;
      hoverDirty = false;
      picking = true;
      try {
        const revision = pickRevision;
        const key = await readPickAt(pos.x, pos.y);
        // The pointer may have been pressed or left meanwhile; only report a still-relevant hover.
        if (!pointers.size && hoverPos === pos && revision === pickRevision && !disposed && interactive()) {
          setHover(key, key ? partNodeAt(key, pos.x, pos.y) : null);
        }
      } catch {
        // A read can be cancelled during context loss. The next pointer or camera change retries.
      } finally {
        picking = false;
      }
      if (hoverDirty) scheduleHover(); // something moved while the read-back was in flight
    });
  }

  function onPointerDown(e: PointerEvent) {
    if (!interactive()) return;
    clickRevision++;
    pointers.add(e.pointerId);
    // A second finger/pointer turns the gesture into pan/zoom: never a click.
    down =
      pointers.size === 1 && isPickClick(e) ? { x: e.clientX, y: e.clientY, id: e.pointerId, type: e.pointerType } : null;
    dragging = false;
    if (!hoversWith(e.pointerType)) {
      hoverPos = null; // a finger has no resting position to re-pick under
      setHover(null);
    }
  }
  function onPointerMove(e: PointerEvent) {
    const pos = { x: e.clientX, y: e.clientY };
    hoverPos = hoversWith(e.pointerType) ? pos : null;
    if (pointers.size) {
      if (down && !dragging && !isClick(down, pos, down.type)) dragging = true;
      if (dragging || !down) setHover(null);
      return; // never pick while the user is pressing / dragging
    }
    if (hoverPos) scheduleHover();
  }
  async function onPointerUp(e: PointerEvent) {
    pointers.delete(e.pointerId);
    const d = down;
    const wasClick = !!d && e.pointerId === d.id && !dragging && isClick(d, { x: e.clientX, y: e.clientY }, d.type);
    if (!pointers.size) {
      down = null;
      dragging = false;
    }
    if (!wasClick || !interactive()) {
      if (!pointers.size) scheduleHover(); // drag ended: refresh hover under the resting pointer
      return;
    }
    const revision = clickRevision;
    try {
      const key = await pickAt(e.clientX, e.clientY);
      if (!disposed && revision === clickRevision && interactive()) on.select(key);
    } catch {
      // A lost context leaves the current selection in place.
    }
  }
  function onPointerCancel(e: PointerEvent) {
    pointers.delete(e.pointerId);
    down = null;
    dragging = false;
  }
  function onPointerLeave() {
    hoverPos = null;
    if (!pointers.size) setHover(null);
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    clickRevision++;
    on.select(null);
  }
  // Wheel zoom, damping tails and focus tweens move the camera under a still pointer.
  function onCameraChange() {
    if (hoverPos && !pointers.size) scheduleHover();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
  window.addEventListener('keydown', onKeyDown);
  controls.addEventListener('change', onCameraChange);

  return {
    pickAt,
    warmUp() {
      const rect = canvas.getBoundingClientRect();
      renderIdPixel(rect.width / 2, rect.height / 2);
    },
    refreshHover() {
      pickRevision++;
      setHover(null);
      if (hoverPos && !pointers.size) scheduleHover();
    },
    recheckHover() {
      pickRevision++;
      const last = lastHover ? entries.find((entry) => entry.key === lastHover) : undefined;
      if (last && !visualFor(last.key, catalog.depthOf(last.muscle), getState()).pickable) setHover(null);
      if (hoverPos && !pointers.size) scheduleHover();
    },
    async countVisible(keys, state, eyes, aim) {
      const want = new Set(keys);
      const ids = new Set(entries.flatMap((e, i) => (want.has(e.key) ? [i + 1] : [])));
      if (!ids.size || disposed) return eyes.map(() => 0);
      probeCam.copy(camera, false);
      probeCam.clearViewOffset();
      probeCam.aspect = PROBE_W / PROBE_H;
      probeCam.updateProjectionMatrix();
      probeCam.layers.set(0); // no stage dressing
      const reads: Promise<Uint8Array>[] = [];
      const restore = preparePickPass(model, catalog, state, pickMats, occluderMat);
      const bg = scene.background;
      const prevTarget = renderer.getRenderTarget();
      renderer.getClearColor(clear);
      const prevAlpha = renderer.getClearAlpha();
      try {
        scene.background = null;
        renderer.setRenderTarget(probe);
        renderer.setClearColor(0x000000, 0);
        for (const eye of eyes) {
          probeCam.position.copy(eye);
          probeCam.lookAt(aim);
          probeCam.updateMatrixWorld();
          renderer.clear();
          renderer.render(scene, probeCam);
          // the read is queued now, before the next render into the same target
          const px = new Uint8Array(PROBE_W * PROBE_H * 4);
          reads.push(renderer.readRenderTargetPixelsAsync(probe, 0, 0, PROBE_W, PROBE_H, px).then(() => px));
        }
      } finally {
        renderer.setRenderTarget(prevTarget);
        renderer.setClearColor(clear, prevAlpha);
        scene.background = bg;
        restore();
      }
      return (await Promise.all(reads)).map((px) => {
        let n = 0;
        for (let i = 0; i < px.length; i += 4) if (ids.has(rgbToId(px[i]!, px[i + 1]!, px[i + 2]!))) n++;
        return n;
      });
    },
    dispose() {
      disposed = true;
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('keydown', onKeyDown);
      controls.removeEventListener('change', onCameraChange);
      canvas.style.cursor = '';
      target.dispose();
      probe.dispose();
      pickMats.forEach((m) => m.dispose());
      occluderMat.dispose();
    },
  };
}

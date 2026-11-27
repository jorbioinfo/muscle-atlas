import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface Viewer {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  renderer: THREE.WebGLRenderer;
  focusOn(box: THREE.Box3): void;
  requestRender(): void;
  /** Frames the whole model from the front, slightly angled, and bounds panning to it. */
  frame(box: THREE.Box3): void;
  /** Ends an active focus: restores the default zoom limit (the close-up limit only fits the focused part). No-op without one. */
  clearFocus(): void;
  /** Releases the renderer, its WebGL context, controls and listeners. */
  dispose(): void;
}

const FOV = 35;
const FOCUS_SECONDS = 0.6;
// Default zoom limit around a free target (body centre or panned): keeps the camera outside the
// torso and hanging arms from any side. Only a focused structure earns a closer limit.
const DEFAULT_MIN_DISTANCE = 0.45;
// Panning the target this far from the focused structure ends the close-up limit.
const FOCUS_RELEASE_DISTANCE = 0.05;
const FOCUS_MIN_DISTANCE = 0.12;

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Distance at which a sphere of `radius` fills the vertical field of view with a margin. */
export function fitDistance(radius: number, fovDeg: number, margin = 1.25): number {
  return (radius * margin) / Math.sin(THREE.MathUtils.degToRad(fovDeg) / 2);
}

export function createViewer(canvas: HTMLCanvasElement): Viewer {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15171a);

  // Soft studio reflections from a procedural room (no download), kept low so lights dominate.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = envTex;
  scene.environmentIntensity = 0.35;

  scene.add(new THREE.HemisphereLight(0xf2ede6, 0x1c1a18, 0.9));
  const key = new THREE.DirectionalLight(0xfff4e8, 2.2);
  key.position.set(1.6, 2.6, 2.4);
  const fill = new THREE.DirectionalLight(0xdfe6f0, 0.6);
  fill.position.set(-2.2, 1.2, 1.4);
  const rim = new THREE.DirectionalLight(0xe8eeff, 1.6);
  rim.position.set(-1.0, 2.0, -2.6);
  scene.add(key, fill, rim);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 20);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true;
  controls.minDistance = DEFAULT_MIN_DISTANCE;
  controls.maxDistance = 5;
  controls.rotateSpeed = 0.8;
  controls.zoomSpeed = 0.9;

  const panBounds = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 3, 1));

  // --- render on demand -------------------------------------------------------------------
  let frameId = 0;
  let focusCenter: THREE.Vector3 | null = null;
  let tween: {
    t0: number;
    fromT: THREE.Vector3;
    toT: THREE.Vector3;
    fromP: THREE.Vector3;
    toP: THREE.Vector3;
    onDone?: () => void;
  } | null = null;

  function frame(now: number) {
    frameId = 0;
    let busy = false;
    if (tween) {
      const t = Math.min(1, (now - tween.t0) / (FOCUS_SECONDS * 1000));
      const e = easeInOutCubic(t);
      controls.target.lerpVectors(tween.fromT, tween.toT, e);
      camera.position.lerpVectors(tween.fromP, tween.toP, e);
      if (t >= 1) {
        const done = tween.onDone;
        tween = null;
        done?.();
      } else busy = true;
    }
    // update() applies damping; it returns true while the camera is still moving.
    if (controls.update()) busy = true;
    renderer.render(scene, camera);
    if (busy) requestRender();
  }

  function requestRender() {
    if (!frameId) frameId = requestAnimationFrame(frame);
  }

  controls.addEventListener('change', () => {
    // Keep the orbit target inside the model's (padded) bounds so it can never be lost.
    if (!panBounds.containsPoint(controls.target)) {
      const clamped = controls.target.clone().clamp(panBounds.min, panBounds.max);
      camera.position.add(clamped.sub(controls.target));
      controls.target.add(clamped);
    }
    if (!tween) {
      // Once the user pans away from the focused structure, its close-up zoom limit no longer applies.
      if (focusCenter && controls.target.distanceTo(focusCenter) > FOCUS_RELEASE_DISTANCE) releaseFocus(false);
      // Without a focus the limit ratchets back up to the default as the camera moves out, so it
      // never jumps the camera and never lets it get closer than it already is.
      if (!focusCenter && controls.minDistance < DEFAULT_MIN_DISTANCE) {
        const d = camera.position.distanceTo(controls.target);
        controls.minDistance = Math.min(DEFAULT_MIN_DISTANCE, Math.max(controls.minDistance, d));
      }
    }
    requestRender();
  });
  // A new drag cancels any running focus animation.
  controls.addEventListener('start', () => {
    tween = null;
  });

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    requestRender();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  // devicePixelRatio changes (window moved between displays) don't resize the canvas; watch them.
  let dprQuery: MediaQueryList | null = null;
  function watchDpr() {
    dprQuery?.removeEventListener('change', onDprChange);
    dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    dprQuery.addEventListener('change', onDprChange);
  }
  function onDprChange() {
    resize();
    watchDpr();
  }
  watchDpr();

  /** `ease`: if the camera is closer than the default limit, glide it back out to that limit. */
  function releaseFocus(ease: boolean) {
    focusCenter = null;
    const d = camera.position.distanceTo(controls.target);
    if (d >= DEFAULT_MIN_DISTANCE) {
      controls.minDistance = DEFAULT_MIN_DISTANCE;
      return;
    }
    controls.minDistance = d; // hold here; the ratchet or the ease below restores the default
    if (!ease) return;
    const dir = camera.position.clone().sub(controls.target).normalize();
    tween = {
      t0: performance.now(),
      fromT: controls.target.clone(),
      toT: controls.target.clone(),
      fromP: camera.position.clone(),
      toP: controls.target.clone().addScaledVector(dir, DEFAULT_MIN_DISTANCE),
      onDone: () => (controls.minDistance = DEFAULT_MIN_DISTANCE),
    };
    requestRender();
  }
  // Only an active focus is released: with none (nothing focused, or the user already panned away)
  // there is nothing to undo, and easing the camera out would be an unrequested move.
  const clearFocus = () => {
    if (focusCenter) releaseFocus(true);
  };

  function focusOn(box: THREE.Box3) {
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const dir = camera.position.clone().sub(controls.target).normalize();
    // Let the camera come close to the structure's surface: the limit follows its thinnest
    // half-extent (a forearm is long but only a few cm thick), never closer than FOCUS_MIN.
    const size = box.getSize(new THREE.Vector3());
    const thinHalf = Math.min(size.x, size.y, size.z) / 2;
    controls.minDistance = THREE.MathUtils.clamp(thinHalf * 1.5 + 0.06, FOCUS_MIN_DISTANCE, DEFAULT_MIN_DISTANCE);
    const dist = THREE.MathUtils.clamp(fitDistance(sphere.radius, FOV), controls.minDistance, controls.maxDistance);
    const toT = sphere.center.clone().clamp(panBounds.min, panBounds.max);
    focusCenter = toT.clone();
    tween = {
      t0: performance.now(),
      fromT: controls.target.clone(),
      toT,
      fromP: camera.position.clone(),
      toP: toT.clone().addScaledVector(dir, dist),
    };
    requestRender();
  }

  function frameModel(box: THREE.Box3) {
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const size = box.getSize(new THREE.Vector3());
    panBounds.copy(box).expandByScalar(0.1);
    const target = box.getCenter(new THREE.Vector3());
    // Fit the body height (the tall dimension) into the vertical FOV.
    const halfH = (size.y / 2) * 1.12;
    const dist = halfH / Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
    const dir = new THREE.Vector3(0.32, 0.12, 1).normalize();
    controls.target.copy(target);
    camera.position.copy(target).addScaledVector(dir, dist);
    controls.maxDistance = Math.max(dist * 1.6, sphere.radius * 3);
    focusCenter = null;
    controls.minDistance = DEFAULT_MIN_DISTANCE;
    controls.update();
    requestRender();
  }

  function dispose() {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    tween = null;
    ro.disconnect();
    dprQuery?.removeEventListener('change', onDprChange);
    controls.dispose();
    envTex.dispose();
    renderer.dispose();
    renderer.forceContextLoss(); // free the GPU context now rather than at garbage collection
  }

  return { scene, camera, controls, renderer, focusOn, requestRender, frame: frameModel, clearFocus, dispose };
}

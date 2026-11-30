import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { sensiblePolar, unwrapAngle } from './facing.ts';

export interface Viewer {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  renderer: THREE.WebGLRenderer;
  /**
   * Eases the camera onto `box`. With `azimuth` (radians, THREE.Spherical theta) the orbit also
   * turns round to it the short way from where the move starts, elevation kept within a sensible
   * band. Jumps instead of easing under prefers-reduced-motion.
   */
  focusOn(box: THREE.Box3, opts?: { azimuth?: number | null }): void;
  requestRender(): void;
  /** Frames the whole model from the front, slightly angled, and bounds panning to it. */
  frame(box: THREE.Box3): void;
  /**
   * Like `frame`, but arrives with one slow push-in (skipped by any input, or when `instant`).
   */
  intro(box: THREE.Box3, instant: boolean): void;
  /**
   * Eases back to the whole-body view `frame` sets up (jumps under prefers-reduced-motion),
   * replacing any camera move still running and ending an active focus.
   */
  home(box: THREE.Box3): void;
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

const INTRO_SECONDS = 1.1;
/** Layer for stage dressing (the contact shadow): drawn, but never part of the picking pass. */
export const DECOR_LAYER = 1;

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/** Distance at which a sphere of `radius` fills the vertical field of view with a margin. */
export function fitDistance(radius: number, fovDeg: number, margin = 1.25): number {
  return (radius * margin) / Math.sin(THREE.MathUtils.degToRad(fovDeg) / 2);
}

export function createViewer(canvas: HTMLCanvasElement): Viewer {
  // alpha: the backdrop is a CSS gradient behind the canvas, so it costs no full-screen pass.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.95;

  const scene = new THREE.Scene();

  // Soft image-based light from a procedural studio room (no download): wraps every form in
  // gentle light from all sides, so shapes read even where no lamp points.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envTex = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();
  scene.environment = envTex;
  scene.environmentIntensity = 0.22;

  scene.add(new THREE.HemisphereLight(0xf2ede6, 0x1c1a18, 0.15));
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 20);
  camera.layers.enable(DECOR_LAYER);
  // Studio lights ride with the camera: the body is modelled the same way from every side
  // (a warm key from above right, a cool fill, and a rim behind that separates it from the dark).
  const key = new THREE.DirectionalLight(0xfff1e2, 2.8);
  key.position.set(2.2, 1.6, 0.6);
  const fill = new THREE.DirectionalLight(0xdce4f0, 0.22);
  fill.position.set(-1.6, -0.1, 0.9);
  const rim = new THREE.DirectionalLight(0xe6edff, 2.6);
  rim.position.set(-0.9, 1.1, -1.6);
  for (const light of [key, fill, rim]) {
    light.target.position.set(0, 0, -1);
    camera.add(light, light.target);
  }
  scene.add(camera);

  const ground = createGround();
  ground.layers.set(DECOR_LAYER);
  scene.add(ground);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true;
  controls.minDistance = DEFAULT_MIN_DISTANCE;
  controls.maxDistance = 5;
  controls.rotateSpeed = 0.8;
  controls.zoomSpeed = 0.9;
  // Phones: one finger orbits, two fingers pinch-zoom and pan (a tap selects: picking.ts).
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

  const panBounds = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 3, 1));

  // --- render on demand -------------------------------------------------------------------
  let frameId = 0;
  let focusCenter: THREE.Vector3 | null = null;
  /**
   * A camera move: the target moves on a straight line while the camera's offset from it is eased
   * in spherical coordinates, so a turn round the body swings round it instead of cutting through.
   */
  interface Tween {
    t0: number;
    fromT: THREE.Vector3;
    toT: THREE.Vector3;
    from: THREE.Spherical;
    to: THREE.Spherical;
    ms?: number;
    ease?: (t: number) => number;
    onDone?: () => void;
  }
  let tween: Tween | null = null;
  let introRunning = false;
  const sph = new THREE.Spherical();
  const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  /** Places the camera for `t` in 0–1 of a tween. */
  function placeAt(tw: Tween, e: number) {
    controls.target.lerpVectors(tw.fromT, tw.toT, e);
    sph.set(
      THREE.MathUtils.lerp(tw.from.radius, tw.to.radius, e),
      THREE.MathUtils.lerp(tw.from.phi, tw.to.phi, e),
      THREE.MathUtils.lerp(tw.from.theta, tw.to.theta, e),
    );
    camera.position.setFromSpherical(sph).add(controls.target);
  }

  /** Starts a tween, or under prefers-reduced-motion applies its end at once. */
  function startTween(tw: Tween) {
    if (reducedMotion()) {
      placeAt(tw, 1);
      tween = null;
      tw.onDone?.();
      controls.update();
    } else tween = tw;
    requestRender();
  }

  const offsetOf = (position: THREE.Vector3, target: THREE.Vector3) =>
    new THREE.Spherical().setFromVector3(position.clone().sub(target));

  function frame(now: number) {
    frameId = 0;
    let busy = false;
    if (tween) {
      const t = Math.min(1, (now - tween.t0) / (tween.ms ?? FOCUS_SECONDS * 1000));
      placeAt(tween, (tween.ease ?? easeInOutCubic)(t));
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
    introRunning = false;
  });

  // Any input ends the intro at once, at its final view, before the input itself applies.
  function skipIntro() {
    if (!introRunning || !tween) return;
    placeAt(tween, 1);
    const done = tween.onDone;
    tween = null;
    done?.();
    controls.update();
    requestRender();
  }
  const skipOpts = { capture: true, passive: true } as const;
  const INPUTS = ['pointerdown', 'wheel', 'keydown', 'touchstart'] as const;
  INPUTS.forEach((type) => window.addEventListener(type, skipIntro, skipOpts));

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
  // After a lost GPU context comes back, three re-creates its resources, but nothing would draw
  // until the next input: render once.
  const onContextRestored = () => requestRender();
  canvas.addEventListener('webglcontextrestored', onContextRestored);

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
    const from = offsetOf(camera.position, controls.target);
    const to = from.clone();
    to.radius = DEFAULT_MIN_DISTANCE;
    startTween({
      t0: performance.now(),
      fromT: controls.target.clone(),
      toT: controls.target.clone(),
      from,
      to,
      onDone: () => (controls.minDistance = DEFAULT_MIN_DISTANCE),
    });
  }
  // Only an active focus is released: with none (nothing focused, or the user already panned away)
  // there is nothing to undo, and easing the camera out would be an unrequested move.
  const clearFocus = () => {
    if (focusCenter) releaseFocus(true);
  };

  function focusOn(box: THREE.Box3, opts: { azimuth?: number | null } = {}) {
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    // Let the camera come close to the structure's surface: the limit follows its thinnest
    // half-extent (a forearm is long but only a few cm thick), never closer than FOCUS_MIN.
    const size = box.getSize(new THREE.Vector3());
    const thinHalf = Math.min(size.x, size.y, size.z) / 2;
    controls.minDistance = THREE.MathUtils.clamp(thinHalf * 1.5 + 0.06, FOCUS_MIN_DISTANCE, DEFAULT_MIN_DISTANCE);
    const dist = THREE.MathUtils.clamp(fitDistance(sphere.radius, FOV), controls.minDistance, controls.maxDistance);
    const toT = sphere.center.clone().clamp(panBounds.min, panBounds.max);
    focusCenter = toT.clone();
    introRunning = false; // a focus replaces the intro; later input must not snap to its end
    const from = offsetOf(camera.position, controls.target);
    const to = from.clone();
    to.radius = dist;
    if (opts.azimuth != null) {
      // The azimuth was worked out from a view read before an async probe: unwrap it against the
      // azimuth this move actually starts from, so the turn is never longer than half round.
      to.theta = unwrapAngle(opts.azimuth, from.theta);
      to.phi = sensiblePolar(from.phi);
    }
    startTween({ t0: performance.now(), fromT: controls.target.clone(), toT, from, to });
  }

  /** The whole-body view: from the front, slightly angled, the body height filling the vertical FOV. */
  function wholeBodyView(box: THREE.Box3) {
    const size = box.getSize(new THREE.Vector3());
    const target = box.getCenter(new THREE.Vector3());
    const halfH = (size.y / 2) * 1.12;
    const dist = halfH / Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
    const dir = new THREE.Vector3(0.32, 0.12, 1).normalize();
    return { target, position: target.clone().addScaledVector(dir, dist), dist };
  }

  function frameModel(box: THREE.Box3) {
    tween = null; // the whole-body view replaces any camera move still running
    introRunning = false;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    panBounds.copy(box).expandByScalar(0.1);
    const { target, position, dist } = wholeBodyView(box);
    controls.target.copy(target);
    camera.position.copy(position);
    controls.maxDistance = Math.max(dist * 1.6, sphere.radius * 3);
    focusCenter = null;
    controls.minDistance = DEFAULT_MIN_DISTANCE;
    controls.update();
    placeGround(ground, box);
    requestRender();
  }

  function home(box: THREE.Box3) {
    if (box.isEmpty()) return;
    tween = null; // replaces any camera move still running, as frame does
    introRunning = false;
    focusCenter = null;
    const { target, position } = wholeBodyView(box);
    const from = offsetOf(camera.position, controls.target);
    const to = offsetOf(position, target);
    to.theta = unwrapAngle(to.theta, from.theta);
    // Hold a close-up limit until the move is done, so the first frame does not snap outwards.
    controls.minDistance = Math.min(DEFAULT_MIN_DISTANCE, from.radius);
    startTween({
      t0: performance.now(),
      fromT: controls.target.clone(),
      toT: target,
      from,
      to,
      onDone: () => (controls.minDistance = DEFAULT_MIN_DISTANCE),
    });
  }

  function intro(box: THREE.Box3, instant: boolean) {
    frameModel(box);
    if (instant) return;
    const toT = controls.target.clone();
    const toP = camera.position.clone();
    // Start a little further out and a few degrees round to the left, then settle in.
    const offset = toP.clone().sub(toT).applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(-9));
    const fromP = toT.clone().addScaledVector(offset, 1.2);
    fromP.y += 0.08;
    camera.position.copy(fromP);
    introRunning = true;
    tween = {
      t0: performance.now(),
      fromT: toT.clone(),
      toT,
      from: offsetOf(fromP, toT),
      to: offsetOf(toP, toT),
      ms: INTRO_SECONDS * 1000,
      ease: easeOutCubic,
      onDone: () => (introRunning = false),
    };
    requestRender();
  }

  function dispose() {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    tween = null;
    introRunning = false;
    INPUTS.forEach((type) => window.removeEventListener(type, skipIntro, skipOpts));
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    ro.disconnect();
    dprQuery?.removeEventListener('change', onDprChange);
    controls.dispose();
    envTex.dispose();
    ground.geometry.dispose();
    ground.material.map?.dispose();
    ground.material.dispose();
    renderer.dispose();
    renderer.forceContextLoss(); // free the GPU context now rather than at garbage collection
  }

  return { scene, camera, controls, renderer, focusOn, requestRender, frame: frameModel, intro, home, clearFocus, dispose };
}

/**
 * A soft contact shadow: one horizontal quad with a baked radial falloff (64×64 alpha, built in
 * code), so the body stands on something without a shadow map. Faces up only, so it vanishes
 * when the camera orbits below the floor.
 */
function createGround(): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      const a = (1 - r * r) ** 2.2; // smooth to exactly 0 at the edge
      const i = (y * size + x) * 4;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const mat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    map: tex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = -1; // under anything that fades near the feet
  return mesh;
}

/** Puts the shadow under the feet: an ellipse a bit wider than the stance. */
function placeGround(ground: THREE.Mesh, box: THREE.Box3) {
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  ground.position.set(c.x, box.min.y + 0.001, c.z);
  ground.scale.set(size.x * 1.1, Math.max(size.z, 0.25) * 2.4, 1);
  ground.updateMatrixWorld();
}

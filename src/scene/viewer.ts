import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { cameraDuration, easeInOut, easeOut, progress, REVEAL_MS } from '../logic/motion.ts';
import { sensiblePolar, theatreFitDistance, unwrapAngle } from './facing.ts';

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
  resize(): void;
  /** Frames the whole model from the front, slightly angled, and bounds panning to it. */
  frame(box: THREE.Box3): void;
  /**
   * Like `frame`, but arrives with one slow push-in, interruptible by the controls.
   */
  intro(): void;
  /**
   * Eases back to the whole-body view `frame` sets up (jumps under prefers-reduced-motion),
   * replacing any camera move still running and ending an active focus.
   */
  home(box: THREE.Box3): void;
  /** Ends an active focus: restores the default zoom limit (the close-up limit only fits the focused part). No-op without one. */
  clearFocus(): void;
  /** Stable poses for analysis cues, independent of the currently displayed orbit. */
  theatrePose(box: THREE.Box3, azimuth?: number): CameraPose;
  seekCamera(from: CameraPose, to: CameraPose, elapsed: number, limit: number, aspect: number): void;
  /** Releases the renderer, its WebGL context, controls and listeners. */
  dispose(): void;
}

export interface CameraPose {
  box: THREE.Box3;
  target: THREE.Vector3;
  orbit: THREE.Spherical;
}

const FOV = 35;
// Default zoom limit around a free target (body centre or panned): keeps the camera outside the
// torso and hanging arms from any side. Only a focused structure earns a closer limit.
const DEFAULT_MIN_DISTANCE = 0.45;
// Panning the target this far from the focused structure ends the close-up limit.
const FOCUS_RELEASE_DISTANCE = 0.05;
const FOCUS_MIN_DISTANCE = 0.12;

/** Layer for stage dressing (the contact shadow): drawn, but never part of the picking pass. */
export const DECOR_LAYER = 1;

/** Distance at which a sphere of `radius` fills the vertical field of view with a margin. */
export function fitDistance(radius: number, fovDeg: number, margin = 1.25): number {
  return (radius * margin) / Math.sin(THREE.MathUtils.degToRad(fovDeg) / 2);
}

export function createViewer(
  canvas: HTMLCanvasElement,
  reducedMotion: MediaQueryList,
  advanceLook: (now: number) => boolean,
  afterRender?: () => void,
): Viewer {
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
  controls.enableDamping = !reducedMotion.matches;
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
  let focusLimit = DEFAULT_MIN_DISTANCE;
  let clearingDamping = false;
  let cameraClock = false;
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
    ms: number;
    ease: (t: number) => number;
  }
  let tween: Tween | null = null;
  const sph = new THREE.Spherical();
  const clockFrom = new THREE.Spherical();
  const clockTo = new THREE.Spherical();
  const clamped = new THREE.Vector3();
  const savedPosition = new THREE.Vector3();
  const savedTarget = new THREE.Vector3();

  /** Places the camera for `t` in 0–1 of a tween. */
  function placeAt(fromT: THREE.Vector3, toT: THREE.Vector3, from: THREE.Spherical, to: THREE.Spherical, e: number) {
    controls.target.lerpVectors(fromT, toT, e);
    sph.set(
      THREE.MathUtils.lerp(from.radius, to.radius, e),
      THREE.MathUtils.lerp(from.phi, to.phi, e),
      THREE.MathUtils.lerp(from.theta, unwrapAngle(to.theta, from.theta), e),
    );
    camera.position.setFromSpherical(sph).add(controls.target);
  }

  function placeTween(tw: Tween, e: number) {
    placeAt(tw.fromT, tw.toT, tw.from, tw.to, e);
  }

  function finishTween() {
    if (!tween) return;
    placeTween(tween, 1);
    tween = null;
    controls.minDistance = focusLimit;
    controls.update();
  }

  function clearDamping() {
    if (!controls.enableDamping) return;
    savedPosition.copy(camera.position);
    savedTarget.copy(controls.target);
    // OrbitControls consumes its pending pan and rotation with damping off. Restore the displayed
    // pose before either the next frame or the first step of a scripted move can see that tail.
    clearingDamping = true;
    controls.enableDamping = false;
    controls.update();
    camera.position.copy(savedPosition);
    controls.target.copy(savedTarget);
    controls.update();
    controls.enableDamping = !reducedMotion.matches;
    clearingDamping = false;
  }

  function startTween(from: THREE.Spherical, to: THREE.Spherical, toT: THREE.Vector3, intro = false) {
    if (tween && tween.toT.equals(toT) && tween.to.radius === to.radius && tween.to.phi === to.phi &&
        Math.abs(unwrapAngle(tween.to.theta, to.theta) - to.theta) < 1e-6) return;
    const fromT = controls.target.clone();
    const ms = intro ? REVEAL_MS : cameraDuration(
      fromT.distanceTo(toT), Math.abs(from.radius - to.radius),
      Math.hypot(to.theta - from.theta, to.phi - from.phi), (from.radius + to.radius) / 2,
    );
    clearDamping();
    tween = { from, to, fromT, toT, t0: performance.now(), ms, ease: intro ? easeOut : easeInOut };
    controls.minDistance = Math.min(focusLimit, from.radius);
    if (reducedMotion.matches || ms === 0) finishTween();
    else if (intro) placeTween(tween, 0);
    requestRender();
  }

  const onMotionPreference = () => {
    if (reducedMotion.matches) {
      clearDamping();
      finishTween();
    } else controls.enableDamping = true;
    requestRender();
  };
  reducedMotion.addEventListener('change', onMotionPreference);

  const offsetOf = (position: THREE.Vector3, target: THREE.Vector3) =>
    new THREE.Spherical().setFromVector3(position.clone().sub(target));

  function frame(now: number) {
    if (tween) {
      const t = progress(now, tween.t0, tween.ms);
      if (t === 1) finishTween();
      else placeTween(tween, tween.ease(t));
    }
    const moving = controls.update();
    const changingLook = advanceLook(now);
    renderer.render(scene, camera);
    afterRender?.();
    frameId = 0;
    if (tween || moving || changingLook) requestRender();
  }

  function requestRender() {
    if (!frameId) frameId = requestAnimationFrame(frame);
  }

  controls.addEventListener('change', () => {
    if (clearingDamping) return;
    // Keep the orbit target inside the model's padded bounds.
    if (!panBounds.containsPoint(controls.target)) {
      clamped.copy(controls.target).clamp(panBounds.min, panBounds.max).sub(controls.target);
      camera.position.add(clamped);
      controls.target.add(clamped);
    }
    if (!tween) {
      if (focusCenter && controls.target.distanceTo(focusCenter) > FOCUS_RELEASE_DISTANCE) releaseFocus(false);
      // If the move was interrupted inside the new limit, restore it only as the user zooms out.
      controls.minDistance = Math.min(focusLimit, camera.position.distanceTo(controls.target));
    }
    requestRender();
  });
  controls.addEventListener('start', () => {
    tween = null; // drag and wheel take over at the displayed pose
    cameraClock = false;
  });

  let width = canvas.clientWidth;
  let height = canvas.clientHeight;
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    const dpr = Math.min(window.devicePixelRatio, 2);
    let cleared = false;
    if (renderer.getPixelRatio() !== dpr) {
      renderer.setPixelRatio(dpr);
      cleared = true;
    }
    if (w !== width || h !== height) {
      width = w;
      height = h;
      renderer.setSize(w, h, false);
      cleared = true;
    }
    if (camera.aspect !== w / h) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    // Resizing the drawing buffer clears it. Draw now, in the same task, so the canvas is never
    // presented blank while it waits for the next animation frame (which a background tab or a
    // busy phone can delay by a second or more). The scheduled frame still follows.
    if (cleared) renderer.render(scene, camera);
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
    focusLimit = DEFAULT_MIN_DISTANCE;
    tween = null;
    const radius = camera.position.distanceTo(controls.target);
    controls.minDistance = Math.min(focusLimit, radius);
    if (!ease || radius >= focusLimit) return;
    const from = offsetOf(camera.position, controls.target);
    const to = from.clone();
    to.radius = focusLimit;
    startTween(from, to, controls.target.clone());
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
    focusLimit = THREE.MathUtils.clamp(thinHalf * 1.5 + 0.06, FOCUS_MIN_DISTANCE, DEFAULT_MIN_DISTANCE);
    const dist = THREE.MathUtils.clamp(fitDistance(sphere.radius, FOV), focusLimit, controls.maxDistance);
    const toT = sphere.center.clone().clamp(panBounds.min, panBounds.max);
    focusCenter = toT.clone();
    const from = offsetOf(camera.position, controls.target);
    const to = from.clone();
    to.radius = dist;
    if (opts.azimuth != null) {
      // The azimuth was worked out from a view read before an async probe: unwrap it against the
      // azimuth this move actually starts from, so the turn is never longer than half round.
      to.theta = unwrapAngle(opts.azimuth, from.theta);
      to.phi = sensiblePolar(from.phi);
    }
    startTween(from, to, toT);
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

  function theatrePose(box: THREE.Box3, azimuth?: number): CameraPose {
    const target = box.getCenter(new THREE.Vector3());
    const orbit = new THREE.Spherical(0, sensiblePolar(1.47), azimuth ?? Math.atan(0.32));
    orbit.radius = Math.max(0.88, theatreFitDistance(box, target, orbit.theta, orbit.phi, FOV, 128 / 96));
    return { box, target, orbit };
  }

  function seekCamera(from: CameraPose, to: CameraPose, elapsed: number, limit: number, aspect: number) {
    if (!cameraClock) {
      tween = null;
      clearDamping();
      cameraClock = true;
    }
    focusCenter = null;
    // The current grid cell, including after a phone sheet opens, is the actual camera frustum.
    clockFrom.copy(from.orbit);
    clockFrom.radius = Math.max(0.88, theatreFitDistance(from.box, from.target, clockFrom.theta, clockFrom.phi, FOV, aspect));
    clockTo.copy(to.orbit);
    clockTo.radius = from === to ? clockFrom.radius :
      Math.max(0.88, theatreFitDistance(to.box, to.target, clockTo.theta, clockTo.phi, FOV, aspect));
    const radius = (clockFrom.radius + clockTo.radius) / 2;
    const angle = Math.hypot(unwrapAngle(clockTo.theta, clockFrom.theta) - clockFrom.theta, clockTo.phi - clockFrom.phi);
    const ms = Math.min(limit, cameraDuration(from.target.distanceTo(to.target), Math.abs(clockFrom.radius - clockTo.radius), angle, radius));
    const mix = reducedMotion.matches ? 1 : easeInOut(progress(elapsed, 0, ms));
    placeAt(from.target, to.target, clockFrom, clockTo, mix);
    controls.maxDistance = Math.max(controls.maxDistance, sph.radius);
    controls.minDistance = DEFAULT_MIN_DISTANCE;
    controls.update();
  }

  function frameModel(box: THREE.Box3) {
    tween = null; // the whole-body view replaces any camera move still running
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    panBounds.copy(box).expandByScalar(0.1);
    const { target, position, dist } = wholeBodyView(box);
    controls.target.copy(target);
    camera.position.copy(position);
    controls.maxDistance = Math.max(dist * 1.6, sphere.radius * 3);
    focusCenter = null;
    controls.minDistance = focusLimit = DEFAULT_MIN_DISTANCE;
    controls.update();
    placeGround(ground, box);
    requestRender();
  }

  function home(box: THREE.Box3) {
    if (box.isEmpty()) return;
    cameraClock = false;
    focusCenter = null;
    focusLimit = DEFAULT_MIN_DISTANCE;
    const { target, position } = wholeBodyView(box);
    const from = offsetOf(camera.position, controls.target);
    const to = offsetOf(position, target);
    to.theta = unwrapAngle(to.theta, from.theta);
    startTween(from, to, target);
  }

  function intro() {
    if (reducedMotion.matches) return;
    const toT = controls.target.clone();
    const to = offsetOf(camera.position, toT);
    const offset = camera.position.clone().sub(toT).applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(-9));
    offset.multiplyScalar(1.2).y += 0.08;
    startTween(new THREE.Spherical().setFromVector3(offset), to, toT, true);
  }

  function dispose() {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    tween = null;
    reducedMotion.removeEventListener('change', onMotionPreference);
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

  return { scene, camera, controls, renderer, focusOn, requestRender, resize, frame: frameModel, intro, home, clearFocus, theatrePose, seekCamera, dispose };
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

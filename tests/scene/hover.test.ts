import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VisualState } from '../../src/scene/apply.ts';
import { buildModel } from '../../src/scene/model.ts';
import { createPicker, hoverNeedsRecheck } from '../../src/scene/picking.ts';
import { fixtureCatalog, fixtureScene } from './fixture.ts';

const base: VisualState = { slider: 0, hovered: null, selected: [], solo: false, heat: null };

describe('hoverNeedsRecheck', () => {
  it('is true when what can be picked changes: slider, solo or selection', () => {
    expect(hoverNeedsRecheck(base, { ...base, slider: 0.4 })).toBe(true);
    expect(hoverNeedsRecheck(base, { ...base, solo: true })).toBe(true);
    expect(hoverNeedsRecheck(base, { ...base, selected: ['a:L'] })).toBe(true);
  });
  it('is false for a hover change (that would loop) and for an equal selection in a new array', () => {
    expect(hoverNeedsRecheck(base, { ...base, hovered: 'a:L' })).toBe(false);
    const sel = { ...base, selected: ['a:L', 'a:R'] };
    expect(hoverNeedsRecheck(sel, { ...sel, selected: ['a:L', 'a:R'] })).toBe(false);
  });
});

/** A picker over the fixture model with a fake renderer whose id pass "sees" `pixel.id`. */
function harness(getState: () => VisualState = () => base) {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('window', new EventTarget());
  const canvas = Object.assign(new EventTarget(), {
    style: { cursor: '' },
    clientWidth: 100,
    clientHeight: 100,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  });
  const pixel = { id: 0 };
  const renderer = {
    domElement: canvas,
    getRenderTarget: () => null,
    setRenderTarget() {},
    getClearColor: (c: THREE.Color) => c,
    getClearAlpha: () => 0,
    setClearColor() {},
    clear() {},
    render() {},
    async readRenderTargetPixelsAsync(_t: unknown, _x: number, _y: number, _w: number, _h: number, buf: Uint8Array) {
      buf.set([(pixel.id >> 16) & 255, (pixel.id >> 8) & 255, pixel.id & 255, 255]);
      return buf;
    },
  };
  const viewer = { renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), controls: new THREE.EventDispatcher() };
  const catalog = fixtureCatalog();
  const model = buildModel(fixtureScene(), catalog);
  const hovers: (string | null)[] = [];
  const picker = createPicker(viewer as never, model, catalog, getState, { hover: (k) => hovers.push(k), select() {} });
  const idOf = (key: string) => model.entries.findIndex((e) => e.key === key) + 1;
  /** Runs queued animation frames and lets their read-backs settle. */
  const flush = async () => {
    while (frames.length) {
      frames.shift()!(0);
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  const move = (x: number, y: number) => canvas.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: x, clientY: y }));
  return { picker, pixel, hovers, frames, flush, move, idOf, model };
}

describe('picker.recheckHover', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the hover until the new pick lands, then reports the change once', async () => {
    const h = harness();
    h.pixel.id = h.idOf('outer:L');
    h.move(10, 10);
    await h.flush();
    expect(h.hovers).toEqual(['outer:L']);
    h.pixel.id = 0; // the slider peeled the outer muscle away under the resting pointer
    h.picker.recheckHover();
    expect(h.hovers).toEqual(['outer:L']); // no clearing, so no tooltip blink
    await h.flush();
    expect(h.hovers).toEqual(['outer:L', null]);
    h.picker.dispose();
  });

  it('clears a hover immediately when its target becomes unpickable', async () => {
    let state = base;
    const h = harness(() => state);
    h.pixel.id = h.idOf('outer:L');
    h.move(10, 10);
    await h.flush();
    state = { ...base, slider: 1 };
    h.pixel.id = 0;
    h.picker.recheckHover();
    expect(h.hovers).toEqual(['outer:L', null]);
    await h.flush();
    expect(h.hovers).toEqual(['outer:L', null]);
    h.picker.dispose();
  });

  it('reports nothing when the same muscle is still under the pointer', async () => {
    const h = harness();
    h.pixel.id = h.idOf('inner:L');
    h.move(10, 10);
    await h.flush();
    for (let i = 0; i < 5; i++) {
      h.picker.recheckHover(); // e.g. every frame of a slider glide
      await h.flush();
    }
    expect(h.hovers).toEqual(['inner:L']);
    h.picker.dispose();
  });

  it('asks for at most one pick per frame however often it is called', async () => {
    const h = harness();
    h.move(10, 10);
    await h.flush();
    for (let i = 0; i < 5; i++) h.picker.recheckHover();
    expect(h.frames).toHaveLength(1);
    h.picker.dispose();
  });

  it('does nothing without a pointer over the canvas', () => {
    const h = harness();
    h.picker.recheckHover();
    expect(h.frames).toHaveLength(0);
    h.picker.dispose();
  });

  it('unlike refreshHover, which forgets the hover at once', async () => {
    const h = harness();
    h.pixel.id = h.idOf('outer:L');
    h.move(10, 10);
    await h.flush();
    h.picker.refreshHover();
    expect(h.hovers).toEqual(['outer:L', null]);
    h.picker.dispose();
  });
});

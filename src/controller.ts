import { makeKey, SIDES } from './data/keys.ts';
import type { Catalog } from './data/types.ts';
import type { VisualState } from './scene/apply.ts';

/**
 * What the selection controller needs from the outside world. Everything here is either the
 * store or a side effect (camera, slider animation), so the controller itself stays pure logic
 * and can be driven from tests with plain functions.
 */
export interface ControllerDeps {
  getState(): VisualState;
  setState(patch: Partial<VisualState>): void;
  /**
   * Slider position (0–1) at which the muscle is just uncovered (`Catalog.revealOf`, which ignores
   * `floor`), or undefined when the id is unknown.
   */
  revealOf(muscleId: string): number | undefined;
  /** Every state key ('<id>:<Side>') the muscle has. */
  keysOf(muscleId: string): string[];
  /** Moves the slider to `to` (animated or at once); must end with state.slider === to. */
  glideSlider(to: number): void;
  /**
   * Eases the camera onto the given keys. `face`: also turn round to the side the selection faces
   * when the camera looks at its far side (search and list picks; a click is already in view).
   */
  focus(keys: string[], face: boolean): void;
  /** Releases an active camera focus (no-op without one). */
  clearFocus(): void;
}

export interface Controller {
  /** The user moved the slider: never move it back on their behalf. */
  userSlider(value: number): void;
  /** Click on the model: one key. */
  selectKeys(keys: string[]): void;
  /** Search pick: every side of the muscle, slider moved so it is just uncovered. */
  selectMuscle(muscleId: string): void;
  /** Highlight-list pick: the row's side(s), revealed like a search pick, undone on deselect. */
  selectRow(row: { muscleId: string; keys: string[] }): void;
  /** The card's 「只看這條」 toggle. */
  setSolo(on: boolean): void;
  /** Clears the selection (card close, 「‹ 清單」, Esc, click on empty space). */
  deselect(): void;
  /** Starts (or replaces) a highlight with the given lit intensities. */
  setHeat(intensities: Map<string, number>): void;
  /** Ends an active highlight. Returns false (and changes nothing) when none is active. */
  clearHeat(): boolean;
}

/** The catalog lookups the controller needs: reveal position and side keys per muscle id. */
export function catalogLookups(catalog: Catalog): Pick<ControllerDeps, 'revealOf' | 'keysOf'> {
  return {
    revealOf(muscleId) {
      const m = catalog.byId(muscleId);
      return m ? catalog.revealOf(m) : undefined;
    },
    keysOf(muscleId) {
      const m = catalog.byId(muscleId);
      return m ? SIDES.filter((s) => m.meshes[s]?.length).map((s) => makeKey(m.id, s)) : [];
    },
  };
}

export function createController(d: ControllerDeps): Controller {
  /** Slider position before a highlight-list pick revealed a muscle; restored on deselect. */
  let revealed: { from: number } | null = null;

  function deselect() {
    if (!d.getState().selected.length) return; // nothing to release: never move the camera
    d.setState({ selected: [], solo: false });
    d.clearFocus();
    if (revealed && d.getState().heat) d.glideSlider(revealed.from);
    revealed = null;
  }

  function select(keys: string[], face: boolean) {
    if (!keys.length) return;
    d.setState({ selected: keys });
    d.focus(keys, face);
  }

  return {
    userSlider(value) {
      revealed = null;
      d.setState({ slider: value });
    },
    selectKeys: (keys) => select(keys, false),
    selectMuscle(muscleId) {
      const at = d.revealOf(muscleId);
      if (at === undefined) return;
      revealed = null;
      d.glideSlider(at);
      select(d.keysOf(muscleId), true);
    },
    selectRow(row) {
      const at = d.revealOf(row.muscleId);
      if (at === undefined) return;
      const from = revealed?.from ?? d.getState().slider;
      d.glideSlider(at);
      revealed = { from };
      select(row.keys, true);
    },
    setSolo(on) {
      d.setState({ solo: on });
    },
    deselect,
    setHeat(intensities) {
      deselect();
      revealed = null;
      // A hover recorded before the switch may now sit on a ghost: drop it (the picker re-evaluates).
      d.setState({ heat: intensities, hovered: null });
    },
    clearHeat() {
      if (!d.getState().heat) return false;
      deselect();
      revealed = null;
      d.setState({ heat: null, hovered: null });
      return true;
    },
  };
}

/**
 * Latest-wins request tokens: `begin()` starts a request and returns a check that stays true only
 * until another request begins. A slow `?highlight=` fetch thus never overrides a later call.
 */
export interface Latest {
  begin(): () => boolean;
  /** Begins a request, awaits `work`, and hands its result to `apply` only if it is still the latest. */
  run<T>(work: () => Promise<T>, apply: (result: T) => void): Promise<boolean>;
}

export function createLatest(): Latest {
  let current = 0;
  const begin = () => {
    const mine = ++current;
    return () => mine === current;
  };
  return {
    begin,
    async run(work, apply) {
      const isCurrent = begin();
      const result = await work();
      if (!isCurrent()) return false;
      apply(result);
      return true;
    },
  };
}

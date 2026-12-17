/**
 * The tree <-> flat QR transition as plain numbers, so it can be tested without WebGL.
 *
 * One value t runs from 0 (tree) to 1 (flat QR). Folding plays it forward in
 * `motion.foldMs` (400 ms), unfolding plays it back in `motion.unfoldMs` (350 ms);
 * a press mid-run turns around where it is, so the time left follows the distance left.
 * Each part of the scene reads its own segment of t (design handoff, "전환").
 */
import { PALETTE } from '../theme/palette';

export type Mode = 'tree' | 'qr';
export type Ease = (t: number) => number;

export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Where t is inside [a, b], as 0-1. */
export const seg = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a));
export const easeInQuad: Ease = (t) => t * t;
export const easeOutCubic: Ease = (t) => 1 - (1 - t) ** 3;
export const easeInOutCubic: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export const MOTION = {
  foldMs: PALETTE.motion.foldMs,
  unfoldMs: PALETTE.motion.unfoldMs,
  introMs: PALETTE.motion.introMs,
  /** The intro replays the second half of an unfold: leaves fill back in. */
  introFrom: 0.6,
} as const;

/** Segments of t (design handoff table). */
export const SEGMENTS = {
  leafFall: [0, 0.7],
  wood: [0.08, 0.45],
  grass: [0.12, 0.5],
  fallen: [0, 0.3],
  rise: [0.22, 0.66],
  tileColor: [0.28, 0.62],
  camera: [0.08, 0.92],
  blur: [0.1, 0.85],
  flat: [0.62, 1],
} as const satisfies Record<string, readonly [number, number]>;

/** Leaves stop being drawn here: by now every one has landed and shrunk away. */
export const TREE_HIDDEN_AT = 0.72;

export class Timeline {
  /** 0 = tree, 1 = flat QR. */
  t = 0;
  private goal = 0;
  /** t per millisecond while moving. */
  private rate = 0;

  constructor(private readonly motion: typeof MOTION = MOTION) {}

  get moving(): boolean {
    return this.t !== this.goal;
  }

  /** Where the scene is, or where it is heading while it moves. */
  get mode(): Mode {
    return this.goal === 1 ? 'qr' : 'tree';
  }

  set(mode: Mode, immediate = false): void {
    this.goal = mode === 'qr' ? 1 : 0;
    if (immediate) {
      this.t = this.goal;
      return;
    }
    this.rate = this.goal > this.t ? 1 / this.motion.foldMs : 1 / this.motion.unfoldMs;
  }

  toggle(immediate = false): Mode {
    this.set(this.mode === 'tree' ? 'qr' : 'tree', immediate);
    return this.mode;
  }

  /** Stay at `t` without moving (the scene waits for its tree to be grown). */
  hold(t: number): void {
    this.t = t;
    this.goal = t;
    this.rate = 0;
  }

  /** Grow the tree in: t from 0.6 back to 0 in introMs. */
  intro(): void {
    this.t = this.motion.introFrom;
    this.goal = 0;
    this.rate = this.motion.introFrom / this.motion.introMs;
  }

  /** Advance by `dtMs`; returns whether it is still moving afterwards. */
  step(dtMs: number): boolean {
    const delta = Math.max(0, dtMs) * this.rate;
    // Land exactly on the goal: float residue would leave one more frame "moving".
    if (delta >= Math.abs(this.goal - this.t) - 1e-9) this.t = this.goal;
    else this.t += this.goal > this.t ? delta : -delta;
    return this.moving;
  }
}

export interface StageEffects {
  /** CSS blur radius in px. */
  blur: number;
  /** CSS scale factor. */
  scale: number;
  /** Opacity of the edge darkening. */
  vignette: number;
}

/**
 * Blur, zoom and edge darkening over the canvas: b = sin(pi * segment). None at rest
 * (so the flat QR is drawn 1:1) and none with reduced motion.
 */
export function stageEffects(t: number, reducedMotion: boolean): StageEffects {
  const [a, b] = SEGMENTS.blur;
  const s = seg(t, a, b);
  const amount = reducedMotion || s <= 0 || s >= 1 ? 0 : Math.sin(Math.PI * s);
  return { blur: 6 * amount, scale: 1 + 0.06 * amount, vignette: amount };
}

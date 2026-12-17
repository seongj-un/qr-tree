/**
 * Tree <-> flat QR transition as plain state, so it can be tested without WebGL.
 * Timing values are placeholders until Apollo-Jun's storyboard; change them here.
 */

export type Mode = 'tree' | 'qr';
export type Ease = (t: number) => number;

export const easeInOutCubic: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOutCubic: Ease = (t) => 1 - (1 - t) ** 3;
export const easeInCubic: Ease = (t) => t * t * t;

export interface Phase {
  /** Share of the whole transition (0-1) where this phase starts and ends. */
  from: number;
  to: number;
  ease: Ease;
}

export const TRANSITION = {
  /** Whole tree -> QR run, in milliseconds. QR -> tree runs the same timeline backwards. */
  durationMs: 1600,
  /** The tree shrinks into the ground, canopy first. */
  fold: { from: 0, to: 0.6, ease: easeInOutCubic } satisfies Phase,
  /** The camera swings from the isometric view to straight above. */
  camera: { from: 0.2, to: 1, ease: easeInOutCubic } satisfies Phase,
  /** Lighting and shadows fade out so cells show the exact palette colors. */
  flat: { from: 0.7, to: 1, ease: easeOutCubic } satisfies Phase,
} as const;

export interface PhaseValues {
  fold: number;
  camera: number;
  flat: number;
}

export function phaseAt(progress: number, phase: Phase): number {
  if (progress <= phase.from) return 0;
  if (progress >= phase.to) return 1;
  return phase.ease((progress - phase.from) / (phase.to - phase.from));
}

export class TransitionState {
  /** 0 = tree, 1 = flat QR. */
  progress = 0;
  target: Mode = 'tree';

  constructor(private readonly durationMs: number = TRANSITION.durationMs) {}

  get moving(): boolean {
    return this.progress !== (this.target === 'qr' ? 1 : 0);
  }

  /** The mode on screen once nothing moves; while moving, where it is heading. */
  get mode(): Mode {
    return this.target;
  }

  /** Head the other way. Mid-run this reverses from wherever the scene is now. */
  toggle(immediate = false): Mode {
    this.set(this.target === 'tree' ? 'qr' : 'tree', immediate);
    return this.target;
  }

  set(mode: Mode, immediate = false): void {
    this.target = mode;
    if (immediate) this.progress = mode === 'qr' ? 1 : 0;
  }

  /** Advance by `dtMs`; returns whether it is still moving afterwards. */
  step(dtMs: number): boolean {
    const goal = this.target === 'qr' ? 1 : 0;
    const delta = Math.max(0, dtMs) / this.durationMs;
    this.progress =
      goal > this.progress
        ? Math.min(goal, this.progress + delta)
        : Math.max(goal, this.progress - delta);
    return this.moving;
  }

  phases(): PhaseValues {
    return {
      fold: phaseAt(this.progress, TRANSITION.fold),
      camera: phaseAt(this.progress, TRANSITION.camera),
      flat: phaseAt(this.progress, TRANSITION.flat),
    };
  }
}

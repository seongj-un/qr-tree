import { describe, expect, it } from 'vitest';
import { easeInOutCubic, phaseAt, TRANSITION, TransitionState } from './transition';

describe('TransitionState', () => {
  it('starts as a still tree', () => {
    const state = new TransitionState(1000);
    expect(state.mode).toBe('tree');
    expect(state.moving).toBe(false);
    expect(state.phases()).toEqual({ fold: 0, camera: 0, flat: 0 });
  });

  it('runs to the flat QR in its duration and stops exactly at the end', () => {
    const state = new TransitionState(1000);
    state.toggle();
    expect(state.moving).toBe(true);
    expect(state.step(400)).toBe(true);
    expect(state.progress).toBeCloseTo(0.4);
    expect(state.step(700)).toBe(false);
    expect(state.progress).toBe(1);
    expect(state.phases()).toEqual({ fold: 1, camera: 1, flat: 1 });
  });

  it('reverses from where it is when toggled mid-run', () => {
    const state = new TransitionState(1000);
    state.toggle();
    state.step(300);
    expect(state.toggle()).toBe('tree');
    expect(state.progress).toBeCloseTo(0.3);
    state.step(100);
    expect(state.progress).toBeCloseTo(0.2);
    expect(state.step(500)).toBe(false);
    expect(state.progress).toBe(0);
  });

  it('jumps straight to the end when asked to (reduced motion)', () => {
    const state = new TransitionState(1000);
    state.toggle(true);
    expect(state.progress).toBe(1);
    expect(state.moving).toBe(false);
    state.toggle();
    state.step(500);
    state.toggle(true);
    expect(state.progress).toBe(1);
  });

  it('ignores negative time', () => {
    const state = new TransitionState(1000);
    state.toggle();
    state.step(-50);
    expect(state.progress).toBe(0);
  });
});

describe('phases', () => {
  it('is 0 before, 1 after and eased in between', () => {
    const phase = { from: 0.2, to: 0.6, ease: easeInOutCubic };
    expect(phaseAt(0.1, phase)).toBe(0);
    expect(phaseAt(0.4, phase)).toBeCloseTo(0.5);
    expect(phaseAt(0.6, phase)).toBe(1);
  });

  it('finishes folding the tree before the view turns flat', () => {
    expect(TRANSITION.fold.to).toBeLessThanOrEqual(TRANSITION.flat.from);
    expect(TRANSITION.camera.to).toBe(1);
    expect(TRANSITION.flat.to).toBe(1);
  });
});

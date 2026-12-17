import { describe, expect, it } from 'vitest';
import { MOTION, stageEffects, Timeline, TREE_HIDDEN_AT } from './timeline';

describe('Timeline', () => {
  it('uses the design durations', () => {
    expect([MOTION.foldMs, MOTION.unfoldMs, MOTION.introMs]).toEqual([400, 350, 450]);
  });

  it('starts as a still tree', () => {
    const line = new Timeline();
    expect([line.mode, line.moving, line.t]).toEqual(['tree', false, 0]);
  });

  it('folds in 400 ms and stops exactly at 1', () => {
    const line = new Timeline();
    line.set('qr');
    expect(line.mode).toBe('qr');
    expect(line.step(200)).toBe(true);
    expect(line.t).toBeCloseTo(0.5);
    expect(line.step(250)).toBe(false);
    expect(line.t).toBe(1);
  });

  it('unfolds in 350 ms', () => {
    const line = new Timeline();
    line.set('qr', true);
    line.set('tree');
    line.step(175);
    expect(line.t).toBeCloseTo(0.5);
    line.step(175);
    expect([line.t, line.moving]).toEqual([0, false]);
  });

  it('turns around mid-run; the time left follows the distance left', () => {
    const line = new Timeline();
    line.set('qr');
    line.step(100); // t = 0.25
    expect(line.toggle()).toBe('tree');
    expect(line.t).toBeCloseTo(0.25);
    line.step(350 * 0.25 - 1);
    expect(line.moving).toBe(true);
    line.step(1);
    expect(line.t).toBe(0);
  });

  it('jumps at once when asked (reduced motion)', () => {
    const line = new Timeline();
    line.set('qr', true);
    expect([line.t, line.moving]).toEqual([1, false]);
  });

  it('grows the tree in on its own: from hidden back to 0 in 450 ms', () => {
    const line = new Timeline();
    line.growIn(TREE_HIDDEN_AT, MOTION.introMs);
    expect([line.t, line.mode, line.moving]).toEqual([TREE_HIDDEN_AT, 'tree', true]);
    line.step(225);
    expect(line.t).toBeCloseTo(TREE_HIDDEN_AT / 2);
    line.step(226);
    expect([line.t, line.moving]).toEqual([0, false]);
  });

  it('waits in place while the tree is grown', () => {
    const line = new Timeline();
    line.hold(0);
    expect(line.step(1000)).toBe(false);
    expect([line.t, line.mode]).toEqual([0, 'tree']);
  });
});

describe('stageEffects', () => {
  it('is nothing at rest and peaks in the middle of its segment', () => {
    expect(stageEffects(0, false)).toEqual({ blur: 0, scale: 1, vignette: 0 });
    expect(stageEffects(1, false)).toEqual({ blur: 0, scale: 1, vignette: 0 });
    const mid = stageEffects(0.475, false);
    expect(mid.blur).toBeCloseTo(6);
    expect(mid.scale).toBeCloseTo(1.06);
    expect(mid.vignette).toBeCloseTo(1);
  });

  it('is nothing with reduced motion', () => {
    expect(stageEffects(0.475, true)).toEqual({ blur: 0, scale: 1, vignette: 0 });
  });
});

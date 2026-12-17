import { chain, gain, type Owner } from './graph';

/**
 * A soft clipper that keeps the ambience at or under its season's peak at the speakers,
 * whatever the random birds, gusts and drops do, so the fold and unfold sounds always
 * have their room under the 0.25 cap. Below `knee` of the ceiling it passes the signal
 * unchanged; above, a tanh knee bends it toward `top` of the ceiling, with the slope
 * still 1 at the knee.
 * - `top`: a hair under 1, so float rounding in the gains never lands on the ceiling.
 * - `range`: the curve covers inputs up to `range` times the ceiling; louder ones stay
 *   at the curve's end, still under the ceiling.
 * - `points`: odd, so the middle point is exactly 0 and silence stays silent.
 */
export const CLIP = { knee: 0.8, top: 0.99, range: 4, points: 4097 } as const;

/** The WaveShaper curve: input and output in units of `range` x the ceiling. */
export function softClipCurve(): Float32Array<ArrayBuffer> {
  const { knee, top, range, points } = CLIP;
  const curve = new Float32Array(points);
  const middle = (points - 1) / 2;
  const bend = top - knee;
  for (let i = 0; i < points; i++) {
    const u = (i - middle) / middle;
    const v = Math.abs(u) * range;
    const y = v <= knee ? v : knee + bend * Math.tanh((v - knee) / bend);
    curve[i] = (Math.sign(u) * y) / range;
  }
  return curve;
}

export interface Ceiling {
  /** Where the season voices connect. */
  readonly input: GainNode;
  /** Move the ceiling now (a season change). The gains around the curve change together,
   * so a signal under the knee passes on unchanged. */
  set(peak: number): void;
}

/**
 * input -> gain -> WaveShaper -> gain -> output. `peak` is the ceiling at the speakers,
 * after `masterGain`; the gains scale the signal so that ceiling sits at the curve's 1.
 */
export function createCeiling(
  owner: Owner,
  output: AudioNode,
  masterGain: number,
  peak: number,
): Ceiling {
  const input = gain(owner, 1);
  const shaper = owner.node(owner.ctx.createWaveShaper());
  shaper.curve = softClipCurve();
  shaper.oversample = 'none';
  const back = gain(owner, 1);
  chain(input, shaper, back, output);
  const set = (next: number): void => {
    const scale = (next * CLIP.range) / masterGain;
    const t = owner.ctx.currentTime;
    input.gain.cancelScheduledValues(t);
    input.gain.setValueAtTime(1 / scale, t);
    back.gain.cancelScheduledValues(t);
    back.gain.setValueAtTime(scale, t);
  };
  set(peak);
  return { input, set };
}

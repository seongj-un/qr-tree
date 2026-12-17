import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../cells';
import { measure, OfflineContext, type Loudness } from '../testing/offline-audio';
import { SEASONS, type Season } from '../theme/seasons';
import { AMBIENCE, createAmbience, foldSound, unfoldSound } from './ambience';
import { CLIP, createCeiling, softClipCurve } from './ceiling';
import { gain, Owner } from './graph';
import { AMBIENCE_PEAK, effectLevel } from './voices';

const visible = {
  visibilityState: 'visible',
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
} as unknown as Document;

interface Run extends Loudness {
  /** Highest input to the ceiling, as a share of the ceiling (above 1: it limited). */
  rawPeak: number;
  /** Samples (both channels) the curve bent: input above the knee. */
  bent: number;
  samples: number;
}

/** The ambience as the app plays it (fade-in included), measured after `skipS`. */
function ambienceRun(season: Season, seed: number, seconds: number, skipS = 2): Run {
  const ctx = new OfflineContext();
  const ambience = createAmbience({
    season,
    createContext: () => ctx as unknown as AudioContext,
    scheduler: ctx.scheduler,
    random: mulberry32(seed),
    visibility: visible,
  });
  ambience.setEnabled(true);
  ctx.render(skipS, () => undefined);
  const shaper = ctx.shapers[0];
  if (!shaper) throw new Error('no ceiling');
  const stats = { rawPeak: 0, bent: 0, samples: 0 };
  shaper.probe = (input) => {
    for (const channel of input) {
      for (const u of channel) {
        // The curve input is in units of `range` x the ceiling.
        const v = Math.abs(u) * CLIP.range;
        if (v > stats.rawPeak) stats.rawPeak = v;
        if (v > CLIP.knee) stats.bent++;
      }
      stats.samples += channel.length;
    }
  };
  const result = measure(ctx, 0, seconds);
  ambience.dispose();
  return { ...result, ...stats };
}

/** The fold or unfold sound alone through the master gain: its highest channel peak. */
function effectPeak(season: Season, seed: number, sound: typeof foldSound): number {
  const ctx = new OfflineContext();
  const owner = new Owner(ctx as unknown as BaseAudioContext, ctx.scheduler);
  const master = gain(owner, AMBIENCE.masterGain);
  master.connect(ctx.destination as unknown as AudioNode);
  sound(owner, master, mulberry32(seed), 0.01, effectLevel(season));
  const { peakLeft, peakRight } = measure(ctx, 0, 1);
  owner.release();
  return Math.max(peakLeft, peakRight);
}

const peakOf = (l: Loudness) => Math.max(l.peakLeft, l.peakRight);

describe('offline renderer', () => {
  it('renders a sine, a panner and a low-pass as the spec says', () => {
    const ctx = new OfflineContext(48_000);
    const tone = ctx.createOscillator();
    tone.frequency.value = 1000;
    const level = ctx.createGain();
    level.gain.value = 0.5;
    const pan = ctx.createStereoPanner();
    pan.pan.value = 1;
    tone.connect(level).connect(pan).connect(ctx.destination);
    tone.start(0);
    const hard = measure(ctx, 0.1, 1);
    // All of it on the right: 0.5 peak; RMS over both channels = half the power of one.
    expect(hard.peakLeft).toBeLessThan(1e-6);
    expect(hard.peakRight).toBeCloseTo(0.5, 3);
    expect(hard.rmsDb).toBeCloseTo(20 * Math.log10(0.5 / Math.SQRT2) - 3.01, 1);

    const lowpass = new OfflineContext(48_000);
    const sine = lowpass.createOscillator();
    sine.frequency.value = 900;
    const filter = lowpass.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 0;
    sine.connect(filter).connect(lowpass.destination);
    sine.start(0);
    // Q 0 dB is a linear Q of 1: gain 1 at the cutoff (Chromium's low-pass).
    expect(measure(lowpass, 0.2, 1).peakLeft).toBeCloseTo(1, 2);
  });
});

describe('ceiling', () => {
  it('has a curve that is odd, silent at 0, linear up to the knee and under 1 above', () => {
    const curve = softClipCurve();
    const middle = (CLIP.points - 1) / 2;
    expect(curve[middle]).toBe(0);
    for (let i = 0; i < CLIP.points; i++) {
      const u = (i - middle) / middle;
      const y = curve[i] as number;
      expect(y).toBeCloseTo(-(curve[CLIP.points - 1 - i] as number), 7);
      if (Math.abs(u) * CLIP.range <= CLIP.knee) expect(y).toBeCloseTo(u, 7);
      expect(Math.abs(y) * CLIP.range).toBeLessThan(1);
      if (i > 0) expect(y).toBeGreaterThanOrEqual(curve[i - 1] as number);
    }
  });

  /** A sine through the ceiling and the master, as the app wires them: its output peak. */
  function throughCeiling(peak: number, amplitude: number): { out: number; diff: number } {
    const ctx = new OfflineContext(48_000);
    const owner = new Owner(ctx as unknown as BaseAudioContext, ctx.scheduler);
    const master = gain(owner, AMBIENCE.masterGain);
    master.connect(ctx.destination as unknown as AudioNode);
    const ceiling = createCeiling(owner, master, AMBIENCE.masterGain, peak);
    const tone = ctx.createOscillator();
    tone.frequency.value = 441;
    const level = ctx.createGain();
    level.gain.value = amplitude;
    tone.connect(level).connect(ceiling.input as unknown as OfflineContext['destination']);
    tone.start(0);
    let out = 0;
    let diff = 0;
    let n = 0;
    ctx.render(0.5, (left) => {
      for (const y of left) {
        const x = amplitude * AMBIENCE.masterGain * Math.sin((2 * Math.PI * 441 * n) / 48_000);
        out = Math.max(out, Math.abs(y));
        diff = Math.max(diff, Math.abs(y - x));
        n++;
      }
    });
    return { out, diff };
  }

  it.each(SEASONS)(
    '%s: passes a signal under the knee unchanged, and holds any louder one under the peak',
    (season) => {
      const peak = AMBIENCE_PEAK[season];
      // At the speakers, 70% of the peak: untouched.
      const quiet = throughCeiling(peak, (0.7 * peak) / AMBIENCE.masterGain);
      expect(quiet.out).toBeCloseTo(0.7 * peak, 4);
      expect(quiet.diff).toBeLessThan(1e-4);
      // 1.2 and 10 times the peak: bent, never over it.
      for (const over of [1.2, 10]) {
        const loud = throughCeiling(peak, (over * peak) / AMBIENCE.masterGain);
        expect(loud.out).toBeLessThanOrEqual(peak);
        expect(loud.out).toBeGreaterThan(0.9 * peak);
      }
    },
  );
});

/** The 10 seeds of the run that set the trims and AMBIENCE_PEAK (1000 + k x 7919). */
const REFERENCE_SEEDS = Array.from({ length: 10 }, (_, k) => 1000 + k * 7919);

/**
 * Seeds outside the reference run whose voices go over AMBIENCE_PEAK before the ceiling
 * (in the 200-seed sweep, 32 s, without the curve: spring 0.2398 and 0.2354, summer
 * 0.1994 and 0.1950, autumn 0.1700 and 0.1684). Without the ceiling this test fails.
 */
const OVER_SEEDS: Readonly<Record<Season, readonly number[]>> = {
  spring: [25, 126],
  summer: [98, 121],
  autumn: [90, 6],
};

/** Two new seeds every run, never a reference seed; a failure names them. */
function randomSeeds(): number[] {
  const seeds: number[] = [];
  while (seeds.length < 2) {
    const seed = 1 + Math.floor(Math.random() * 2 ** 31);
    if (!REFERENCE_SEEDS.includes(seed)) seeds.push(seed);
  }
  return seeds;
}

describe.each(SEASONS)('%s ambience, offline over 32 s', (season) => {
  it('is about -30 dBFS and never over AMBIENCE_PEAK, so a press fits under 0.25', () => {
    for (const seed of [...OVER_SEEDS[season], ...randomSeeds()]) {
      const run = ambienceRun(season, seed, 32);
      expect(run.rmsDb, `seed ${seed}`).toBeGreaterThan(-31);
      expect(run.rmsDb, `seed ${seed}`).toBeLessThan(-29);
      expect(peakOf(run), `seed ${seed}`).toBeLessThanOrEqual(AMBIENCE_PEAK[season]);
    }
    const effects = Array.from({ length: 10 }, (_, k) =>
      Math.max(effectPeak(season, k + 1, foldSound), effectPeak(season, k + 1, unfoldSound)),
    );
    expect(AMBIENCE_PEAK[season] + Math.max(...effects)).toBeLessThanOrEqual(0.25);
    // The knock is the loudest part: a sine at the effect level through the master.
    expect(Math.max(...effects)).toBeLessThanOrEqual(AMBIENCE.masterGain * effectLevel(season));
  }, 180_000);
});

describe.runIf(process.env['MEASURE_AMBIENCE'])('ambience loudness, long measurement', () => {
  it('prints RMS, peaks and how much the ceiling bends over many seeds', () => {
    const runs = Number(process.env['MEASURE_RUNS'] ?? 200);
    const seconds = Number(process.env['MEASURE_SECONDS'] ?? 32);
    const seasons = (process.env['MEASURE_SEASONS']?.split(',') ?? SEASONS) as Season[];
    for (const season of seasons) {
      const results = Array.from({ length: runs }, (_, k) => ambienceRun(season, k + 1, seconds));
      const rms = results.map((r) => r.rmsDb);
      const bent = results.reduce((s, r) => s + r.bent, 0);
      const samples = results.reduce((s, r) => s + r.samples, 0);
      const over = results.flatMap((r, k) =>
        r.rawPeak > 1 ? [`${k + 1}:${r.rawPeak.toFixed(3)}`] : [],
      );
      console.log(
        `${season}: ${runs} seeds x ${seconds} s, rms ${Math.min(...rms).toFixed(2)}..${Math.max(...rms).toFixed(2)} dBFS, ` +
          `out peak max ${Math.max(...results.map(peakOf)).toFixed(4)} (ceiling ${AMBIENCE_PEAK[season]}), ` +
          `raw peak max ${Math.max(...results.map((r) => r.rawPeak)).toFixed(3)} x ceiling, ` +
          `bent ${bent}/${samples} = ${((100 * bent) / samples).toFixed(4)}%, ` +
          `runs bent ${results.filter((r) => r.bent > 0).length}, over the ceiling raw: ${over.join(' ')}`,
      );
    }
  }, 3_600_000);
});

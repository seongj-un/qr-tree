import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../cells';
import { measure, OfflineContext, type Loudness } from '../testing/offline-audio';
import { SEASONS, type Season } from '../theme/seasons';
import { AMBIENCE, createAmbience, foldSound, unfoldSound } from './ambience';
import { gain, Owner } from './graph';
import { AMBIENCE_PEAK, effectLevel } from './voices';

const visible = {
  visibilityState: 'visible',
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
} as unknown as Document;

/** The ambience as the app plays it (fade-in included), measured after `skipS`. */
function ambienceLoudness(season: Season, seed: number, seconds: number, skipS = 2): Loudness {
  const ctx = new OfflineContext();
  const ambience = createAmbience({
    season,
    createContext: () => ctx as unknown as AudioContext,
    scheduler: ctx.scheduler,
    random: mulberry32(seed),
    visibility: visible,
  });
  ambience.setEnabled(true);
  const result = measure(ctx, skipS, seconds);
  ambience.dispose();
  return result;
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

/**
 * Three runs of more than 30 s per season (seeds from the long measurement), then the
 * fold and unfold sounds alone over 10 seeds. The ambience stays near -30 dBFS and under
 * its pinned peak, and that peak plus the loudest effect stays under the 0.25 cap.
 */
describe.each(SEASONS)('%s ambience, offline over 32 s', (season) => {
  it('is about -30 dBFS, under its pinned peak, with room for a press under 0.25', () => {
    const results = [1000, 8919, 16838].map((seed) => ambienceLoudness(season, seed, 32));
    for (const result of results) {
      expect(result.rmsDb).toBeGreaterThan(-31);
      expect(result.rmsDb).toBeLessThan(-29);
      expect(peakOf(result)).toBeLessThanOrEqual(AMBIENCE_PEAK[season]);
    }
    const effects = Array.from({ length: 10 }, (_, k) =>
      Math.max(effectPeak(season, k + 1, foldSound), effectPeak(season, k + 1, unfoldSound)),
    );
    expect(AMBIENCE_PEAK[season] + Math.max(...effects)).toBeLessThanOrEqual(0.25);
    // The knock is the loudest part: a sine at the effect level through the master.
    expect(Math.max(...effects)).toBeLessThanOrEqual(AMBIENCE.masterGain * effectLevel(season));
  }, 120_000);
});

describe.runIf(process.env['MEASURE_AMBIENCE'])('ambience loudness, long measurement', () => {
  it('prints RMS and peaks over many runs', () => {
    const runs = Number(process.env['MEASURE_RUNS'] ?? 8);
    const seconds = Number(process.env['MEASURE_SECONDS'] ?? 32);
    for (const season of SEASONS) {
      const results = Array.from({ length: runs }, (_, k) =>
        ambienceLoudness(season, 1000 + k * 7919, seconds),
      );
      const rms = results.map((r) => r.rmsDb);
      const peaks = results.map(peakOf);
      const effects = Array.from({ length: 20 }, (_, k) =>
        Math.max(effectPeak(season, k + 1, foldSound), effectPeak(season, k + 1, unfoldSound)),
      );
      console.log(
        `${season}: rms ${Math.min(...rms).toFixed(2)}..${Math.max(...rms).toFixed(2)} dBFS, ` +
          `peak max ${Math.max(...peaks).toFixed(4)} (runs ${peaks.map((p) => p.toFixed(3)).join(' ')}), ` +
          `effect peak ${Math.max(...effects).toFixed(4)}`,
      );
    }
  }, 900_000);
});

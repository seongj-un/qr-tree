import type { Season } from '../theme/seasons';
import {
  between,
  chain,
  dB,
  filter,
  gain,
  loopNoise,
  noiseBuffer,
  Owner,
  SILENT,
  sway,
  type Random,
  type Scheduler,
} from './graph';

/**
 * Season voices, from the design handoff ("배경음"). Levels are relative to the
 * season bus; the master gain (at most 0.25) comes after.
 */
export const LEVELS = {
  springWind: dB(-30),
  springBird: dB(-24),
  summerLeaves: dB(-30),
  summerInsects: dB(-36),
  autumnRain: dB(-30),
  autumnDrop: dB(-34),
  autumnLeaves: dB(-32),
} as const;

/**
 * Level of each season's bus, in dB, so the speakers get about the loudness the design
 * asks for (handoff: about -28 LUFS; Hermes: about -30 dBFS RMS per season, peaks at
 * most 0.25). Measured in Chromium, left and right apart, over 18 s per season, master
 * at 0.25, before this trim: spring -56.4 dBFS RMS (peak 0.018, birds), summer -64.9
 * (peak 0.006), autumn -56.1 (peak 0.0073). The peak cap wins where the two disagree:
 * the birds and the leaf gusts peak 20 dB over the average, so spring and summer stop
 * about 3-4 dB short of -30.
 */
export const SEASON_TRIM_DB: Readonly<Record<Season, number>> = {
  spring: 22,
  summer: 31,
  autumn: 26,
};

export const seasonLevel = (season: Season): number => dB(SEASON_TRIM_DB[season]);

/**
 * Peak of the trimmed ambience at the speakers, the highest of four Chromium runs
 * (local 18 s and 5 s, CI 5 s twice). The fold and unfold sounds get what is left
 * under the 0.25 cap; remeasure when SEASON_TRIM_DB or the voices change. Birds and
 * gusts are random, so a longer run can still find a higher peak.
 */
export const AMBIENCE_PEAK: Readonly<Record<Season, number>> = {
  spring: 0.233,
  summer: 0.197,
  autumn: 0.154,
};

/**
 * Trim of the fold and unfold sounds over the design level (-28 dB), apart from the
 * ambience trim: the 120 Hz knock is a full-scale sine, so at the speakers it peaks at
 * 0.25 x dB(-28 + trim). With the ambience trim it reached 0.35 in summer. These keep
 * the knock plus the season's ambience peak at or under 0.25 (ambience.test.ts).
 */
export const EFFECT_TRIM_DB: Readonly<Record<Season, number>> = {
  spring: 5,
  summer: 14,
  autumn: 19,
};

export const effectLevel = (season: Season): number => dB(-28 + EFFECT_TRIM_DB[season]);

export interface Voice {
  readonly season: Season;
  /** The season bus: 0 up to seasonLevel(season) while fading in, back to 0 fading out. */
  readonly bus: GainNode;
  readonly owner: Owner;
}

type Build = (owner: Owner, bus: GainNode, random: Random) => void;

export function createVoice(
  ctx: BaseAudioContext,
  season: Season,
  output: AudioNode,
  scheduler: Scheduler,
  random: Random,
): Voice {
  const owner = new Owner(ctx, scheduler);
  const bus = gain(owner, 0);
  bus.connect(output);
  BUILD[season](owner, bus, random);
  return { season, bus, owner };
}

const BUILD: Record<Season, Build> = {
  spring(owner, bus, random) {
    // Wind: pink noise, low-pass 900 Hz, swaying ±30% at 0.07 Hz.
    const wind = gain(owner, LEVELS.springWind);
    sway(owner, wind.gain, 0.07, LEVELS.springWind * 0.3);
    chain(loopNoise(owner, 'pink', random), filter(owner, 'lowpass', 900), wind, bus);

    // Birds: a burst of 2-4 chirps every 5-11 s.
    const burst = (): void => {
      let t = owner.ctx.currentTime + 0.05;
      const count = 2 + Math.floor(random() * 3);
      const pan = between(random, -0.6, 0.6);
      for (let i = 0; i < count; i++) {
        chirp(owner, bus, t, between(random, 0.06, 0.14), pan);
        t += between(random, 0.15, 0.3);
      }
      owner.after(between(random, 5000, 11000), burst);
    };
    owner.after(between(random, 1500, 5000), burst);
  },

  summer(owner, bus, random) {
    // Leaves: noise through a 1.2-3 kHz band, swaying ±45% at 0.18 Hz.
    const leaves = gain(owner, LEVELS.summerLeaves);
    sway(owner, leaves.gain, 0.18, LEVELS.summerLeaves * 0.45);
    const band = filter(owner, 'bandpass', Math.sqrt(1200 * 3000), Math.sqrt(1200 * 3000) / 1800);
    chain(loopNoise(owner, 'pink', random), band, leaves, bus);

    // Insects: sines at 4.5-5 kHz, 30 Hz tremolo, 3 s on and 4 s off.
    const mix = gain(owner, 0.25);
    for (const hz of [4500, 4650, 4800, 5000]) {
      const tone = owner.source(owner.ctx.createOscillator());
      tone.frequency.value = hz + between(random, -20, 20);
      tone.connect(mix);
      tone.start(owner.ctx.currentTime);
    }
    const tremolo = gain(owner, 0.5);
    sway(owner, tremolo.gain, 30, 0.5);
    const gate = gain(owner, 0);
    chain(mix, tremolo, gate, bus);
    const cycle = (): void => {
      const now = owner.ctx.currentTime;
      gate.gain.cancelScheduledValues(now);
      gate.gain.setValueAtTime(0, now);
      gate.gain.linearRampToValueAtTime(LEVELS.summerInsects, now + 0.3);
      gate.gain.setValueAtTime(LEVELS.summerInsects, now + 2.7);
      gate.gain.linearRampToValueAtTime(0, now + 3);
      owner.after(7000, cycle);
    };
    owner.after(between(random, 0, 4000), cycle);
  },

  autumn(owner, bus, random) {
    // Rain: white noise, high-pass 2 kHz, low-pass 7 kHz, swaying ±20% at 0.05 Hz.
    const rain = gain(owner, LEVELS.autumnRain);
    sway(owner, rain.gain, 0.05, LEVELS.autumnRain * 0.2);
    chain(
      loopNoise(owner, 'white', random),
      filter(owner, 'highpass', 2000),
      filter(owner, 'lowpass', 7000),
      rain,
      bus,
    );

    // Drops: 3-6 short band-passed ticks a second, anywhere left to right.
    const drops = (): void => {
      const now = owner.ctx.currentTime;
      const count = 3 + Math.floor(random() * 4);
      for (let i = 0; i < count; i++) {
        noiseBurst(owner, bus, random, {
          at: now + random(),
          length: between(random, 0.008, 0.02),
          attack: 0.002,
          level: LEVELS.autumnDrop,
          band: [between(random, 1800, 4000), 2],
          pan: between(random, -0.8, 0.8),
        });
      }
      owner.after(1000, drops);
    };
    owner.after(200, drops);

    // Dry leaves: a low rustle every 6-12 s.
    const rustle = (): void => {
      noiseBurst(owner, bus, random, {
        at: owner.ctx.currentTime + 0.05,
        length: between(random, 0.3, 0.6),
        attack: 0.06,
        level: LEVELS.autumnLeaves,
        band: [between(random, 500, 900), 0.8],
        pan: between(random, -0.4, 0.4),
      });
      owner.after(between(random, 6000, 12000), rustle);
    };
    owner.after(between(random, 2000, 6000), rustle);
  },
};

/** One chirp: a sine sliding 2.8 -> 4.2 kHz. */
function chirp(owner: Owner, bus: AudioNode, at: number, length: number, pan: number): void {
  const ctx = owner.ctx;
  const tone = owner.source(ctx.createOscillator());
  tone.frequency.setValueAtTime(2800, at);
  tone.frequency.exponentialRampToValueAtTime(4200, at + length);
  const env = gain(owner, 0);
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(LEVELS.springBird, at + Math.min(0.012, length / 3));
  env.gain.linearRampToValueAtTime(0, at + length);
  const panner = owner.node(ctx.createStereoPanner());
  panner.pan.value = pan;
  chain(tone, env, panner, bus);
  tone.start(at);
  tone.stop(at + length + 0.02);
  owner.freeOnEnd(tone, [env, panner]);
}

export interface BurstOptions {
  at: number;
  length: number;
  attack: number;
  level: number;
  /** Band-pass center frequency and Q. */
  band: [number, number];
  pan: number;
  /** Slide the band center to this frequency over the burst. */
  slideTo?: number;
}

/** A short shaped noise burst (raindrop, rustle). */
export function noiseBurst(
  owner: Owner,
  output: AudioNode,
  random: Random,
  options: BurstOptions,
): void {
  const ctx = owner.ctx;
  const { at, length, attack, level, band, pan, slideTo } = options;
  const source = owner.source(ctx.createBufferSource());
  // A short slice of the cached 4 s white noise.
  source.buffer = noiseBuffer(ctx, 'white', random);
  const bandpass = filter(owner, 'bandpass', band[0], band[1]);
  if (slideTo !== undefined) {
    bandpass.frequency.setValueAtTime(band[0], at);
    bandpass.frequency.exponentialRampToValueAtTime(Math.max(SILENT, slideTo), at + length);
  }
  const env = gain(owner, 0);
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(level, at + Math.min(attack, length / 2));
  env.gain.linearRampToValueAtTime(0, at + length);
  const panner = owner.node(ctx.createStereoPanner());
  panner.pan.value = pan;
  chain(source, bandpass, env, panner, output);
  source.start(at, random() * 3.5);
  source.stop(at + length + 0.02);
  owner.freeOnEnd(source, [bandpass, env, panner]);
}

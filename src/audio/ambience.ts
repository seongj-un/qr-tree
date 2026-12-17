import type { Season } from '../theme/seasons';
import { createCeiling, type Ceiling } from './ceiling';
import { browserScheduler, dB, gain, Owner, type Random, type Scheduler } from './graph';
import {
  AMBIENCE_PEAK,
  createVoice,
  effectLevel,
  noiseBurst,
  seasonLevel,
  type Voice,
} from './voices';

/** From the design handoff ("배경음"). */
export const AMBIENCE = {
  /** Master gain when on; never more. Season buses carry the loudness trim. */
  masterGain: 0.25,
  fadeInS: 1.5,
  fadeOutS: 0.6,
  crossfadeS: 2,
  /** Fold and unfold sounds, for the 400 ms fold: the knock lands as the blocks finish rising (t 0.66). */
  foldRustleS: 0.26,
  foldKnockAtS: 0.264,
  unfoldRustleS: 0.3,
  /** The design level, before EFFECT_TRIM_DB (voices.ts). */
  effectLevel: dB(-28),
} as const;

export interface Ambience {
  /** Turn the sound on or off. Call it from a click or key handler: browsers only start
   * audio after a user gesture. */
  setEnabled(on: boolean): void;
  setSeason(season: Season): void;
  /** One-shot sounds for the tree <-> QR transition; silent while off. */
  playFold(): void;
  playUnfold(): void;
  readonly enabled: boolean;
  dispose(): void;
}

export interface AmbienceOptions {
  season: Season;
  createContext?: () => AudioContext;
  scheduler?: Scheduler;
  random?: Random;
  /** Where visibility comes from; the ambience stops while it is hidden. */
  visibility?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
}

/**
 * Background sound, made with Web Audio (no sound files). Off by default; nothing is
 * created until the first `setEnabled(true)`. While off or hidden, no nodes and no
 * timers are left: the graph is torn down and the context suspended.
 */
export function createAmbience(options: AmbienceOptions): Ambience {
  const scheduler = options.scheduler ?? browserScheduler;
  const random = options.random ?? Math.random;
  const visibility = options.visibility ?? document;
  const newContext = options.createContext ?? (() => new AudioContext());

  let ctx: AudioContext | null = null;
  let enabled = false;
  let season = options.season;
  let disposed = false;
  /** Master gain, the ceiling the voices play through, and the effects. */
  let shell: { master: GainNode; owner: Owner; ceiling: Ceiling } | null = null;
  let voice: Voice | null = null;
  /** Voices fading out after a season change, released when their fade ends. */
  const leaving = new Set<Voice>();
  /** Pending teardown after a fade-out. */
  let teardownTimer: number | null = null;

  const visible = (): boolean => visibility.visibilityState !== 'hidden';
  const now = (): number => ctx?.currentTime ?? 0;

  const rampTo = (param: AudioParam, value: number, seconds: number): void => {
    const t = now();
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.linearRampToValueAtTime(value, t + seconds);
  };

  const cancelTeardown = (): void => {
    if (teardownTimer === null) return;
    scheduler.clearTimeout(teardownTimer);
    teardownTimer = null;
  };

  /**
   * Suspend the context and drop every node and timer. Suspend whatever `state` reads:
   * it changes only after the browser handles the call, so a resume still on its way
   * would read as "suspended" and leave the context running.
   */
  const teardown = (): void => {
    if (ctx && ctx.state !== 'closed') void ctx.suspend().catch(() => undefined);
    cancelTeardown();
    voice?.owner.release();
    voice = null;
    for (const old of leaving) old.owner.release();
    leaving.clear();
    shell?.owner.release();
    shell = null;
  };

  const start = (): void => {
    if (teardownTimer !== null) {
      // Turned on again during the fade-out: that voice stopped its timers, so give
      // it a fresh one; the master gain rises again from where it is.
      cancelTeardown();
      voice?.owner.release();
      voice = null;
    }
    ctx ??= newContext();
    // Always resume: right after a suspend (hidden and shown again, or turned on just
    // after the fade-out) `state` still reads "running", and skipping the call would
    // leave the sound stopped once that suspend lands. The later call wins.
    void ctx.resume().catch(() => undefined);
    if (!shell) {
      const owner = new Owner(ctx, scheduler);
      const master = gain(owner, 0);
      master.connect(ctx.destination);
      const ceiling = createCeiling(owner, master, AMBIENCE.masterGain, AMBIENCE_PEAK[season]);
      shell = { master, owner, ceiling };
    }
    // The season may have changed while off or fading out.
    shell.ceiling.set(AMBIENCE_PEAK[season]);
    if (!voice) {
      voice = createVoice(ctx, season, shell.ceiling.input, scheduler, random);
      voice.bus.gain.value = seasonLevel(season);
    }
    rampTo(shell.master.gain, AMBIENCE.masterGain, AMBIENCE.fadeInS);
  };

  const fadeOutThenTeardown = (): void => {
    if (!shell) return;
    // No new birds or drops during the fade.
    voice?.owner.stopTimers();
    rampTo(shell.master.gain, 0, AMBIENCE.fadeOutS);
    cancelTeardown();
    teardownTimer = scheduler.setTimeout(
      () => {
        teardownTimer = null;
        teardown();
      },
      AMBIENCE.fadeOutS * 1000 + 50,
    );
  };

  const onVisibility = (): void => {
    if (!enabled || disposed) return;
    // Hidden: freeze the sound right away, then drop the graph and its timers.
    if (visible()) start();
    else teardown();
  };
  visibility.addEventListener('visibilitychange', onVisibility);

  /** Effects play through the master at their own level, kept under the peak cap. */
  const effect = (
    build: (owner: Owner, output: AudioNode, t: number, level: number) => void,
  ): void => {
    if (!enabled || !visible() || !shell || !ctx) return;
    build(shell.owner, shell.master, ctx.currentTime, effectLevel(season));
  };

  return {
    get enabled() {
      return enabled;
    },

    setEnabled(on) {
      if (disposed || on === enabled) return;
      enabled = on;
      if (!on) fadeOutThenTeardown();
      else if (visible()) start();
    },

    setSeason(next) {
      if (disposed || next === season) return;
      season = next;
      // Off, fading out or hidden: the next start builds this season.
      if (!enabled || teardownTimer !== null || !ctx || !shell || !voice) return;
      const old = voice;
      old.owner.stopTimers();
      rampTo(old.bus.gain, 0, AMBIENCE.crossfadeS);
      leaving.add(old);
      // A timer owned by the shell, so a teardown in between releases it too.
      shell.owner.after(AMBIENCE.crossfadeS * 1000 + 50, () => {
        old.owner.release();
        leaving.delete(old);
      });
      // The new season's ceiling at once, with its effect level: both seasons fade through
      // it, so a press during the crossfade still fits under the 0.25 cap.
      shell.ceiling.set(AMBIENCE_PEAK[season]);
      voice = createVoice(ctx, season, shell.ceiling.input, scheduler, random);
      rampTo(voice.bus.gain, seasonLevel(season), AMBIENCE.crossfadeS);
    },

    playFold() {
      effect((owner, output, t, level) => foldSound(owner, output, random, t, level));
    },

    playUnfold() {
      effect((owner, output, t, level) => unfoldSound(owner, output, random, t, level));
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      enabled = false;
      visibility.removeEventListener('visibilitychange', onVisibility);
      teardown();
      if (ctx) void ctx.close().catch(() => undefined);
      ctx = null;
    },
  };
}

/** The fold: a rustle sliding down over 260 ms, and the knock as the blocks finish rising. */
export function foldSound(
  owner: Owner,
  output: AudioNode,
  random: Random,
  t: number,
  level: number,
): void {
  noiseBurst(owner, output, random, {
    at: t,
    length: AMBIENCE.foldRustleS,
    attack: 0.03,
    level,
    band: [3000, 0.9],
    slideTo: 700,
    pan: 0,
  });
  knock(owner, output, t + AMBIENCE.foldKnockAtS, level);
}

/** The unfold: a rustle sliding up over 300 ms. */
export function unfoldSound(
  owner: Owner,
  output: AudioNode,
  random: Random,
  t: number,
  level: number,
): void {
  noiseBurst(owner, output, random, {
    at: t,
    length: AMBIENCE.unfoldRustleS,
    attack: 0.05,
    level,
    band: [700, 0.9],
    slideTo: 3000,
    pan: 0,
  });
}

/** A soft 120 Hz knock, 60 ms. */
function knock(owner: Owner, output: AudioNode, at: number, level: number): void {
  const tone = owner.source(owner.ctx.createOscillator());
  tone.frequency.value = 120;
  const env = gain(owner, 0);
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(level, at + 0.008);
  env.gain.linearRampToValueAtTime(0, at + 0.06);
  tone.connect(env).connect(output);
  tone.start(at);
  tone.stop(at + 0.08);
  owner.freeOnEnd(tone, [env]);
}

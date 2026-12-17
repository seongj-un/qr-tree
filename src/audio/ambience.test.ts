import { describe, expect, it } from 'vitest';
import {
  FakeAudioContext,
  FakeClock,
  FakeFilter,
  FakeGain,
  FakeOscillator,
  FakeShaper,
  type FakeNode,
  FakeVisibility,
} from '../testing/fake-audio';
import { SEASONS, type Season } from '../theme/seasons';
import { AMBIENCE, createAmbience } from './ambience';
import { CLIP } from './ceiling';
import { dB } from './graph';
import {
  AMBIENCE_PEAK,
  EFFECT_TRIM_DB,
  effectLevel,
  LEVELS,
  SEASON_TRIM_DB,
  seasonLevel,
} from './voices';

function setup(season: Season = 'spring') {
  const clock = new FakeClock();
  const visibility = new FakeVisibility();
  const contexts: FakeAudioContext[] = [];
  let seed = 12345;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const ambience = createAmbience({
    season,
    createContext: () => {
      const ctx = new FakeAudioContext(clock);
      contexts.push(ctx);
      return ctx as unknown as AudioContext;
    },
    scheduler: clock,
    random,
    visibility: visibility as unknown as Document,
  });
  const ctx = () => {
    const only = contexts[0];
    if (!only || contexts.length !== 1) throw new Error(`${contexts.length} contexts`);
    return only;
  };
  const master = () => {
    const masters = ctx().masters();
    if (masters.length !== 1) throw new Error(`${masters.length} master gains`);
    return masters[0] as FakeGain;
  };
  /** The ceiling in front of the master: input gain, WaveShaper, output gain. */
  const ceiling = () => {
    const shapers = ctx().nodes.filter((n): n is FakeShaper => n instanceof FakeShaper);
    const shaper = shapers.find((s) => s.outputs.size > 0);
    const input = ctx().nodes.find(
      (n): n is FakeGain => n instanceof FakeGain && shaper !== undefined && n.outputs.has(shaper),
    );
    const back = shaper && ([...shaper.outputs][0] as FakeGain | undefined);
    if (!shaper || !input || !back) throw new Error('no ceiling');
    return { input, shaper, back };
  };
  /** Season buses: gain nodes feeding the ceiling. */
  const buses = () =>
    ctx().nodes.filter(
      (n) => n instanceof FakeGain && n.outputs.has(ceiling().input),
    ) as FakeGain[];
  /** Nodes that stay while the sound is on: the master and the ceiling. */
  const shellNodes = (): FakeNode[] => {
    const { input, shaper, back } = ceiling();
    return [master(), input, shaper, back];
  };
  return { clock, visibility, contexts, ambience, ctx, master, buses, ceiling, shellNodes };
}

/**
 * Sum of |h[n]| of a Web Audio band-pass (RBJ cookbook, 0 dB peak): the most it can
 * raise the peak of any input.
 */
function bandpassL1(frequency: number, q: number, sampleRate: number): number {
  const w0 = (2 * Math.PI * frequency) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const [b0, b2, a1, a2] = [alpha / a0, -alpha / a0, (-2 * Math.cos(w0)) / a0, (1 - alpha) / a0];
  let [x1, x2, y1, y2, sum] = [0, 0, 0, 0, 0];
  for (let n = 0; n < 8192; n++) {
    const x = n === 0 ? 1 : 0;
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    sum += Math.abs(y);
  }
  return sum;
}

/** Let queued suspend/resume calls land (the fake applies them in microtasks). */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('ambience', () => {
  it('creates nothing and plays nothing until it is turned on', () => {
    const { ambience, contexts, clock } = setup();
    expect(ambience.enabled).toBe(false);
    ambience.setSeason('autumn');
    ambience.playFold();
    ambience.playUnfold();
    clock.advance(30_000);
    expect(contexts).toEqual([]);
    expect(clock.active).toBe(0);
  });

  it.each(SEASONS)(
    'fades %s in over 1.5 s and never sets the master above 0.25',
    async (season) => {
      const { ambience, ctx, master, clock } = setup(season);
      clock.advance(1000);
      ambience.setEnabled(true);
      await settle();
      expect(ctx().state).toBe('running');
      expect(master().gain.last()).toEqual({
        kind: 'linear',
        value: AMBIENCE.masterGain,
        time: 1 + AMBIENCE.fadeInS,
      });
      clock.advance(30_000);
      expect(master().gain.max()).toBeLessThanOrEqual(0.25);
      expect(ctx().live().length).toBeGreaterThan(3);
    },
  );

  it.each(SEASONS)(
    'fades %s out over 0.6 s, then leaves no nodes and no timers',
    async (season) => {
      const { ambience, ctx, master, clock } = setup(season);
      ambience.setEnabled(true);
      clock.advance(25_000);
      expect(clock.active).toBeGreaterThan(0);
      const gainNode = master();
      ambience.setEnabled(false);
      expect(gainNode.gain.last()).toEqual({ kind: 'linear', value: 0, time: 25.6 });
      clock.advance(650);
      expect(ctx().live()).toEqual([]);
      expect(clock.active).toBe(0);
      await settle();
      expect(ctx().state).toBe('suspended');
      clock.advance(30_000);
      expect(ctx().live()).toEqual([]);
    },
  );

  it('crossfades seasons over 2 s, then drops every node of the old season', () => {
    const { ambience, ctx, buses, ceiling, shellNodes, clock } = setup('spring');
    ambience.setEnabled(true);
    clock.advance(12_000);
    const [spring] = buses();
    const springNodes = new Set(
      ctx()
        .live()
        .filter((n) => !shellNodes().includes(n)),
    );
    expect(ceiling().back.gain.last()?.value).toBeCloseTo(
      (AMBIENCE_PEAK.spring * CLIP.range) / AMBIENCE.masterGain,
      12,
    );
    ambience.setSeason('autumn');
    // The autumn ceiling at once, so a press in the crossfade fits under 0.25.
    expect(ceiling().back.gain.last()).toEqual({
      kind: 'set',
      value: (AMBIENCE_PEAK.autumn * CLIP.range) / AMBIENCE.masterGain,
      time: 12,
    });
    const [, autumn] = buses();
    expect(spring?.gain.last()).toEqual({ kind: 'linear', value: 0, time: 14 });
    expect(autumn?.gain.last()).toEqual({
      kind: 'linear',
      value: seasonLevel('autumn'),
      time: 14,
    });
    clock.advance(2100);
    expect(buses()).toEqual([autumn]);
    expect(
      ctx()
        .live()
        .filter((n) => springNodes.has(n)),
    ).toEqual([]);
    clock.advance(10_000);
    expect(buses()).toEqual([autumn]);
  });

  it.each(['off', 'hidden'] as const)(
    'turned %s during a season crossfade, leaves no nodes and no timers',
    (how) => {
      const { ambience, ctx, visibility, clock } = setup('spring');
      ambience.setEnabled(true);
      clock.advance(12_000);
      ambience.setSeason('autumn');
      clock.advance(500);
      if (how === 'off') ambience.setEnabled(false);
      else visibility.set('hidden');
      clock.advance(650);
      expect(ctx().live()).toEqual([]);
      expect(clock.active).toBe(0);
    },
  );

  it('keeps one season after rapid changes', () => {
    const { ambience, buses, clock } = setup('spring');
    ambience.setEnabled(true);
    clock.advance(3000);
    ambience.setSeason('summer');
    clock.advance(100);
    ambience.setSeason('autumn');
    clock.advance(100);
    ambience.setSeason('spring');
    clock.advance(2100);
    expect(buses()).toHaveLength(1);
  });

  it('stops while the tab is hidden and fades back in when it is shown', async () => {
    const { ambience, ctx, master, visibility, clock } = setup('autumn');
    ambience.setEnabled(true);
    clock.advance(5000);
    visibility.set('hidden');
    expect(ctx().live()).toEqual([]);
    expect(clock.active).toBe(0);
    await settle();
    expect(ctx().state).toBe('suspended');
    clock.advance(60_000);
    expect(ctx().live()).toEqual([]);
    expect(clock.active).toBe(0);
    visibility.set('visible');
    await settle();
    expect(ctx().state).toBe('running');
    expect(master().gain.last()).toMatchObject({ value: 0.25, time: 65 + AMBIENCE.fadeInS });
    expect(clock.active).toBeGreaterThan(0);
  });

  it('keeps playing when hidden and shown again before the suspend lands', async () => {
    const { ambience, ctx, visibility, clock } = setup('summer');
    ambience.setEnabled(true);
    clock.advance(5000);
    await settle();
    visibility.set('hidden');
    // The suspend is still on its way: state reads "running" here.
    expect(ctx().state).toBe('running');
    visibility.set('visible');
    await settle();
    expect(ctx().state).toBe('running');
    expect(ctx().masters()).toHaveLength(1);
  });

  it('keeps playing when turned on again right after the fade-out ends', async () => {
    const { ambience, ctx, clock } = setup('spring');
    ambience.setEnabled(true);
    clock.advance(5000);
    await settle();
    ambience.setEnabled(false);
    clock.advance(650);
    ambience.setEnabled(true);
    await settle();
    expect(ctx().state).toBe('running');
    expect(ctx().masters()).toHaveLength(1);
  });

  it('does not start while hidden, and starts when shown if it was turned on', async () => {
    const { ambience, contexts, visibility, clock, ctx } = setup();
    visibility.set('hidden');
    ambience.setEnabled(true);
    expect(contexts).toEqual([]);
    visibility.set('visible');
    clock.advance(100);
    await settle();
    expect(ctx().state).toBe('running');
  });

  it('turned on again during the fade-out keeps one graph and the birds come back', () => {
    const { ambience, ctx, master, clock } = setup('spring');
    ambience.setEnabled(true);
    clock.advance(4000);
    ambience.setEnabled(false);
    clock.advance(300);
    ambience.setEnabled(true);
    expect(master().gain.last()).toMatchObject({ value: 0.25 });
    const before = ctx().nodes.length;
    clock.advance(20_000);
    const chirps = ctx()
      .nodes.slice(before)
      .filter((n) => n instanceof FakeOscillator && n.frequency.events.length > 0);
    expect(chirps.length).toBeGreaterThan(0);
    expect(ctx().masters()).toHaveLength(1);
  });

  it('plays the fold and unfold sounds only while on, and frees them afterwards', () => {
    const { ambience, ctx, master, contexts, clock } = setup();
    ambience.playFold();
    expect(contexts).toEqual([]);
    ambience.setEnabled(true);
    clock.advance(2000);
    const before = new Set(ctx().nodes);
    ambience.playFold();
    const made = ctx().nodes.filter((n) => !before.has(n));
    const rustle = made.find((n): n is FakeFilter => n instanceof FakeFilter);
    expect(rustle?.frequency.events).toEqual([
      { kind: 'set', value: 3000, time: 2 },
      { kind: 'exp', value: 700, time: 2 + AMBIENCE.foldRustleS },
    ]);
    const knock = made.find((n): n is FakeOscillator => n instanceof FakeOscillator);
    expect(knock?.frequency.value).toBe(120);
    expect(knock?.startedAt).toBeCloseTo(2 + AMBIENCE.foldKnockAtS, 9);
    // The design level with the effect trim, not the ambience trim (spring here).
    const level = effectLevel('spring');
    expect(level).toBeCloseTo(dB(-28 + EFFECT_TRIM_DB.spring), 12);
    for (const node of made) {
      if (node instanceof FakeGain) expect(node.gain.max()).toBeLessThanOrEqual(level + 1e-9);
    }
    expect(made.some((n) => n instanceof FakeGain && Math.abs(n.gain.max() - level) < 1e-9)).toBe(
      true,
    );
    expect(made.some((n) => n.outputs.has(master()))).toBe(true);
    clock.advance(1000);
    expect(made.filter((n) => n.outputs.size > 0)).toEqual([]);
  });

  it('chirps in spring: 2.8 to 4.2 kHz at -28 dB, a burst every 5-11 s', () => {
    const { ambience, ctx, clock } = setup('spring');
    ambience.setEnabled(true);
    clock.advance(60_000);
    const chirps = ctx().nodes.filter(
      (n): n is FakeOscillator => n instanceof FakeOscillator && n.frequency.events.length === 2,
    );
    for (const chirp of chirps) {
      const [from, to] = chirp.frequency.events;
      expect(from).toMatchObject({ kind: 'set', value: 2800 });
      expect(to).toMatchObject({ kind: 'exp', value: 4200 });
      const length = (to?.time ?? 0) - (from?.time ?? 0);
      expect(length).toBeGreaterThanOrEqual(0.06);
      expect(length).toBeLessThanOrEqual(0.14);
    }
    // 60 s at one burst per 5-11 s, 2-4 chirps each.
    expect(chirps.length).toBeGreaterThanOrEqual(5 * 2);
    expect(chirps.length).toBeLessThanOrEqual(13 * 4);
    const envelopes = ctx().nodes.filter(
      (n): n is FakeGain => n instanceof FakeGain && n.gain.max() === LEVELS.springBird,
    );
    expect(envelopes.length).toBe(chirps.length);
  });

  it('dispose closes the context, stops listening and ignores later calls', () => {
    const { ambience, ctx, visibility, clock } = setup();
    ambience.setEnabled(true);
    clock.advance(5000);
    ambience.dispose();
    expect(ctx().state).toBe('closed');
    expect(ctx().live()).toEqual([]);
    expect(clock.active).toBe(0);
    expect(visibility.listenerCount).toBe(0);
    ambience.setEnabled(true);
    ambience.playFold();
    expect(ctx().live()).toEqual([]);
  });

  it('uses the levels from the design', () => {
    // Version 6 starting values: spring wind -25 dB, birds -28, summer floor -27, leaves -34.
    expect(LEVELS.springWind).toBeCloseTo(0.0562, 4);
    expect(LEVELS.springBird).toBeCloseTo(0.0398, 4);
    expect(LEVELS.summerFloor).toBeCloseTo(0.0447, 4);
    expect(LEVELS.summerLeaves).toBeCloseTo(0.02, 4);
    expect(LEVELS.summerInsects).toBeCloseTo(0.0158, 4);
    expect(LEVELS.autumnDrop).toBeCloseTo(0.02, 4);
    expect(AMBIENCE).toMatchObject({
      masterGain: 0.25,
      fadeInS: 1.5,
      fadeOutS: 0.6,
      crossfadeS: 2,
      foldRustleS: 0.26,
      foldKnockAtS: 0.264,
      unfoldRustleS: 0.3,
    });
  });

  /**
   * The loudest moment a press can make: the season's ambience peak (measured) plus the
   * effect at its own peak. The knock is a full-scale sine; the rustle is white noise of
   * amplitude 0.5 through a band-pass, so it peaks at most 0.5 x the filter's L1 gain.
   */
  it.each(SEASONS)(
    '%s: ambience peak plus a fold or unfold sound stays at or under 0.25',
    (season) => {
      const { ambience, ctx, master, clock } = setup(season);
      ambience.setEnabled(true);
      clock.advance(3000);
      const before = new Set(ctx().nodes);
      ambience.playFold();
      ambience.playUnfold();
      const envelopes = ctx()
        .nodes.filter((n): n is FakeGain => n instanceof FakeGain && !before.has(n))
        .map((n) => n.gain.max());
      const level = Math.max(...envelopes);
      expect(level).toBeCloseTo(effectLevel(season), 12);

      const rustle = Math.max(
        ...[44_100, 48_000].flatMap((rate) =>
          [700, 1200, 2000, 3000].map((frequency) => 0.5 * bandpassL1(frequency, 0.9, rate)),
        ),
      );
      const effectPeak = master().gain.max() * level * Math.max(1, rustle);
      expect(AMBIENCE_PEAK[season] + effectPeak).toBeLessThanOrEqual(0.25);
    },
  );

  it('raises each season bus by its measured trim, and only the bus', async () => {
    expect(SEASON_TRIM_DB).toEqual({ spring: 21, summer: 24, autumn: 26 });
    for (const season of SEASONS) {
      const { ambience, buses, master, clock } = setup(season);
      ambience.setEnabled(true);
      clock.advance(3000);
      const [bus] = buses();
      expect(bus?.gain.value).toBeCloseTo(seasonLevel(season), 9);
      expect(master().gain.max()).toBeLessThanOrEqual(0.25);
    }
  });
});

/**
 * Small building blocks for the ambience graph, and the bookkeeping that lets the
 * ambience prove nothing is left behind: every node and timer a voice makes is
 * registered with its Owner and released by `owner.release()`.
 */

export const dB = (decibels: number): number => 10 ** (decibels / 20);

/** Exponential ramps cannot reach 0; this is inaudible. */
export const SILENT = 0.0001;

export interface Scheduler {
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

export const browserScheduler: Scheduler = {
  setTimeout: (callback, ms) => window.setTimeout(callback, ms),
  clearTimeout: (id) => window.clearTimeout(id),
};

export type Random = () => number;

/** Everything one voice (or one sound effect) created, so it can all be let go at once. */
export class Owner {
  private readonly nodes = new Set<AudioNode>();
  private readonly sources = new Set<AudioScheduledSourceNode>();
  private readonly timers = new Set<number>();
  private released = false;

  constructor(
    readonly ctx: BaseAudioContext,
    private readonly scheduler: Scheduler,
  ) {}

  get isReleased(): boolean {
    return this.released;
  }

  node<T extends AudioNode>(node: T): T {
    this.nodes.add(node);
    return node;
  }

  /** A source that is started now or later; it frees itself when it ends. */
  source<T extends AudioScheduledSourceNode>(source: T): T {
    this.node(source);
    this.sources.add(source);
    return source;
  }

  /** Free a one-shot group once its last source has ended. */
  freeOnEnd(source: AudioScheduledSourceNode, nodes: readonly AudioNode[]): void {
    source.onended = () => {
      this.sources.delete(source);
      for (const node of [source, ...nodes]) {
        node.disconnect();
        this.nodes.delete(node);
      }
    };
  }

  after(ms: number, callback: () => void): void {
    if (this.released) return;
    const id = this.scheduler.setTimeout(() => {
      this.timers.delete(id);
      if (!this.released) callback();
    }, ms);
    this.timers.add(id);
  }

  /** Stop scheduling new events; sounds already playing go on until release(). */
  stopTimers(): void {
    for (const id of this.timers) this.scheduler.clearTimeout(id);
    this.timers.clear();
  }

  release(): void {
    this.released = true;
    this.stopTimers();
    for (const source of this.sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Never started: nothing to stop.
      }
    }
    for (const node of this.nodes) node.disconnect();
    this.sources.clear();
    this.nodes.clear();
  }

  get counts(): { nodes: number; timers: number } {
    return { nodes: this.nodes.size, timers: this.timers.size };
  }
}

/** Seconds of noise, made once per context and kind, looped by every user. */
const noiseCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

export function noiseBuffer(
  ctx: BaseAudioContext,
  kind: 'white' | 'pink',
  random: Random,
): AudioBuffer {
  let byKind = noiseCache.get(ctx);
  if (!byKind) {
    byKind = new Map();
    noiseCache.set(ctx, byKind);
  }
  const cached = byKind.get(kind);
  if (cached) return cached;
  const length = Math.round(ctx.sampleRate * 4);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Pink: Paul Kellet's economy filter over white noise (about -3 dB per octave).
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = random() * 2 - 1;
    if (kind === 'white') {
      data[i] = white * 0.5;
      continue;
    }
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
  }
  byKind.set(kind, buffer);
  return buffer;
}

/** A looping noise source, started at a random point so layers do not line up. */
export function loopNoise(
  owner: Owner,
  kind: 'white' | 'pink',
  random: Random,
): AudioBufferSourceNode {
  const source = owner.source(owner.ctx.createBufferSource());
  source.buffer = noiseBuffer(owner.ctx, kind, random);
  source.loop = true;
  source.start(owner.ctx.currentTime, random() * 4);
  return source;
}

export function filter(
  owner: Owner,
  type: BiquadFilterType,
  frequency: number,
  q = Math.SQRT1_2,
): BiquadFilterNode {
  const node = owner.node(owner.ctx.createBiquadFilter());
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  return node;
}

export function gain(owner: Owner, value: number): GainNode {
  const node = owner.node(owner.ctx.createGain());
  node.gain.value = value;
  return node;
}

/** Sway `param` by ±depth around its value with a sine at `hz`. */
export function sway(owner: Owner, param: AudioParam, hz: number, depth: number): void {
  const lfo = owner.source(owner.ctx.createOscillator());
  lfo.frequency.value = hz;
  const amount = gain(owner, depth);
  lfo.connect(amount).connect(param);
  lfo.start(owner.ctx.currentTime);
}

export function chain(...nodes: AudioNode[]): AudioNode {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i]?.connect(nodes[i + 1] as AudioNode);
  return nodes[nodes.length - 1] as AudioNode;
}

export const between = (random: Random, min: number, max: number): number =>
  min + (max - min) * random();

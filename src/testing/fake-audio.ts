/**
 * A Web Audio stand-in for unit tests: records connections and automation, throws
 * where the real API throws (exponential ramp to 0, a source started twice), and
 * shares one virtual clock with the timers.
 */

type Event = { kind: 'set' | 'linear' | 'exp' | 'target'; value: number; time: number };

export class FakeParam {
  events: Event[] = [];
  inputs = 0;
  constructor(public value: number) {}

  private add(kind: Event['kind'], value: number, time: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(time) || time < 0) {
      throw new RangeError(`bad automation ${kind} ${value} @ ${time}`);
    }
    this.events.push({ kind, value, time });
    return this;
  }
  setValueAtTime(value: number, time: number) {
    return this.add('set', value, time);
  }
  linearRampToValueAtTime(value: number, time: number) {
    return this.add('linear', value, time);
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    if (value <= 0) throw new RangeError('exponential ramp to a value <= 0');
    return this.add('exp', value, time);
  }
  setTargetAtTime(value: number, time: number) {
    return this.add('target', value, time);
  }
  cancelScheduledValues(time: number) {
    this.events = this.events.filter((e) => e.time < time);
    return this;
  }
  /** The largest value this param is ever set or ramped to. */
  max(): number {
    return Math.max(this.value, ...this.events.map((e) => e.value));
  }
  last(): Event | undefined {
    return this.events.at(-1);
  }
}

export class FakeNode {
  readonly outputs = new Set<FakeNode | FakeParam>();
  constructor(
    readonly ctx: FakeAudioContext,
    readonly kind: string,
  ) {
    ctx.nodes.push(this);
  }
  connect<T extends FakeNode | FakeParam>(destination: T): T {
    this.outputs.add(destination);
    if (destination instanceof FakeParam) destination.inputs++;
    return destination;
  }
  disconnect(): void {
    for (const out of this.outputs) if (out instanceof FakeParam) out.inputs--;
    this.outputs.clear();
  }
}

export class FakeGain extends FakeNode {
  gain = new FakeParam(1);
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'gain');
  }
}

export class FakeFilter extends FakeNode {
  type = 'lowpass';
  frequency = new FakeParam(350);
  Q = new FakeParam(1);
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'filter');
  }
}

export class FakePanner extends FakeNode {
  pan = new FakeParam(0);
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'panner');
  }
}

export class FakeShaper extends FakeNode {
  curve: Float32Array | null = null;
  oversample: OverSampleType = 'none';
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'shaper');
  }
}

export class FakeSource extends FakeNode {
  startedAt: number | undefined;
  stoppedAt: number | undefined;
  ended = false;
  onended: (() => void) | null = null;
  start(time = 0): void {
    if (this.startedAt !== undefined) throw new Error('InvalidStateError: started twice');
    if (time < 0) throw new RangeError('negative start time');
    this.startedAt = time;
  }
  stop(time = this.ctx.currentTime): void {
    if (this.startedAt === undefined) throw new Error('InvalidStateError: not started');
    this.stoppedAt = time;
  }
  get running(): boolean {
    return this.startedAt !== undefined && !this.ended;
  }
}

export class FakeOscillator extends FakeSource {
  frequency = new FakeParam(440);
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'oscillator');
  }
}

export class FakeBufferSource extends FakeSource {
  buffer: unknown = null;
  loop = false;
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'buffer');
  }
}

export class FakeAudioContext {
  readonly nodes: FakeNode[] = [];
  readonly destination: FakeNode;
  readonly sampleRate = 8000;
  state: 'suspended' | 'running' | 'closed' = 'suspended';

  constructor(private readonly clock: FakeClock) {
    this.destination = new FakeNode(this, 'destination');
    clock.contexts.push(this);
  }

  get currentTime(): number {
    return this.clock.now / 1000;
  }

  createGain() {
    return new FakeGain(this);
  }
  createBiquadFilter() {
    return new FakeFilter(this);
  }
  createWaveShaper() {
    return new FakeShaper(this);
  }
  createStereoPanner() {
    return new FakePanner(this);
  }
  createOscillator() {
    return new FakeOscillator(this);
  }
  createBufferSource() {
    return new FakeBufferSource(this);
  }
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { length, getChannelData: () => data };
  }
  /**
   * As in the Web Audio spec, suspend() and resume() only queue a control message: the
   * state changes later (here, in a microtask), in call order, so the last call wins.
   * Code that reads `state` right after one of them sees the old value.
   */
  private pending: Promise<void> = Promise.resolve();
  private change(state: 'suspended' | 'running'): Promise<void> {
    this.pending = this.pending.then(() => {
      if (this.state !== 'closed') this.state = state;
    });
    return this.pending;
  }
  resume() {
    return this.change('running');
  }
  suspend() {
    return this.change('suspended');
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }

  /** Fire `ended` for sources whose stop time has passed. */
  tick(): void {
    for (const node of this.nodes) {
      if (!(node instanceof FakeSource) || node.ended) continue;
      if (node.stoppedAt !== undefined && node.stoppedAt <= this.currentTime) {
        node.ended = true;
        node.onended?.();
      }
    }
  }

  /** Nodes still wired into the graph or still sounding (the destination excluded). */
  live(): FakeNode[] {
    return this.nodes.filter(
      (n) =>
        n !== this.destination &&
        (n.outputs.size > 0 || (n instanceof FakeSource && n.running && n.stoppedAt === undefined)),
    );
  }

  /** Gain nodes feeding the speakers directly: the master gain. */
  masters(): FakeGain[] {
    return this.nodes.filter(
      (n): n is FakeGain => n instanceof FakeGain && n.outputs.has(this.destination),
    );
  }
}

/** Virtual time for timers and audio together. */
export class FakeClock {
  now = 0;
  readonly contexts: FakeAudioContext[] = [];
  private readonly timers = new Map<number, { at: number; callback: () => void }>();
  private nextId = 1;

  setTimeout = (callback: () => void, ms: number): number => {
    const id = this.nextId++;
    this.timers.set(id, { at: this.now + Math.max(0, ms), callback });
    return id;
  };

  clearTimeout = (id: number): void => {
    this.timers.delete(id);
  };

  get active(): number {
    return this.timers.size;
  }

  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      let due: [number, { at: number; callback: () => void }] | undefined;
      for (const entry of this.timers) {
        if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry;
      }
      if (!due) break;
      this.now = due[1].at;
      this.timers.delete(due[0]);
      for (const ctx of this.contexts) ctx.tick();
      due[1].callback();
    }
    this.now = end;
    for (const ctx of this.contexts) ctx.tick();
  }
}

export class FakeVisibility {
  visibilityState: DocumentVisibilityState = 'visible';
  private readonly listeners = new Set<() => void>();
  addEventListener(_type: string, listener: () => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: string, listener: () => void): void {
    this.listeners.delete(listener);
  }
  get listenerCount(): number {
    return this.listeners.size;
  }
  set(state: DocumentVisibilityState): void {
    this.visibilityState = state;
    for (const listener of this.listeners) listener();
  }
}

/**
 * A small offline Web Audio renderer for Node tests, so loudness can be measured without
 * a browser. It covers what the ambience uses: gain, biquad low-, high- and band-pass,
 * stereo panner, sine oscillator, buffer source (looping or not), AudioParam automation
 * (set, linear and exponential ramps, cancel) and params driven by other nodes (LFOs).
 * It renders in 128-frame blocks like a browser and follows the Web Audio spec:
 * - biquad: Audio EQ Cookbook, with Q in dB for low- and high-pass (as Chromium does)
 * - stereo panner: equal power, mono and stereo input
 * - mixing: inputs summed, mono up-mixed to stereo as L = R = M (speakers)
 * Timers set through `ctx.scheduler` fire at block boundaries on the render clock, so
 * random birds and drops land where they would in a browser.
 */
import type { Scheduler } from '../audio/graph';

const BLOCK = 128;

type Channels = Float32Array[];

interface ParamEvent {
  kind: 'set' | 'linear' | 'exponential';
  value: number;
  time: number;
  /** When it was scheduled: the start of a ramp with no event before it. */
  at: number;
}

export class OfflineParam {
  readonly inputs = new Set<OfflineNode>();
  private events: ParamEvent[] = [];
  private readonly buffer = new Float32Array(BLOCK);

  constructor(
    private readonly ctx: OfflineContext,
    private intrinsic: number,
    private readonly min = -Infinity,
    private readonly max = Infinity,
  ) {}

  get value(): number {
    return this.valueAt(this.ctx.currentTime);
  }

  set value(value: number) {
    if (this.events.length === 0) this.intrinsic = value;
    else this.setValueAtTime(value, this.ctx.currentTime);
  }

  setValueAtTime(value: number, time: number): this {
    return this.insert('set', value, time);
  }

  linearRampToValueAtTime(value: number, time: number): this {
    return this.insert('linear', value, time);
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    if (value === 0) throw new RangeError('exponential ramp to 0');
    return this.insert('exponential', value, time);
  }

  cancelScheduledValues(time: number): this {
    this.events = this.events.filter((e) => e.time < time);
    return this;
  }

  private insert(kind: ParamEvent['kind'], value: number, time: number): this {
    const event = { kind, value, time, at: this.ctx.currentTime };
    // After every event at the same time or earlier, so equal times keep call order.
    let i = this.events.length;
    while (i > 0 && (this.events[i - 1] as ParamEvent).time > time) i--;
    this.events.splice(i, 0, event);
    return this;
  }

  /** The automation value at `time`, before inputs from other nodes are added. */
  valueAt(time: number): number {
    let value = this.intrinsic;
    let from = -Infinity;
    for (const e of this.events) {
      if (e.time <= time) {
        value = e.value;
        from = e.time;
        continue;
      }
      const start = Number.isFinite(from) ? from : e.at;
      if (e.kind === 'set' || e.time <= start) return value;
      const p = Math.min(1, Math.max(0, (time - start) / (e.time - start)));
      if (e.kind === 'linear') return value + (e.value - value) * p;
      // An exponential ramp from 0 or across 0 holds the previous value (spec).
      if (value === 0 || value * e.value < 0) return value;
      return value * (e.value / value) ** p;
    }
    return value;
  }

  /** Values for one block: automation plus every connected node, mixed to mono. */
  values(block: number): Float32Array {
    const { sampleRate } = this.ctx;
    const t0 = (block * BLOCK) / sampleRate;
    const t1 = ((block + 1) * BLOCK) / sampleRate;
    const changes = this.events.some((e) => e.time > t0 - 1 / sampleRate && e.time <= t1);
    const following = this.events.find((e) => e.time > t0);
    if (!changes && (!following || following.kind === 'set')) {
      this.buffer.fill(this.valueAt(t0));
    } else {
      for (let i = 0; i < BLOCK; i++) this.buffer[i] = this.valueAt(t0 + i / sampleRate);
    }
    for (const input of this.inputs) {
      const channels = input.pull(block);
      const scale = 1 / channels.length;
      for (const channel of channels) {
        for (let i = 0; i < BLOCK; i++) {
          this.buffer[i] = (this.buffer[i] as number) + (channel[i] as number) * scale;
        }
      }
    }
    if (Number.isFinite(this.min) || Number.isFinite(this.max)) {
      for (let i = 0; i < BLOCK; i++) {
        this.buffer[i] = Math.min(this.max, Math.max(this.min, this.buffer[i] as number));
      }
    }
    return this.buffer;
  }
}

export abstract class OfflineNode {
  readonly inputs = new Set<OfflineNode>();
  readonly outputs = new Set<OfflineNode | OfflineParam>();
  private cachedBlock = -1;
  private cached: Channels = [];

  constructor(readonly ctx: OfflineContext) {}

  connect<T extends OfflineNode | OfflineParam>(destination: T): T {
    this.outputs.add(destination);
    destination.inputs.add(this);
    return destination;
  }

  disconnect(): void {
    for (const output of this.outputs) output.inputs.delete(this);
    this.outputs.clear();
  }

  pull(block: number): Channels {
    if (this.cachedBlock !== block) {
      this.cached = this.process(block);
      this.cachedBlock = block;
    }
    return this.cached;
  }

  /** Inputs summed, mono up-mixed to stereo when any input is stereo. */
  protected mix(block: number): Channels {
    const pulled = [...this.inputs].map((input) => input.pull(block));
    const count = Math.max(1, ...pulled.map((c) => c.length));
    const out = Array.from({ length: count }, () => new Float32Array(BLOCK));
    for (const channels of pulled) {
      for (let c = 0; c < count; c++) {
        const source = channels.length === 1 ? channels[0] : channels[c];
        if (!source) continue;
        const target = out[c] as Float32Array;
        for (let i = 0; i < BLOCK; i++) target[i] = (target[i] as number) + (source[i] as number);
      }
    }
    return out;
  }

  protected abstract process(block: number): Channels;
}

export class OfflineGain extends OfflineNode {
  readonly gain = new OfflineParam(this.ctx, 1);

  protected process(block: number): Channels {
    const channels = this.mix(block);
    const gain = this.gain.values(block);
    for (const channel of channels) {
      for (let i = 0; i < BLOCK; i++) channel[i] = (channel[i] as number) * (gain[i] as number);
    }
    return channels;
  }
}

export class OfflineBiquad extends OfflineNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new OfflineParam(this.ctx, 350, 0, this.ctx.sampleRate / 2);
  readonly Q = new OfflineParam(this.ctx, 1);
  /** x1, x2, y1, y2 per channel. */
  private readonly state: Float64Array[] = [];

  protected process(block: number): Channels {
    const channels = this.mix(block);
    const frequency = this.frequency.values(block);
    const q = this.Q.values(block);
    while (this.state.length < channels.length) this.state.push(new Float64Array(4));
    let last = NaN;
    let lastQ = NaN;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let a1 = 0;
    let a2 = 0;
    for (let i = 0; i < BLOCK; i++) {
      const f = frequency[i] as number;
      const qi = q[i] as number;
      if (f !== last || qi !== lastQ) {
        [b0, b1, b2, a1, a2] = this.coefficients(f, qi);
        last = f;
        lastQ = qi;
      }
      channels.forEach((channel, c) => {
        const s = this.state[c] as Float64Array;
        const x = channel[i] as number;
        const y =
          b0 * x +
          b1 * (s[0] as number) +
          b2 * (s[1] as number) -
          a1 * (s[2] as number) -
          a2 * (s[3] as number);
        s[1] = s[0] as number;
        s[0] = x;
        s[3] = s[2] as number;
        s[2] = y;
        channel[i] = y;
      });
    }
    return channels;
  }

  /** Normalized b0, b1, b2, a1, a2 (a0 = 1). */
  private coefficients(frequency: number, q: number): [number, number, number, number, number] {
    const w0 = (2 * Math.PI * frequency) / this.ctx.sampleRate;
    const cos = Math.cos(w0);
    const sin = Math.sin(w0);
    let b0: number;
    let b1: number;
    let b2: number;
    let alpha: number;
    if (this.type === 'bandpass') {
      alpha = sin / (2 * q);
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
    } else if (this.type === 'lowpass' || this.type === 'highpass') {
      alpha = sin / (2 * 10 ** (q / 20));
      const sign = this.type === 'lowpass' ? -1 : 1;
      b0 = (1 + sign * cos) / 2;
      b1 = this.type === 'lowpass' ? 1 - cos : -(1 + cos);
      b2 = b0;
    } else {
      throw new Error(`filter type ${this.type} is not modelled`);
    }
    const a0 = 1 + alpha;
    return [b0 / a0, b1 / a0, b2 / a0, (-2 * cos) / a0, (1 - alpha) / a0];
  }
}

export class OfflinePanner extends OfflineNode {
  readonly pan = new OfflineParam(this.ctx, 0, -1, 1);

  protected process(block: number): Channels {
    const input = this.mix(block);
    const pan = this.pan.values(block);
    const left = new Float32Array(BLOCK);
    const right = new Float32Array(BLOCK);
    for (let i = 0; i < BLOCK; i++) {
      const p = pan[i] as number;
      if (input.length === 1) {
        const x = (p + 1) / 2;
        const m = (input[0] as Float32Array)[i] as number;
        left[i] = m * Math.cos((x * Math.PI) / 2);
        right[i] = m * Math.sin((x * Math.PI) / 2);
      } else {
        const l = (input[0] as Float32Array)[i] as number;
        const r = (input[1] as Float32Array)[i] as number;
        if (p <= 0) {
          const x = p + 1;
          left[i] = l + r * Math.cos((x * Math.PI) / 2);
          right[i] = r * Math.sin((x * Math.PI) / 2);
        } else {
          left[i] = l * Math.cos((p * Math.PI) / 2);
          right[i] = r + l * Math.sin((p * Math.PI) / 2);
        }
      }
    }
    return [left, right];
  }
}

/** WaveShaper without oversampling: linear interpolation over the curve (spec). */
export class OfflineShaper extends OfflineNode {
  curve: Float32Array | null = null;
  oversample: OverSampleType = 'none';
  /** Sees every input block before shaping (tests measure what the curve receives). */
  probe: ((input: Channels) => void) | null = null;

  protected process(block: number): Channels {
    const channels = this.mix(block);
    this.probe?.(channels);
    const curve = this.curve;
    if (!curve) return channels;
    if (this.oversample !== 'none') throw new Error('oversampling is not modelled');
    const last = curve.length - 1;
    for (const channel of channels) {
      for (let i = 0; i < BLOCK; i++) {
        const v = (last / 2) * ((channel[i] as number) + 1);
        if (v <= 0) channel[i] = curve[0] as number;
        else if (v >= last) channel[i] = curve[last] as number;
        else {
          const k = Math.floor(v);
          const f = v - k;
          channel[i] = (1 - f) * (curve[k] as number) + f * (curve[k + 1] as number);
        }
      }
    }
    return channels;
  }
}

abstract class OfflineSource extends OfflineNode {
  onended: (() => void) | null = null;
  startTime: number | null = null;
  stopTime = Infinity;
  ended = false;

  start(when = 0): void {
    if (this.startTime !== null) throw new Error('started twice');
    this.startTime = Math.max(when, this.ctx.currentTime);
    this.ctx.sources.add(this);
  }

  stop(when = this.ctx.currentTime): void {
    if (this.startTime === null) throw new Error('stop before start');
    this.stopTime = Math.max(when, this.ctx.currentTime);
  }

  /** When it stops by itself (a buffer that does not loop). */
  protected naturalEnd(): number {
    return Infinity;
  }

  /** Called after each block: fire `ended` once the source is past its end. */
  checkEnded(now: number): void {
    if (this.ended || this.startTime === null) return;
    if (Math.min(this.stopTime, this.naturalEnd()) <= now) {
      this.ended = true;
      this.ctx.sources.delete(this);
      this.onended?.();
    }
  }

  /** Whether frame time t plays. */
  protected playing(t: number): boolean {
    return this.startTime !== null && t >= this.startTime && t < this.stopTime;
  }
}

export class OfflineOscillator extends OfflineSource {
  type: OscillatorType = 'sine';
  readonly frequency = new OfflineParam(this.ctx, 440);
  private phase = 0;

  protected process(block: number): Channels {
    const out = new Float32Array(BLOCK);
    const frequency = this.frequency.values(block);
    const { sampleRate } = this.ctx;
    for (let i = 0; i < BLOCK; i++) {
      const t = (block * BLOCK + i) / sampleRate;
      if (!this.playing(t)) continue;
      out[i] = Math.sin(this.phase);
      this.phase += (2 * Math.PI * (frequency[i] as number)) / sampleRate;
      if (this.phase > 2 * Math.PI) this.phase -= 2 * Math.PI;
    }
    return [out];
  }
}

export interface OfflineBuffer {
  readonly length: number;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export class OfflineBufferSource extends OfflineSource {
  buffer: OfflineBuffer | null = null;
  loop = false;
  private position = 0;

  override start(when = 0, offset = 0): void {
    super.start(when);
    this.position = Math.round(offset * this.ctx.sampleRate);
  }

  protected override naturalEnd(): number {
    if (this.loop || !this.buffer || this.startTime === null) return Infinity;
    return this.startTime + (this.buffer.length - this.position) / this.ctx.sampleRate;
  }

  protected process(block: number): Channels {
    const out = new Float32Array(BLOCK);
    const data = this.buffer?.getChannelData(0);
    if (!data) return [out];
    const { sampleRate } = this.ctx;
    for (let i = 0; i < BLOCK; i++) {
      const t = (block * BLOCK + i) / sampleRate;
      if (!this.playing(t)) continue;
      if (this.position >= data.length) {
        if (!this.loop) break;
        this.position = 0;
      }
      out[i] = data[this.position] as number;
      this.position++;
    }
    return [out];
  }
}

class OfflineDestination extends OfflineNode {
  protected process(block: number): Channels {
    const channels = this.mix(block);
    return channels.length === 2
      ? channels
      : [channels[0] as Float32Array, channels[0] as Float32Array];
  }
}

interface Timer {
  id: number;
  due: number;
  callback: () => void;
}

export class OfflineContext {
  currentTime = 0;
  state: AudioContextState = 'running';
  readonly destination: OfflineNode;
  readonly sources = new Set<OfflineSource>();
  private block = 0;
  private timers: Timer[] = [];
  private nextTimer = 1;

  /** setTimeout on the render clock. */
  readonly scheduler: Scheduler = {
    setTimeout: (callback, ms) => {
      const id = this.nextTimer++;
      this.timers.push({ id, due: this.currentTime + ms / 1000, callback });
      return id;
    },
    clearTimeout: (id) => {
      this.timers = this.timers.filter((t) => t.id !== id);
    },
  };

  constructor(readonly sampleRate = 44_100) {
    this.destination = new OfflineDestination(this);
  }

  createGain(): OfflineGain {
    return new OfflineGain(this);
  }

  createBiquadFilter(): OfflineBiquad {
    return new OfflineBiquad(this);
  }

  createStereoPanner(): OfflinePanner {
    return new OfflinePanner(this);
  }

  readonly shapers: OfflineShaper[] = [];

  createWaveShaper(): OfflineShaper {
    const shaper = new OfflineShaper(this);
    this.shapers.push(shaper);
    return shaper;
  }

  createOscillator(): OfflineOscillator {
    return new OfflineOscillator(this);
  }

  createBufferSource(): OfflineBufferSource {
    return new OfflineBufferSource(this);
  }

  createBuffer(numberOfChannels: number, length: number, sampleRate: number): OfflineBuffer {
    const data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
    return {
      length,
      sampleRate,
      numberOfChannels,
      getChannelData: (channel) => {
        const found = data[channel];
        if (!found) throw new RangeError(`no channel ${channel}`);
        return found;
      },
    };
  }

  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.state = 'suspended';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }

  /** Render `seconds` more; `onBlock` gets the left and right output of every block. */
  render(seconds: number, onBlock: (left: Float32Array, right: Float32Array) => void): void {
    const blocks = Math.ceil((seconds * this.sampleRate) / BLOCK);
    for (let n = 0; n < blocks; n++) {
      this.fireTimers();
      const [left, right] = this.destination.pull(this.block) as [Float32Array, Float32Array];
      onBlock(left, right);
      this.block++;
      this.currentTime = (this.block * BLOCK) / this.sampleRate;
      for (const source of [...this.sources]) source.checkEnded(this.currentTime);
    }
  }

  private fireTimers(): void {
    for (;;) {
      const due = this.timers
        .filter((t) => t.due <= this.currentTime)
        .sort((a, b) => a.due - b.due || a.id - b.id)[0];
      if (!due) return;
      this.timers = this.timers.filter((t) => t !== due);
      due.callback();
    }
  }

  get pendingTimers(): number {
    return this.timers.length;
  }
}

export interface Loudness {
  /** RMS over both channels, dBFS. */
  rmsDb: number;
  /** Highest absolute sample per channel. */
  peakLeft: number;
  peakRight: number;
}

/** Measure what `render` produces after `skipS` seconds, over `seconds`. */
export function measure(
  ctx: OfflineContext,
  skipS: number,
  seconds: number,
  onSecond?: (t: number) => void,
): Loudness {
  ctx.render(skipS, () => undefined);
  let sum = 0;
  let count = 0;
  let peakLeft = 0;
  let peakRight = 0;
  for (let s = 0; s < seconds; s++) {
    onSecond?.(s);
    ctx.render(1, (left, right) => {
      for (let i = 0; i < left.length; i++) {
        const l = left[i] as number;
        const r = right[i] as number;
        sum += l * l + r * r;
        count += 2;
        if (Math.abs(l) > peakLeft) peakLeft = Math.abs(l);
        if (Math.abs(r) > peakRight) peakRight = Math.abs(r);
      }
    });
  }
  return { rmsDb: 10 * Math.log10(sum / count), peakLeft, peakRight };
}

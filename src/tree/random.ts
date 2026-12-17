/**
 * Deterministic randomness for tree generation. Everything here is pure: the same
 * link gives the same numbers in every browser and in Node.
 */

const encoder = new TextEncoder();

/** 32-bit integer finalizer (murmur3 fmix32). */
function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Four 32-bit words from the UTF-8 bytes of `text`, each lane with its own multiplier. */
export function hashString(text: string): [number, number, number, number] {
  const bytes = encoder.encode(text);
  let h1 = 0x9e3779b9 ^ bytes.length;
  let h2 = 0x7f4a7c15;
  let h3 = 0x94d049bb;
  let h4 = 0x2545f491;
  for (const byte of bytes) {
    h1 = Math.imul(h1 ^ byte, 0x01000193);
    h2 = Math.imul(h2 ^ byte, 0x5bd1e995);
    h3 = Math.imul(h3 ^ byte, 0x27d4eb2f);
    h4 = Math.imul(h4 ^ byte, 0x165667b1);
    h1 = (h1 << 13) | (h1 >>> 19);
  }
  // Cross the lanes so every word depends on every other.
  h1 = fmix32(h1 + h2 + h3 + h4);
  h2 = fmix32(h2 + h1);
  h3 = fmix32(h3 + h1);
  h4 = fmix32(h4 + h1);
  return [h1, h2, h3, h4];
}

export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform in [min, max). */
  range(min: number, max: number): number;
  /** Integer in [min, max], both ends included. */
  int(min: number, max: number): number;
  /** True with probability `p`. */
  chance(p: number): boolean;
}

/** sfc32 (Small Fast Counting) generator: tiny, fast and passes PractRand. */
export function createRng(seed: readonly [number, number, number, number]): Rng {
  let [a, b, c, d] = seed;
  const next = (): number => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  // Warm up so similar seeds drift apart before the first real draw.
  for (let i = 0; i < 12; i++) next();
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (p) => next() < p,
  };
}

/** A value in [0, 1) fixed for one grid cell and seed; independent of draw order. */
export function hash3(x: number, y: number, z: number, seed: number): number {
  let h = seed >>> 0;
  h = fmix32(h ^ Math.imul(x | 0, 0x8da6b343));
  h = fmix32(h ^ Math.imul(y | 0, 0xd8163841));
  h = fmix32(h ^ Math.imul(z | 0, 0xcb1ab31f));
  return h / 4294967296;
}

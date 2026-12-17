/**
 * Seeded 3D value noise in [-1, 1] (smoothstep-interpolated lattice values), the same
 * construction and random draw order as the design prototype, so a link gets the same
 * gaps and window edges as the design renders.
 */
export type Noise3 = (x: number, y: number, z: number) => number;

export function makeNoise(rand: () => number): Noise3 {
  const perm = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = perm[i] ?? 0;
    perm[i] = perm[j] ?? 0;
    perm[j] = t;
  }
  const P = new Uint8Array(512);
  for (let i = 0; i < 512; i++) P[i] = perm[i & 255] ?? 0;
  const V = new Float32Array(256);
  for (let i = 0; i < 256; i++) V[i] = rand() * 2 - 1;
  const h = (x: number, y: number, z: number): number =>
    V[P[(P[(P[x & 255] ?? 0) + (y & 255)] ?? 0) + (z & 255)] ?? 0] ?? 0;
  const s = (t: number): number => t * t * (3 - 2 * t);
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  return (x, y, z) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const xf = s(x - xi);
    const yf = s(y - yi);
    const zf = s(z - zi);
    const x00 = lerp(h(xi, yi, zi), h(xi + 1, yi, zi), xf);
    const x10 = lerp(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), xf);
    const x01 = lerp(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), xf);
    const x11 = lerp(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), xf);
    return lerp(lerp(x00, x10, yf), lerp(x01, x11, yf), zf);
  };
}

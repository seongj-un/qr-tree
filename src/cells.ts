import type { QrMatrix } from './qr';
import type { FlatColors, Hex } from './theme/palette';

/**
 * Module kinds and tones of the flat QR, ported unchanged from the design prototype
 * (`classifyModules` in mockup/scene.js): the same link gives the same cells there and
 * here, so the design's renders and contrast tables describe what the app draws.
 *
 * - light: light module
 * - grass: dark module inside a 7x7 finder pattern or within `band` modules of the edge
 * - leaf: every other dark module
 *
 * Tone 0-2 picks one of three flat colors; deeper tones gather toward the middle.
 */
export const CELL = { light: 0, grass: 1, leaf: 2 } as const;
export type CellKind = (typeof CELL)[keyof typeof CELL];

export interface Cells {
  readonly size: number;
  /** Row-major CELL values. */
  readonly kind: Uint8Array;
  /** Row-major tone 0-2 of dark modules; -1 for light ones. */
  readonly tone: Int8Array;
}

/** FNV-1a over UTF-16 code units, as in the prototype. Links are ASCII, so this is bytes. */
export function hashText(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32, as in the prototype. */
export function mulberry32(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function classifyModules(qr: QrMatrix, url: string, band: number): Cells {
  const n = qr.size;
  const rand = mulberry32(hashText(`${url}#tone`));
  const inFinder = (c: number, r: number): boolean =>
    (c < 7 && r < 7) || (c >= n - 7 && r < 7) || (c < 7 && r >= n - 7);
  const kind = new Uint8Array(n * n);
  const tone = new Int8Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      const dark = qr.modules[i] === 1;
      const edge = Math.min(c, r, n - 1 - c, n - 1 - r);
      const k = !dark ? CELL.light : inFinder(c, r) || edge <= band ? CELL.grass : CELL.leaf;
      const d = Math.hypot(c - (n - 1) / 2, r - (n - 1) / 2) / (n * 0.7);
      // One draw per module, light ones included, so the sequence matches the prototype.
      const p = rand();
      kind[i] = k;
      tone[i] = k === CELL.light ? -1 : p < 0.18 + 0.32 * (1 - d) ? 2 : p < 0.62 ? 1 : 0;
    }
  }
  return { size: n, kind, tone };
}

/** The flat color of module `index`. */
export function flatColorAt(cells: Cells, index: number, colors: FlatColors): Hex {
  const kind = cells.kind[index];
  if (kind === CELL.light) return colors.light;
  const tone = (cells.tone[index] ?? 0) as 0 | 1 | 2;
  return kind === CELL.grass ? colors.grass[tone] : colors.leaf[tone];
}

import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { normalizeLink } from './link';
import { encodeQr, MAX_BYTES, type EcLevel } from './qr';
import { rasterize } from './testing/raster';
import { SCAN_CASES } from './testing/scan-cases';
import { contrastRatio, getPalette, MIN_GROUND_CONTRAST } from './theme/palette';

function decode(url: string, scale: number): string | undefined {
  const result = encodeQr(url);
  if (!result.ok) throw new Error(`did not encode: ${url}`);
  const { data, width, height } = rasterize(result.qr, getPalette().ground, scale);
  // dontInvert: the dark modules must read as dark; an inverted code is a failure.
  return jsQR(data, width, height, { inversionAttempts: 'dontInvert' })?.data;
}

describe('encodeQr', () => {
  it('uses error correction H when the text fits', () => {
    const result = encodeQr('https://example.com/');
    expect(result.ok && result.qr.ecLevel).toBe('H');
    expect(result.ok && result.qr.size).toBe(result.ok ? result.qr.version * 4 + 17 : -1);
  });

  it.each([
    [MAX_BYTES.H, 'H'],
    [MAX_BYTES.H + 1, 'Q'],
    [MAX_BYTES.Q, 'Q'],
    [MAX_BYTES.Q + 1, 'M'],
    [MAX_BYTES.M, 'M'],
    [MAX_BYTES.M + 1, 'L'],
    [MAX_BYTES.L, 'L'],
  ] as [number, EcLevel][])('falls back by level: %i bytes -> %s', (bytes, level) => {
    const result = encodeQr('a'.repeat(bytes));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.qr.ecLevel).toBe(level);
  });

  it('reports too-long past level L capacity', () => {
    expect(encodeQr('a'.repeat(MAX_BYTES.L + 1))).toEqual({ ok: false, reason: 'too-long' });
  });

  it('stores non-ASCII text as UTF-8', () => {
    const result = encodeQr('나무');
    if (!result.ok) throw new Error('did not encode');
    const { data, width, height } = rasterize(result.qr, getPalette().ground, 6);
    expect(jsQR(data, width, height)?.binaryData).toEqual([...new TextEncoder().encode('나무')]);
  });
});

describe('palette', () => {
  it('keeps dark modules at least 7:1 against light modules and the quiet zone', () => {
    const { dark, light, quiet } = getPalette().ground;
    expect(contrastRatio(dark, light)).toBeGreaterThanOrEqual(MIN_GROUND_CONTRAST);
    expect(contrastRatio(dark, quiet)).toBeGreaterThanOrEqual(MIN_GROUND_CONTRAST);
  });
});

describe('scan: module matrix drawn in palette colors decodes back to the link', () => {
  it('has a case of 200 characters or more', () => {
    expect(SCAN_CASES.some((c) => c.expected.length >= 200)).toBe(true);
  });

  it.each(SCAN_CASES.map((c) => [c.name, c]))('%s', (_name, scanCase) => {
    const normalized = normalizeLink(scanCase.input);
    expect(normalized).toEqual({ ok: true, url: scanCase.expected });
    expect(decode(scanCase.expected, 4)).toBe(scanCase.expected);
  });
});

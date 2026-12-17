import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { normalizeLink } from './link';
import { EC_LEVEL, encodeQr, MAX_BYTES, MAX_LINK_CHARS, MAX_VERSION } from './qr';
import { rasterLink } from './testing/raster';
import { SCAN_CASES } from './testing/scan-cases';
import { PALETTE, type Hex } from './theme/palette';
import { COLOR_IDS, SEASONS } from './theme/seasons';

function decode(image: { data: Uint8ClampedArray; width: number; height: number }) {
  // dontInvert: the dark modules must read as dark; an inverted code is a failure.
  return jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
}

describe('encodeQr', () => {
  it('follows the design: level M, version 10 at most, links of 200 characters', () => {
    expect([EC_LEVEL, MAX_VERSION, MAX_LINK_CHARS]).toEqual([
      PALETTE.qr.ecc,
      PALETTE.qr.maxVersion,
      PALETTE.qr.maxChars,
    ]);
  });

  it('always uses level M', () => {
    for (const text of ['https://a.io/', 'a'.repeat(MAX_BYTES)]) {
      const result = encodeQr(text);
      expect(result.ok && result.qr.ecLevel).toBe('M');
    }
  });

  it('gives the default link a version 3 code (29 modules), as in the design', () => {
    const result = encodeQr(PALETTE.qr.defaultUrl);
    expect(result.ok && [result.qr.version, result.qr.size]).toEqual([3, 29]);
  });

  it('fills version 10 at 213 bytes and reports too-long one byte later', () => {
    const full = encodeQr('a'.repeat(MAX_BYTES));
    expect(full.ok && full.qr.version).toBe(10);
    expect(encodeQr('a'.repeat(MAX_BYTES + 1))).toEqual({ ok: false, reason: 'too-long' });
  });

  it('stores non-ASCII text as UTF-8', () => {
    const image = rasterLink('나무', 'spring', 'cherry', PALETTE.scene.flatLight, 6);
    expect(decode(image)?.binaryData).toEqual([...new TextEncoder().encode('나무')]);
  });
});

describe('scan: every test link decodes from the upright 2D image', () => {
  it('has a case of 199 characters and one of exactly 200', () => {
    expect(SCAN_CASES.map((c) => c.expected.length)).toEqual(
      expect.arrayContaining([199, MAX_LINK_CHARS]),
    );
  });

  it.each(SCAN_CASES.map((c) => [c.name, c]))('%s', (_name, scanCase) => {
    expect(normalizeLink(scanCase.input)).toEqual({ ok: true, url: scanCase.expected });
    const image = rasterLink(scanCase.expected, 'spring', 'cherry', PALETTE.scene.background, 4);
    expect(decode(image)?.data).toBe(scanCase.expected);
  });
});

describe('scan: all 16 season and color combinations decode', () => {
  const combos = SEASONS.flatMap((season) => COLOR_IDS[season].map((id) => [season, id] as const));
  const quiets: [string, Hex][] = [
    ['page background (screen)', PALETTE.scene.background],
    ['light modules (export)', PALETTE.scene.flatLight],
  ];
  const links = [PALETTE.qr.defaultUrl, SCAN_CASES.find((c) => c.name === 'limit')?.expected];

  it('covers 16 combinations', () => {
    expect(combos).toHaveLength(16);
  });

  it.each(combos)('%s %s', (season, colorId) => {
    for (const link of links) {
      if (!link) throw new Error('missing link');
      for (const [where, quiet] of quiets) {
        const image = rasterLink(link, season, colorId, quiet, 4);
        expect(decode(image)?.data, `${season} ${colorId} ${where} ${link.length}`).toBe(link);
      }
    }
  });
});

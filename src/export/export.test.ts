import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { encodeQr, type QrMatrix } from '../qr';
import { scanCase } from '../testing/scan-cases';
import { getPalette, hexToRgb, type Hex } from '../theme/palette';
import { copyText } from './clipboard';
import { exportFileName } from './file-name';
import { exportModulePx, qrImagePixels, type QrImageColors } from './qr-image';

const { ground } = getPalette();
const colors: QrImageColors = { light: ground.light, quiet: ground.quiet, dark: ground.dark };

function qrOf(url: string): QrMatrix {
  const result = encodeQr(url);
  if (!result.ok) throw new Error(`did not encode: ${url}`);
  return result.qr;
}

const pixelAt = (data: Uint8ClampedArray, width: number, x: number, y: number) =>
  Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));

describe('QR image', () => {
  it.each(['short', 'long-200'])('decodes back to the link (%s)', (name) => {
    const link = scanCase(name).expected;
    const image = qrImagePixels(qrOf(link), colors);
    const result = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
    expect(result?.data).toBe(link);
  });

  it('decodes with a different color per dark module', () => {
    const link = scanCase('query').expected;
    const shades: Hex[] = ['#1f2a24', '#2b3b2a', '#3a2a1f'];
    const image = qrImagePixels(qrOf(link), {
      ...colors,
      dark: (row, col) => shades[(row * 7 + col) % shades.length] ?? '#000000',
    });
    expect(jsQR(image.data, image.width, image.height)?.data).toBe(link);
  });

  it('sizes modules as round(1024 / (N + 8)), at least 8 px', () => {
    expect(exportModulePx(25)).toBe(31); // version 2: 33 cells
    expect(exportModulePx(77)).toBe(12); // version 15: 85 cells
    expect(exportModulePx(177)).toBe(8); // version 40: 1024 / 185 = 5.5, raised to 8
    const qr = qrOf(scanCase('short').expected);
    const image = qrImagePixels(qr, colors);
    expect(image.modulePx).toBe(31);
    expect(image.width).toBe((qr.size + 8) * 31);
    expect(image.height).toBe(image.width);
  });

  it('is upright and opaque, with a 4-module quiet zone in the quiet color', () => {
    const qr = qrOf(scanCase('short').expected);
    const image = qrImagePixels(qr, colors);
    const m = image.modulePx;
    const quiet = [...hexToRgb(colors.quiet), 255];
    const dark = [...hexToRgb(ground.dark), 255];
    // Corners of the quiet zone.
    expect(pixelAt(image.data, image.width, 0, 0)).toEqual(quiet);
    expect(pixelAt(image.data, image.width, 4 * m - 1, 4 * m - 1)).toEqual(quiet);
    const at = (row: number, col: number) =>
      pixelAt(image.data, image.width, (col + 4) * m + 1, (row + 4) * m + 1);
    expect(at(0, 0)).toEqual(dark);
    // Upright and not mirrored: the reader finds the finder patterns top-left,
    // top-right and bottom-left of the image.
    const found = jsQR(image.data, image.width, image.height);
    if (!found) throw new Error('did not decode');
    const { topLeftFinderPattern: tl, topRightFinderPattern: tr } = found.location;
    const bl = found.location.bottomLeftFinderPattern;
    expect(tr.x - tl.x).toBeGreaterThan(image.width / 2);
    expect(Math.abs(tr.y - tl.y)).toBeLessThan(m);
    expect(bl.y - tl.y).toBeGreaterThan(image.height / 2);
    expect(Math.abs(bl.x - tl.x)).toBeLessThan(m);
    for (let i = 3; i < image.data.length; i += 4) {
      if (image.data[i] !== 255) throw new Error(`transparent pixel at ${i}`);
    }
  });
});

describe('exportFileName', () => {
  const state = (url: string) => ({ url, season: 'spring' as const, color: 'cherry' });

  it.each([
    ['https://github.com/seongj-un/qr-tree', 'qr-tree-github.com-spring-cherry.png'],
    ['https://WWW.Example.com:8080/x?y=1', 'qr-tree-www.example.com-spring-cherry.png'],
    ['https://xn--3e0b707e.kr/', 'qr-tree-xn--3e0b707e.kr-spring-cherry.png'],
    ['https://[::1]:3000/', 'qr-tree-1-spring-cherry.png'],
    ['not a url', 'qr-tree-link-spring-cherry.png'],
  ])('%s', (url, name) => {
    expect(exportFileName(state(url), 'qr')).toBe(name);
  });

  it('adds -scene for the scene image and carries season and color', () => {
    expect(
      exportFileName({ url: 'https://a.io/', season: 'autumn', color: 'crimson' }, 'scene'),
    ).toBe('qr-tree-a.io-autumn-crimson-scene.png');
  });

  it('keeps names short and safe for long or odd hosts', () => {
    const name = exportFileName(state(`https://${'a'.repeat(63)}.${'b'.repeat(63)}.com/`), 'qr');
    expect(name.length).toBeLessThan(100);
    expect(/^[a-z0-9.-]+$/.test(name)).toBe(true);
  });
});

describe('copyText', () => {
  it('copies with the clipboard API', async () => {
    const written: string[] = [];
    const clipboard = { writeText: async (text: string) => void written.push(text) };
    expect(await copyText('https://a.io/#u=x', clipboard)).toEqual({ ok: true });
    expect(written).toEqual(['https://a.io/#u=x']);
  });

  it('reports a missing API, a refusal, an error and no answer', async () => {
    expect(await copyText('x', undefined)).toEqual({ ok: false, reason: 'unsupported' });
    const refuse = { writeText: () => Promise.reject(new DOMException('no', 'NotAllowedError')) };
    expect(await copyText('x', refuse)).toEqual({ ok: false, reason: 'denied' });
    const broken = { writeText: () => Promise.reject(new Error('boom')) };
    expect(await copyText('x', broken)).toEqual({ ok: false, reason: 'failed' });
    const silent = { writeText: () => new Promise<void>(() => {}) };
    expect(await copyText('x', silent, 20)).toEqual({ ok: false, reason: 'timeout' });
  });
});

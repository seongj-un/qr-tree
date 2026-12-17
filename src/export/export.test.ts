import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { classifyModules, flatColorAt } from '../cells';
import { encodeQr, type QrMatrix } from '../qr';
import { scanCase } from '../testing/scan-cases';
import { flatColors, hexToRgb, PALETTE, type Hex } from '../theme/palette';
import { copyText } from './clipboard';
import { exportFileName } from './file-name';
import { cellImageColors, exportModulePx, qrImagePixels, type QrImageColors } from './qr-image';

const flat = flatColors('spring', 'cherry');

function codeOf(url: string): { qr: QrMatrix; colors: QrImageColors; colorAt: (i: number) => Hex } {
  const result = encodeQr(url);
  if (!result.ok) throw new Error(`did not encode: ${url}`);
  const cells = classifyModules(result.qr, url, PALETTE.voxel.grassBand);
  return {
    qr: result.qr,
    colors: cellImageColors(cells, flat, PALETTE.scene.flatLight),
    colorAt: (i) => flatColorAt(cells, i, flat),
  };
}

const pixelAt = (data: Uint8ClampedArray, width: number, x: number, y: number) =>
  Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));

describe('QR image', () => {
  it.each(['short', 'long-200', 'limit'])('decodes back to the link (%s)', (name) => {
    const link = scanCase(name).expected;
    const { qr, colors } = codeOf(link);
    const image = qrImagePixels(qr, colors);
    const result = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
    expect(result?.data).toBe(link);
  });

  it('sizes modules as round(1024 / (N + 8)), at least 8 px', () => {
    expect(exportModulePx(21)).toBe(35); // version 1: 29 cells
    expect(exportModulePx(29)).toBe(28); // version 3, the default link: 37 cells
    expect(exportModulePx(57)).toBe(16); // version 10, the largest: 65 cells
    expect(exportModulePx(177)).toBe(8); // never below 8
    const { qr, colors } = codeOf(scanCase('short').expected);
    const image = qrImagePixels(qr, colors);
    expect(qr.size).toBe(21);
    expect(image.modulePx).toBe(35);
    expect(image.width).toBe((qr.size + 8) * 35);
    expect(image.height).toBe(image.width);
  });

  it('is upright and opaque, with a 4-module quiet zone in the light module color', () => {
    const { qr, colors, colorAt } = codeOf(scanCase('short').expected);
    const image = qrImagePixels(qr, colors);
    const m = image.modulePx;
    const quiet = [...hexToRgb(PALETTE.scene.flatLight), 255];
    // Corners of the quiet zone.
    expect(pixelAt(image.data, image.width, 0, 0)).toEqual(quiet);
    expect(pixelAt(image.data, image.width, 4 * m - 1, 4 * m - 1)).toEqual(quiet);
    const at = (row: number, col: number) =>
      pixelAt(image.data, image.width, (col + 4) * m + 1, (row + 4) * m + 1);
    // Every module in its own flat color: grass tones on the finders, leaf tones inside.
    for (let row = 0; row < qr.size; row++) {
      for (let col = 0; col < qr.size; col++) {
        expect(at(row, col)).toEqual([...hexToRgb(colorAt(row * qr.size + col)), 255]);
      }
    }
    // Upright and not mirrored: the reader finds the finder patterns top-left,
    // top-right and bottom-left of the image.
    const found = jsQR(image.data, image.width, image.height);
    if (!found) throw new Error('did not decode');
    const { topLeftFinderPattern: tl, topRightFinderPattern: tr } = found.location;
    const bl = found.location.bottomLeftFinderPattern;
    // Finder centers sit 3.5 modules in from their corners: size - 7 modules apart.
    const apart = (qr.size - 7) * m;
    expect(Math.abs(tr.x - tl.x - apart)).toBeLessThan(m);
    expect(Math.abs(tr.y - tl.y)).toBeLessThan(m);
    expect(Math.abs(bl.y - tl.y - apart)).toBeLessThan(m);
    expect(Math.abs(bl.x - tl.x)).toBeLessThan(m);
    expect(tl.x).toBeLessThan(image.width / 2);
    expect(tl.y).toBeLessThan(image.height / 2);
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

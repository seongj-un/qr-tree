import { expect, type Page } from '@playwright/test';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { getPalette, hexToRgb, type Hex } from '../src/theme/palette';

export const scene = (page: Page) => page.locator('#scene');
export const toggle = (page: Page) => page.locator('#mode-toggle');
export const canvas = (page: Page) => page.locator('#scene-canvas');

/** Collect console errors, page errors and CSP violations for the whole test. */
export function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== 'http://127.0.0.1:4173') problems.push(`request: ${request.url()}`);
  });
  return problems;
}

export async function openLink(page: Page, link: string): Promise<void> {
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error(`csp: ${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  await page.goto(`./#u=${encodeURIComponent(link)}`);
  await waitIdle(page, 'tree');
}

/**
 * SwiftShader draws in software: a version 40 code (34k ground blocks) takes seconds
 * per frame, so allow far more than the 1.6 s transition.
 */
const IDLE_TIMEOUT = 90_000;

export async function waitIdle(page: Page, mode: 'tree' | 'qr'): Promise<void> {
  await expect(scene(page)).toHaveAttribute('data-mode', mode);
  await expect(scene(page)).toHaveAttribute('data-state', 'idle', { timeout: IDLE_TIMEOUT });
}

export async function capture(page: Page): Promise<PNG> {
  return PNG.sync.read(await canvas(page).screenshot());
}

/** Decode the QR code in a captured image. Inverted codes do not count. */
export function decode(png: PNG): string | null {
  const data = new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length);
  return jsQR(data, png.width, png.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
}

type Rgb = [number, number, number];

/** Squared distance from (r, g, b) to the segment a-b in RGB space. */
function distanceToSegment(r: number, g: number, b: number, a: Rgb, c: Rgb): number {
  const [ar, ag, ab] = a;
  const dr = c[0] - ar;
  const dg = c[1] - ag;
  const db = c[2] - ab;
  const len2 = dr * dr + dg * dg + db * db || 1;
  const t = Math.min(1, Math.max(0, ((r - ar) * dr + (g - ag) * dg + (b - ab) * db) / len2));
  return (r - ar - dr * t) ** 2 + (g - ag - dg * t) ** 2 + (b - ab - db * t) ** 2;
}

/**
 * Share of pixels that are neither a palette ground color, the background, nor an
 * antialiased blend of two of them. In QR mode anything else is something left on the
 * cells (tree, shadow, light).
 */
export function strayShare(png: PNG, tolerance = 20): number {
  const { ground, background } = getPalette();
  const colors: Hex[] = [ground.dark, ground.light, ground.quiet, background];
  const rgb = colors.map(hexToRgb);
  const pairs: [Rgb, Rgb][] = [];
  rgb.forEach((a, i) => rgb.slice(i).forEach((c) => pairs.push([a, c])));
  const limit = tolerance * tolerance;
  const data = png.data;
  let stray = 0;
  const pixels = png.width * png.height;
  for (let i = 0; i < pixels; i++) {
    const r = data[i * 4] ?? 0;
    const g = data[i * 4 + 1] ?? 0;
    const b = data[i * 4 + 2] ?? 0;
    let clean = false;
    for (const [a, c] of pairs) {
      if (distanceToSegment(r, g, b, a, c) <= limit) {
        clean = true;
        break;
      }
    }
    if (!clean) stray++;
  }
  return stray / pixels;
}

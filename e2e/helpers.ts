import { expect, type Page } from '@playwright/test';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { checkPalette, type PaletteReport } from '../src/testing/palette-check';
import { flatScreenColors, type Season } from '../src/theme/palette';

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

/** Open the app with `link` in the share hash; `extraHash` adds keys (`&s=autumn`). */
export async function openLink(page: Page, link: string, extraHash = ''): Promise<void> {
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error(`csp: ${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  await page.goto(`./#u=${encodeURIComponent(link)}${extraHash}`);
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

/**
 * Pixels of a capture that are not exactly a flat QR color of one season and color
 * (see checkPalette). In QR mode this must be 0.
 */
export function offPalette(png: PNG, season: Season = 'spring', color = 'cherry'): PaletteReport {
  return checkPalette(png.data, flatScreenColors(season, color));
}

/** Fail with the off colors in the message, so a failure says what was left on the cells. */
export function expectOnlyPalette(png: PNG, season: Season = 'spring', color = 'cherry'): void {
  const report = offPalette(png, season, color);
  expect(report.off, `off-palette pixels: ${report.samples.join(', ')}`).toBe(0);
}

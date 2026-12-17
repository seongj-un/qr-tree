import { expect, type Page } from '@playwright/test';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { checkPalette, type PaletteReport } from '../src/testing/palette-check';
import { flatScreenColors, PALETTE, type Hex, type Season } from '../src/theme/palette';

export const stage = (page: Page) => page.locator('#stage');
export const canvas = (page: Page) => page.locator('#scene-canvas');
export const flatCanvas = (page: Page) => page.locator('#flat-canvas');
export const pill = (page: Page) => page.locator('#pill-slot > *');
export const linkInput = (page: Page) => page.locator('#url');

/** Collect console errors, page errors, CSP violations and outside requests for the whole test. */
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

/** Open the app with `link` in the share hash; `extraHash` adds keys (`&s=autumn&c=red`). */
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
 * SwiftShader draws in software: a version 10 code with its grass takes a while per
 * frame on a busy runner, so allow far more than the 400 ms transition.
 */
const IDLE_TIMEOUT = 90_000;

export async function waitIdle(page: Page, mode: 'tree' | 'qr'): Promise<void> {
  await expect(stage(page)).toHaveAttribute('data-mode', mode);
  await expect(stage(page)).toHaveAttribute('data-state', 'idle', { timeout: IDLE_TIMEOUT });
}

/** Turn the view with the stage itself (a click, or a tap on touch screens). */
export async function turn(page: Page, touch = false): Promise<void> {
  if (touch) await stage(page).tap();
  else await stage(page).click();
}

/**
 * The canvas as the screen shows it. On wide screens the logo sits over the stage's
 * top-left corner (design), outside the code and its quiet zone; it is hidden for the
 * capture so the palette check sees only what the scene drew.
 */
export async function capture(page: Page, which = canvas(page)): Promise<PNG> {
  const brand = page.locator('#brand');
  await brand.evaluate((el) => (el.style.visibility = 'hidden'));
  try {
    return PNG.sync.read(await which.screenshot());
  } finally {
    await brand.evaluate((el) => (el.style.visibility = ''));
  }
}

/** Decode the QR code in a captured image. Inverted codes do not count. */
export function decode(png: PNG): string | null {
  const data = new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length);
  return jsQR(data, png.width, png.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
}

/**
 * Pixels of a capture that are not exactly a flat QR color of one season and color
 * (see checkPalette): light modules, the six dark tones, and the page background
 * around the code. In QR mode this must be 0.
 */
export function offPalette(png: PNG, season: Season = 'spring', color = 'cherry'): PaletteReport {
  return checkPalette(png.data, flatScreenColors(season, color));
}

/** Fail with the off colors in the message, so a failure says what was left on the cells. */
export function expectOnlyPalette(png: PNG, season: Season = 'spring', color = 'cherry'): void {
  const report = offPalette(png, season, color);
  expect(report.off, `off-palette pixels: ${report.samples.join(', ')}`).toBe(0);
}

export const PAGE_BACKGROUND: Hex = PALETTE.scene.background;

/** Horizontal overflow of the page: scrollWidth past clientWidth, in CSS px. */
export async function overflowX(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

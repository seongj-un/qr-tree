import { expect, type CDPSession, type Locator, type Page } from '@playwright/test';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { checkPalette, type PaletteReport } from '../src/testing/palette-check';
import { flatScreenColors, hexToRgb, PALETTE, type Hex, type Season } from '../src/theme/palette';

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

/** A rectangle in capture pixels: [left, top) to [right, bottom). */
export interface PixelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The canvas as the screen shows it, logo included. On wide screens the logo sits over
 * the stage's top-left corner (design); its box is painted in the page background, so
 * the palette check skips the logo and nothing else. `expectBrandClear` checks that the
 * box stays off the code and its quiet zone.
 */
export async function capture(
  page: Page,
  which = canvas(page),
  options: { timeout?: number } = {},
): Promise<PNG> {
  return maskBrand(page, which, PNG.sync.read(await which.screenshot(options)));
}

/**
 * An error's first line and, for a Playwright action, the last step of its call log (where
 * it was waiting), without colors: a message that sums up retries.
 */
export function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  // eslint-disable-next-line no-control-regex -- strip the terminal colors Playwright adds
  const plain = text.replace(/\u001b\[[0-9;]*m/g, '');
  const lines = plain.split('\n').map((line) => line.trim());
  const head = lines.find((line) => line !== '') ?? '';
  const log = lines.indexOf('Call log:');
  const steps = log === -1 ? [] : lines.slice(log + 1).filter((line) => line.startsWith('-'));
  const last = steps[steps.length - 1];
  return (last ? `${head} / last step ${last}` : head).slice(0, 300);
}

/**
 * What the page's frames did over about `ms`: animation frames run, the different boxes
 * the element had, and the stage state. It names a capture stuck "waiting for element to
 * be stable": no frames means the page stopped drawing, several boxes mean the element
 * kept moving. A page that does not answer within `ms` + 3 s says so (main thread busy).
 */
export async function frameReport(page: Page, selector = '#scene-canvas', ms = 2000) {
  const report = page.evaluate(
    ([sel, wait]) =>
      new Promise<string>((resolve) => {
        const element = document.querySelector(sel);
        const stage = document.getElementById('stage');
        const boxes = new Set<string>();
        let frames = 0;
        const look = (): void => {
          const r = element?.getBoundingClientRect();
          boxes.add(r ? `${r.x},${r.y},${r.width}x${r.height}` : 'none');
        };
        const tick = (): void => {
          frames++;
          look();
          requestAnimationFrame(tick);
        };
        look();
        requestAnimationFrame(tick);
        setTimeout(() => {
          const state = stage?.dataset ?? {};
          resolve(
            `${frames} frames in ${wait} ms, boxes ${[...boxes].join(' | ')}, ` +
              `stage ${state['state']}/${state['mode']}, ${document.visibilityState}`,
          );
        }, wait);
      }),
    [selector, ms] as const,
  );
  const silent = new Promise<string>((resolve) =>
    setTimeout(() => resolve(`the page did not answer in ${ms + 3000} ms`), ms + 3000),
  );
  return Promise.race([report, silent]);
}

/**
 * The same capture taken through a CDP session that overrode the device metrics. Playwright
 * does not know about such an override, so its own screenshot is not in device pixels then
 * and mixes module edges by timing. This one asks Chromium directly: clip in CSS px, scale
 * 1, so the image has one pixel per device pixel at the overridden ratio.
 */
export async function captureThroughCdp(
  page: Page,
  cdp: CDPSession,
  which = canvas(page),
): Promise<PNG> {
  const rect = await which.evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 },
  });
  return maskBrand(page, which, PNG.sync.read(Buffer.from(data, 'base64')));
}

async function maskBrand(page: Page, which: Locator, png: PNG): Promise<PNG> {
  const box = await brandBox(page, which, png);
  if (box) {
    const [r, g, b] = hexToRgb(PAGE_BACKGROUND);
    for (let y = box.top; y < box.bottom; y++) {
      for (let x = box.left; x < box.right; x++) {
        const i = (y * png.width + x) * 4;
        png.data[i] = r;
        png.data[i + 1] = g;
        png.data[i + 2] = b;
      }
    }
  }
  return png;
}

/** The logo's box inside a capture of `which`, in its pixels, or null when outside. */
export async function brandBox(page: Page, which: Locator, png: PNG): Promise<PixelBox | null> {
  const [shot, logo] = await Promise.all([
    which.evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect),
    page.locator('#brand').evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect),
  ]);
  const scale = png.width / shot.width;
  // Glyph edges are smoothed a pixel or so past the text box: take 2 CSS px more.
  const pad = 2;
  const box = {
    left: Math.max(0, Math.floor((logo.left - pad - shot.left) * scale)),
    top: Math.max(0, Math.floor((logo.top - pad - shot.top) * scale)),
    right: Math.min(png.width, Math.ceil((logo.right + pad - shot.left) * scale)),
    bottom: Math.min(png.height, Math.ceil((logo.bottom + pad - shot.top) * scale)),
  };
  return box.left < box.right && box.top < box.bottom ? box : null;
}

/**
 * The code and its 4-module quiet zone in a QR-view capture: the box of every pixel that
 * is not the page background (the finder patterns mark three corners), widened by four
 * modules of `size`.
 */
export function codeWithQuietZone(png: PNG, size: number): PixelBox {
  const [r, g, b] = hexToRgb(PAGE_BACKGROUND);
  let [left, top, right, bottom] = [png.width, png.height, 0, 0];
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4;
      if (png.data[i] === r && png.data[i + 1] === g && png.data[i + 2] === b) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  const quiet = (4 * (right - left)) / size;
  return { left: left - quiet, top: top - quiet, right: right + quiet, bottom: bottom + quiet };
}

/** Fail when the logo's box reaches into the code or its quiet zone. */
export async function expectBrandClear(
  page: Page,
  png: PNG,
  size: number,
  label = '',
): Promise<void> {
  const logo = await brandBox(page, canvas(page), png);
  if (!logo) return;
  const code = codeWithQuietZone(png, size);
  const apart =
    logo.right <= code.left ||
    logo.left >= code.right ||
    logo.bottom <= code.top ||
    logo.top >= code.bottom;
  expect(apart, `${label} logo ${JSON.stringify(logo)} code+quiet ${JSON.stringify(code)}`).toBe(
    true,
  );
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

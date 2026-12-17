import { expect, test, type Page } from '@playwright/test';
import { MOTION } from '../src/scene/timeline';
import { SCAN_CASES, scanCase } from '../src/testing/scan-cases';
import type { Season } from '../src/theme/palette';
import {
  capture,
  decode,
  expectOnlyPalette,
  offPalette,
  openLink,
  pill,
  stage,
  turn,
  waitIdle,
  watchProblems,
} from './helpers';

test.describe('the flat QR decodes from the real WebGL canvas, in exact palette colors', () => {
  for (const c of SCAN_CASES) {
    test(`decodes ${c.name}`, async ({ page }, testInfo) => {
      const problems = watchProblems(page);
      await openLink(page, c.input);
      await turn(page);
      await waitIdle(page, 'qr');

      const png = await capture(page);
      const decoded = decode(png);
      const { off, pixels } = offPalette(png);
      testInfo.annotations.push({
        type: 'scan',
        description: JSON.stringify({ case: c.name, ok: decoded === c.expected, off, pixels }),
      });
      expect(decoded).toBe(c.expected);
      expectOnlyPalette(png);
      expect(problems).toEqual([]);
    });
  }
});

/**
 * One color per season, then the three with the lowest contrast against the page
 * background (design handoff, QA priority), on the densest code the app makes
 * (200 characters, version 10).
 */
const COMBOS: readonly [Season, string][] = [
  ['spring', 'cherry'],
  ['summer', 'green'],
  ['autumn', 'orange'],
  ['spring', 'camellia'],
  ['autumn', 'red'],
  ['autumn', 'crimson'],
];

test.describe('every season and the low-contrast colors decode, version 10', () => {
  for (const [season, color] of COMBOS) {
    test(`decodes ${season} ${color}`, async ({ page }) => {
      const problems = watchProblems(page);
      const link = scanCase('limit');
      await openLink(page, link.input, `&s=${season}&c=${color}`);
      await expect(page.locator(`#seasons [data-id="${season}"]`)).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(page.locator(`#dots [data-id="${color}"]`)).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await turn(page);
      await waitIdle(page, 'qr');
      const png = await capture(page);
      expect(decode(png)).toBe(link.expected);
      expectOnlyPalette(png, season, color);
      expect(problems).toEqual([]);
    });
  }
});

test('turns tree -> QR -> tree -> QR by the stage, the hint and the keyboard', async ({
  page,
}, testInfo) => {
  const problems = watchProblems(page);
  const link = scanCase('query');
  await openLink(page, link.input);
  await expect(stage(page)).toHaveAttribute('role', 'button');
  await expect(stage(page)).toHaveAttribute('aria-label', 'QR 코드로 보기');
  await expect(pill(page)).toHaveText('나무를 누르면 QR 코드가 보여요');

  // The tree and the lighting are on screen in tree mode: the same check must see them.
  const tree = offPalette(await capture(page));
  expect(tree.off / tree.pixels).toBeGreaterThan(0.02);

  await turn(page, Boolean(testInfo.project.use.hasTouch));
  await waitIdle(page, 'qr');
  await expect(stage(page)).toHaveAttribute('aria-label', '나무로 보기');
  await expect(pill(page)).toHaveText('누르면 나무로 돌아가요');

  await page.locator('#pill').click();
  await waitIdle(page, 'tree');

  await stage(page).focus();
  await page.keyboard.press('Enter');
  await waitIdle(page, 'qr');
  const png = await capture(page);
  expect(decode(png)).toBe(link.expected);
  expectOnlyPalette(png);
  expect(problems).toEqual([]);
});

test('a second press mid-transition turns back to the tree, then QR still decodes', async ({
  page,
}) => {
  const link = scanCase('short');
  await openLink(page, link.input);
  await turn(page);
  await page.waitForTimeout(MOTION.foldMs * 0.3);
  await expect(stage(page)).toHaveAttribute('data-state', 'busy');
  await turn(page);
  await waitIdle(page, 'tree');

  await turn(page);
  await waitIdle(page, 'qr');
  const png = await capture(page);
  expect(decode(png)).toBe(link.expected);
  expectOnlyPalette(png);
});

test('a color picked in the QR view recolors the code, and the hash follows', async ({ page }) => {
  const link = scanCase('query');
  await openLink(page, link.input);
  await turn(page);
  await waitIdle(page, 'qr');
  await page.locator('#seasons [data-id="autumn"]').click();
  await page.locator('#dots [data-id="red"]').click();
  await expect(stage(page)).toHaveAttribute('data-state', 'idle');
  await expect
    .poll(() => page.evaluate(() => location.hash))
    .toBe(`#u=${encodeURIComponent(link.expected)}&s=autumn&c=red`);
  await expect(async () => {
    const png = await capture(page);
    expectOnlyPalette(png, 'autumn', 'red');
    expect(decode(png)).toBe(link.expected);
  }).toPass();
});

test('a pixel ratio change alone redraws the flat QR at the new resolution', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1440', 'one viewport is enough');
  const link = scanCase('query');
  await openLink(page, link.input);
  await turn(page);
  await waitIdle(page, 'qr');
  const ratio = () =>
    page
      .locator('#scene-canvas')
      .evaluate((c: HTMLCanvasElement) => c.width / Math.round(c.clientWidth));
  expect(await ratio()).toBe(1);

  // Same CSS size, new scale: what moving the window to a 2x monitor does.
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('no viewport');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await expect.poll(ratio, { timeout: 30_000 }).toBe(2);
  await expect(stage(page)).toHaveAttribute('data-state', 'idle');
  const png = await capture(page);
  expect(decode(png)).toBe(link.expected);
  expectOnlyPalette(png);
});

test('at a fractional pixel ratio the flat QR still reaches the screen 1:1', async ({
  page,
}, testInfo) => {
  // A laptop at 125 % and a phone at 2.625: CSS lengths round to 1/64 px, so the canvas
  // is not a whole number of device pixels by its CSS size alone.
  const dpr = testInfo.project.name === 'desktop-1440' ? 1.25 : 2.625;
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('no viewport');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: dpr,
    mobile: false,
  });
  const link = scanCase('limit');
  await openLink(page, link.input);
  await turn(page);
  await waitIdle(page, 'qr');
  // The buffer is the size the canvas covers on screen, to the device pixel.
  const size = await page.locator('#scene-canvas').evaluate((c: HTMLCanvasElement) => {
    const rect = c.getBoundingClientRect();
    return {
      dx: c.width - rect.width * devicePixelRatio,
      dy: c.height - rect.height * devicePixelRatio,
    };
  });
  expect(Math.abs(size.dx)).toBeLessThan(0.5);
  expect(Math.abs(size.dy)).toBeLessThan(0.5);
  const png = await capture(page);
  expect(decode(png)).toBe(link.expected);
  expectOnlyPalette(png);
});

/**
 * Press the stage and count the animation frames drawn until the scene is idle.
 * Counting frames, not milliseconds, keeps the check independent of how busy the
 * machine is (a single software-rendered frame can take most of a second).
 */
async function framesForOneSwitch(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const box = document.getElementById('stage');
        if (!box) throw new Error('missing stage');
        const original = window.requestAnimationFrame.bind(window);
        let frames = 0;
        window.requestAnimationFrame = (callback) =>
          original((time) => {
            frames++;
            callback(time);
          });
        const observer = new MutationObserver(() => {
          if (box.dataset['state'] !== 'idle') return;
          observer.disconnect();
          window.requestAnimationFrame = original;
          resolve(frames);
        });
        observer.observe(box, { attributes: true });
        box.click();
      }),
  );
}

test('reduced motion switches in one frame, without blur or zoom', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const link = scanCase('short');
  await openLink(page, link.input);
  expect(await framesForOneSwitch(page)).toBe(1);
  await waitIdle(page, 'qr');
  expect(
    await page.locator('#stage-view').evaluate((view) => {
      const style = getComputedStyle(view);
      return [style.filter, style.transform];
    }),
  ).toEqual(['none', 'none']);
  const png = await capture(page);
  expect(decode(png)).toBe(link.expected);
  expectOnlyPalette(png);

  // The same count sees the animation once motion is allowed again. Frame time is capped
  // at 250 ms, so the run takes at least unfoldMs / 250 frames however slow they are.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await framesForOneSwitch(page)).toBeGreaterThanOrEqual(MOTION.unfoldMs / 250);
  await waitIdle(page, 'tree');
});

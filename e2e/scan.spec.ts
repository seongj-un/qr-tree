import { expect, test, type Page } from '@playwright/test';
import { SCAN_CASES, scanCase } from '../src/testing/scan-cases';
import { TRANSITION } from '../src/scene/transition';
import {
  canvas,
  capture,
  decode,
  expectOnlyPalette,
  offPalette,
  openLink,
  scene,
  toggle,
  waitIdle,
  watchProblems,
} from './helpers';

test.describe('flat QR mode decodes from the real WebGL canvas, in exact palette colors', () => {
  for (const c of SCAN_CASES) {
    test(`decodes ${c.name}`, async ({ page }, testInfo) => {
      const problems = watchProblems(page);
      await openLink(page, c.input);
      await toggle(page).click();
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

test('still decodes after tree -> QR -> tree -> QR, by button and by tapping the canvas', async ({
  page,
}, testInfo) => {
  const problems = watchProblems(page);
  const link = scanCase('query');
  await openLink(page, link.input);

  // The tree and the lighting are on screen in tree mode: the same check must see them.
  const tree = offPalette(await capture(page));
  expect(tree.off / tree.pixels).toBeGreaterThan(0.02);

  await toggle(page).click();
  await waitIdle(page, 'qr');
  await expect(toggle(page)).toHaveText('나무로 보기');
  await expect(page.locator('#scene-status')).toHaveText('지금 화면: QR 코드');

  if (testInfo.project.use.hasTouch) await canvas(page).tap();
  else await canvas(page).click();
  await waitIdle(page, 'tree');
  await expect(toggle(page)).toHaveText('QR 코드로 보기');
  await expect(page.locator('#scene-status')).toHaveText('지금 화면: 나무');

  await toggle(page).click();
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
  await toggle(page).click();
  await page.waitForTimeout(TRANSITION.durationMs * 0.3);
  await expect(scene(page)).toHaveAttribute('data-state', 'busy');
  await toggle(page).click();
  await waitIdle(page, 'tree');

  await toggle(page).click();
  await waitIdle(page, 'qr');
  const png = await capture(page);
  expect(decode(png)).toBe(link.expected);
  expectOnlyPalette(png);
});

test('a pixel ratio change alone redraws the flat QR at the new resolution', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1440', 'one viewport is enough');
  const link = scanCase('query');
  await openLink(page, link.input);
  await toggle(page).click();
  await waitIdle(page, 'qr');
  const ratio = () =>
    canvas(page).evaluate((c: HTMLCanvasElement) => c.width / Math.round(c.clientWidth));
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
  await expect(scene(page)).toHaveAttribute('data-state', 'idle');
  expect(decode(await capture(page))).toBe(link.expected);
});

/**
 * Press the mode button and count the animation frames drawn until the scene is idle.
 * Counting frames, not milliseconds, keeps the check independent of how busy the
 * machine is (a single software-rendered frame can take most of a second).
 */
async function framesForOneSwitch(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const box = document.getElementById('scene');
        const button = document.getElementById('mode-toggle');
        if (!box || !button) throw new Error('missing scene');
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
        button.click();
      }),
  );
}

test('reduced motion switches in one frame, without the animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const link = scanCase('short');
  await openLink(page, link.input);
  expect(await framesForOneSwitch(page)).toBe(1);
  await waitIdle(page, 'qr');
  const png = await capture(page);
  expect(decode(png)).toBe(link.expected);
  expectOnlyPalette(png);

  // The same count sees the animation once motion is allowed again. Frame time is capped
  // at 250 ms, so the run takes at least durationMs / 250 frames however slow they are.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await framesForOneSwitch(page)).toBeGreaterThanOrEqual(TRANSITION.durationMs / 250);
  await waitIdle(page, 'tree');
});

test('a typed link replaces the code and the share hash; a bad one shows an error', async ({
  page,
}) => {
  const problems = watchProblems(page);
  await openLink(page, scanCase('short').input);

  const input = page.locator('#link-input');
  await input.fill('  example.com/typed?x=1 ');
  await input.press('Enter');
  await expect(input).toHaveValue('https://example.com/typed?x=1');
  await waitIdle(page, 'tree');
  // The season and color keys come along with their defaults.
  expect(await page.evaluate(() => location.hash)).toBe(
    `#u=${encodeURIComponent('https://example.com/typed?x=1')}&s=spring&c=cherry`,
  );

  await input.fill('javascript:alert(1)');
  await page.getByRole('button', { name: '만들기' }).click();
  await expect(page.locator('#link-error')).toHaveText('웹 주소(http, https)만 넣을 수 있어요.');
  await expect(input).toHaveAttribute('aria-invalid', 'true');

  await toggle(page).click();
  await waitIdle(page, 'qr');
  const png = await capture(page);
  expect(decode(png)).toBe('https://example.com/typed?x=1');
  expectOnlyPalette(png);
  expect(problems).toEqual([]);
});

test('an invalid share hash falls back to the default link', async ({ page }) => {
  await page.goto(`./#u=${encodeURIComponent('javascript:alert(1)')}`);
  await waitIdle(page, 'tree');
  await expect(page.locator('#link-input')).toHaveValue('https://github.com/seongj-un/qr-tree');
});

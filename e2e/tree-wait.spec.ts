import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { DEFAULT_LINK } from '../src/share';
import { capture, PAGE_BACKGROUND, pill, stage, waitIdle, watchProblems } from './helpers';

/**
 * The tree worker's script is held back at least this long, and until the test lets it go
 * after looking at the waiting stage (SwiftShader can take seconds to show the first frame).
 */
const WORKER_DELAY_MS = 3000;

/** Hold the tree worker's script until `release` (and at least WORKER_DELAY_MS). */
async function holdWorker(page: Page): Promise<{ release: () => void; released: () => boolean }> {
  let released = false;
  let release: () => void = () => undefined;
  const go = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/tree.worker-*.js', async (route) => {
    await Promise.all([new Promise((resolve) => setTimeout(resolve, WORKER_DELAY_MS)), go]);
    released = true;
    await route.continue();
  });
  return { release: () => release(), released: () => released };
}

/**
 * Count the animation frames the page runs from the tree's arrival (`data-tree` appears)
 * until the stage is idle with it. The scene requests frames only while something moves,
 * so the grow-in shows as several frames and an arrival without motion as exactly one.
 */
async function countArrivalFrames(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const box = document.getElementById('stage');
    if (!box) throw new Error('missing stage');
    const seen = { frames: 0, arrived: false, done: false };
    (window as unknown as { arrival: typeof seen }).arrival = seen;
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      original((time) => {
        if (seen.arrived && !seen.done) seen.frames++;
        callback(time);
      });
    const look = (): void => {
      if (box.dataset['tree']) seen.arrived = true;
      if (seen.arrived && box.dataset['state'] === 'idle') {
        seen.done = true;
        observer.disconnect();
        window.requestAnimationFrame = original;
      }
    };
    const observer = new MutationObserver(look);
    observer.observe(box, { attributes: true });
  });
  return async () => {
    await expect
      .poll(
        () =>
          page.evaluate(() => (window as unknown as { arrival: { done: boolean } }).arrival.done),
        {
          timeout: 90_000,
        },
      )
      .toBe(true);
    return page.evaluate(
      () => (window as unknown as { arrival: { frames: number } }).arrival.frames,
    );
  };
}

const effects = (page: Page) =>
  page.evaluate(() => ({
    filter: getComputedStyle(document.getElementById('stage-view') as HTMLElement).filter,
    vignette: getComputedStyle(document.getElementById('vignette') as HTMLElement).opacity,
  }));

const hexToRgb = (hex: string): [number, number, number] => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

/**
 * Share of pixels that are not the background in the rows from `from` to `to` (shares of
 * the capture height): the band above the ground where the crown stands, at both widths.
 */
function drawnShare(png: PNG, from: number, to: number): number {
  const [r, g, b] = hexToRgb(PAGE_BACKGROUND);
  const y0 = Math.round(png.height * from);
  const y1 = Math.round(png.height * to);
  let drawn = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4;
      const d =
        Math.abs((png.data[i] ?? 0) - r) +
        Math.abs((png.data[i + 1] ?? 0) - g) +
        Math.abs((png.data[i + 2] ?? 0) - b);
      if (d > 12) drawn++;
    }
  }
  return drawn / ((y1 - y0) * png.width);
}

test('the ground waits at rest while the tree is grown, and the tree grows in when it comes', async ({
  page,
}) => {
  const problems = watchProblems(page);
  const worker = await holdWorker(page);
  await page.goto(`./#u=${encodeURIComponent(DEFAULT_LINK)}`);
  await expect(stage(page)).toHaveAttribute('data-view', 'scene');
  await expect(stage(page)).toHaveAttribute('data-mode', 'tree');

  // While the tree is grown: the ground at rest, with no blur and no vignette, and no tree.
  for (let i = 0; i < 4; i++) {
    expect(await effects(page)).toEqual({ filter: 'none', vignette: '0' });
    expect(await stage(page).getAttribute('data-tree')).toBeNull();
    expect(await stage(page).getAttribute('data-state')).toBe('busy');
    await page.waitForTimeout(250);
  }
  const waiting = await capture(page);

  // Presses while there is no tree are ignored: the stage, then the hint pill.
  await stage(page).click();
  await expect(stage(page)).toHaveAttribute('data-mode', 'tree');
  await pill(page).click();
  await expect(stage(page)).toHaveAttribute('data-mode', 'tree');
  expect(await stage(page).getAttribute('data-tree')).toBeNull();
  expect(worker.released()).toBe(false);

  // The tree arrives from the worker and grows in over several frames; the view stays
  // the tree view. A build that shows the grown tree at once draws a single frame.
  const arrivalFrames = await countArrivalFrames(page);
  worker.release();
  const frames = await arrivalFrames();
  test.info().annotations.push({ type: 'frames from arrival to idle', description: `${frames}` });
  expect(frames).toBeGreaterThan(1);
  await expect(stage(page)).toHaveAttribute('data-tree', 'worker');
  await waitIdle(page, 'tree');
  const grown = await capture(page);
  expect(await effects(page)).toEqual({ filter: 'none', vignette: '0' });

  // The crown fills the band above the ground, which held only sky while waiting.
  for (const [name, png] of [
    ['waiting', waiting],
    ['grown', grown],
  ] as const) {
    const path = test.info().outputPath(`${name}.png`);
    writeFileSync(path, PNG.sync.write(png));
    await test.info().attach(name, { path, contentType: 'image/png' });
  }
  const before = drawnShare(waiting, 0.1, 0.45);
  const after = drawnShare(grown, 0.1, 0.45);
  test.info().annotations.push({
    type: 'drawn share, rows 10-45%',
    description: `waiting ${before.toFixed(4)}, grown ${after.toFixed(4)}`,
  });
  // Locally (Chromium 145, SwiftShader): waiting 0 at both widths, grown 0.19 at 1440 and
  // 0.15 at 360; the limits leave room for rendering differences.
  expect(before).toBeLessThan(0.02);
  expect(after).toBeGreaterThan(0.08);
  expect(problems).toEqual([]);
});

test('with reduced motion the tree appears in one frame when it comes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const problems = watchProblems(page);
  const worker = await holdWorker(page);
  await page.goto(`./#u=${encodeURIComponent(DEFAULT_LINK)}`);
  await expect(stage(page)).toHaveAttribute('data-view', 'scene');
  await expect(stage(page)).toHaveAttribute('data-mode', 'tree');
  expect(await effects(page)).toEqual({ filter: 'none', vignette: '0' });
  const arrivalFrames = await countArrivalFrames(page);
  worker.release();
  expect(await arrivalFrames()).toBe(1);
  await waitIdle(page, 'tree');
  expect(await effects(page)).toEqual({ filter: 'none', vignette: '0' });
  expect(problems).toEqual([]);
});

test('the scene image waits for the tree: its menu item is off until the tree comes', async ({
  page,
}) => {
  const problems = watchProblems(page);
  const worker = await holdWorker(page);
  await page.goto(`./#u=${encodeURIComponent(DEFAULT_LINK)}`);
  await expect(stage(page)).toHaveAttribute('data-view', 'scene');
  const share = page.locator('#share');
  const sceneItem = page.locator('#share-menu [data-action="save-scene"]');
  await share.click();
  await expect(sceneItem).toBeDisabled();
  await expect(page.locator('#share-menu [data-action="save-qr"]')).toBeEnabled();
  // Pressing the disabled item does nothing: the menu stays and no image is made.
  await sceneItem.click({ force: true });
  await expect(page.locator('#share-menu')).toHaveCount(1);
  // Nor does it drop the focus out of the menu (issue #13).
  const focusInMenu = () =>
    page.evaluate(() => document.getElementById('share-menu')?.contains(document.activeElement));
  expect(await focusInMenu()).toBe(true);
  expect(worker.released()).toBe(false);

  // The tree arrives while the menu is open: the item turns on and saves.
  worker.release();
  await expect(sceneItem).toBeEnabled({ timeout: 90_000 });
  const [file] = await Promise.all([page.waitForEvent('download'), sceneItem.click()]);
  const png = PNG.sync.read(await readFile(await file.path()));
  expect([png.width, png.height]).toEqual([2048, 2048]);
  expect(problems).toEqual([]);
});

import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { DEFAULT_LINK } from '../src/share';
import { capture, PAGE_BACKGROUND, pill, stage, waitIdle, watchProblems } from './helpers';

/**
 * The tree worker's script is held back at least this long, and until the test has looked
 * at the waiting stage (SwiftShader can take seconds to show the first frame).
 */
const WORKER_DELAY_MS = 3000;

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
  let released = false;
  let looked: () => void = () => undefined;
  const lookedAtWait = new Promise<void>((resolve) => (looked = resolve));
  await page.route('**/tree.worker-*.js', async (route) => {
    await Promise.all([
      new Promise((resolve) => setTimeout(resolve, WORKER_DELAY_MS)),
      lookedAtWait,
    ]);
    released = true;
    await route.continue();
  });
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
  expect(released).toBe(false);
  looked();

  // The tree arrives from the worker and grows in; the view stays the tree view.
  await expect(stage(page)).toHaveAttribute('data-tree', 'worker', { timeout: 90_000 });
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

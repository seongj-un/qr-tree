import { test } from '@playwright/test';
import { join } from 'node:path';
import { DEFAULT_LINK } from '../src/share';
import { openLink, turn, waitIdle } from './helpers';

/** Review screenshots, not a check: `SHOTS_DIR=/path npx playwright test shots`. */
const dir = process.env['SHOTS_DIR'];

test.skip(!dir, 'set SHOTS_DIR to take review screenshots');

const out = (name: string) => join(dir ?? '', name);

test('screenshots', async ({ page }, testInfo) => {
  const name = testInfo.project.name;
  await openLink(page, DEFAULT_LINK);
  await page.screenshot({ path: out(`${name}-tree.png`) });
  await turn(page);
  await waitIdle(page, 'qr');
  await page.screenshot({ path: out(`${name}-qr.png`) });

  // The other seasons, in the tree view.
  await turn(page);
  await waitIdle(page, 'tree');
  for (const [season, color] of [
    ['summer', 'teal'],
    ['autumn', 'red'],
  ] as const) {
    await page.locator(`#seasons [data-id="${season}"]`).click();
    await page.locator(`#dots [data-id="${color}"]`).click();
    await waitIdle(page, 'tree');
    await page.screenshot({ path: out(`${name}-tree-${season}-${color}.png`) });
  }

  // States: the share menu, a link error.
  await page.locator('#share').click();
  await page.screenshot({ path: out(`${name}-menu.png`) });
  await page.keyboard.press('Escape');
  await page.locator('#url').fill('나무 심는 날');
  await page.locator('#url').press('Enter');
  await page.screenshot({ path: out(`${name}-error.png`) });

  // The exported images, as the person would get them.
  await page.locator('#url').fill('');
  await page.locator('#url').blur();
  for (const action of ['save-qr', 'save-scene']) {
    await page.locator('#share').click();
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.locator(`#share-menu [data-action="${action}"]`).click(),
    ]);
    await file.saveAs(out(`${name}-${file.suggestedFilename()}`));
  }
});

import { test } from '@playwright/test';
import { join } from 'node:path';
import { openLink, toggle, waitIdle } from './helpers';

/** Review screenshots, not a check: `SHOTS_DIR=/path npx playwright test shots`. */
const dir = process.env['SHOTS_DIR'];

test.skip(!dir, 'set SHOTS_DIR to take review screenshots');

test('screenshots', async ({ page }, testInfo) => {
  const name = testInfo.project.name;
  await openLink(page, 'https://github.com/seongj-un/qr-tree');
  await page.screenshot({ path: join(dir ?? '', `${name}-tree.png`) });
  await toggle(page).click();
  await waitIdle(page, 'qr');
  await page.screenshot({ path: join(dir ?? '', `${name}-qr.png`) });

  // The exported images, as the person would get them.
  for (const button of ['#save-qr', '#save-scene']) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator(button).click()]);
    await file.saveAs(join(dir ?? '', `${name}-${file.suggestedFilename()}`));
  }
  await page.screenshot({ path: join(dir ?? '', `${name}-after-export.png`) });
});

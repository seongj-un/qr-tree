import { expect, test } from '@playwright/test';
import { scanCase } from '../src/testing/scan-cases';
import { capture, decode, expectOnlyPalette, toggle, waitIdle, watchProblems } from './helpers';

test('without WebGL the flat QR is drawn in 2D, decodes and follows a new link', async ({
  page,
}) => {
  const problems = watchProblems(page);
  const link = scanCase('query');
  await page.goto(`./#u=${encodeURIComponent(link.input)}`);
  await waitIdle(page, 'qr');
  await expect(page.locator('#fallback-note')).toBeVisible();
  await expect(toggle(page)).toBeHidden();
  const png = await capture(page);
  expect(decode(png)).toBe(link.expected);
  expectOnlyPalette(png);

  const input = page.locator('#link-input');
  await input.fill('example.com/fallback');
  await input.press('Enter');
  await expect(async () => {
    expect(decode(await capture(page))).toBe('https://example.com/fallback');
  }).toPass();
  // three.js logs why it could not create the context; that is the case under test.
  expect(problems.filter((p) => !p.includes('THREE.WebGLRenderer'))).toEqual([]);
});

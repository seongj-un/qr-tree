import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';
import { scanCase } from '../src/testing/scan-cases';
import {
  capture,
  decode,
  expectOnlyPalette,
  flatCanvas,
  linkInput,
  pill,
  stage,
  watchProblems,
} from './helpers';

/** three.js logs why it could not create the context; that is the case under test. */
const unexpected = (problems: string[]) =>
  problems.filter((p) => !p.includes('THREE.WebGLRenderer'));

test('without WebGL the upright 2D code shows, decodes and follows a new link', async ({
  page,
}) => {
  const problems = watchProblems(page);
  const link = scanCase('query');
  await page.goto(`./#u=${encodeURIComponent(link.input)}&s=summer&c=teal`);
  await expect(stage(page)).toHaveAttribute('data-view', 'flat2d');
  await expect(stage(page)).toHaveAttribute('data-state', 'idle');
  await expect(pill(page)).toHaveText('이 브라우저에서는 QR 코드만 보여요');
  await expect(stage(page)).not.toHaveAttribute('role', 'button');
  await expect(page.locator('#scene-canvas')).toHaveCount(0);

  const png = await capture(page, flatCanvas(page));
  expect(decode(png)).toBe(link.expected);
  expectOnlyPalette(png, 'summer', 'teal');

  await linkInput(page).fill('example.com/fallback');
  await linkInput(page).press('Enter');
  await expect(async () => {
    expect(decode(await capture(page, flatCanvas(page)))).toBe('https://example.com/fallback');
  }).toPass();

  // A new color redraws the 2D code in its tones.
  await page.locator('#dots [data-id="olive"]').click();
  await expect(async () => {
    expectOnlyPalette(await capture(page, flatCanvas(page)), 'summer', 'olive');
  }).toPass();
  expect(unexpected(problems)).toEqual([]);
});

test('without WebGL the QR image still saves, and the scene item is disabled', async ({ page }) => {
  const problems = watchProblems(page);
  const link = scanCase('short');
  await page.goto(`./#u=${encodeURIComponent(link.input)}`);
  await expect(stage(page)).toHaveAttribute('data-view', 'flat2d');

  await page.locator('#share').click();
  await expect(page.locator('#share-menu [data-action="save-scene"]')).toBeDisabled();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#share-menu [data-action="save-qr"]').click(),
  ]);
  const png = PNG.sync.read(await readFile(await file.path()));
  expect(decode(png)).toBe(link.expected);
  await expect(pill(page)).toHaveText('QR 이미지를 저장했어요');
  // After the message the info comes back: there is still only the code to show.
  await expect(pill(page)).toHaveText('이 브라우저에서는 QR 코드만 보여요', { timeout: 10_000 });
  expect(unexpected(problems)).toEqual([]);
});

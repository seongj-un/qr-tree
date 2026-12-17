import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';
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

test('without WebGL the QR image still saves, and the scene image says why it cannot', async ({
  page,
}) => {
  const link = scanCase('short');
  await page.goto(`./#u=${encodeURIComponent(link.input)}`);
  await waitIdle(page, 'qr');
  const status = page.locator('#tool-status');

  await page.locator('#save-scene').click();
  await expect(status).toHaveText(
    '이 브라우저에서는 3D 화면을 쓸 수 없어서 장면 이미지를 만들 수 없어요.',
  );

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#save-qr').click(),
  ]);
  const png = PNG.sync.read(await readFile(await file.path()));
  expect(decode(png)).toBe(link.expected);
  await expect(status).toHaveText('QR 이미지를 내려받았어요.');
});

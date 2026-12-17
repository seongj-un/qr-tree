import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { exportModulePx } from '../src/export/qr-image';
import { encodeQr } from '../src/qr';
import { scanCase } from '../src/testing/scan-cases';
import {
  canvas,
  capture,
  decode,
  expectOnlyPalette,
  openLink,
  toggle,
  waitIdle,
  watchProblems,
} from './helpers';

const status = (page: Page) => page.locator('#tool-status');

async function readPng(download: Download): Promise<PNG> {
  return PNG.sync.read(await readFile(await download.path()));
}

async function download(page: Page, button: string): Promise<Download> {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(button).click()]);
  return file;
}

for (const name of ['short', 'long-200']) {
  test(`the QR image download decodes to the link and follows the name rule (${name})`, async ({
    page,
  }) => {
    const problems = watchProblems(page);
    const link = scanCase(name);
    // The season and color in the hash name the file.
    await openLink(page, link.input, '&s=autumn&c=crimson');
    const file = await download(page, '#save-qr');
    const host = new URL(link.expected).hostname;
    expect(file.suggestedFilename()).toBe(`qr-tree-${host}-autumn-crimson.png`);
    const png = await readPng(file);
    const encoded = encodeQr(link.expected);
    if (!encoded.ok) throw new Error('did not encode');
    const modulePx = exportModulePx(encoded.qr.size);
    expect([png.width, png.height]).toEqual([
      (encoded.qr.size + 8) * modulePx,
      (encoded.qr.size + 8) * modulePx,
    ]);
    expect(decode(png)).toBe(link.expected);
    await expect(status(page)).toHaveText('QR 이미지를 내려받았어요.');
    expect(problems).toEqual([]);
  });
}

test('the scene image is a 2048 px opaque render, and the screen is unchanged after it', async ({
  page,
}, testInfo) => {
  const problems = watchProblems(page);
  const link = scanCase('query');
  await openLink(page, link.input);
  await toggle(page).click();
  await waitIdle(page, 'qr');
  // Put a one-line message in the status line first, so the scene save only swaps one
  // line for another and the layout around the canvas cannot move with the fonts.
  await download(page, '#save-qr');
  await expect(status(page)).toHaveText('QR 이미지를 내려받았어요.');
  const boxBefore = await canvas(page).boundingBox();
  const before = await capture(page);

  const file = await download(page, '#save-scene');
  expect(file.suggestedFilename()).toBe(
    `qr-tree-${new URL(link.expected).hostname}-spring-cherry-scene.png`,
  );
  const png = await readPng(file);
  expect([png.width, png.height]).toEqual([2048, 2048]);
  const colors = new Set<number>();
  for (let i = 0; i < png.data.length; i += 4) {
    if (png.data[i + 3] !== 255) throw new Error(`transparent pixel at ${i / 4}`);
    colors.add(png.data.readUInt32BE(i));
  }
  // A tree and its shading, not a blank or a flat code.
  expect(colors.size).toBeGreaterThan(50);
  await expect(status(page)).toHaveText('장면 이미지를 내려받았어요.');

  // The flat QR on screen came back exactly: same place, same pixels, palette only, decodes.
  await waitIdle(page, 'qr');
  expect(await canvas(page).boundingBox(), 'the canvas moved or changed size').toEqual(boxBefore);
  const after = await capture(page);
  if (!after.data.equals(before.data)) {
    // Keep both frames in the report so a CI-only difference can be looked at.
    for (const [name, png] of [
      ['before', before],
      ['after', after],
    ] as const) {
      await testInfo.attach(`${name}.png`, { body: PNG.sync.write(png), contentType: 'image/png' });
    }
  }
  expect(after.data.equals(before.data), 'the flat QR changed after the export').toBe(true);
  expectOnlyPalette(after);
  expect(decode(after)).toBe(link.expected);
  expect(problems).toEqual([]);
});

test('copy puts the share address on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const problems = watchProblems(page);
  await openLink(page, 'example.com/copy?a=1');
  await page.locator('#season-select').selectOption('summer');
  await page.locator('#copy-link').click();
  await expect(status(page)).toHaveText('공유 링크를 복사했어요.');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(await page.evaluate(() => location.href));
  expect(new URL(copied).hash).toBe(
    `#u=${encodeURIComponent('https://example.com/copy?a=1')}&s=summer&c=green`,
  );
  expect(problems).toEqual([]);
});

/** Tap every connection to the speakers with an analyser, so the test can read levels. */
async function tapAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => unknown;
    const taps = new WeakMap<BaseAudioContext, AnalyserNode>();
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      const result = connect.apply(this, args);
      if (args[0] instanceof AudioDestinationNode) {
        let tap = taps.get(this.context);
        if (!tap) {
          tap = this.context.createAnalyser();
          tap.fftSize = 32768;
          taps.set(this.context, tap);
          (window as unknown as { audioProbe: unknown }).audioProbe = {
            ctx: this.context,
            tap,
          };
        }
        connect.call(this, tap);
      }
      return result;
    } as typeof AudioNode.prototype.connect;
  });
}

interface Level {
  state: string;
  rmsDb: number;
  peak: number;
}

/** RMS (dBFS) and peak of what reaches the speakers, over about 2 s. */
async function measure(page: Page): Promise<Level> {
  return page.evaluate(async () => {
    const probe = (window as unknown as { audioProbe?: { ctx: AudioContext; tap: AnalyserNode } })
      .audioProbe;
    if (!probe) return { state: 'none', rmsDb: -Infinity, peak: 0 };
    const data = new Float32Array(probe.tap.fftSize);
    let sum = 0;
    let count = 0;
    let peak = 0;
    for (let read = 0; read < 3; read++) {
      probe.tap.getFloatTimeDomainData(data);
      for (const v of data) {
        sum += v * v;
        peak = Math.max(peak, Math.abs(v));
      }
      count += data.length;
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    return { state: probe.ctx.state, rmsDb: 10 * Math.log10(sum / count), peak };
  });
}

const audioState = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { audioProbe?: { ctx: AudioContext } }).audioProbe?.ctx.state,
  );

async function setVisibility(page: Page, state: 'hidden' | 'visible'): Promise<void> {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

test('the ambience plays each season at a low level, and stops when hidden or off', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1440', 'one browser run is enough for audio');
  await tapAudio(page);
  const problems = watchProblems(page);
  await openLink(page, 'example.com/sound');
  const sound = page.locator('#sound-toggle');

  // Off by default: no context at all.
  await page.waitForTimeout(500);
  expect(await audioState(page)).toBeUndefined();

  await sound.click();
  await expect(sound).toHaveText('배경음 끄기');
  const levels: Record<string, Level> = {};
  for (const season of ['spring', 'summer', 'autumn'] as const) {
    if (season !== 'spring') await page.locator('#season-select').selectOption(season);
    // Past the 1.5 s fade in or the 2 s crossfade.
    await page.waitForTimeout(2500);
    levels[season] = await measure(page);
  }
  console.log(`ambience levels: ${JSON.stringify(levels)}`);
  for (const level of Object.values(levels)) {
    expect(level.state).toBe('running');
    // Audible, and nowhere near loud: the master gain caps at 0.25.
    expect(level.rmsDb).toBeGreaterThan(-80);
    expect(level.peak).toBeGreaterThan(0);
    expect(level.peak).toBeLessThanOrEqual(0.25);
  }
  expect(page.url()).toContain('&s=autumn&c=orange');

  await setVisibility(page, 'hidden');
  await expect.poll(() => audioState(page)).toBe('suspended');
  await setVisibility(page, 'visible');
  await expect.poll(() => audioState(page)).toBe('running');

  await sound.click();
  await expect(sound).toHaveText('배경음 켜기');
  await expect.poll(() => audioState(page)).toBe('suspended');
  expect(problems).toEqual([]);
});

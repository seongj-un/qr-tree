import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { AMBIENCE } from '../src/audio/ambience';
import { AMBIENCE_PEAK, effectLevel } from '../src/audio/voices';
import { exportModulePx } from '../src/export/qr-image';
import { encodeQr } from '../src/qr';
import { scanCase } from '../src/testing/scan-cases';
import {
  canvas,
  capture,
  decode,
  expectOnlyPalette,
  openLink,
  pill,
  turn,
  waitIdle,
  watchProblems,
} from './helpers';

async function readPng(download: Download): Promise<PNG> {
  return PNG.sync.read(await readFile(await download.path()));
}

/** Open the save and share menu and pick an item. */
async function menu(page: Page, action: 'save-qr' | 'save-scene' | 'copy-link'): Promise<void> {
  await page.locator('#share').click();
  await page.locator(`#share-menu [data-action="${action}"]`).click();
}

async function download(page: Page, action: 'save-qr' | 'save-scene'): Promise<Download> {
  const [file] = await Promise.all([page.waitForEvent('download'), menu(page, action)]);
  return file;
}

for (const name of ['short', 'limit']) {
  test(`the QR image download decodes to the link and follows the name rule (${name})`, async ({
    page,
  }) => {
    const problems = watchProblems(page);
    const link = scanCase(name);
    // The season and color in the hash name the file and color the modules.
    await openLink(page, link.input, '&s=autumn&c=crimson');
    const file = await download(page, 'save-qr');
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
    // Light modules for the quiet zone, the combination's dark tones for the code.
    expectOnlyPalette(png, 'autumn', 'crimson');
    await expect(pill(page)).toHaveText('QR 이미지를 저장했어요');
    await expect(page.locator('#share')).toBeFocused();
    expect(problems).toEqual([]);
  });
}

test('the scene image is a 2048 px opaque render, and the screen is unchanged after it', async ({
  page,
}, testInfo) => {
  const problems = watchProblems(page);
  const link = scanCase('query');
  await openLink(page, link.input);
  await turn(page);
  await waitIdle(page, 'qr');
  await download(page, 'save-qr');
  await expect(pill(page)).toHaveText('QR 이미지를 저장했어요');
  const boxBefore = await canvas(page).boundingBox();
  const before = await capture(page);

  const file = await download(page, 'save-scene');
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
  await expect(pill(page)).toHaveText('장면 이미지를 저장했어요');

  // The flat QR on screen came back exactly: same place, same pixels, palette only, decodes.
  await waitIdle(page, 'qr');
  expect(await canvas(page).boundingBox(), 'the canvas moved or changed size').toEqual(boxBefore);
  const after = await capture(page);
  if (!after.data.equals(before.data)) {
    // Keep both frames in the report so a CI-only difference can be looked at.
    for (const [name, frame] of [
      ['before', before],
      ['after', after],
    ] as const) {
      await testInfo.attach(`${name}.png`, {
        body: PNG.sync.write(frame),
        contentType: 'image/png',
      });
    }
  }
  expect(after.data.equals(before.data), 'the flat QR changed after the export').toBe(true);
  expectOnlyPalette(after);
  expect(decode(after)).toBe(link.expected);
  expect(problems).toEqual([]);
});

test('copy puts the share address on the clipboard, for the tree on screen', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const problems = watchProblems(page);
  await openLink(page, 'example.com/copy?a=1');
  await page.locator('#seasons [data-id="summer"]').click();
  // An invalid link in the field does not change what is shared (the tree on screen).
  await page.locator('#url').fill('not a link');
  await page.locator('#url').press('Enter');
  await menu(page, 'copy-link');
  await expect(page.locator('#announcer')).toHaveText('링크를 복사했어요');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(await page.evaluate(() => location.href));
  expect(new URL(copied).hash).toBe(
    `#u=${encodeURIComponent('https://example.com/copy?a=1')}&s=summer&c=green`,
  );
  expect(problems).toEqual([]);
});

/** Tap every connection to the speakers, left and right apart, so the test can read levels. */
async function tapAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => unknown;
    const taps = new WeakMap<BaseAudioContext, AudioNode>();
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      const result = connect.apply(this, args);
      if (args[0] instanceof AudioDestinationNode) {
        let tap = taps.get(this.context);
        if (!tap) {
          // Up-mix to stereo the way the speakers do (mono goes to both sides) before
          // splitting: a splitter up-mixes discretely, so a mono signal (summer, and spring
          // between bird bursts) read as silence on the right and 3 dB too quiet overall.
          const speakers = this.context.createGain();
          speakers.channelCount = 2;
          speakers.channelCountMode = 'explicit';
          speakers.channelInterpretation = 'speakers';
          const splitter = this.context.createChannelSplitter(2);
          connect.call(speakers, splitter);
          const channels = [0, 1].map((output) => {
            const analyser = this.context.createAnalyser();
            analyser.fftSize = 32768;
            connect.call(splitter, analyser, output);
            return analyser;
          });
          tap = speakers;
          taps.set(this.context, speakers);
          (window as unknown as { audioProbe: unknown }).audioProbe = {
            ctx: this.context,
            channels,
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

/**
 * RMS (dBFS, both channels) and the highest channel peak, over `reads` analyser windows
 * read 740 ms apart (about 5 s for 7; 32768 samples nearly tile that at 44.1 kHz).
 */
async function measure(page: Page, reads = 7): Promise<Level> {
  return page.evaluate(async (reads) => {
    const probe = (
      window as unknown as { audioProbe?: { ctx: AudioContext; channels: AnalyserNode[] } }
    ).audioProbe;
    if (!probe) return { state: 'none', rmsDb: -Infinity, peak: 0 };
    const data = new Float32Array(32768);
    let sum = 0;
    let count = 0;
    let peak = 0;
    for (let read = 0; read < reads; read++) {
      for (const channel of probe.channels) {
        channel.getFloatTimeDomainData(data);
        for (const v of data) {
          sum += v * v;
          peak = Math.max(peak, Math.abs(v));
        }
        count += data.length;
      }
      await new Promise((resolve) => setTimeout(resolve, 740));
    }
    return { state: probe.ctx.state, rmsDb: 10 * Math.log10(sum / count), peak };
  }, reads);
}

/**
 * Press the stage (fold or unfold sound) and return the highest channel peak over the
 * next second: two analyser windows of 0.74 s, read 0.35 s and 1.05 s after the press.
 */
async function pressPeak(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const probe = (window as unknown as { audioProbe?: { channels: AnalyserNode[] } }).audioProbe;
    const stage = document.getElementById('stage');
    if (!probe || !stage) return Infinity;
    const data = new Float32Array(32768);
    let peak = 0;
    stage.click();
    for (const wait of [350, 700]) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      for (const channel of probe.channels) {
        channel.getFloatTimeDomainData(data);
        for (const v of data) peak = Math.max(peak, Math.abs(v));
      }
    }
    return peak;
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

test('the ambience plays each season near the design level, and stops when hidden or off', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1440', 'one browser run is enough for audio');
  await tapAudio(page);
  const problems = watchProblems(page);
  await openLink(page, 'example.com/sound');
  const sound = page.locator('#sound');

  // Off by default: no context at all.
  await page.waitForTimeout(500);
  expect(await audioState(page)).toBeUndefined();

  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  const levels: Record<string, Level> = {};
  const presses: Record<string, number[]> = {};
  for (const season of ['spring', 'summer', 'autumn'] as const) {
    if (season !== 'spring') await page.locator(`#seasons [data-id="${season}"]`).click();
    // Past the 1.5 s fade in or the 2 s crossfade.
    await page.waitForTimeout(2500);
    levels[season] = await measure(page);
    // The fold sound (rustle and knock), then the unfold rustle, over the ambience.
    await waitIdle(page, 'tree');
    const fold = await pressPeak(page);
    await waitIdle(page, 'qr');
    const unfold = await pressPeak(page);
    await waitIdle(page, 'tree');
    presses[season] = [fold, unfold];
  }
  console.log(
    `ambience levels: ${JSON.stringify(levels)}, press peaks: ${JSON.stringify(presses)}`,
  );
  for (const level of Object.values(levels)) {
    expect(level.state).toBe('running');
    // About -30 dBFS; 5 s windows of birds and gusts vary by several dB.
    expect(level.rmsDb).toBeGreaterThan(-42);
    expect(level.rmsDb).toBeLessThan(-26);
    expect(level.peak).toBeLessThanOrEqual(0.25);
  }
  for (const peaks of Object.values(presses)) {
    for (const peak of peaks) expect(peak).toBeLessThanOrEqual(0.25);
  }
  expect(page.url()).toContain('&s=autumn&c=orange');

  await setVisibility(page, 'hidden');
  await expect.poll(() => audioState(page)).toBe('suspended');
  await setVisibility(page, 'visible');
  await expect.poll(() => audioState(page)).toBe('running');

  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => audioState(page)).toBe('suspended');
  expect(problems).toEqual([]);
});

/**
 * The loudness check in Chromium over a window of more than 30 s per season, to confirm
 * the Node offline measurement (src/audio/loudness.test.ts) that set the trims. The
 * ceiling holds the ambience under AMBIENCE_PEAK whatever the random voices do. The
 * loudest a press can add is the knock, a full-scale sine at the effect level through
 * the master gain; the rustle peaks lower (checked offline).
 */
for (const season of ['spring', 'summer', 'autumn'] as const) {
  test(`the ${season} ambience over 32 s: about -30 dBFS, and room for a press under 0.25`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'one browser run is enough for audio');
    test.setTimeout(150_000);
    await tapAudio(page);
    await openLink(page, 'example.com/sound', `&s=${season}`);
    await page.locator('#sound').click();
    // Past the 1.5 s fade in.
    await page.waitForTimeout(2500);
    const level = await measure(page, 44);
    const knock = AMBIENCE.masterGain * effectLevel(season);
    console.log(
      `${season} ambience over 32 s: ${JSON.stringify(level)}, ceiling ${AMBIENCE_PEAK[season]}, knock ${knock.toFixed(4)}`,
    );
    testInfo.annotations.push({ type: 'ambience', description: JSON.stringify(level) });
    expect(level.state).toBe('running');
    expect(level.rmsDb).toBeGreaterThan(-32);
    expect(level.rmsDb).toBeLessThan(-28);
    expect(level.peak).toBeLessThanOrEqual(AMBIENCE_PEAK[season]);
    expect(level.peak + knock).toBeLessThanOrEqual(0.25);
  });
}

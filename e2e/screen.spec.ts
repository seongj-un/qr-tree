import { expect, test } from '@playwright/test';
import { encodeQr } from '../src/qr';
import { DEFAULT_LINK } from '../src/share';
import { scanCase } from '../src/testing/scan-cases';
import {
  canvas,
  capture,
  decode,
  expectBrandClear,
  expectOnlyPalette,
  firstLine,
  flatCanvas,
  frameReport,
  linkInput,
  openLink,
  overflowX,
  pill,
  stage,
  turn,
  waitIdle,
  watchProblems,
} from './helpers';

const hash = (page: import('@playwright/test').Page) => page.evaluate(() => location.hash);

test('the layout fits: design stage size, no overflow down to 320 px', async ({
  page,
}, testInfo) => {
  const problems = watchProblems(page);
  await openLink(page, scanCase('short').input);
  // The tree is grown in the module worker under the built page's CSP, not on the page's
  // own thread (the fallback blocks it for hundreds of milliseconds).
  await expect(stage(page)).toHaveAttribute('data-tree', 'worker');
  const box = await stage(page).boundingBox();
  const expected =
    testInfo.project.name === 'desktop-1440'
      ? { width: 1440, height: 634 }
      : { width: 360, height: 522 };
  expect({ width: box?.width, height: box?.height }).toEqual(expected);
  expect(await overflowX(page)).toBe(0);

  // Spring has six color dots, the most of any season.
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.locator('#dots .dot')).toHaveCount(6);
  expect(await overflowX(page)).toBe(0);
  for (const id of ['url', 'share', 'sound']) {
    const rect = await page.locator(`#${id}`).boundingBox();
    expect(rect && rect.x + rect.width, id).toBeLessThanOrEqual(320);
  }
  expect(problems).toEqual([]);
});

test('every control has a name and touch targets are at least 44 px', async ({ page }) => {
  await openLink(page, scanCase('short').input);
  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll('button, input, [role="radio"], [role="button"]')]
      .filter((el) => {
        const label = el.getAttribute('aria-label') ?? '';
        const labelledBy = el.getAttribute('aria-labelledby');
        const byLabel = el instanceof HTMLInputElement && (el.labels?.[0]?.textContent ?? '');
        const text = el.textContent ?? '';
        return !`${label}${labelledBy ?? ''}${byLabel || ''}${text}`.trim();
      })
      .map((el) => `${el.tagName.toLowerCase()}#${el.id}.${el.className}`),
  );
  expect(unnamed).toEqual([]);

  // Buttons are 48-52 px; the pill and the dots reach 44 px through ::before.
  const hit = await page.evaluate(() => {
    const size = (el: Element) => {
      const before = getComputedStyle(el, '::before');
      const rect = el.getBoundingClientRect();
      const top = parseFloat(before.top) || 0;
      const left = parseFloat(before.left) || 0;
      const grow = (v: number) => (v < 0 ? -2 * v : 0);
      return before.content === 'none' || before.position !== 'absolute'
        ? [rect.width, rect.height]
        : [rect.width + grow(left), rect.height + grow(top)];
    };
    return [...document.querySelectorAll('#pill, .dot, .tab, #sound, #share')].map((el) =>
      Math.min(...size(el)),
    );
  });
  for (const side of hit) expect(side).toBeGreaterThanOrEqual(44);
});

test('the link field plants on Enter, and shows errors without touching the tree', async ({
  page,
}) => {
  const problems = watchProblems(page);
  await openLink(page, scanCase('short').input);
  const input = linkInput(page);
  // Opening a link does not rewrite the address; only planting or a style change does.
  const before = await hash(page);

  // Invalid: error pill tied to the field, focus stays, the tree and the hash do not change.
  await input.fill('나무 심는 날');
  await input.press('Enter');
  await expect(pill(page)).toHaveText('링크 형식이 아니에요');
  await expect(pill(page)).toHaveAttribute('id', 'url-error');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveAttribute('aria-describedby', 'url-error');
  await expect(input).toBeFocused();
  await expect(page.locator('#announcer')).toHaveText('링크 형식이 아니에요');
  expect(await hash(page)).toBe(before);

  // Typing clears the error.
  await input.press('End');
  await input.pressSequentially('x');
  await expect(pill(page)).toHaveText('나무를 누르면 QR 코드가 보여요');
  await expect(input).not.toHaveAttribute('aria-invalid', 'true');

  // Too long: the counter turns red from 201, the error names the limit.
  const long = `https://example.com/${'a'.repeat(181)}`;
  await input.fill(long);
  await expect(page.locator('#count')).toHaveText('201/200');
  await expect(page.locator('#field')).toHaveClass(/is-over/);
  await input.press('Enter');
  await expect(pill(page)).toHaveText('링크가 너무 길어요 · 200자까지');

  // Empty, then leaving the field: quietly back to the current link.
  await input.fill('');
  await input.blur();
  await expect(input).toHaveValue('https://qr.io/');
  await expect(pill(page)).toHaveText('나무를 누르면 QR 코드가 보여요');

  // Valid on Enter: planted, focus leaves the field (a phone keyboard closes).
  await input.fill('  example.com/typed?x=1 ');
  await input.press('Enter');
  await expect(input).toHaveValue('https://example.com/typed?x=1');
  await expect(input).not.toBeFocused();
  expect(await hash(page)).toBe(
    `#u=${encodeURIComponent('https://example.com/typed?x=1')}&s=spring&c=cherry`,
  );
  await waitIdle(page, 'tree');
  expect(problems).toEqual([]);
});

test('Shift+Tab on an invalid link keeps the focus on the field', async ({ page }) => {
  await openLink(page, scanCase('short').input);
  const input = linkInput(page);
  await input.fill('나무 심는 날');
  await input.press('Shift+Tab');
  await expect(pill(page)).toHaveText('링크 형식이 아니에요');
  await expect(input).toBeFocused();
  // Tab still moves on normally (the error stays until the text changes).
  await input.press('Tab');
  await expect(input).not.toBeFocused();
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
});

test('switching to another tab does not plant a half-typed link', async ({ page, context }) => {
  // Playwright tells every page it has focus; turn that off so the tab switch blurs.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  await openLink(page, scanCase('short').input);
  const input = linkInput(page);
  await input.focus();
  const before = await hash(page);
  await input.fill('example.com/half');
  await page.evaluate(() => {
    const seen = window as unknown as { urlBlurs: number };
    seen.urlBlurs = 0;
    document.getElementById('url')?.addEventListener('blur', () => seen.urlBlurs++);
  });
  const other = await context.newPage();
  await other.bringToFront();
  const blurs = () => page.evaluate(() => (window as unknown as { urlBlurs: number }).urlBlurs);
  // A windowed browser blurs the field and keeps it as the active element. A headless
  // shell (CI) does not move the window focus at all; send it the same blur there.
  await page.waitForTimeout(1000);
  if ((await blurs()) === 0) {
    test.info().annotations.push({ type: 'blur', description: 'synthetic window blur' });
    await page.evaluate(() => {
      const field = document.getElementById('url');
      if (document.activeElement !== field) throw new Error('the field lost the focus');
      field?.dispatchEvent(new FocusEvent('blur'));
    });
  }
  expect(await blurs()).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  expect(await hash(page)).toBe(before);
  await expect(input).toHaveValue('example.com/half');
  // Back on the page, leaving the field plants as usual.
  await page.bringToFront();
  await other.close();
  await input.blur();
  await expect.poll(() => hash(page)).toContain(encodeURIComponent('https://example.com/half'));
});

test('the logo stays off the code and its quiet zone at every window shape', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1440', 'the sizes are set here');
  const link = scanCase('limit');
  const encoded = encodeQr(link.expected);
  if (!encoded.ok) throw new Error('limit link does not fit');
  await openLink(page, link.input);
  await turn(page);
  await waitIdle(page, 'qr');
  const sizes: [number, number, 'over' | 'above'][] = [
    [1440, 900, 'over'],
    [1280, 720, 'over'],
    [1024, 768, 'over'],
    [1024, 600, 'over'],
    [900, 560, 'over'],
    [700, 480, 'over'],
    [600, 480, 'over'],
    [768, 1024, 'above'],
    [600, 800, 'above'],
  ];
  for (const [width, height, place] of sizes) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('.app')).toHaveAttribute('data-brand', place);
    // The scene redraws after the resize; take the capture once it shows the code again.
    // Each attempt is bounded and its error kept with what the frames did, so a timeout
    // says which size and which check (main CI once timed out with no error at all: the
    // first capture waited on "element to be stable" for the whole 15 s).
    const attempts: string[] = [];
    try {
      await expect(async () => {
        const where = `${width}x${height} attempt ${attempts.length + 1}`;
        try {
          const png = await capture(page, canvas(page), { timeout: 5_000 });
          expect(decode(png), 'decode').toBe(link.expected);
          expectOnlyPalette(png);
          await expectBrandClear(page, png, encoded.qr.size, `${width}x${height}`);
        } catch (error) {
          attempts.push(`${where}: ${firstLine(error)}; ${await frameReport(page)}`);
          throw error;
        }
      }).toPass({ timeout: 15_000 });
    } catch (error) {
      throw new Error(`${firstLine(error)}\n${attempts.join('\n')}`, { cause: error });
    }
    if (attempts.length > 0) console.log(`LOGO-RETRY ${attempts.join(' || ')}`);
  }
});

test('leaving the field plants a changed link; in the QR view it grows back to a tree', async ({
  page,
}) => {
  await openLink(page, scanCase('short').input);
  await turn(page);
  await waitIdle(page, 'qr');
  const input = linkInput(page);
  await input.fill('example.com/left');
  await input.blur();
  await waitIdle(page, 'tree');
  expect(await hash(page)).toContain(encodeURIComponent('https://example.com/left'));
  await turn(page);
  await waitIdle(page, 'qr');
  expect(decode(await capture(page))).toBe('https://example.com/left');
});

test('the save and share menu works from the keyboard', async ({ page }) => {
  await openLink(page, scanCase('short').input);
  const share = page.locator('#share');
  await share.focus();
  await page.keyboard.press('ArrowDown');
  await expect(share).toHaveAttribute('aria-expanded', 'true');
  const items = page.locator('#share-menu [role="menuitem"]');
  await expect(items).toHaveText(['QR 이미지 저장', '장면 이미지 저장', '공유 링크 복사']);
  await expect(items.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(items.nth(2)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#share-menu')).toHaveCount(0);
  await expect(share).toBeFocused();
  await expect(share).toHaveAttribute('aria-expanded', 'false');

  // A click outside (the empty page beside the controls) closes it too.
  await share.click();
  await expect(page.locator('#share-menu')).toHaveCount(1);
  const viewport = page.viewportSize();
  await page.mouse.click(5, (viewport?.height ?? 600) - 5);
  await expect(page.locator('#share-menu')).toHaveCount(0);
  await expect(share).toBeFocused();
});

// Issue #13: a press inside the menu off its items (the padding, the separator) sent the
// focus to the page body, and Esc then no longer closed the menu. Mouse on the separator
// and the top padding at 1440, touch on the top padding at 360, as QA reproduced it.
test('a press inside the menu off its items keeps the focus there, and Esc closes it', async ({
  page,
}, testInfo) => {
  const touch = testInfo.project.use.hasTouch === true;
  await openLink(page, scanCase('short').input);
  await waitIdle(page, 'tree');
  const share = page.locator('#share');
  const menu = page.locator('#share-menu');
  const focusInMenu = () =>
    page.evaluate(() => {
      const box = document.getElementById('share-menu');
      return box !== null && box.contains(document.activeElement);
    });
  const spots: ('separator' | 'padding')[] = touch ? ['padding'] : ['separator', 'padding'];
  for (const spot of spots) {
    await (touch ? share.tap() : share.click());
    await expect(menu).toHaveCount(1);
    const box = await (spot === 'separator' ? menu.locator('hr') : menu).boundingBox();
    if (!box) throw new Error(`no box for the ${spot}`);
    // The middle of the separator, or 2 px into the menu's top padding.
    const x = box.x + box.width / 2;
    const y = spot === 'separator' ? box.y + box.height / 2 : box.y + 2;
    expect(
      await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName, [
        x,
        y,
      ] as const),
      `${spot} is what the press lands on`,
    ).toBe(spot === 'separator' ? 'HR' : 'DIV');
    await (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    await expect(menu, `${spot}: the menu stays open`).toHaveCount(1);
    expect(await focusInMenu(), `${spot}: the focus stays in the menu`).toBe(true);
    // The keyboard carries on from there.
    await page.keyboard.press('ArrowDown');
    expect(await focusInMenu()).toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu, `${spot}: Esc closes the menu`).toHaveCount(0);
    await expect(share).toBeFocused();
  }

  // Esc closes the open menu wherever the focus is, the page body included.
  await (touch ? share.tap() : share.click());
  await expect(menu).toHaveCount(1);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu, 'Esc from the body closes the menu').toHaveCount(0);
  await expect(share).toBeFocused();
});

// Issue #11: the press that closed the menu also turned the tree into the code and left
// the focus on the stage. A click at 1440 and a tap at 360, as QA reproduced it.
test('a press on the stage while the menu is open only closes the menu', async ({
  page,
}, testInfo) => {
  const touch = testInfo.project.use.hasTouch === true;
  await openLink(page, scanCase('short').input);
  await waitIdle(page, 'tree');
  // Record every view the stage reports from here on.
  await page.evaluate(() => {
    const box = document.getElementById('stage') as HTMLElement;
    const modes: string[] = [];
    (window as unknown as { modes: string[] }).modes = modes;
    new MutationObserver(() => modes.push(box.dataset['mode'] ?? '')).observe(box, {
      attributes: true,
      attributeFilter: ['data-mode'],
    });
  });
  const modes = () => page.evaluate(() => (window as unknown as { modes: string[] }).modes);
  const share = page.locator('#share');
  const press = () => (touch ? stage(page).tap() : stage(page).click());
  await (touch ? share.tap() : share.click());
  await expect(page.locator('#share-menu')).toHaveCount(1);

  await press();
  await expect(page.locator('#share-menu')).toHaveCount(0);
  await expect(share).toBeFocused();
  await expect(share).toHaveAttribute('aria-expanded', 'false');
  // QA saw the fold start 150 ms after the press; give it well over that.
  await page.waitForTimeout(600);
  expect(await modes()).toEqual([]);
  await expect(stage(page)).toHaveAttribute('data-mode', 'tree');
  await expect(stage(page)).toHaveAttribute('data-state', 'idle');

  // The next press turns the view as usual.
  await press();
  await expect(stage(page)).toHaveAttribute('data-mode', 'qr');
  await waitIdle(page, 'qr');
});

test('seasons and colors are radio groups: arrows move, the hash and dots follow', async ({
  page,
}) => {
  await openLink(page, scanCase('short').input);
  const spring = page.locator('#seasons [data-id="spring"]');
  await spring.focus();
  await page.keyboard.press('ArrowRight');
  const summer = page.locator('#seasons [data-id="summer"]');
  await expect(summer).toBeFocused();
  await expect(summer).toHaveAttribute('aria-checked', 'true');
  await expect(spring).toHaveAttribute('tabindex', '-1');
  await expect(page.locator('#dots .dot')).toHaveCount(5);
  await expect(page.locator('#leaf-label')).toHaveText('잎 색');
  await expect.poll(() => hash(page)).toContain('&s=summer&c=green');

  const deep = page.locator('#dots [data-id="deep"]');
  await page.locator('#dots [data-id="green"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(deep).toBeFocused();
  await expect(deep).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => hash(page)).toContain('&s=summer&c=deep');

  // Each season remembers its last color.
  await page.locator('#seasons [data-id="spring"]').click();
  await page.locator('#dots [data-id="lilac"]').click();
  await page.locator('#seasons [data-id="summer"]').click();
  await expect(deep).toHaveAttribute('aria-checked', 'true');
  await page.locator('#seasons [data-id="spring"]').click();
  await expect(page.locator('#dots [data-id="lilac"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#leaf-label')).toHaveText('꽃 색');
});

test('the sound button is a toggle', async ({ page }) => {
  await openLink(page, scanCase('short').input);
  const sound = page.locator('#sound');
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await expect(sound).toHaveAttribute('aria-label', '배경음');
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
});

test('a small stage shows the upright 2D code and says why', async ({ page }) => {
  const problems = watchProblems(page);
  const link = scanCase('query');
  await openLink(page, link.input, '&s=autumn&c=crimson');
  await page.setViewportSize({ width: 270, height: 640 });
  await expect(stage(page)).toHaveAttribute('data-view', 'flat2d');
  await expect(pill(page)).toHaveText('창이 작아 QR 코드만 보여요');
  await expect(stage(page)).not.toHaveAttribute('role', 'button');
  await expect(stage(page)).not.toHaveAttribute('tabindex', /.*/);
  await expect(flatCanvas(page)).toHaveAttribute('aria-label', `QR 코드: ${link.expected}`);
  const png = await capture(page, flatCanvas(page));
  expect(decode(png)).toBe(link.expected);
  expectOnlyPalette(png, 'autumn', 'crimson');

  await page.setViewportSize({ width: 360, height: 800 });
  await expect(stage(page)).toHaveAttribute('data-view', 'scene');
  await expect(stage(page)).toHaveAttribute('role', 'button');
  await expect(pill(page)).toHaveText(/누르면/);
  expect(problems).toEqual([]);
});

test('the brand goes back to the default link and spring', async ({ page }) => {
  await openLink(page, scanCase('short').input, '&s=autumn&c=red');
  await page.locator('#brand').click();
  await expect(linkInput(page)).toHaveValue(DEFAULT_LINK);
  await expect
    .poll(() => hash(page))
    .toBe(`#u=${encodeURIComponent(DEFAULT_LINK)}&s=spring&c=cherry`);
  await waitIdle(page, 'tree');
});

test('an invalid share hash falls back to the default link', async ({ page }) => {
  await page.goto(`./#u=${encodeURIComponent('javascript:alert(1)')}&s=winter&c=constructor`);
  await waitIdle(page, 'tree');
  await expect(linkInput(page)).toHaveValue(DEFAULT_LINK);
  await expect(page.locator('#seasons [data-id="spring"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#dots [data-id="cherry"]')).toHaveAttribute('aria-checked', 'true');
});

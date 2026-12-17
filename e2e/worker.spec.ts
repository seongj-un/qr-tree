import { expect, test } from '@playwright/test';
import { DEFAULT_LINK } from '../src/share';
import { NETWORK_GLOBALS, NETWORK_OFF } from '../src/tree/lock-network';
import { stage, watchProblems } from './helpers';

// The page's CSP does not reach the tree worker (a same-origin worker does not inherit a
// meta CSP, and Pages sends no CSP header), so the worker turns its network globals off
// itself. Look inside the real worker of the built page: every one of them throws, on
// the worker scope and on the prototype it would otherwise be read from.
test('the tree worker has every network global turned off', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1440', 'one browser shape is enough');
  const problems = watchProblems(page);
  const started = page.waitForEvent('worker');
  await page.goto(`./#u=${encodeURIComponent(DEFAULT_LINK)}`);
  const worker = await started;
  await expect(stage(page)).toHaveAttribute('data-tree', 'worker', { timeout: 90_000 });
  const seen = await worker.evaluate((names) => {
    const scope = self as unknown as Record<string, unknown>;
    const proto = Object.getPrototypeOf(self) as Record<string, unknown>;
    // Reading counts too: an untouched getter (caches) throws when read off the prototype.
    const attempt = (read: () => unknown): string => {
      try {
        (read() as () => unknown)();
        return 'ran';
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    };
    return names.map((name) => [name, attempt(() => scope[name]), attempt(() => proto[name])]);
  }, NETWORK_GLOBALS);
  for (const [name, onScope, onProto] of seen) {
    expect(onScope, `${name} on the worker scope`).toBe(`${NETWORK_OFF}: ${name}`);
    // Turned off on the prototype too, or not there at all (undefined is not callable).
    // The real fetch or a constructor called this way would say "Illegal invocation" or
    // ask for "new" instead.
    const off = onProto === `${NETWORK_OFF}: ${name}` || /is not a function/.test(onProto ?? '');
    expect(off, `${name} on its prototype: ${onProto}`).toBe(true);
  }
  expect(problems).toEqual([]);
});

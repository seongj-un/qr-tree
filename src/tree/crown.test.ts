import { describe, expect, it } from 'vitest';
import { encodeQr } from '../qr';
import { CROWN_RULES, crownMask, measureCrown, type CrownMetrics } from '../testing/crown';
import { generateTree } from './generate';
import { DESIGN_LINKS } from './test-links';

/**
 * The seven crown criteria of the design handoff (fix 6), measured like
 * tools/measure_tree.py on a mask drawn like tools/preview_tree.mjs. Seasons only recolor
 * the leaves (the generator never reads the season), so spring and summer share one mask;
 * both are listed so the table reads like the design's.
 */

/**
 * Criteria the current design version (palette v6, prototype as of 11:18) misses; the
 * design's own preview_tree.mjs + measure_tree.py give the same numbers. Fix 6 is meant
 * to close them: this list must be empty before the tree ships, and a link that starts
 * passing (or failing) something else fails the test until the list is updated.
 */
const MISSED_BY_DESIGN_V6: Readonly<Record<string, readonly string[]>> = {
  instagram: ['components'],
  naver: ['outline'],
  github: ['outline'],
  repo: ['outline'],
  example: ['outline'],
  wiki: ['outline'],
  long: ['outline'],
};

const measured = new Map<string, CrownMetrics>();
const metricsOf = (url: string): CrownMetrics => {
  let m = measured.get(url);
  if (!m) {
    const encoded = encodeQr(url);
    if (!encoded.ok) throw new Error(`does not fit: ${url}`);
    m = measureCrown(crownMask(generateTree(url), encoded.qr.size));
    measured.set(url, m);
  }
  return m;
};

describe('crown acceptance (design fix 6)', { timeout: 30_000 }, () => {
  const cases = DESIGN_LINKS.flatMap((link) =>
    (['spring', 'summer'] as const).map((season) => ({ ...link, season })),
  );
  it.each(cases)('$key, $season', ({ key, url }) => {
    const m = metricsOf(url);
    const failed = Object.entries(CROWN_RULES)
      .filter(([name, rule]) => !rule(m[name as keyof typeof CROWN_RULES]))
      .map(([name]) => name);
    expect(failed, JSON.stringify(m)).toEqual(MISSED_BY_DESIGN_V6[key] ?? []);
  });

  // The design's own numbers for one link (preview_tree.mjs MASK + measure_tree.py on the
  // prototype as of 11:18): the port and the measurement agree with the design's tools.
  it('measures the default link like the design tools', () => {
    const { slabPx, crownPx, ...m } = metricsOf(DESIGN_LINKS[0]?.url ?? '');
    expect({ slabPx, crownPx }).toEqual({ slabPx: 600, crownPx: 413 });
    expect(m).toEqual({
      components: 1,
      gap: 0.073,
      crack: 0.116,
      holes: 0.0359,
      outline: 8,
      wood: 0.0154,
      width: 0.688,
    });
  });
});

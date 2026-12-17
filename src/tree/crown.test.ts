import { describe, expect, it } from 'vitest';
import { encodeQr } from '../qr';
import { CROWN_RULES, crownMask, measureCrown, type CrownMetrics } from '../testing/crown';
import { generateTree } from './generate';
import { DESIGN_LINKS } from './test-links';

/**
 * The seven crown criteria of the design handoff (fix 6), measured like
 * tools/measure_tree.py on a mask drawn like tools/preview_tree.mjs. Seasons only recolor
 * the leaves (the generator never reads the season), so spring and summer share one mask;
 * both are listed so the table reads like the design's (renders/tree-metrics.txt).
 */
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
  it.each(cases)('$key, $season', ({ url }) => {
    const m = metricsOf(url);
    const failed = Object.entries(CROWN_RULES)
      .filter(([name, rule]) => !rule(m[name as keyof typeof CROWN_RULES]))
      .map(([name]) => name);
    expect(failed, JSON.stringify(m)).toEqual([]);
  });

  // The design tools' own numbers (preview_tree.mjs MASK + measure_tree.py on the fix 6
  // prototype): the port and the measurement agree with them to the last printed digit.
  // repo sits on the outline limit (8.00), in the design's table too.
  it.each([
    [
      'default',
      {
        components: 1,
        gap: 0.068,
        crack: 0.136,
        holes: 0.0331,
        outline: 8.68,
        wood: 0.0139,
        width: 0.675,
      },
      405,
    ],
    [
      'repo',
      {
        components: 1,
        gap: 0.071,
        crack: 0.146,
        holes: 0.0343,
        outline: 8,
        wood: 0.0112,
        width: 0.683,
      },
      410,
    ],
  ] as const)('measures %s like the design tools', (key, expected, crownPx) => {
    const {
      slabPx,
      crownPx: px,
      ...m
    } = metricsOf(DESIGN_LINKS.find((l) => l.key === key)?.url ?? '');
    expect({ slabPx, crownPx: px }).toEqual({ slabPx: 600, crownPx });
    expect(m).toEqual(expected);
  });
});

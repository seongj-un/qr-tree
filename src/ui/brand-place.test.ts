import { describe, expect, it } from 'vitest';
import { BRAND_BAND_PX, BRAND_GAP_PX, brandAbove } from './brand-place';

/** Logo at left 28 with "QR 나무" next to an 18 px mark: about 118 px from the left. */
const brandRight = 118;

describe('brandAbove', () => {
  it('keeps the logo over a wide stage (desktop 1440x900, 1024x768)', () => {
    expect(brandAbove({ stageWidth: 1440, stageHeight: 634, band: 0, brandRight })).toBe(false);
    expect(brandAbove({ stageWidth: 1024, stageHeight: 502, band: 0, brandRight })).toBe(false);
  });

  it('moves the logo above a near-square or tall stage (768x1024, 600x800, phones)', () => {
    expect(brandAbove({ stageWidth: 768, stageHeight: 758, band: 0, brandRight })).toBe(true);
    expect(brandAbove({ stageWidth: 600, stageHeight: 534, band: 0, brandRight })).toBe(true);
    expect(brandAbove({ stageWidth: 360, stageHeight: 522, band: 0, brandRight })).toBe(true);
  });

  it('needs the logo and the gap to fit in the room beside the code', () => {
    const stageHeight = 500;
    const edge = stageHeight + 2 * (brandRight + BRAND_GAP_PX);
    expect(brandAbove({ stageWidth: edge, stageHeight, band: 0, brandRight })).toBe(false);
    expect(brandAbove({ stageWidth: edge - 1, stageHeight, band: 0, brandRight })).toBe(true);
  });

  it('gives the same answer with the band in place, so it does not flip back', () => {
    for (const stageWidth of [700, 760, 800, 900, 1000]) {
      for (const height of [480, 520, 600, 700]) {
        const over = brandAbove({ stageWidth, stageHeight: height, band: 0, brandRight });
        const withBand = brandAbove({
          stageWidth,
          stageHeight: height - BRAND_BAND_PX,
          band: BRAND_BAND_PX,
          brandRight,
        });
        expect(withBand).toBe(over);
      }
    }
  });
});

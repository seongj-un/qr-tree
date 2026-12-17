/**
 * Where the logo goes: over the stage's top-left corner (the design, on wide screens),
 * or in a band above the stage when it would reach the code's quiet zone.
 *
 * In the QR view the code and its quiet zone fit inside the stage's short side and sit
 * in the middle. Beside it there is (width - height) / 2 of free stage on each side
 * when the stage is wider than tall; a logo that ends inside that room stays clear of
 * the code. On a narrow or tall stage (a portrait tablet, a phone) there is no such
 * room, so the logo moves above the stage. The choice holds in both views, so the stage
 * never changes size while it turns.
 */

/** Extra top margin of the stage while the logo sits above it (44 instead of 16). */
export const BRAND_BAND_PX = 28;

/** Space kept between the logo and the code's quiet zone. */
export const BRAND_GAP_PX = 8;

export interface BrandGeometry {
  /** The stage's size now, CSS px. */
  stageWidth: number;
  stageHeight: number;
  /** How much of the stage's height the band takes now (0 when the logo is over it). */
  band: number;
  /** The logo's right edge, from the stage's left edge, CSS px. */
  brandRight: number;
}

/**
 * True when the logo must sit above the stage. The room is measured as if the stage
 * were as tall as without the band, so moving the logo cannot flip the answer back.
 */
export function brandAbove({ stageWidth, stageHeight, band, brandRight }: BrandGeometry): boolean {
  const tall = stageHeight + band;
  const room = (stageWidth - Math.min(stageWidth, tall)) / 2;
  return room < brandRight + BRAND_GAP_PX;
}

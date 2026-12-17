/**
 * Seasons and the ids of their leaf (or blossom) colors, as used in share links.
 * Ids, order and defaults come from the design palette (`seasons.<s>.leaf`).
 */
import { PALETTE, type Season } from './palette';

export type { Season } from './palette';

export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn'];

/** The first screen shows spring with cherry blossoms. */
export const DEFAULT_SEASON: Season = 'spring';

export const COLOR_IDS: Readonly<Record<Season, readonly string[]>> = {
  spring: PALETTE.seasons.spring.leaf.options.map((o) => o.id),
  summer: PALETTE.seasons.summer.leaf.options.map((o) => o.id),
  autumn: PALETTE.seasons.autumn.leaf.options.map((o) => o.id),
};

export function isSeason(value: string): value is Season {
  return (SEASONS as readonly string[]).includes(value);
}

/** The color a season starts with: the design's default, which is its first dot. */
export function defaultColor(season: Season): string {
  return PALETTE.seasons[season].leaf.default;
}

export function isColorOf(season: Season, id: string): boolean {
  return COLOR_IDS[season].includes(id);
}

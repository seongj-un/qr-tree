/**
 * Seasons and the ids of their leaf (or blossom) colors, as used in share links.
 * Ids and order come from Apollo-Jun's palette.json v2 (`seasons.<s>.leaf.options[].id`,
 * the first option is the default). Only ids live here; the color values arrive with
 * the screen work (2b), which should read this list from palette.json too.
 */

export const SEASONS = ['spring', 'summer', 'autumn'] as const;
export type Season = (typeof SEASONS)[number];

/** The first screen shows spring with cherry blossoms. */
export const DEFAULT_SEASON: Season = 'spring';

export const COLOR_IDS: Readonly<Record<Season, readonly [string, ...string[]]>> = {
  spring: ['cherry', 'lilac', 'camellia', 'forsythia', 'hydrangea'],
  summer: ['green', 'deep', 'lime', 'teal', 'olive'],
  autumn: ['orange', 'red', 'yellow', 'brown', 'crimson'],
};

export function isSeason(value: string): value is Season {
  return (SEASONS as readonly string[]).includes(value);
}

export function defaultColor(season: Season): string {
  return COLOR_IDS[season][0];
}

export function isColorOf(season: Season, id: string): boolean {
  return COLOR_IDS[season].includes(id);
}

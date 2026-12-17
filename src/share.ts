import { normalizeLink } from './link';
import { PALETTE } from './theme/palette';
import { defaultColor, DEFAULT_SEASON, isColorOf, isSeason, type Season } from './theme/seasons';

/** The design's default link: the app itself. */
export const DEFAULT_LINK = PALETTE.qr.defaultUrl;

export interface ShareState {
  url: string;
  season: Season;
  /** A color id of `season` (COLOR_IDS). */
  color: string;
}

export interface ParsedShare extends ShareState {
  /** True when the hash had no usable link and the default link was used instead. */
  fallback: boolean;
}

/**
 * Read `#u=<encodeURIComponent(url)>&s=<season>&c=<color id>`. Unknown keys are
 * ignored. A missing or invalid value quietly becomes its default: the default link,
 * spring, the season's first color. A color of another season also becomes the
 * default, so the state is always one the screen can show.
 */
export function parseShareHash(hash: string): ParsedShare {
  const raw = readKey(hash, 'u');
  const link = raw === null ? null : normalizeLink(raw);
  const seasonValue = readKey(hash, 's');
  const season = seasonValue !== null && isSeason(seasonValue) ? seasonValue : DEFAULT_SEASON;
  const colorValue = readKey(hash, 'c');
  const color =
    colorValue !== null && isColorOf(season, colorValue) ? colorValue : defaultColor(season);
  return link?.ok
    ? { url: link.url, season, color, fallback: false }
    : { url: DEFAULT_LINK, season, color, fallback: true };
}

export function serializeShareHash(state: ShareState): string {
  return (
    `#u=${encodeURIComponent(state.url)}` +
    `&s=${encodeURIComponent(state.season)}` +
    `&c=${encodeURIComponent(state.color)}`
  );
}

/** The address to share: `base` (the app page) with the state as its hash. */
export function shareUrl(state: ShareState, base: string): string {
  const url = new URL(base);
  url.hash = '';
  return url.href + serializeShareHash(state);
}

/**
 * Put the state in the address bar without a new history entry or a hashchange event.
 * Call it when a link is planted and when the season or color changes.
 * Returns whether the address changed.
 */
export function replaceShareHash(
  state: ShareState,
  target: Pick<Window, 'history' | 'location'> = window,
): boolean {
  const hash = serializeShareHash(state);
  if (target.location.hash === hash) return false;
  target.history.replaceState(target.history.state, '', hash);
  return true;
}

/**
 * The first value of `key`, percent-decoded. Not URLSearchParams: that turns `+`
 * into a space, which would change a hand-written link such as `?q=a+b`.
 */
function readKey(hash: string, key: string): string | null {
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  for (const part of body.split('&')) {
    const eq = part.indexOf('=');
    if (eq === -1 || part.slice(0, eq) !== key) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1));
    } catch {
      return null;
    }
  }
  return null;
}

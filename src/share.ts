import { normalizeLink } from './link';

export const DEFAULT_LINK = 'https://github.com/seongj-un/qr-tree';

export interface ShareState {
  url: string;
}

export interface ParsedShare extends ShareState {
  /** True when the hash had no usable link and the default link was used instead. */
  fallback: boolean;
}

/**
 * Read `#u=<encodeURIComponent(url)>`. Unknown keys are ignored so later keys
 * (season, leaf color) can be added without breaking old links. A missing,
 * undecodable or invalid link falls back to the default link.
 */
export function parseShareHash(hash: string): ParsedShare {
  const raw = readKey(hash, 'u');
  if (raw !== null) {
    const result = normalizeLink(raw);
    if (result.ok) return { url: result.url, fallback: false };
  }
  return { url: DEFAULT_LINK, fallback: true };
}

export function serializeShareHash(state: ShareState): string {
  return `#u=${encodeURIComponent(state.url)}`;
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

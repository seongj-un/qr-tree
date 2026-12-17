import { MAX_LINK_CHARS } from './qr';

export type LinkError = 'empty' | 'not-a-link' | 'too-long';
export type LinkResult = { ok: true; url: string } | { ok: false; reason: LinkError };

/** Far past any link the app accepts; longer input is not parsed at all. */
const MAX_INPUT_CHARS = 12_000;

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** `example.com:8080/x` and `localhost:3000` look like a scheme but are a host and port. */
const HOST_AND_PORT = /^[^/?#:@]+:\d+(?:[/?#]|$)/;
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL = /[\u0000-\u001f\u007f]/;

type Parsed = { ok: true; url: string } | { ok: false; reason: 'empty' | 'not-a-link' };

function parse(input: string): Parsed {
  const text = input.trim();
  if (text === '') return { ok: false, reason: 'empty' };
  if (CONTROL.test(text)) return { ok: false, reason: 'not-a-link' };

  const hasScheme = SCHEME.test(text) && !HOST_AND_PORT.test(text);
  let url: URL;
  try {
    url = new URL(hasScheme ? text : `https://${text}`);
  } catch {
    return { ok: false, reason: 'not-a-link' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: 'not-a-link' };
  }
  // Without a scheme, a bare word ("hello", "나무") is more likely a typo than a link.
  if (!hasScheme && !looksLikeHost(url.hostname)) {
    return { ok: false, reason: 'not-a-link' };
  }
  return { ok: true, url: url.href };
}

/**
 * Turn what a person typed into the exact text the QR code will hold.
 *
 * The result is the WHATWG URL serialization (`URL.href`): always ASCII, so a scanner
 * never has to guess the byte encoding, and the same link typed with or without
 * percent-encoding gives the same QR code and the same tree. It may be at most
 * MAX_LINK_CHARS (200) characters long.
 */
export function normalizeLink(input: string): LinkResult {
  if (input.trim().length > MAX_INPUT_CHARS) return { ok: false, reason: 'too-long' };
  const parsed = parse(input);
  if (!parsed.ok) return parsed;
  if (parsed.url.length > MAX_LINK_CHARS) return { ok: false, reason: 'too-long' };
  return parsed;
}

/**
 * The length the 200-character limit applies to, for the counter under the field: the
 * normalized link when the text reads as one (`naver.com` counts as
 * `https://naver.com/`, a raw Korean path as its percent-encoding), else the typed text.
 */
export function linkLength(input: string): number {
  const text = input.trim();
  if (text.length > MAX_INPUT_CHARS) return text.length;
  const parsed = parse(text);
  return parsed.ok ? parsed.url.length : text.length;
}

function looksLikeHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname.includes('.') || hostname.startsWith('[');
}

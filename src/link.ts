import { fitsInQr } from './qr';

export type LinkError = 'empty' | 'not-a-link' | 'too-long';
export type LinkResult = { ok: true; url: string } | { ok: false; reason: LinkError };

/** Anything longer cannot fit in a QR code even after normalization; skip parsing it. */
const MAX_INPUT_CHARS = 12_000;

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** `example.com:8080/x` and `localhost:3000` look like a scheme but are a host and port. */
const HOST_AND_PORT = /^[^/?#:@]+:\d+(?:[/?#]|$)/;
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * Turn what a person typed into the exact text the QR code will hold.
 *
 * The result is the WHATWG URL serialization (`URL.href`): always ASCII, so a scanner
 * never has to guess the byte encoding, and the same link typed with or without
 * percent-encoding gives the same QR code and the same tree.
 */
export function normalizeLink(input: string): LinkResult {
  const text = input.trim();
  if (text === '') return { ok: false, reason: 'empty' };
  if (text.length > MAX_INPUT_CHARS) return { ok: false, reason: 'too-long' };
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
  if (!fitsInQr(url.href)) return { ok: false, reason: 'too-long' };
  return { ok: true, url: url.href };
}

function looksLikeHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname.includes('.') || hostname.startsWith('[');
}

import { describe, expect, it } from 'vitest';
import { DEFAULT_LINK, parseShareHash, serializeShareHash } from './share';
import { SCAN_CASES } from './testing/scan-cases';

describe('share hash', () => {
  it.each(SCAN_CASES.map((c) => [c.name, c.expected]))('round-trips %s', (_name, url) => {
    const hash = serializeShareHash({ url });
    expect(hash.startsWith('#u=')).toBe(true);
    expect(parseShareHash(hash)).toEqual({ url, fallback: false });
  });

  it('keeps a literal plus sign (URLSearchParams would turn it into a space)', () => {
    expect(parseShareHash('#u=https://example.com/?q=a+b').url).toBe('https://example.com/?q=a+b');
  });

  it('normalizes the link it reads', () => {
    expect(parseShareHash('#u=example.com')).toEqual({
      url: 'https://example.com/',
      fallback: false,
    });
  });

  it('ignores unknown keys, before or after the link', () => {
    const url = 'https://example.com/a';
    const encoded = encodeURIComponent(url);
    expect(parseShareHash(`#s=autumn&u=${encoded}&leaf=3`)).toEqual({ url, fallback: false });
    expect(parseShareHash(`u=${encoded}&zz`)).toEqual({ url, fallback: false });
  });

  it.each([
    ['empty', ''],
    ['bare hash', '#'],
    ['no link key', '#s=spring'],
    ['empty link', '#u='],
    ['bad percent-encoding', '#u=%E0%A4%A'],
    ['script link', `#u=${encodeURIComponent('javascript:alert(1)')}`],
    ['data link', `#u=${encodeURIComponent('data:text/html,x')}`],
    ['not a link', '#u=hello'],
    ['too long', `#u=https://example.com/${'a'.repeat(4000)}`],
  ])('falls back to the default link: %s', (_name, hash) => {
    expect(parseShareHash(hash)).toEqual({ url: DEFAULT_LINK, fallback: true });
  });

  it('uses the first link when the key repeats', () => {
    expect(parseShareHash('#u=a.com&u=b.com').url).toBe('https://a.com/');
  });
});

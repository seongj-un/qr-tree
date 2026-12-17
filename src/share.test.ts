import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LINK,
  parseShareHash,
  replaceShareHash,
  serializeShareHash,
  shareUrl,
  type ShareState,
} from './share';
import { SCAN_CASES } from './testing/scan-cases';
import { COLOR_IDS, SEASONS } from './theme/seasons';

const state = (url: string, season: ShareState['season'] = 'spring', color = 'cherry') => ({
  url,
  season,
  color,
});

describe('share hash', () => {
  it.each(SCAN_CASES.map((c) => [c.name, c.expected]))('round-trips the link %s', (_n, url) => {
    const hash = serializeShareHash(state(url, 'summer', 'teal'));
    expect(hash.startsWith('#u=')).toBe(true);
    expect(parseShareHash(hash)).toEqual({ ...state(url, 'summer', 'teal'), fallback: false });
  });

  it('round-trips every season and color', () => {
    for (const season of SEASONS) {
      for (const color of COLOR_IDS[season]) {
        const s = state('https://example.com/', season, color);
        expect(parseShareHash(serializeShareHash(s))).toEqual({ ...s, fallback: false });
      }
    }
  });

  it('writes the documented format', () => {
    expect(serializeShareHash(state('https://a.io/?q=1&r=2', 'autumn', 'red'))).toBe(
      '#u=https%3A%2F%2Fa.io%2F%3Fq%3D1%26r%3D2&s=autumn&c=red',
    );
  });

  it('reads an old link-only hash with the default season and color', () => {
    expect(parseShareHash('#u=https%3A%2F%2Fexample.com%2Fa')).toEqual({
      ...state('https://example.com/a', 'spring', 'cherry'),
      fallback: false,
    });
  });

  it.each([
    ['unknown season', '&s=winter&c=cherry', 'spring', 'cherry'],
    ['season in capitals', '&s=SUMMER', 'spring', 'cherry'],
    ['unknown color', '&s=summer&c=purple', 'summer', 'green'],
    ['color of another season', '&s=autumn&c=cherry', 'autumn', 'orange'],
    ['empty values', '&s=&c=', 'spring', 'cherry'],
    ['bad percent-encoding', '&s=%E0%A4%A&c=%ZZ', 'spring', 'cherry'],
    ['prototype key as color', '&s=summer&c=constructor', 'summer', 'green'],
  ])('quietly uses defaults: %s', (_name, tail, season, color) => {
    expect(parseShareHash(`#u=example.com${tail}`)).toEqual({
      url: 'https://example.com/',
      season,
      color,
      fallback: false,
    });
  });

  it('keeps a literal plus sign (URLSearchParams would turn it into a space)', () => {
    expect(parseShareHash('#u=https://example.com/?q=a+b').url).toBe('https://example.com/?q=a+b');
  });

  it('ignores unknown keys, before or after the link', () => {
    const url = 'https://example.com/a';
    const encoded = encodeURIComponent(url);
    expect(parseShareHash(`#x=1&u=${encoded}&leaf=3&s=summer`)).toEqual({
      ...state(url, 'summer', 'green'),
      fallback: false,
    });
    expect(parseShareHash(`u=${encoded}&zz`).url).toBe(url);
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
    expect(parseShareHash(hash)).toMatchObject({ url: DEFAULT_LINK, fallback: true });
  });

  it('keeps a valid season and color even when the link falls back', () => {
    expect(parseShareHash('#u=hello&s=autumn&c=brown')).toEqual({
      ...state(DEFAULT_LINK, 'autumn', 'brown'),
      fallback: true,
    });
  });

  it('uses the first value when a key repeats', () => {
    expect(parseShareHash('#u=a.com&u=b.com&s=summer&s=autumn')).toMatchObject({
      url: 'https://a.com/',
      season: 'summer',
    });
  });
});

describe('shareUrl', () => {
  it('replaces any hash of the app address', () => {
    expect(shareUrl(state('https://a.io/'), 'https://seongj-un.github.io/qr-tree/#u=old')).toBe(
      'https://seongj-un.github.io/qr-tree/#u=https%3A%2F%2Fa.io%2F&s=spring&c=cherry',
    );
  });
});

describe('replaceShareHash', () => {
  function fakeWindow(hash: string) {
    const calls: unknown[][] = [];
    const target = {
      location: { hash } as Location,
      history: {
        state: { kept: true },
        replaceState: (...args: unknown[]) => {
          calls.push(args);
          target.location.hash = String(args[2]);
        },
      } as unknown as History,
    };
    return { target, calls };
  }

  it('replaces the hash, keeps the history state and adds no entry', () => {
    const { target, calls } = fakeWindow('');
    expect(replaceShareHash(state('https://a.io/', 'summer', 'lime'), target)).toBe(true);
    expect(calls).toEqual([[{ kept: true }, '', '#u=https%3A%2F%2Fa.io%2F&s=summer&c=lime']]);
  });

  it('does nothing when the address already matches', () => {
    const s = state('https://a.io/', 'summer', 'lime');
    const { target, calls } = fakeWindow(serializeShareHash(s));
    expect(replaceShareHash(s, target)).toBe(false);
    expect(calls).toEqual([]);
  });
});

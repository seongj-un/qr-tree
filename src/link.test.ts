import { describe, expect, it } from 'vitest';
import { normalizeLink } from './link';
import { MAX_BYTES } from './qr';

describe('normalizeLink', () => {
  it('trims and adds https:// when the scheme is missing', () => {
    expect(normalizeLink('  example.com/x \n')).toEqual({ ok: true, url: 'https://example.com/x' });
    expect(normalizeLink('www.example.com')).toEqual({ ok: true, url: 'https://www.example.com/' });
  });

  it('keeps http and https links', () => {
    expect(normalizeLink('http://example.com/a?b=1')).toEqual({
      ok: true,
      url: 'http://example.com/a?b=1',
    });
    expect(normalizeLink('HTTPS://Example.COM/Path')).toEqual({
      ok: true,
      url: 'https://example.com/Path',
    });
  });

  it('reads host:port without a scheme as a host, not a scheme', () => {
    expect(normalizeLink('example.com:8080/x')).toEqual({
      ok: true,
      url: 'https://example.com:8080/x',
    });
    expect(normalizeLink('localhost:5173')).toEqual({ ok: true, url: 'https://localhost:5173/' });
  });

  it('gives the same url for a Korean path typed raw or percent-encoded', () => {
    const raw = normalizeLink('ko.wikipedia.org/wiki/나무');
    const encoded = normalizeLink('https://ko.wikipedia.org/wiki/%EB%82%98%EB%AC%B4');
    expect(raw).toEqual({ ok: true, url: 'https://ko.wikipedia.org/wiki/%EB%82%98%EB%AC%B4' });
    expect(encoded).toEqual(raw);
  });

  it('returns ASCII only, so scanners never guess the encoding', () => {
    const result = normalizeLink('https://한글.kr/경로?q=값');
    expect(result.ok).toBe(true);
    if (result.ok) expect(/^[\x21-\x7e]+$/.test(result.url)).toBe(true);
  });

  it('reports empty input', () => {
    expect(normalizeLink('')).toEqual({ ok: false, reason: 'empty' });
    expect(normalizeLink('   \t\n')).toEqual({ ok: false, reason: 'empty' });
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,<p>x</p>',
    'file:///etc/passwd',
    'mailto:someone@example.com',
    'ftp://example.com/file',
    'blob:https://example.com/uuid',
    'hello',
    '나무',
    'two words',
    'https://',
    'https://exa\nmple.com',
    'https://example.com/\u0000',
  ])('rejects %j as not-a-link', (input) => {
    expect(normalizeLink(input)).toEqual({ ok: false, reason: 'not-a-link' });
  });

  it('accepts a link exactly at QR capacity and rejects one byte more', () => {
    const prefix = 'https://example.com/';
    const atLimit = prefix + 'a'.repeat(MAX_BYTES.L - prefix.length);
    expect(normalizeLink(atLimit)).toEqual({ ok: true, url: atLimit });
    expect(normalizeLink(`${atLimit}a`)).toEqual({ ok: false, reason: 'too-long' });
  });

  it('counts the normalized length: percent-encoding can push a link over capacity', () => {
    // Each Hangul syllable becomes 9 ASCII characters (%XX%XX%XX).
    const prefix = 'https://example.com/';
    const syllables = Math.floor((MAX_BYTES.L - prefix.length) / 9) + 1;
    expect(normalizeLink(prefix + '가'.repeat(syllables))).toEqual({
      ok: false,
      reason: 'too-long',
    });
  });

  it('rejects absurdly long input without parsing it', () => {
    expect(normalizeLink(`https://example.com/${'a'.repeat(20_000)}`)).toEqual({
      ok: false,
      reason: 'too-long',
    });
  });
});

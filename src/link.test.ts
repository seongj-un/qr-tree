import { describe, expect, it } from 'vitest';
import { linkLength, normalizeLink } from './link';
import { encodeQr, MAX_LINK_CHARS } from './qr';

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

  it('accepts a link of exactly 200 characters and rejects 201', () => {
    const prefix = 'https://example.com/';
    const atLimit = prefix + 'a'.repeat(MAX_LINK_CHARS - prefix.length);
    expect(atLimit).toHaveLength(200);
    expect(normalizeLink(atLimit)).toEqual({ ok: true, url: atLimit });
    expect(normalizeLink(`${atLimit}a`)).toEqual({ ok: false, reason: 'too-long' });
  });

  it('counts the normalized length: https:// and percent-encoding count too', () => {
    // Each Hangul syllable becomes 9 ASCII characters (%XX%XX%XX).
    const prefix = 'https://example.com/';
    const syllables = Math.floor((MAX_LINK_CHARS - prefix.length) / 9) + 1;
    expect(normalizeLink(prefix + '가'.repeat(syllables))).toEqual({
      ok: false,
      reason: 'too-long',
    });
    const bare = `example.com/${'a'.repeat(MAX_LINK_CHARS - 'https://example.com/'.length + 1)}`;
    expect(bare.length).toBeLessThan(200);
    expect(normalizeLink(bare)).toEqual({ ok: false, reason: 'too-long' });
  });

  it('every accepted link fits a version 10 code at level M', () => {
    const atLimit = `https://example.com/${'a'.repeat(180)}`;
    const result = encodeQr(atLimit);
    expect(result.ok && result.qr.version).toBe(10);
  });

  it('rejects absurdly long input without parsing it', () => {
    expect(normalizeLink(`https://example.com/${'a'.repeat(20_000)}`)).toEqual({
      ok: false,
      reason: 'too-long',
    });
  });
});

describe('linkLength', () => {
  it.each([
    ['naver.com', 'https://naver.com/'.length],
    ['  https://a.io/x  ', 'https://a.io/x'.length],
    ['ko.wikipedia.org/wiki/나무', 'https://ko.wikipedia.org/wiki/%EB%82%98%EB%AC%B4'.length],
    ['나무 심는 날', '나무 심는 날'.length],
    ['', 0],
  ])('%j counts %i', (input, length) => {
    expect(linkLength(input)).toBe(length);
  });
});

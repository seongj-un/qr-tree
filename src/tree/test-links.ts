import { PALETTE } from '../theme/palette';

/**
 * The nine links the design measured the crown on (tools/render_batch.py LINKS,
 * mockup/img/links/measure.json), in the same order.
 */
export const DESIGN_LINKS: readonly { key: string; url: string }[] = [
  { key: 'default', url: PALETTE.qr.defaultUrl },
  { key: 'instagram', url: 'https://www.instagram.com/reel/Dee1YrKocWA/' },
  { key: 'naver', url: 'https://www.naver.com' },
  { key: 'github', url: 'https://github.com/seongj-un' },
  { key: 'repo', url: 'https://github.com/seongj-un/qr-tree' },
  { key: 'google', url: 'https://www.google.com' },
  { key: 'example', url: 'https://example.com' },
  { key: 'wiki', url: 'https://ko.wikipedia.org/wiki/%EB%82%98%EB%AC%B4' },
  {
    key: 'long',
    url: 'https://example.com/a/very/long/path?with=query&and=more-parameters-here-1234567890',
  },
];

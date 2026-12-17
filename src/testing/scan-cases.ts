import { MAX_LINK_CHARS } from '../qr';

/** Links every scan test (unit and e2e) must round-trip through a QR code. */
export interface ScanCase {
  name: string;
  /** What a person types or pastes. */
  input: string;
  /** What `normalizeLink` returns and the QR code must decode to. */
  expected: string;
}

/** A realistic campaign link just under the 200-character limit (199). */
const LONG_PATH = 'https://example.com/projects/voxel-tree/releases/2026/12/notes';
const LONG_QUERY =
  '?utm_source=newsletter&utm_medium=email&utm_campaign=winter-launch-2026' +
  '&ref=homepage-banner&lang=ko&theme=light&session=4f9c2a1e7b3d4c5e8';
const longLink = `${LONG_PATH}${LONG_QUERY}`;

/** Exactly 200 characters: the longest link the app accepts (a version 10 code at M). */
const limitPrefix = 'https://example.com/';
const limitLink = limitPrefix + 'a'.repeat(MAX_LINK_CHARS - limitPrefix.length);

export const SCAN_CASES: readonly ScanCase[] = [
  { name: 'short', input: 'qr.io', expected: 'https://qr.io/' },
  {
    name: 'query',
    input: 'https://example.com/search?q=voxel+tree&page=2#top',
    expected: 'https://example.com/search?q=voxel+tree&page=2#top',
  },
  {
    name: 'korean-raw',
    input: 'https://ko.wikipedia.org/wiki/나무',
    expected: 'https://ko.wikipedia.org/wiki/%EB%82%98%EB%AC%B4',
  },
  {
    name: 'korean-encoded',
    input: 'https://ko.wikipedia.org/wiki/%EB%82%98%EB%AC%B4',
    expected: 'https://ko.wikipedia.org/wiki/%EB%82%98%EB%AC%B4',
  },
  { name: 'long-200', input: longLink, expected: longLink },
  { name: 'limit', input: limitLink, expected: limitLink },
];

export function scanCase(name: string): ScanCase {
  const found = SCAN_CASES.find((c) => c.name === name);
  if (!found) throw new Error(`no scan case named ${name}`);
  return found;
}

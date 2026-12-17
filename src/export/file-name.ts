import type { ShareState } from '../share';

export type ExportKind = 'qr' | 'scene';

/** Hosts this long are legal; file names this long are not useful. */
const MAX_HOST_CHARS = 60;

/**
 * `qr-tree-<host>-<season>-<color id>.png`, and `...-scene.png` for the scene image.
 * The host is the link's hostname (punycode for non-ASCII domains, no port), reduced
 * to letters, digits, dots and dashes so it is safe on every file system.
 */
export function exportFileName(state: ShareState, kind: ExportKind): string {
  const parts = ['qr-tree', hostPart(state.url), safe(state.season), safe(state.color)];
  return `${parts.join('-')}${kind === 'scene' ? '-scene' : ''}.png`;
}

function hostPart(url: string): string {
  const host = safe(hostnameOf(url))
    .slice(0, MAX_HOST_CHARS)
    .replace(/[.-]+$/, '');
  return host || 'link';
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function safe(value: string): string {
  // Keep "--" as it is: punycode hosts start with "xn--".
  return value
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
}

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** The same files scripts/subset-font.py reads: the page and every non-test source. */
function screenTextFiles(): string[] {
  const files = [join(ROOT, 'index.html')];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name !== 'testing') walk(path);
      } else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) {
        files.push(path);
      }
    }
  };
  walk(join(ROOT, 'src'));
  return files;
}

describe('screen font subset', () => {
  it('covers every character the screen text uses', () => {
    const covered = new Set(
      readFileSync(join(ROOT, 'src/assets/fonts/qr-tree-sans.chars.txt'), 'utf8').trim(),
    );
    const missing = new Map<string, string>();
    for (const file of screenTextFiles()) {
      for (const ch of readFileSync(file, 'utf8')) {
        if ((ch.codePointAt(0) ?? 0) > 0x7e && !covered.has(ch)) {
          missing.set(ch, relative(ROOT, file));
        }
      }
    }
    expect(
      [...missing].map(([ch, file]) => `${ch} (${file})`),
      'run scripts/subset-font.py (see its header) after changing screen text',
    ).toEqual([]);
  });

  it('is a renamed subset, not the original Pretendard file', () => {
    const font = readFileSync(join(ROOT, 'src/assets/fonts/qr-tree-sans.woff2'));
    expect(font.subarray(0, 4).toString('latin1')).toBe('wOF2');
    expect(font.length).toBeLessThan(100_000);
  });
});

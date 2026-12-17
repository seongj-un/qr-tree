/**
 * Check a built worker for ways to reach the network (scripts/check-worker-network.mjs
 * runs it on dist/ in CI). Plain TypeScript with erasable types only, so Node runs it.
 *
 * The scan starts at the worker's entry chunk and follows every relative import, so
 * code split into another chunk is read too. It flags each network global by its bare
 * name (so `fetch` held in a variable is caught, not only `fetch(`), dynamic `import(`,
 * computed access on a global object (`self["fe" + "tch"]`), and the ways to build code
 * from text (`eval`, `Function`, `constructor.constructor`). The one allowed sight of the
 * names is the lock list itself (lock-network.ts), which must be in the bundle exactly once.
 */

export interface WorkerScan {
  /** Every chunk read, entry first. */
  files: string[];
  /** One line per finding; empty when the worker is clean. */
  problems: string[];
}

const STATIC_IMPORT = /(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+)["']/g;

function codePatterns(names: readonly string[]): [string, RegExp][] {
  return [
    ...names.map((name): [string, RegExp] => [name, new RegExp(`\\b${name}\\b`, 'g')]),
    ['dynamic import', /\bimport\s*\(/g],
    ['computed global access', /\b(?:self|globalThis|window|top|parent|frames)\s*\[/g],
    ['eval', /\beval\b/g],
    ['Function constructor', /\bFunction\s*\(/g],
    [
      'constructor.constructor',
      /constructor\s*\)?\s*\.\s*constructor|\[\s*["']constructor["']\s*\]/g,
    ],
    ['sendBeacon', /\bsendBeacon\b/g],
  ];
}

/** Resolve `./x.js` against the importing file's folder (files are keyed by path). */
function resolve(from: string, specifier: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

export function scanWorker(
  files: ReadonlyMap<string, string>,
  entry: string,
  names: readonly string[],
): WorkerScan {
  const problems: string[] = [];
  const order: string[] = [];
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (order.includes(file)) continue;
    const text = files.get(file);
    if (text === undefined) {
      problems.push(`${file}: imported but not found`);
      continue;
    }
    order.push(file);
    for (const match of text.matchAll(STATIC_IMPORT)) {
      queue.push(resolve(file, match[1] as string));
    }
  }

  // The lock list as an array literal in any quote style (the minifier prints backticks).
  const quote = '["\'`]';
  const lockList = new RegExp(
    `\\[\\s*${names.map((name) => `${quote}${name}${quote}`).join('\\s*,\\s*')}\\s*,?\\s*\\]`,
    'g',
  );
  let locks = 0;
  for (const file of order) {
    // Blank each list out (same length, so positions stay) before looking for names.
    const text = (files.get(file) as string).replace(lockList, (list) => {
      locks++;
      return ' '.repeat(list.length);
    });
    for (const [label, pattern] of codePatterns(names)) {
      for (const match of text.matchAll(pattern)) {
        const i = match.index ?? 0;
        const around = text.slice(Math.max(0, i - 30), i + 40).replace(/\s+/g, ' ');
        problems.push(`${file}:${i}: ${label}: ...${around}...`);
      }
    }
  }
  if (locks !== 1) {
    problems.push(
      `the network lock list [${names.join(', ')}] is in the worker ${locks} times, not once`,
    );
  }
  return { files: order, problems };
}

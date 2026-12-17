// Fails when the built tree worker, or any chunk it imports, can reach the network.
//
// The page's meta CSP (`connect-src 'none'`, vite.config.ts) does not reach the worker: a
// same-origin worker does not inherit the document's meta CSP, and GitHub Pages sends no
// CSP header. The worker turns its network globals off first thing (src/tree/
// lock-network.ts); this check keeps everything a global cannot cover out of the bundle.
// Run after `npm run build`: node scripts/check-worker-network.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scanWorker } from '../src/testing/worker-network.ts';

const assets = 'dist/assets';
const names = JSON.parse(readFileSync('src/tree/network-globals.json', 'utf8'));
const chunks = readdirSync(assets).filter((name) => name.endsWith('.js'));
const entries = chunks.filter((name) => /^tree\.worker-[\w-]+\.js$/.test(name));
if (entries.length !== 1) {
  console.error(
    `check-worker-network: expected one tree worker in ${assets}, found ${entries.length}`,
  );
  process.exit(1);
}
const files = new Map(
  chunks.map((name) => [`${assets}/${name}`, readFileSync(join(assets, name), 'utf8')]),
);
const { files: read, problems } = scanWorker(files, `${assets}/${entries[0]}`, names);
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  console.error(`check-worker-network: ${problems.length} finding(s) in ${read.join(', ')}`);
  process.exit(1);
}
console.log(`check-worker-network: ${read.join(', ')}: no way to the network, lock list present`);

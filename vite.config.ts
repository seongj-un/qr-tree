import { defineConfig, type Plugin } from 'vitest/config';

/**
 * Content-Security-Policy for the built page. `connect-src 'none'` makes the
 * "the link never leaves the browser" rule enforced by the browser, not just by us.
 * A same-origin worker does not inherit the document's meta CSP (and Pages sends no CSP
 * header), so the tree worker turns its network globals off (src/tree/lock-network.ts) and
 * scripts/check-worker-network.mjs keeps the rest out of the built worker.
 * Build only: the dev server needs inline styles and a websocket for HMR.
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  // The bundled screen font (assets/fonts), served from the same origin.
  "font-src 'self'",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'qr-tree-csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
        injectTo: 'head-prepend',
      },
    ],
  };
}

export default defineConfig({
  // Served from https://seongj-un.github.io/qr-tree/
  base: '/qr-tree/',
  plugins: [contentSecurityPolicy()],
  build: {
    target: 'es2022',
    sourcemap: true,
    // three.js alone is about 550 kB minified (145 kB gzip); the app is the rest.
    chunkSizeWarningLimit: 700,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});

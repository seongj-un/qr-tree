#!/usr/bin/env bash
# Fails when the built tree worker contains a network API.
#
# The page's meta CSP (`connect-src 'none'`, vite.config.ts) does not reach the worker: a
# same-origin worker does not inherit the document's meta CSP, and GitHub Pages sends no
# CSP header. So "the link never leaves the browser" is kept in the worker by this check.
# Run after `npm run build`.
set -euo pipefail
shopt -s nullglob

files=(dist/assets/tree.worker-*.js)
if [ "${#files[@]}" -eq 0 ]; then
  echo "check-worker-network: no dist/assets/tree.worker-*.js; run npm run build first" >&2
  exit 1
fi

pattern='fetch\(|importScripts|XMLHttpRequest|WebSocket|EventSource|sendBeacon'
if grep -noE "$pattern" "${files[@]}"; then
  echo "check-worker-network: the tree worker uses a network API (matches above)" >&2
  exit 1
fi
echo "check-worker-network: ${files[*]}: no network API"

/**
 * Turn off the network inside the tree worker.
 *
 * The page's CSP (`connect-src 'none'`, a meta tag) does not reach a same-origin worker,
 * and GitHub Pages sends no CSP header, so "the link never leaves the browser" would rest
 * on code review alone in the worker. Every global in network-globals.json (fetch, XHR,
 * sockets, event streams, importScripts, the cache API, WebTransport, nested workers) is
 * replaced, on the worker scope and on every prototype that carries it, by a function
 * that throws; the replacements cannot be written over or reconfigured. Syntax that no
 * global covers (a dynamic `import(...)`) is kept out of the built worker by
 * scripts/check-worker-network.mjs, which also checks this list is in the bundle.
 */
import NETWORK_GLOBALS from './network-globals.json' with { type: 'json' };

export { NETWORK_GLOBALS };

export const NETWORK_OFF = 'network is off in the tree worker';

export function lockNetwork(scope: object): void {
  for (const name of NETWORK_GLOBALS) {
    const value = function blocked(): never {
      throw new Error(`${NETWORK_OFF}: ${name}`);
    };
    const property = { value, writable: false, configurable: false, enumerable: false };
    for (let owner = Object.getPrototypeOf(scope); owner; owner = Object.getPrototypeOf(owner)) {
      if (Object.hasOwn(owner, name)) Object.defineProperty(owner, name, property);
    }
    Object.defineProperty(scope, name, property);
  }
}

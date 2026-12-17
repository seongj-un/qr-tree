import { describe, expect, it } from 'vitest';
import { lockNetwork, NETWORK_GLOBALS, NETWORK_OFF } from './lock-network';

/** A stand-in worker scope: fetch and caches on the prototype, constructors on the scope. */
function fakeScope(): { scope: Record<string, unknown>; proto: Record<string, unknown> } {
  const reached: string[] = [];
  const proto: Record<string, unknown> = {
    fetch: () => reached.push('fetch'),
    importScripts: () => reached.push('importScripts'),
  };
  Object.defineProperty(proto, 'caches', {
    get: () => ({ open: () => reached.push('caches') }),
    configurable: true,
  });
  const scope = Object.create(proto) as Record<string, unknown>;
  for (const name of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'Worker']) {
    scope[name] = function Real() {
      reached.push(name);
    };
  }
  return { scope, proto };
}

describe('lockNetwork', () => {
  it('turns every network global off on the scope, and on the prototype it came from', () => {
    const { scope, proto } = fakeScope();
    lockNetwork(scope);
    for (const name of NETWORK_GLOBALS) {
      const value = scope[name];
      expect(typeof value, name).toBe('function');
      expect(() => (value as () => void)(), name).toThrow(`${NETWORK_OFF}: ${name}`);
      expect(() => new (value as new () => object)(), name).toThrow(NETWORK_OFF);
    }
    // The original on the prototype cannot be reached around the scope either.
    expect(() => (proto['fetch'] as () => void)()).toThrow(NETWORK_OFF);
    expect(() => (proto['caches'] as () => void)()).toThrow(NETWORK_OFF);
  });

  it('cannot be undone by assigning or redefining', () => {
    const { scope } = fakeScope();
    lockNetwork(scope);
    const locked = scope['fetch'];
    // Test modules are strict, so writing a read-only property throws.
    expect(() => {
      scope['fetch'] = () => undefined;
    }).toThrow(TypeError);
    expect(() => Object.defineProperty(scope, 'fetch', { value: () => undefined })).toThrow(
      TypeError,
    );
    expect(() => delete scope['fetch']).toThrow(TypeError);
    expect(scope['fetch']).toBe(locked);
  });

  it('covers the names the review asked for', () => {
    expect([...NETWORK_GLOBALS]).toEqual(
      expect.arrayContaining([
        'fetch',
        'XMLHttpRequest',
        'WebSocket',
        'EventSource',
        'importScripts',
        'caches',
        'WebTransport',
        'Worker',
      ]),
    );
  });
});

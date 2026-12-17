/**
 * Where trees come from: a module worker when the browser has one, else the main thread
 * after a frame (so the ground is drawn first). Only the newest request is answered;
 * an older one still running is dropped when it finishes.
 */
import { generateTree } from '../tree/generate';
import type { TreeModel } from '../tree/types';

export interface TreeSource {
  /** Calls `done` with the tree for `link`, unless another request comes first. */
  request(link: string, done: (model: TreeModel) => void): void;
  dispose(): void;
}

export function createTreeSource(): TreeSource {
  let latest = 0;
  let waiting: ((model: TreeModel) => void) | null = null;
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('../tree/tree.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<{ id: number; model: TreeModel }>) => {
      if (event.data.id !== latest || !waiting) return;
      const done = waiting;
      waiting = null;
      done(event.data.model);
    };
    // A worker that cannot load (blocked script, old browser) falls back to the main thread.
    worker.onerror = () => {
      worker?.terminate();
      worker = null;
      if (waiting) local(latest, pendingLink);
    };
  } catch {
    worker = null;
  }
  let pendingLink = '';
  const local = (id: number, link: string): void => {
    setTimeout(() => {
      if (id !== latest || !waiting) return;
      const done = waiting;
      waiting = null;
      done(generateTree(link));
    }, 16);
  };
  return {
    request(link, done) {
      latest += 1;
      waiting = done;
      pendingLink = link;
      if (worker) worker.postMessage({ id: latest, link });
      else local(latest, link);
    },
    dispose() {
      waiting = null;
      worker?.terminate();
      worker = null;
    },
  };
}

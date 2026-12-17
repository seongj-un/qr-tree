/**
 * Where trees come from: a module worker when the browser has one (the tree is grown and
 * laid out there), else the main thread after a frame (so the ground is drawn first). Only
 * the newest request is answered; an older one still running is dropped when it finishes.
 */
import type { Cells } from '../cells';
import { generateTree } from '../tree/generate';
import type { TreeRequest } from '../tree/tree.worker';
import { prepareTree, type TreeInstances } from './tree-instances';

/** Where a tree was grown: in the module worker, or on the main thread (the fallback). */
export type TreeVia = 'worker' | 'main';

export interface TreeSource {
  /** Calls `done` with the tree for `link` on `cells`, unless another request comes first. */
  request(link: string, cells: Cells, done: (tree: TreeInstances, via: TreeVia) => void): void;
  dispose(): void;
}

/** Grows and lays out the tree on the calling thread (the worker's job, for the fallback). */
export function growHere(link: string, cells: Cells): TreeInstances {
  return prepareTree(generateTree(link), cells, link);
}

export function createTreeSource(): TreeSource {
  let latest = 0;
  let waiting: ((tree: TreeInstances, via: TreeVia) => void) | null = null;
  let pending: { link: string; cells: Cells } | null = null;
  let worker: Worker | null = null;
  /**
   * The fallback, only when no module worker can run (Chrome 80, Safari 15 and Firefox 114
   * added them) or the worker script fails to load: the tree is grown in one task on the
   * page's own thread, which blocked it for 0.35-0.6 s in review on the build server
   * (longer on slow phones), over the 50 ms rule. Kept on purpose (Hermes decision): a late
   * tree is better than no tree.
   */
  const local = (id: number, link: string, cells: Cells): void => {
    setTimeout(() => {
      if (id !== latest || !waiting) return;
      const done = waiting;
      waiting = null;
      done(growHere(link, cells), 'main');
    }, 16);
  };
  try {
    worker = new Worker(new URL('../tree/tree.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<{ id: number; tree: TreeInstances }>) => {
      if (event.data.id !== latest || !waiting) return;
      const done = waiting;
      waiting = null;
      done(event.data.tree, 'worker');
    };
    // A worker that cannot load (blocked script, old browser) falls back to the main thread.
    worker.onerror = () => {
      worker?.terminate();
      worker = null;
      if (waiting && pending) local(latest, pending.link, pending.cells);
    };
  } catch {
    worker = null;
  }
  return {
    request(link, cells, done) {
      latest += 1;
      waiting = done;
      pending = { link, cells };
      if (worker) {
        const message: TreeRequest = { id: latest, link, size: cells.size, kind: cells.kind };
        worker.postMessage(message);
      } else {
        local(latest, link, cells);
      }
    },
    dispose() {
      waiting = null;
      pending = null;
      worker?.terminate();
      worker = null;
    },
  };
}

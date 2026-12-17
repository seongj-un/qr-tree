/**
 * Grows trees off the main thread: generation takes far longer than a frame (hundreds of
 * milliseconds on a loaded machine), so the page keeps drawing the ground meanwhile. The
 * worker also lays out the instance arrays and transfers them, so the page's own work on
 * arrival is only filling two InstancedMeshes.
 */
// First: the network is off before any other worker code runs (lock-network.ts).
import './worker-lock';
import { prepareTree, transferables } from '../scene/tree-instances';
import { generateTree } from './generate';

export interface TreeRequest {
  id: number;
  link: string;
  /** QR size and row-major CELL values, for the landing spots of the leaves. */
  size: number;
  kind: Uint8Array;
}

self.onmessage = (event: MessageEvent<TreeRequest>) => {
  const { id, link, size, kind } = event.data;
  const tree = prepareTree(generateTree(link), { size, kind }, link);
  self.postMessage({ id, tree }, { transfer: transferables(tree) });
};

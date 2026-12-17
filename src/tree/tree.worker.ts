/**
 * Grows trees off the main thread: generation takes far longer than a frame (hundreds of
 * milliseconds on a loaded machine), so the page keeps drawing the ground meanwhile.
 */
import { generateTree } from './generate';

export interface TreeRequest {
  id: number;
  link: string;
}

self.onmessage = (event: MessageEvent<TreeRequest>) => {
  const { id, link } = event.data;
  self.postMessage({ id, model: generateTree(link) });
};

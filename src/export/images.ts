import type { QrMatrix } from '../qr';
import type { ShareState } from '../share';
import { exportFileName } from './file-name';
import { canvasToPng, pixelsToPng, qrImagePixels, type QrImageColors } from './qr-image';

/** Scene image size, per the design handoff. */
export const SCENE_IMAGE_PX = 2048;

export type ImageResult =
  | { ok: true; blob: Blob; fileName: string; width: number; height: number }
  | { ok: false; reason: 'no-webgl' | 'not-ready' | 'encode-failed' };

/** Something that can draw the standing tree into a square image (QrTreeScene). */
export interface TreeImageSource {
  renderTreeImage(size: number): HTMLCanvasElement | null;
}

/** The flat QR as a PNG, upright, with its quiet zone, in `colors`. */
export async function makeQrImage(
  qr: QrMatrix,
  state: ShareState,
  colors: QrImageColors,
): Promise<ImageResult> {
  const pixels = qrImagePixels(qr, colors);
  const blob = await pixelsToPng(pixels);
  if (!blob) return { ok: false, reason: 'encode-failed' };
  return {
    ok: true,
    blob,
    fileName: exportFileName(state, 'qr'),
    width: pixels.width,
    height: pixels.height,
  };
}

/**
 * The tree scene as a PNG, rendered off screen at SCENE_IMAGE_PX square with an opaque
 * background. Without WebGL (the 2D fallback is showing) there is no scene to render.
 */
export async function makeSceneImage(
  source: TreeImageSource | null,
  state: ShareState,
): Promise<ImageResult> {
  if (!source) return { ok: false, reason: 'no-webgl' };
  const canvas = source.renderTreeImage(SCENE_IMAGE_PX);
  if (!canvas) return { ok: false, reason: 'not-ready' };
  const blob = await canvasToPng(canvas);
  if (!blob) return { ok: false, reason: 'encode-failed' };
  return {
    ok: true,
    blob,
    fileName: exportFileName(state, 'scene'),
    width: canvas.width,
    height: canvas.height,
  };
}

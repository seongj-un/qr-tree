import { QUIET_ZONE, type QrMatrix } from '../qr';
import type { Hex, GroundColors } from '../theme/palette';

/** Share of the shorter side left empty around the code. */
const MARGIN = 0.06;
const MAX_PIXEL_RATIO = 2;

/**
 * The flat QR on a 2D canvas, for browsers without WebGL. Module size is a whole
 * number of device pixels so edges stay sharp for scanners.
 */
export function drawFlatQr(
  canvas: HTMLCanvasElement,
  qr: QrMatrix,
  colors: GroundColors,
  background: Hex,
): void {
  const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
  const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const extent = qr.size + QUIET_ZONE * 2;
  const module = Math.max(1, Math.floor((Math.min(width, height) * (1 - 2 * MARGIN)) / extent));
  const side = module * extent;
  const left = Math.floor((width - side) / 2);
  const top = Math.floor((height - side) / 2);

  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = colors.quiet;
  ctx.fillRect(left, top, side, side);
  ctx.fillStyle = colors.light;
  ctx.fillRect(
    left + QUIET_ZONE * module,
    top + QUIET_ZONE * module,
    qr.size * module,
    qr.size * module,
  );
  ctx.fillStyle = colors.dark;
  for (let row = 0; row < qr.size; row++) {
    for (let col = 0; col < qr.size; col++) {
      if (qr.modules[row * qr.size + col]) {
        ctx.fillRect(
          left + (col + QUIET_ZONE) * module,
          top + (row + QUIET_ZONE) * module,
          module,
          module,
        );
      }
    }
  }
}

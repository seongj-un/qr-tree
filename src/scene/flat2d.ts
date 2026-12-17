/**
 * The flat QR on a 2D canvas, upright, for browsers without WebGL and for stages too
 * small for the tree (design handoff, "작은 창"). The quiet zone is the page background:
 * every dark color reaches 4.5:1 against it. One module is a whole number of device
 * pixels and the code starts on a pixel, so module edges stay sharp.
 */
import { flatColorAt, type Cells } from '../cells';
import { QUIET_ZONE } from '../qr';
import type { FlatColors, Hex } from '../theme/palette';

export function drawFlatQr(
  canvas: HTMLCanvasElement,
  cells: Cells,
  colors: FlatColors,
  background: Hex,
  widthPx: number,
  heightPx: number,
): { modulePx: number } {
  canvas.width = Math.max(1, widthPx);
  canvas.height = Math.max(1, heightPx);
  const ctx = canvas.getContext('2d');
  if (!ctx) return { modulePx: 0 };
  const n = cells.size;
  const modulePx = Math.max(1, Math.floor(Math.min(widthPx, heightPx) / (n + QUIET_ZONE * 2)));
  const left = Math.floor((widthPx - n * modulePx) / 2);
  const top = Math.floor((heightPx - n * modulePx) / 2);

  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      ctx.fillStyle = flatColorAt(cells, r * n + c, colors);
      ctx.fillRect(left + c * modulePx, top + r * modulePx, modulePx, modulePx);
    }
  }
  return { modulePx };
}

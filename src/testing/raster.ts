import { classifyModules } from '../cells';
import { cellImageColors, qrImagePixels, type QrImage } from '../export/qr-image';
import { encodeQr, QUIET_ZONE } from '../qr';
import { flatColors, PALETTE, type Hex, type Season } from '../theme/palette';

/**
 * The upright 2D flat QR of `url` in the colors of one combination, `scale` pixels per
 * module, with a 4-module quiet zone in `quiet` (the page background on screen, the
 * light module color in exports).
 */
export function rasterLink(
  url: string,
  season: Season,
  colorId: string,
  quiet: Hex,
  scale: number,
): QrImage {
  const result = encodeQr(url);
  if (!result.ok) throw new Error(`did not encode: ${url}`);
  const cells = classifyModules(result.qr, url, PALETTE.voxel.grassBand);
  const colors = cellImageColors(cells, flatColors(season, colorId), quiet);
  return qrImagePixels(result.qr, colors, QUIET_ZONE, scale);
}

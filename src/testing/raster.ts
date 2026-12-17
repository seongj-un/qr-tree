import { QUIET_ZONE, type QrMatrix } from '../qr';
import { hexToRgb, type GroundColors } from '../theme/palette';

export interface Raster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Draw a module matrix with its quiet zone into RGBA pixels, `scale` pixels per module. */
export function rasterize(qr: QrMatrix, colors: GroundColors, scale: number): Raster {
  const cells = qr.size + QUIET_ZONE * 2;
  const width = cells * scale;
  const data = new Uint8ClampedArray(width * width * 4);
  const dark = hexToRgb(colors.dark);
  const light = hexToRgb(colors.light);
  const quiet = hexToRgb(colors.quiet);

  for (let y = 0; y < width; y++) {
    const row = Math.floor(y / scale) - QUIET_ZONE;
    for (let x = 0; x < width; x++) {
      const col = Math.floor(x / scale) - QUIET_ZONE;
      const inside = row >= 0 && row < qr.size && col >= 0 && col < qr.size;
      const rgb = !inside ? quiet : qr.modules[row * qr.size + col] ? dark : light;
      const i = (y * width + x) * 4;
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = 255;
    }
  }
  return { data, width, height: width };
}

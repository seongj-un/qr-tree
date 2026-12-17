import { flatColorAt, type Cells } from '../cells';
import type { QrMatrix } from '../qr';
import { hexToRgb, PALETTE, type FlatColors, type Hex } from '../theme/palette';

/** Quiet zone of the exported image, in modules (palette.json `qr.exportQuietZone`). */
export const EXPORT_QUIET_ZONE = PALETTE.qr.exportQuietZone;
/** The image aims at about this many pixels per side. */
export const EXPORT_TARGET_PX = 1024;
/** Smallest module, in pixels, so a dense code still prints and scans. */
export const EXPORT_MIN_MODULE_PX = 8;

export interface QrImageColors {
  /** Light modules. */
  light: Hex;
  /** The quiet zone around the symbol (`scene.flatLight` in the design). */
  quiet: Hex;
  /**
   * Dark modules: one color, or one per module (row, col) once the design's module
   * classes (leaf, grass, tones) are in.
   */
  dark: Hex | ((row: number, col: number) => Hex);
}

export interface QrImage {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
  modulePx: number;
}

/** round(1024 / (N + 8)), at least 8: whole pixels per module, never blurred. */
export function exportModulePx(size: number, quietZone = EXPORT_QUIET_ZONE): number {
  return Math.max(EXPORT_MIN_MODULE_PX, Math.round(EXPORT_TARGET_PX / (size + quietZone * 2)));
}

/** The design's module colors (grass and leaf tones) for the image of one combination. */
export function cellImageColors(cells: Cells, flat: FlatColors, quiet: Hex): QrImageColors {
  return {
    light: flat.light,
    quiet,
    dark: (row, col) => flatColorAt(cells, row * cells.size + col, flat),
  };
}

/**
 * The flat QR as RGBA pixels, upright (row 0 on top, not mirrored, not rotated),
 * whatever angle the screen shows it at. Pure, so tests decode exactly these pixels.
 */
export function qrImagePixels(
  qr: QrMatrix,
  colors: QrImageColors,
  quietZone = EXPORT_QUIET_ZONE,
  modulePx = exportModulePx(qr.size, quietZone),
): QrImage {
  const cells = qr.size + quietZone * 2;
  const width = cells * modulePx;
  const data = new Uint8ClampedArray(width * width * 4);
  const light = hexToRgb(colors.light);
  const quiet = hexToRgb(colors.quiet);
  const { dark } = colors;
  const fixedDark = typeof dark === 'string' ? hexToRgb(dark) : null;
  const darkAt = (row: number, col: number) =>
    fixedDark ?? hexToRgb(typeof dark === 'string' ? dark : dark(row, col));

  for (let cellRow = 0; cellRow < cells; cellRow++) {
    for (let cellCol = 0; cellCol < cells; cellCol++) {
      const row = cellRow - quietZone;
      const col = cellCol - quietZone;
      const inside = row >= 0 && row < qr.size && col >= 0 && col < qr.size;
      const rgb = !inside
        ? quiet
        : qr.modules[row * qr.size + col] === 1
          ? darkAt(row, col)
          : light;
      fillCell(data, width, cellCol * modulePx, cellRow * modulePx, modulePx, rgb);
    }
  }
  return { data, width, height: width, modulePx };
}

function fillCell(
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  size: number,
  [r, g, b]: [number, number, number],
): void {
  for (let y = y0; y < y0 + size; y++) {
    let i = (y * width + x0) * 4;
    for (let x = 0; x < size; x++, i += 4) {
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
}

/** Encode pixels as a PNG through a 2D canvas. Resolves null if the browser refuses. */
export function pixelsToPng(image: QrImage): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  return canvasToPng(canvas);
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

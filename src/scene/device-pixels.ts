/**
 * Place a canvas so its edges fall on device pixels.
 *
 * The flat QR is drawn with every module edge on a pixel of the drawing buffer. That
 * only reaches the screen unchanged if the buffer is shown 1:1: the canvas must start
 * on a device pixel and be a whole number of device pixels wide and high. In a layout
 * with fractional CSS positions or sizes (any dpr other than 1 and 2 makes them
 * common), the browser stretches the buffer by a pixel and the edges blur.
 */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SnappedBox {
  /** CSS offset from the container's top-left corner to the canvas. */
  offsetX: number;
  offsetY: number;
  /** CSS size to give the canvas. */
  width: number;
  height: number;
  /** The same size in device pixels: use it as the drawing buffer size. */
  deviceWidth: number;
  deviceHeight: number;
}

/** Layout and float rounding stay well under this many device pixels. */
const EPSILON = 1e-3;

/** Layout keeps CSS lengths in steps of 1/64 px (Chromium's LayoutUnit). */
export const LAYOUT_UNITS_PER_PX = 64;

/** Longer runs would cost too much of the stage; such ratios fall back to 1. */
const MAX_STEP = 32;

/**
 * The shortest run of device pixels whose CSS length is a whole number of 1/64 px: 1 at
 * 1x, 2x and 3x, 3 at 1.5x, 5 at 1.25x, 7 at 1.75x, 21 at 2.625x. Positions and sizes in
 * multiples of it convert to CSS and back without rounding, so the canvas covers exactly
 * its buffer's device pixels. A ratio with no such run (a zoom level stored as
 * 1.100000023841858) gets 1; there Stage still reads the covered size back from the
 * browser (device-pixel-content-box).
 */
export function deviceStep(dpr: number): number {
  if (!(dpr > 0) || !Number.isFinite(dpr)) return 1;
  for (let step = 1; step <= MAX_STEP; step++) {
    const units = (step / dpr) * LAYOUT_UNITS_PER_PX;
    if (Math.abs(units - Math.round(units)) < 1e-9 * units) return step;
  }
  return 1;
}

/**
 * The largest box inside `container` (CSS px, viewport coordinates) whose edges are on
 * device pixels at `dpr`, in multiples of `deviceStep(dpr)`, so every CSS length it
 * returns is a whole number of 1/64 px when the container's are. It is never larger
 * than the container and loses less than one step on each side.
 */
export function snapToDevicePixels(container: Box, dpr: number): SnappedBox {
  const ratio = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  const step = deviceStep(ratio);
  // CSS length of `n` steps. For a step of whole 1/64 px it is exact in binary.
  const stepUnits = Math.round((step / ratio) * LAYOUT_UNITS_PER_PX);
  const css = (n: number): number =>
    step === 1 ? (n * step) / ratio : (n * stepUnits) / LAYOUT_UNITS_PER_PX;
  const left = Math.ceil((container.left * ratio - EPSILON) / step);
  const top = Math.ceil((container.top * ratio - EPSILON) / step);
  const right = Math.floor(((container.left + container.width) * ratio + EPSILON) / step);
  const bottom = Math.floor(((container.top + container.height) * ratio + EPSILON) / step);
  const columns = Math.max(0, right - left);
  const rows = Math.max(0, bottom - top);
  return {
    offsetX: Math.max(0, css(left) - container.left),
    offsetY: Math.max(0, css(top) - container.top),
    width: css(columns),
    height: css(rows),
    deviceWidth: columns * step,
    deviceHeight: rows * step,
  };
}

/**
 * Size and place `canvas` inside `container` on device pixels. The container should
 * not be sized by the canvas (give it its size from the layout, e.g. a grid row) and
 * must be its positioned ancestor or its offset parent. Returns the snapped box.
 */
export function placeOnDevicePixels(
  canvas: HTMLCanvasElement,
  container: HTMLElement,
  dpr = window.devicePixelRatio || 1,
): SnappedBox {
  const rect = container.getBoundingClientRect();
  const box = snapToDevicePixels(
    {
      left: rect.left + container.clientLeft,
      top: rect.top + container.clientTop,
      width: container.clientWidth,
      height: container.clientHeight,
    },
    dpr,
  );
  // CSS lengths are kept in 1/64 px steps, so n/dpr is not always exact (633.6 becomes
  // 633.59375 at 1.25) and the browser would scale the buffer by a hair, mixing the module
  // edges. The box uses whole steps (deviceStep) to avoid that; for ratios without one,
  // Stage reads the covered device pixels back (device-pixel-content-box).
  const style = canvas.style;
  style.position = 'absolute';
  style.left = `${box.offsetX}px`;
  style.top = `${box.offsetY}px`;
  style.width = `${box.width}px`;
  style.height = `${box.height}px`;
  return box;
}

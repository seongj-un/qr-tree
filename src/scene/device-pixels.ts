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

/**
 * The largest box inside `container` (CSS px, viewport coordinates) whose edges are on
 * device pixels at `dpr`. It is never larger than the container and loses less than
 * one device pixel on each side.
 */
export function snapToDevicePixels(container: Box, dpr: number): SnappedBox {
  const ratio = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  const left = Math.ceil(container.left * ratio - EPSILON);
  const top = Math.ceil(container.top * ratio - EPSILON);
  const right = Math.floor((container.left + container.width) * ratio + EPSILON);
  const bottom = Math.floor((container.top + container.height) * ratio + EPSILON);
  const deviceWidth = Math.max(0, right - left);
  const deviceHeight = Math.max(0, bottom - top);
  return {
    offsetX: Math.max(0, left / ratio - container.left),
    offsetY: Math.max(0, top / ratio - container.top),
    width: deviceWidth / ratio,
    height: deviceHeight / ratio,
    deviceWidth,
    deviceHeight,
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
  // 633.59375 at 1.25). The browser then scales the buffer by a hair and mixes the module
  // edges; Stage reads the covered device pixels back (device-pixel-content-box).
  const style = canvas.style;
  style.position = 'absolute';
  style.left = `${box.offsetX}px`;
  style.top = `${box.offsetY}px`;
  style.width = `${box.width}px`;
  style.height = `${box.height}px`;
  return box;
}

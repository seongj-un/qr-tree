/**
 * Orthographic framing of the tree view and the flat QR view (design handoff, "카메라").
 *
 * Angles follow the design prototype: the camera turns by azimuth around y, then tips
 * down by elevation (Euler YXZ of (-elevation, azimuth, 0)). The tree view looks from
 * azimuth -135, elevation 30; the flat view straight down from azimuth -90, which leaves
 * the code turned 90 degrees on screen, as in the reference reel. Exports stay upright.
 */
import { Euler, OrthographicCamera, Quaternion, Vector3 } from 'three';

/** How far the camera sits from the origin along its view axis, in modules. */
export const CAMERA_DISTANCE = 200;

const DEG = Math.PI / 180;

export function viewQuaternion(azimuthDeg: number, elevationDeg: number): Quaternion {
  return new Quaternion().setFromEuler(new Euler(-elevationDeg * DEG, azimuthDeg * DEG, 0, 'YXZ'));
}

/** A box in camera space: center and half sizes, in world units. */
export interface Extent {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
}

/** Camera-space extent of points (x, y, z triples) seen with orientation `q`. */
export function extentOf(points: ArrayLike<number>, q: Quaternion): Extent {
  const inverse = q.clone().invert();
  const p = new Vector3();
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i + 2 < points.length; i += 3) {
    p.set(points[i] ?? 0, points[i + 1] ?? 0, points[i + 2] ?? 0).applyQuaternion(inverse);
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, hw: (x1 - x0) / 2, hh: (y1 - y0) / 2 };
}

/** What the camera shows: center in camera space and half the visible height. */
export interface Frame {
  cx: number;
  cy: number;
  size: number;
}

/**
 * The tree view: content fills `fill` of the limiting side. On a tall stage (a phone)
 * the tree moves down by 80% of the spare height, so it sits on the controls instead of
 * floating mid-stage.
 */
export function treeFrame(extent: Extent, aspect: number, fill: number, lift = true): Frame {
  const size = Math.max(extent.hh, extent.hw / aspect) / fill;
  const spare = Math.max(0, size - extent.hh / fill);
  return { cx: extent.cx, cy: extent.cy + (lift ? spare * 0.8 : 0), size };
}

/** A frame that fits `extent` with `fill` of the limiting side, centered. */
export function fitFrame(extent: Extent, aspect: number, fill: number): Frame {
  return { cx: extent.cx, cy: extent.cy, size: Math.max(extent.hh, extent.hw / aspect) / fill };
}

/**
 * The flat view of an N-module code from straight above, for a drawing buffer of
 * `widthPx` x `heightPx`: one module is a whole number of pixels, at least `quiet`
 * modules of background stay around the code, and every module edge falls on a pixel
 * boundary. Anything else blends module edges, which a dense code cannot afford.
 * The code spans -N/2..N/2 on both camera axes (true at any multiple of 90 degrees).
 */
export function flatFrameSnapped(
  n: number,
  quiet: number,
  widthPx: number,
  heightPx: number,
): Frame & { modulePx: number } {
  const modulePx = Math.max(1, Math.floor(Math.min(widthPx, heightPx) / (n + 2 * quiet)));
  const side = n * modulePx;
  // Pixel x of camera x is (x - cx) * modulePx + widthPx / 2; y counts down from the top.
  const left = Math.floor((widthPx - side) / 2);
  const top = Math.floor((heightPx - side) / 2);
  return {
    cx: -n / 2 - (left - widthPx / 2) / modulePx,
    cy: n / 2 + (top - heightPx / 2) / modulePx,
    size: heightPx / modulePx / 2,
    modulePx,
  };
}

export function lerpFrame(a: Frame, b: Frame, t: number): Frame {
  return {
    cx: a.cx + (b.cx - a.cx) * t,
    cy: a.cy + (b.cy - a.cy) * t,
    size: a.size + (b.size - a.size) * t,
  };
}

/** Point the camera along `q` at the origin and show `frame` at `aspect` (width / height). */
export function applyFrame(
  camera: OrthographicCamera,
  q: Quaternion,
  frame: Frame,
  aspect: number,
): void {
  camera.quaternion.copy(q);
  camera.position.set(0, 0, CAMERA_DISTANCE).applyQuaternion(q);
  camera.left = frame.cx - frame.size * aspect;
  camera.right = frame.cx + frame.size * aspect;
  camera.top = frame.cy + frame.size;
  camera.bottom = frame.cy - frame.size;
  camera.near = 0.1;
  camera.far = CAMERA_DISTANCE * 2;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

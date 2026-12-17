import { Box3, Matrix4, OrthographicCamera, Quaternion, Vector3 } from 'three';

/** Placeholder framing until Apollo-Jun's design; change here. */
export const VIEW = {
  /** Tree view: degrees above the horizon (35.26 is true isometric) and around the y axis. */
  treeElevationDeg: 30,
  treeAzimuthDeg: 45,
  /** Empty space around the content, as a share of the half view size. */
  treeMargin: 0.08,
  qrMargin: 0.06,
} as const;

/** An orthographic view: where the camera looks from, at what, and how much it shows. */
export interface View {
  quaternion: Quaternion;
  target: Vector3;
  /** Half the visible height in world units; the width follows the aspect ratio. */
  halfHeight: number;
}

const UP = new Vector3(0, 1, 0);
const ORIGIN = new Vector3();

function orientation(eye: Vector3, up: Vector3): Quaternion {
  return new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(eye, ORIGIN, up));
}

export function treeOrientation(): Quaternion {
  const el = (VIEW.treeElevationDeg * Math.PI) / 180;
  const az = (VIEW.treeAzimuthDeg * Math.PI) / 180;
  return orientation(
    new Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)),
    UP,
  );
}

/** Straight down, with -z at the top of the screen so QR row 0 is on top and nothing is mirrored. */
export function topOrientation(): Quaternion {
  return orientation(new Vector3(0, 1, 0), new Vector3(0, 0, -1));
}

/** Frame `boxes` from `quaternion`, centered, with `margin` around them. */
export function fitBox(
  boxes: readonly Box3[],
  quaternion: Quaternion,
  aspect: number,
  margin: number,
): View {
  const inverse = quaternion.clone().invert();
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const corner = new Vector3();
  for (const box of boxes) {
    for (let i = 0; i < 8; i++) {
      corner.set(
        i & 1 ? box.max.x : box.min.x,
        i & 2 ? box.max.y : box.min.y,
        i & 4 ? box.max.z : box.min.z,
      );
      corner.applyQuaternion(inverse);
      min.min(corner);
      max.max(corner);
    }
  }
  // Center in camera space, then back to world space (depth stays at the box center).
  const center = new Vector3(
    (min.x + max.x) / 2,
    (min.y + max.y) / 2,
    (min.z + max.z) / 2,
  ).applyQuaternion(quaternion);
  const halfWidth = (max.x - min.x) / 2;
  const halfHeight = (max.y - min.y) / 2;
  return {
    quaternion: quaternion.clone(),
    target: center,
    halfHeight: Math.max(halfHeight, halfWidth / aspect) * (1 + margin),
  };
}

/**
 * The flat QR from straight above, scaled so one module is a whole number of device
 * pixels and every module edge falls on a pixel boundary. Blended edges between
 * pixels are what make a dense code (3-4 px per module) unreadable.
 *
 * `margin` is the least empty space around the code, as a share of its size.
 */
export function topViewSnapped(
  extent: number,
  groundTop: number,
  widthPx: number,
  heightPx: number,
  margin: number,
): View & { modulePx: number } {
  const room = Math.min(widthPx, heightPx) / (1 + margin);
  const modulePx = Math.max(1, Math.floor(room / extent));
  const sidePx = extent * modulePx;
  // World x maps to pixel (x - target.x) * modulePx + widthPx / 2; z likewise, downwards.
  const frac = (v: number) => v - Math.floor(v);
  const shiftX = frac(widthPx / 2 - sidePx / 2) / modulePx;
  const shiftZ = frac(heightPx / 2 - sidePx / 2) / modulePx;
  return {
    quaternion: topOrientation(),
    target: new Vector3(shiftX, groundTop, shiftZ),
    halfHeight: heightPx / modulePx / 2,
    modulePx,
  };
}

export function lerpView(a: View, b: View, t: number): View {
  return {
    quaternion: a.quaternion.clone().slerp(b.quaternion, t),
    target: a.target.clone().lerp(b.target, t),
    // Zoom feels even when the size changes geometrically.
    halfHeight: a.halfHeight * (b.halfHeight / a.halfHeight) ** t,
  };
}

/** Point an orthographic camera along `view`, `distance` units back from the target. */
export function applyView(
  camera: OrthographicCamera,
  view: View,
  aspect: number,
  distance: number,
): void {
  camera.quaternion.copy(view.quaternion);
  camera.position.set(0, 0, distance).applyQuaternion(view.quaternion).add(view.target);
  camera.left = -view.halfHeight * aspect;
  camera.right = view.halfHeight * aspect;
  camera.top = view.halfHeight;
  camera.bottom = -view.halfHeight;
  camera.near = 0.1;
  camera.far = distance * 2;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

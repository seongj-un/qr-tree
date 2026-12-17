import { BoxGeometry, Color, InstancedMesh, Matrix4 } from 'three';
import { QUIET_ZONE, type QrMatrix } from '../qr';
import type { GroundColors } from '../theme/palette';
import { FlattenableMaterial } from './flat-material';

/**
 * Block heights in QR modules. Whether dark and light cells differ in height is a
 * design call (Apollo-Jun); keep the knobs here.
 */
export interface GroundOptions {
  darkHeight: number;
  lightHeight: number;
  quietHeight: number;
}

export const DEFAULT_GROUND: GroundOptions = { darkHeight: 1, lightHeight: 1, quietHeight: 1 };

export interface Ground {
  readonly mesh: InstancedMesh;
  readonly material: FlattenableMaterial;
  /** Cells per side including the quiet zone. One cell is one world unit. */
  readonly extent: number;
  /** Height of the tallest block; the tree stands on it. */
  readonly top: number;
  setColors(colors: GroundColors): void;
  dispose(): void;
}

type CellKind = 'dark' | 'light' | 'quiet';

/**
 * One block per module plus the quiet zone, centered on the origin. Row 0 is at the
 * smallest z and column 0 at the smallest x, so the top view reads it unmirrored.
 */
export function buildGround(qr: QrMatrix, colors: GroundColors, options = DEFAULT_GROUND): Ground {
  const extent = qr.size + QUIET_ZONE * 2;
  const geometry = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const material = new FlattenableMaterial({ color: 0xffffff });
  const mesh = new InstancedMesh(geometry, material, extent * extent);
  mesh.name = 'ground';
  mesh.receiveShadow = true;
  // Flush blocks cannot shade each other; skip up to 34k blocks in the shadow pass.
  mesh.castShadow =
    new Set([options.darkHeight, options.lightHeight, options.quietHeight]).size > 1;

  const kinds: CellKind[] = [];
  const matrix = new Matrix4();
  const offset = (extent - 1) / 2;
  let index = 0;
  for (let row = 0; row < extent; row++) {
    for (let col = 0; col < extent; col++) {
      const r = row - QUIET_ZONE;
      const c = col - QUIET_ZONE;
      const inside = r >= 0 && r < qr.size && c >= 0 && c < qr.size;
      const kind: CellKind = !inside ? 'quiet' : qr.modules[r * qr.size + c] ? 'dark' : 'light';
      const height =
        kind === 'dark'
          ? options.darkHeight
          : kind === 'light'
            ? options.lightHeight
            : options.quietHeight;
      matrix.makeScale(1, height, 1).setPosition(col - offset, 0, row - offset);
      mesh.setMatrixAt(index, matrix);
      kinds.push(kind);
      index++;
    }
  }

  const setColors = (next: GroundColors): void => {
    const palette: Record<CellKind, Color> = {
      dark: new Color(next.dark),
      light: new Color(next.light),
      quiet: new Color(next.quiet),
    };
    kinds.forEach((kind, i) => mesh.setColorAt(i, palette[kind]));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  setColors(colors);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();

  return {
    mesh,
    material,
    extent,
    top: Math.max(options.darkHeight, options.lightHeight, options.quietHeight),
    setColors,
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}

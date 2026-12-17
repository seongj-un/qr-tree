import {
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  PCFShadowMap,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { QrMatrix } from '../qr';
import { generateTree } from '../tree/generate';
import type { Palette } from '../theme/palette';
import {
  applyView,
  fitBox,
  lerpView,
  topViewSnapped,
  treeOrientation,
  VIEW,
  type View,
} from './camera';
import { buildGround, type Ground } from './ground';
import { watchPixelRatio } from './pixel-ratio';
import { TransitionState, type Mode } from './transition';
import { TreeMesh } from './tree-mesh';

export const MAX_PIXEL_RATIO = 2;

/** Placeholder lighting until Apollo-Jun's design; change here. */
export const LIGHTING = {
  hemisphere: { sky: '#ffffff', ground: '#b9b4a6', intensity: 1.6 },
  sun: { color: '#ffffff', intensity: 2.2, direction: [0.55, 1, 0.35] as const },
  shadowMapSize: 1024,
} as const;

export interface SceneState {
  /** Where the scene is, or where it is heading while it moves. */
  mode: Mode;
  /** True once nothing moves and the frame for `mode` is on the canvas. */
  idle: boolean;
}

export interface SceneOptions {
  palette: Palette;
  /** Asked at every mode change; true skips the animation. */
  reducedMotion: () => boolean;
  onChange?: (state: SceneState) => void;
}

/**
 * Owns the renderer, the voxel ground and tree, and the tree <-> QR transition.
 * Draws only while something moves or after `invalidate()`; never in a loop at rest.
 */
export class QrTreeScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly sun: DirectionalLight;
  private readonly transition = new TransitionState();
  private ground: Ground | null = null;
  private tree: TreeMesh | null = null;
  private treeView: View | null = null;
  private qrView: View | null = null;
  private frame = 0;
  private lastTime = 0;
  private idleWaiters: ((mode: Mode) => void)[] = [];
  /** A change is waiting for its final frame before the scene reports idle. */
  private settling = false;
  private readonly resizeObserver: ResizeObserver;
  private readonly unwatchPixelRatio: () => void;
  private disposed = false;

  /** Throws when WebGL is unavailable; callers fall back to the 2D view. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly options: SceneOptions,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.scene.background = new Color(options.palette.background);

    const { hemisphere, sun } = LIGHTING;
    this.scene.add(new HemisphereLight(hemisphere.sky, hemisphere.ground, hemisphere.intensity));
    this.sun = new DirectionalLight(sun.color, sun.intensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(LIGHTING.shadowMapSize, LIGHTING.shadowMapSize);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.unwatchPixelRatio = watchPixelRatio(() => this.resize());
  }

  get mode(): Mode {
    return this.transition.mode;
  }

  get moving(): boolean {
    return this.transition.moving;
  }

  /** Build the ground and tree for `url`. The current mode is kept. */
  setLink(url: string, qr: QrMatrix): void {
    this.clearContent();
    const { palette } = this.options;
    const ground = buildGround(qr, palette.ground);
    const model = generateTree(url, { qrSize: qr.size });
    const tree = new TreeMesh(model, palette.tree, ground.top);
    this.scene.add(ground.mesh, tree.group);
    this.ground = ground;
    this.tree = tree;
    this.fitLight(ground.extent, tree.topY);
    this.updateViews();
    this.unsettle();
  }

  toggle(): Mode {
    this.setMode(this.transition.target === 'tree' ? 'qr' : 'tree');
    return this.transition.target;
  }

  setMode(mode: Mode): void {
    this.transition.set(mode, this.options.reducedMotion());
    this.unsettle();
  }

  /** Resolves once the scene is at rest and its final frame has been drawn. */
  whenIdle(): Promise<Mode> {
    if (!this.settling) return Promise.resolve(this.transition.mode);
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** Draw one frame soon (after a resize or a color change). */
  invalidate(): void {
    if (this.frame !== 0 || this.disposed) return;
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  /** Draw again at the canvas's current size and pixel ratio. */
  resize(): void {
    this.invalidate();
  }

  /**
   * Draw the standing tree once into a square image of `size` px (smaller if the GPU
   * cannot draw that large), whatever the screen shows now. The frame is drawn on the
   * page's own canvas, copied, and the screen frame is drawn again in the same task,
   * so the browser never shows the export frame. Returns null without a tree or with
   * a lost WebGL context.
   */
  renderTreeImage(size: number): HTMLCanvasElement | null {
    const gl = this.renderer.getContext();
    if (!this.ground || !this.tree || gl.isContextLost()) return null;
    const limit = Math.min(
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
      ...(gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array),
    );
    const side = Math.max(1, Math.min(Math.round(size), limit));
    const view = this.treeViewFor(1);
    const out = document.createElement('canvas');
    out.width = side;
    out.height = side;
    const ctx = out.getContext('2d');
    if (!view || !ctx) return null;

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(side, side, false);
    this.tree.setFold(0);
    this.ground.material.flat = 0;
    applyView(this.camera, view, 1, this.cameraDistance());
    this.renderer.render(this.scene, this.camera);
    ctx.drawImage(this.canvas, 0, 0);

    // Back to the screen: force a resize to the canvas's own size and redraw now.
    this.sizeKey = '';
    this.draw();
    return out;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.resizeObserver.disconnect();
    this.unwatchPixelRatio();
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.clearContent();
    this.renderer.dispose();
  }

  private readonly tick = (time: number): void => {
    this.frame = 0;
    // Follow the clock on slow devices, but cap a long gap (a tab coming back) at a few frames.
    const dt = Math.min(250, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    if (this.transition.moving) this.transition.step(dt);
    this.draw();
    if (this.transition.moving) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    if (!this.settling) return;
    this.settling = false;
    this.emit();
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters) resolve(this.transition.mode);
  };

  /** Report "not idle" now and "idle" after the frame that shows the result. */
  private unsettle(): void {
    this.settling = true;
    this.emit();
    this.invalidate();
  }

  private draw(): void {
    // Every frame uses the size the canvas has now, so no frame is drawn stretched.
    if (this.syncSize()) this.updateViews();
    const { fold, camera, flat } = this.transition.phases();
    this.tree?.setFold(fold);
    if (this.ground) this.ground.material.flat = flat;
    if (this.treeView && this.qrView) {
      applyView(
        this.camera,
        lerpView(this.treeView, this.qrView, camera),
        this.aspect(),
        this.cameraDistance(),
      );
    }
    this.renderer.render(this.scene, this.camera);
  }

  private readonly bufferSize = new Vector2();
  private sizeKey = '';

  /** Match the drawing buffer to the canvas's CSS size; true when it changed. */
  private syncSize(): boolean {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const key = `${width}x${height}@${ratio}`;
    if (key === this.sizeKey) return false;
    this.sizeKey = key;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    return true;
  }

  /** Aspect of the drawing buffer (whole pixels), which is what the camera must match. */
  private aspect(): number {
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    return Math.max(1, size.x) / Math.max(1, size.y);
  }

  private cameraDistance(): number {
    const extent = this.ground?.extent ?? 50;
    const top = this.tree?.topY ?? 0;
    return (extent + top) * 2;
  }

  /** Frame the ground and the standing tree from the tree angle. */
  private treeViewFor(aspect: number): View | null {
    if (!this.ground || !this.tree) return null;
    const half = this.ground.extent / 2;
    const groundBox = new Box3(
      new Vector3(-half, 0, -half),
      new Vector3(half, this.ground.top, half),
    );
    return fitBox([groundBox, this.tree.bounds()], treeOrientation(), aspect, VIEW.treeMargin);
  }

  private updateViews(): void {
    if (!this.ground || !this.tree) return;
    this.treeView = this.treeViewFor(this.aspect());
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    this.qrView = topViewSnapped(
      this.ground.extent,
      this.ground.top,
      Math.max(1, size.x),
      Math.max(1, size.y),
      VIEW.qrMargin,
    );
  }

  private fitLight(extent: number, top: number): void {
    const radius = Math.hypot(extent / 2, extent / 2, top);
    const [x, y, z] = LIGHTING.sun.direction;
    const dir = new Vector3(x, y, z).normalize();
    this.sun.position.copy(dir.multiplyScalar(radius * 2));
    this.sun.target.position.set(0, top / 3, 0);
    const cam = this.sun.shadow.camera;
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.near = 0.1;
    cam.far = radius * 4;
    cam.updateProjectionMatrix();
    this.sun.shadow.needsUpdate = true;
  }

  private clearContent(): void {
    if (this.ground) {
      this.scene.remove(this.ground.mesh);
      this.ground.dispose();
      this.ground = null;
    }
    if (this.tree) {
      this.scene.remove(this.tree.group);
      this.tree.dispose();
      this.tree = null;
    }
  }

  private emit(): void {
    this.options.onChange?.({ mode: this.transition.mode, idle: !this.settling });
  }

  private readonly onContextLost = (event: Event): void => {
    // Ask the browser to restore the context; three.js rebuilds its resources then.
    event.preventDefault();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  };

  private readonly onContextRestored = (): void => {
    this.invalidate();
  };
}

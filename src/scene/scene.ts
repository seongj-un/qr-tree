import {
  Color,
  DirectionalLight,
  HemisphereLight,
  NoToneMapping,
  OrthographicCamera,
  PCFShadowMap,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { classifyModules, type Cells } from '../cells';
import type { QrMatrix } from '../qr';
import { flatColors, leafOption, PALETTE, type Season } from '../theme/palette';
import { Board } from './board';
import {
  applyFrame,
  extentOf,
  fitFrame,
  flatFrameSnapped,
  lerpFrame,
  treeFrame,
  viewQuaternion,
  type Frame,
} from './framing';
import { Fallen, Grass } from './grass';
import { drawRain, RAIN_SPEED_PX_PER_S } from './rain';
import {
  easeInOutCubic,
  easeInQuad,
  lerp,
  MOTION,
  seg,
  SEGMENTS,
  Timeline,
  TREE_HIDDEN_AT,
  type Mode,
} from './timeline';
import { envelopePoints, TreeMesh } from './tree-mesh';
import type { TreeInstances } from './tree-instances';
import { createTreeSource, type TreeSource, type TreeVia } from './tree-source';

export type { Mode } from './timeline';

export interface SceneState {
  /** Where the scene is, or where it is heading while it moves. */
  mode: Mode;
  /** True once nothing moves and the frame for `mode` is on the canvas. */
  idle: boolean;
  /** Where the shown tree was grown, once it has arrived. */
  tree?: TreeVia;
}

export interface SceneStyle {
  season: Season;
  /** A color id of `season`. */
  color: string;
}

export interface SceneOptions {
  /** Asked at every change of mode; true skips the animation. */
  reducedMotion: () => boolean;
  onChange?: (state: SceneState) => void;
  /** After every drawn frame, with the transition value t (0 tree, 1 flat QR). */
  onFrame?: (t: number) => void;
  /** A 2D canvas laid over the WebGL one, for the autumn rain. */
  rainCanvas?: HTMLCanvasElement | null;
}

interface Content {
  url: string;
  qr: QrMatrix;
  cells: Cells;
  board: Board;
  grass: Grass;
  fallen: Fallen;
  /** Null until the tree for `url` has been grown (off the main thread). */
  tree: TreeMesh | null;
  /** Points that frame the tree view (slab corners, grass height, leaves or the envelope). */
  treePoints: Float32Array;
  /**
   * The envelope points the tree view was framed on while the tree was being grown; the
   * frame moves from them to `treePoints` during the grow-in, then this is dropped.
   */
  waitPoints: Float32Array | null;
  /** Corners of the raised blocks, for the flat view while the camera turns. */
  flatPoints: Float32Array;
}

const C = PALETTE.camera;
const { viewQuietZone } = PALETTE.qr;
/** Grass reaches about this high; the tree view keeps it in frame. */
const GRASS_TOP = 1.3;

/**
 * Owns the renderer, the QR slab with its grass, the tree and the tree <-> flat QR
 * transition. Draws only while something moves or after `invalidate()`; the rain has
 * its own light loop on a 2D canvas while autumn shows the tree.
 */
export class QrTreeScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly sun: DirectionalLight;
  private readonly timeline = new Timeline();
  private content: Content | null = null;
  private style: SceneStyle = { season: 'spring', color: 'cherry' };
  private pendingStyle: SceneStyle | null = null;
  private pendingLink: { url: string; qr: QrMatrix; style: SceneStyle } | null = null;
  private width = 1;
  private height = 1;
  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;
  private active = true;
  private frame = 0;
  private lastTime = 0;
  /** A change is waiting for its final frame before the scene reports idle. */
  private settling = false;
  private idleWaiters: ((mode: Mode) => void)[] = [];
  private rainFrame = 0;
  private rainOffset = 0;
  private rainTime = 0;
  private disposed = false;
  private readonly treeSource: TreeSource = createTreeSource();
  /** What to play once the tree arrives: grow in, unfold from the flat view, or nothing. */
  private arrival: 'grow' | 'unfold' | 'none' = 'none';
  /**
   * The tree's own grow-in after it arrives: its t runs from TREE_HIDDEN_AT back to 0
   * while the ground stays at rest (no blur, no vignette). The tree shows the larger of
   * this and the scene's t, so a fold during the grow-in folds it from where it is.
   */
  private readonly grow = new Timeline();
  private treeVia: TreeVia | null = null;

  /** Throws when WebGL is unavailable; callers fall back to the 2D view. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly options: SceneOptions,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(1);
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.scene.background = new Color(PALETTE.scene.background);

    const L = PALETTE.light;
    this.scene.add(
      new HemisphereLight(L.hemisphere.sky, L.hemisphere.ground, L.hemisphere.intensity),
    );
    this.sun = new DirectionalLight(L.sun.color, L.sun.intensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(L.shadow.mapSize, L.shadow.mapSize);
    this.sun.shadow.radius = L.shadow.radius;
    this.sun.shadow.bias = L.shadow.bias;
    this.sun.shadow.normalBias = L.shadow.normalBias;
    this.scene.add(this.sun, this.sun.target);

    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  get mode(): Mode {
    return this.timeline.mode;
  }

  get moving(): boolean {
    return this.timeline.moving || this.grow.moving;
  }

  /** The transition value now: 0 tree, 1 flat QR. */
  get t(): number {
    return this.timeline.t;
  }

  /**
   * Show `url` in `style`. In the tree view the new tree grows in; in the flat view the
   * scene turns back to the tree while it grows. While a transition runs, the change waits
   * for its end. `grow: false` swaps without motion.
   */
  setLink(url: string, qr: QrMatrix, style: SceneStyle, grow = true): void {
    if (this.timeline.moving && this.content) {
      this.pendingLink = { url, qr, style };
      this.pendingStyle = null;
      return;
    }
    this.build(url, qr, style);
    this.awaitTree(!grow || this.options.reducedMotion());
  }

  /**
   * The tree is grown off the main thread. Until it arrives the tree view shows the ground
   * at rest (t = 0: grass and fallen leaves, no blur, no vignette) and the tree grows in
   * when it comes; in the flat view the new code shows and the view unfolds when the tree
   * comes. Without motion the tree view shows at once and the tree appears when ready.
   * Presses on the stage are ignored meanwhile (Stage.toggle checks `growing`).
   */
  private awaitTree(still: boolean): void {
    this.grow.hold(0);
    if (still) {
      this.timeline.set('tree', true);
      this.arrival = 'none';
    } else if (this.timeline.t >= 1) {
      this.timeline.hold(1);
      this.arrival = 'unfold';
    } else {
      this.timeline.hold(0);
      this.arrival = 'grow';
    }
    this.applyT();
    this.unsettle();
  }

  private onTree(url: string, grown: TreeInstances, via: TreeVia): void {
    const content = this.content;
    if (this.disposed || !content || content.url !== url || content.tree) return;
    const tree = new TreeMesh(grown, leafOption(this.style.season, this.style.color).shades);
    content.tree = tree;
    this.treeVia = via;
    content.waitPoints = content.treePoints;
    content.treePoints = new Float32Array([
      ...content.board.framePoints(GRASS_TOP),
      ...tree.framePoints(),
    ]);
    this.scene.add(tree.group);
    const arrival = this.arrival;
    this.arrival = 'none';
    if (!this.timeline.moving) {
      if (arrival === 'grow' && this.timeline.t === 0) {
        this.grow.growIn(TREE_HIDDEN_AT, MOTION.introMs);
      } else if (arrival === 'unfold' && this.timeline.t >= 1) {
        this.timeline.set('tree');
      }
    }
    if (!this.grow.moving) content.waitPoints = null;
    this.applyT();
    this.unsettle();
  }

  /** True while the shown link's tree is still being grown. */
  get growing(): boolean {
    return this.content !== null && this.content.tree === null;
  }

  /** Another season or color. Waits for a running transition to end. */
  setStyle(style: SceneStyle): void {
    if (this.timeline.moving) {
      if (this.pendingLink) this.pendingLink.style = style;
      else this.pendingStyle = style;
      return;
    }
    this.restyle(style);
    this.unsettle();
  }

  toggle(): Mode {
    this.setMode(this.timeline.mode === 'tree' ? 'qr' : 'tree');
    return this.timeline.mode;
  }

  setMode(mode: Mode): void {
    // A press while the tree is still growing wins over the motion planned for its arrival.
    this.arrival = 'none';
    this.timeline.set(mode, this.options.reducedMotion());
    // An immediate switch (reduced motion) never steps the timeline: place the parts now,
    // or the flat camera looks down on a standing tree.
    this.applyT();
    this.unsettle();
  }

  /**
   * The drawing buffer in device pixels, as placed on the page (device-pixels.ts), and
   * the device pixel ratio for the rain. The buffer is shown 1:1, so the flat QR's
   * module edges stay on pixel boundaries.
   */
  setViewport(width: number, height: number, dpr: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (w === this.width && h === this.height && dpr === this.dpr) return;
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.cssWidth = w / dpr;
    this.cssHeight = h / dpr;
    this.renderer.setSize(w, h, false);
    const rain = this.options.rainCanvas;
    if (rain) {
      rain.width = w;
      rain.height = h;
    }
    this.invalidate();
  }

  /** Stop drawing while the stage shows something else (the 2D code on a small stage). */
  setActive(active: boolean): void {
    if (active === this.active) return;
    this.active = active;
    if (active) this.unsettle();
    else this.stopRain();
  }

  /** Resolves once the scene is at rest and its final frame has been drawn. */
  whenIdle(): Promise<Mode> {
    if (!this.settling) return Promise.resolve(this.timeline.mode);
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** Draw one frame soon. */
  invalidate(): void {
    if (this.frame !== 0 || this.disposed) return;
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  /**
   * Draw the standing tree once into a square image of `size` px (smaller if the GPU
   * cannot draw that large), with the autumn rain, whatever the screen shows now. The
   * frame is drawn on the page's own canvas, copied, and the screen frame is drawn
   * again in the same task, so the browser never shows the export frame. Returns null
   * without content or with a lost WebGL context.
   */
  renderTreeImage(size: number): HTMLCanvasElement | null {
    const gl = this.renderer.getContext();
    if (!this.content?.tree || gl.isContextLost()) return null;
    const limit = Math.min(
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
      ...(gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array),
    );
    const side = Math.max(1, Math.min(Math.round(size), limit));
    const out = document.createElement('canvas');
    out.width = side;
    out.height = side;
    const ctx = out.getContext('2d');
    if (!ctx) return null;

    const t = this.timeline.t;
    this.setPartsT(0, 0);
    this.renderer.setSize(side, side, false);
    this.aim(0, side, side, false, false);
    this.renderer.render(this.scene, this.camera);
    ctx.drawImage(this.canvas, 0, 0);
    if (PALETTE.seasons[this.style.season].particles.kind === 'rain') {
      // The rain as it looks on a 900 px wide stage, scaled to the image.
      const scale = side / 900;
      ctx.scale(scale, scale);
      drawRain(ctx, 900, 900, { seed: 7 });
    }

    // Back to the screen, in the same task.
    this.renderer.setSize(this.width, this.height, false);
    this.setPartsT(t);
    this.draw();
    return out;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.stopRain();
    this.treeSource.dispose();
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.clearContent();
    this.renderer.dispose();
  }

  private build(url: string, qr: QrMatrix, style: SceneStyle): void {
    this.clearContent();
    this.style = style;
    const cells = classifyModules(qr, url, PALETTE.voxel.grassBand);
    const season = PALETTE.seasons[style.season];
    const option = leafOption(style.season, style.color);
    const board = new Board(cells, url, flatColors(style.season, style.color));
    const grass = new Grass(cells, url, season);
    const fallen = new Fallen(cells.size, url, season, option.shades);
    this.scene.add(board.group, grass.mesh, fallen.mesh);

    const flatHalf = cells.size / 2;
    const flatPoints: number[] = [];
    for (const x of [-flatHalf, flatHalf]) {
      for (const z of [-flatHalf, flatHalf]) flatPoints.push(x, PALETTE.voxel.foldBlockHeight, z);
    }
    this.content = {
      url,
      qr,
      cells,
      board,
      grass,
      fallen,
      tree: null,
      treePoints: new Float32Array([
        ...board.framePoints(GRASS_TOP),
        ...envelopePoints(cells.size),
      ]),
      waitPoints: null,
      flatPoints: new Float32Array(flatPoints),
    };
    this.fitLight(cells.size);
    this.treeSource.request(url, cells, (grown, via) => this.onTree(url, grown, via));
  }

  private restyle(style: SceneStyle): void {
    const content = this.content;
    this.style = style;
    if (!content) return;
    const season = PALETTE.seasons[style.season];
    const option = leafOption(style.season, style.color);
    content.board.setFlatColors(flatColors(style.season, style.color));
    content.tree?.setShades(option.shades);
    // Grass and fallen leaves differ per season (tips, counts): rebuild them.
    this.scene.remove(content.grass.mesh, content.fallen.mesh);
    content.grass.dispose();
    content.fallen.dispose();
    content.grass = new Grass(content.cells, content.url, season);
    content.fallen = new Fallen(content.cells.size, content.url, season, option.shades);
    this.scene.add(content.grass.mesh, content.fallen.mesh);
    this.applyT();
  }

  private clearContent(): void {
    const content = this.content;
    if (!content) return;
    this.scene.remove(content.board.group, content.grass.mesh, content.fallen.mesh);
    content.board.dispose();
    content.grass.dispose();
    content.fallen.dispose();
    if (content.tree) {
      this.scene.remove(content.tree.group);
      content.tree.dispose();
    }
    this.content = null;
  }

  /** Place every part for transition value `t`; the tree may still be growing in. */
  private setPartsT(t: number, treeT = Math.max(t, this.grow.t)): void {
    const content = this.content;
    if (!content) return;
    content.board.setT(t);
    content.grass.setT(t);
    content.fallen.setT(t);
    content.tree?.setT(treeT);
  }

  private applyT(): void {
    this.setPartsT(this.timeline.t);
  }

  /**
   * Point the camera for transition value t on a `w` x `h` buffer. While the tree grows
   * in (`blend`), the tree view's frame moves from the envelope it waited on to the tree.
   */
  private aim(t: number, w: number, h: number, lift = true, blend = true): void {
    const content = this.content;
    if (!content) return;
    const turn = easeInOutCubic(seg(t, ...SEGMENTS.camera));
    const q = viewQuaternion(
      lerp(C.tree.azimuthDeg, C.flat.azimuthDeg, turn),
      lerp(C.tree.elevationDeg, C.flat.elevationDeg, turn),
    );
    const aspect = w / h;
    const n = content.cells.size;
    let tree = treeFrame(extentOf(content.treePoints, q), aspect, C.tree.fill, lift);
    if (blend && content.waitPoints && this.grow.moving) {
      const from = treeFrame(extentOf(content.waitPoints, q), aspect, C.tree.fill, lift);
      tree = lerpFrame(from, tree, easeInOutCubic(1 - this.grow.t / TREE_HIDDEN_AT));
    }
    let frame: Frame;
    if (turn >= 1) {
      frame = flatFrameSnapped(n, viewQuietZone, w, h);
    } else {
      const flat = fitFrame(extentOf(content.flatPoints, q), aspect, n / (n + 2 * viewQuietZone));
      frame = lerpFrame(tree, flat, turn);
    }
    applyFrame(this.camera, q, frame, aspect);
  }

  private readonly tick = (time: number): void => {
    this.frame = 0;
    // Follow the clock on slow devices, but cap a long gap (a tab coming back) at a few frames.
    const dt = Math.min(250, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    if (this.moving) {
      if (this.timeline.moving) this.timeline.step(dt);
      if (this.grow.moving) this.grow.step(dt);
      this.applyT();
    }
    if (!this.timeline.moving) this.applyPending();
    this.draw();
    if (this.moving) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    if (this.content) this.content.waitPoints = null;
    this.updateRain();
    // Not idle while the tree grows: its arrival starts the motion and settles again.
    if (!this.settling || this.growing) return;
    this.settling = false;
    this.emit();
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters) resolve(this.timeline.mode);
  };

  /** Run a link or style change that waited for the transition to end. */
  private applyPending(): void {
    const link = this.pendingLink;
    const style = this.pendingStyle;
    this.pendingLink = null;
    this.pendingStyle = null;
    if (link) {
      this.build(link.url, link.qr, link.style);
      this.awaitTree(this.options.reducedMotion());
    } else if (style) {
      this.restyle(style);
    }
  }

  /** Report "not idle" now and "idle" after the frame that shows the result. */
  private unsettle(): void {
    this.settling = true;
    this.emit();
    this.invalidate();
  }

  private draw(): void {
    if (!this.active || !this.content) return;
    const t = this.timeline.t;
    this.aim(t, this.width, this.height);
    this.renderer.render(this.scene, this.camera);
    this.drawRainFrame();
    this.options.onFrame?.(t);
  }

  private rainAlpha(): number {
    if (PALETTE.seasons[this.style.season].particles.kind !== 'rain') return 0;
    return 1 - easeInQuad(seg(this.timeline.t, ...SEGMENTS.fallen));
  }

  private drawRainFrame(): void {
    const canvas = this.options.rainCanvas;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const alpha = this.active ? this.rainAlpha() : 0;
    if (alpha <= 0) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawRain(ctx, this.cssWidth, this.cssHeight, { alpha, offset: this.rainOffset });
  }

  /** Keep the rain falling while autumn shows the tree; a still picture with reduced motion. */
  private updateRain(): void {
    const falling =
      this.active && this.rainAlpha() > 0 && !this.timeline.moving && !this.options.reducedMotion();
    if (!falling) {
      this.stopRain();
      return;
    }
    if (this.rainFrame !== 0) return;
    this.rainTime = performance.now();
    this.rainFrame = requestAnimationFrame(this.rainTick);
  }

  private readonly rainTick = (time: number): void => {
    this.rainFrame = 0;
    if (this.frame !== 0 || this.timeline.moving) return; // the scene loop draws it
    const dt = Math.min(100, Math.max(0, time - this.rainTime));
    this.rainTime = time;
    this.rainOffset = (this.rainOffset + (RAIN_SPEED_PX_PER_S * dt) / 1000) % 1e6;
    this.drawRainFrame();
    this.updateRain();
  };

  private stopRain(): void {
    cancelAnimationFrame(this.rainFrame);
    this.rainFrame = 0;
    this.drawRainFrame();
  }

  private fitLight(size: number): void {
    const [x, y, z] = PALETTE.light.sun.direction;
    this.sun.position.copy(new Vector3(x, y, z).normalize().multiplyScalar(150));
    this.sun.target.position.set(0, 0, 0);
    const cam = this.sun.shadow.camera;
    cam.left = -size;
    cam.right = size;
    cam.top = size;
    cam.bottom = -size;
    cam.near = 1;
    cam.far = 400;
    cam.updateProjectionMatrix();
    this.sun.shadow.needsUpdate = true;
  }

  private emit(): void {
    const state: SceneState = { mode: this.timeline.mode, idle: !this.settling };
    if (this.content?.tree && this.treeVia) state.tree = this.treeVia;
    this.options.onChange?.(state);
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

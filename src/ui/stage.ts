import type { Cells } from '../cells';
import type { QrMatrix } from '../qr';
import { placeOnDevicePixels, type SnappedBox } from '../scene/device-pixels';
import { drawFlatQr } from '../scene/flat2d';
import { watchPixelRatio } from '../scene/pixel-ratio';
import { QrTreeScene, type SceneState, type SceneStyle } from '../scene/scene';
import { stageEffects, type Mode } from '../scene/timeline';
import { flatColors, PALETTE } from '../theme/palette';
import { PILL_TEXT } from './pill-state';

/** Below this short side the stage shows the flat 2D code instead of the tree. */
export const SMALL_STAGE_PX = 280;

const LABEL: Record<Mode, string> = { tree: 'QR 코드로 보기', qr: '나무로 보기' };

export interface StageContent {
  url: string;
  qr: QrMatrix;
  cells: Cells;
}

export interface StageOptions {
  root: HTMLElement;
  view: HTMLElement;
  vignette: HTMLElement;
  sceneCanvas: HTMLCanvasElement;
  rainCanvas: HTMLCanvasElement;
  flatCanvas: HTMLCanvasElement;
  reducedMotion: () => boolean;
  /** The stage (or the hint) was pressed while the tree can turn. */
  onToggle: () => void;
  /** Mode and idle state of what the stage shows. */
  onState: (state: SceneState) => void;
  /** Why only the code shows (no WebGL, small window), or null. */
  onInfo: (text: string | null) => void;
}

/**
 * The stage: the WebGL scene, or the upright 2D code when WebGL is missing or the stage
 * is too small. Canvases sit on device pixels so the flat code is drawn 1:1. The whole
 * stage is one button while the tree can turn.
 */
export class Stage {
  readonly scene: QrTreeScene | null;
  private content: StageContent | null = null;
  private style: SceneStyle;
  private flat = false;
  private box = { deviceWidth: 1, deviceHeight: 1 };
  /** The last device-pixel size the browser reported for the visible canvas. */
  private measured: { key: string; width: number; height: number } | null = null;

  constructor(
    private readonly options: StageOptions,
    style: SceneStyle,
  ) {
    this.style = style;
    let scene: QrTreeScene | null;
    try {
      scene = new QrTreeScene(options.sceneCanvas, {
        reducedMotion: options.reducedMotion,
        rainCanvas: options.rainCanvas,
        onChange: (state) => this.onSceneState(state),
        onFrame: (t) => this.applyEffects(t),
      });
    } catch {
      scene = null;
    }
    this.scene = scene;
    if (!scene) {
      // A failed WebGL attempt can leave the canvas bound to a dead context.
      options.sceneCanvas.remove();
      options.rainCanvas.remove();
    }

    const { root } = options;
    root.addEventListener('click', () => {
      if (this.canTurn) options.onToggle();
    });
    root.addEventListener('keydown', (event) => {
      if (!this.canTurn || event.target !== root) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (!event.repeat) options.onToggle();
      }
    });
    new ResizeObserver(() => this.layout()).observe(root);
    watchPixelRatio(() => this.layout());
    this.observeDevicePixels();
    this.layout();
  }

  /**
   * Ask the browser how many device pixels the canvas really covers. CSS lengths round
   * to 1/64 px, so at ratios like 1.25 or 2.625 the computed size can be a hair short
   * (791.99 for 792) and the browser stretches the buffer, mixing the module edges.
   * Browsers without `device-pixel-content-box` keep the computed size.
   */
  private observeDevicePixels(): void {
    const { flatCanvas, sceneCanvas } = this.options;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const canvas = entry.target as HTMLCanvasElement;
        const size = entry.devicePixelContentBoxSize?.[0];
        if (canvas.hidden || !size) continue;
        const key = this.layoutKey(canvas);
        const next = { key, width: size.inlineSize, height: size.blockSize };
        const last = this.measured;
        if (last && last.key === key && last.width === next.width && last.height === next.height)
          continue;
        this.measured = next;
        this.layout();
      }
    });
    try {
      for (const canvas of [flatCanvas, sceneCanvas]) {
        observer.observe(canvas, { box: 'device-pixel-content-box' });
      }
    } catch {
      observer.disconnect();
    }
  }

  /** What the measured size belongs to: the canvas placement and the pixel ratio. */
  private layoutKey(canvas: HTMLCanvasElement): string {
    const { left, top, width, height } = canvas.style;
    return `${left} ${top} ${width} ${height} ${window.devicePixelRatio}`;
  }

  /**
   * The buffer size: the measured device pixels when they belong to this placement and
   * differ only by the rounding (at most one pixel), else the computed size.
   */
  private bufferSize(box: SnappedBox): { deviceWidth: number; deviceHeight: number } {
    const measured = this.measured;
    const near = (a: number, b: number) => Math.abs(a - b) <= 1;
    if (
      measured &&
      measured.key === this.layoutKey(this.options.flatCanvas) &&
      near(measured.width, box.deviceWidth) &&
      near(measured.height, box.deviceHeight)
    ) {
      return { deviceWidth: measured.width, deviceHeight: measured.height };
    }
    return box;
  }

  /** The tree can turn into the code: WebGL works and the stage is large enough. */
  get canTurn(): boolean {
    return this.scene !== null && !this.flat;
  }

  get mode(): Mode {
    return this.scene && !this.flat ? this.scene.mode : 'qr';
  }

  show(content: StageContent, style: SceneStyle, grow: boolean): void {
    this.content = content;
    this.style = style;
    this.scene?.setLink(content.url, content.qr, style, grow);
    if (this.flat) this.drawFlat();
  }

  setStyle(style: SceneStyle): void {
    this.style = style;
    this.scene?.setStyle(style);
    if (this.flat) this.drawFlat();
  }

  /**
   * Turn the view; null when it cannot turn. While the shown link's tree is still being
   * grown there is no tree to press, so presses (stage, pill, keyboard) are ignored.
   */
  toggle(): Mode | null {
    if (!this.canTurn || !this.scene || this.scene.growing) return null;
    return this.scene.toggle();
  }

  private layout(): void {
    const { root, sceneCanvas, rainCanvas, flatCanvas } = this.options;
    const dpr = window.devicePixelRatio || 1;
    const placed = placeOnDevicePixels(flatCanvas, root, dpr);
    for (const canvas of [sceneCanvas, rainCanvas]) canvas.style.cssText = flatCanvas.style.cssText;
    const box = this.bufferSize(placed);
    this.box = box;

    const small = Math.min(root.clientWidth, root.clientHeight) < SMALL_STAGE_PX;
    const flat = !this.scene || small;
    const changed = flat !== this.flat;
    this.flat = flat;
    sceneCanvas.hidden = flat;
    rainCanvas.hidden = flat;
    flatCanvas.hidden = !flat;
    this.scene?.setActive(!flat);
    this.scene?.setViewport(box.deviceWidth, box.deviceHeight, dpr);
    if (flat) this.drawFlat();
    else this.clearEffects();

    if (this.canTurn) {
      root.setAttribute('role', 'button');
      root.tabIndex = 0;
      root.setAttribute('aria-label', LABEL[this.mode]);
    } else {
      root.removeAttribute('role');
      root.removeAttribute('tabindex');
      root.removeAttribute('aria-label');
    }
    root.dataset['view'] = flat ? 'flat2d' : 'scene';
    if (changed || !this.scene) {
      this.options.onInfo(flat ? (this.scene ? PILL_TEXT.small : PILL_TEXT.noWebgl) : null);
      this.options.onState({ mode: this.mode, idle: flat || !this.scene?.moving });
    }
  }

  private drawFlat(): void {
    const { flatCanvas } = this.options;
    if (!this.content) return;
    drawFlatQr(
      flatCanvas,
      this.content.cells,
      flatColors(this.style.season, this.style.color),
      PALETTE.ui.color['bg'] ?? PALETTE.scene.background,
      this.box.deviceWidth,
      this.box.deviceHeight,
    );
    flatCanvas.setAttribute('role', 'img');
    flatCanvas.setAttribute('aria-label', `QR 코드: ${this.content.url}`);
    this.options.root.dataset['state'] = 'idle';
  }

  private onSceneState(state: SceneState): void {
    if (this.flat) return;
    if (this.canTurn) this.options.root.setAttribute('aria-label', LABEL[state.mode]);
    this.options.onState(state);
  }

  private applyEffects(t: number): void {
    const { blur, scale, vignette } = stageEffects(t, this.options.reducedMotion());
    const { view } = this.options;
    if (blur === 0) {
      this.clearEffects();
      return;
    }
    view.style.filter = `blur(${blur.toFixed(2)}px)`;
    view.style.transform = `scale(${scale.toFixed(4)})`;
    this.options.vignette.style.opacity = vignette.toFixed(3);
  }

  /** At rest nothing sits over the canvas, so the flat code reaches the screen 1:1. */
  private clearEffects(): void {
    this.options.view.style.filter = '';
    this.options.view.style.transform = '';
    this.options.vignette.style.opacity = '0';
  }
}

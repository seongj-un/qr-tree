import type { Cells } from '../cells';
import type { QrMatrix } from '../qr';
import { placeOnDevicePixels } from '../scene/device-pixels';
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
    this.layout();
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

  toggle(): Mode | null {
    if (!this.canTurn || !this.scene) return null;
    return this.scene.toggle();
  }

  private layout(): void {
    const { root, sceneCanvas, rainCanvas, flatCanvas } = this.options;
    const dpr = window.devicePixelRatio || 1;
    const box = placeOnDevicePixels(flatCanvas, root, dpr);
    this.box = box;
    for (const canvas of [sceneCanvas, rainCanvas]) canvas.style.cssText = flatCanvas.style.cssText;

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

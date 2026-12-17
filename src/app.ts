import { normalizeLink, type LinkError } from './link';
import { encodeQr, type QrMatrix } from './qr';
import { drawFlatQr } from './scene/fallback2d';
import { watchPixelRatio } from './scene/pixel-ratio';
import { QrTreeScene, type SceneState } from './scene/scene';
import type { Mode } from './scene/transition';
import { mountCheckTools } from './check-tools';
import { parseShareHash, replaceShareHash, type ShareState } from './share';
import { getPalette } from './theme/palette';
import { defaultColor } from './theme/seasons';

const ERROR_TEXT: Record<LinkError, string> = {
  empty: '링크를 입력해 주세요.',
  'not-a-link': '웹 주소(http, https)만 넣을 수 있어요.',
  'too-long': '링크가 너무 길어서 QR 코드에 담을 수 없어요.',
};

const TOGGLE_TEXT: Record<Mode, string> = { tree: 'QR 코드로 보기', qr: '나무로 보기' };
const STATUS_TEXT: Record<Mode, string> = { tree: '지금 화면: 나무', qr: '지금 화면: QR 코드' };

function byId<T extends HTMLElement>(id: string, type: { new (): T }): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`#${id} is missing`);
  return element;
}

const prefersReducedMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function startApp(): void {
  const form = byId('link-form', HTMLFormElement);
  const input = byId('link-input', HTMLInputElement);
  const error = byId('link-error', HTMLElement);
  const sceneBox = byId('scene', HTMLElement);
  let canvas = byId('scene-canvas', HTMLCanvasElement);
  const toggle = byId('mode-toggle', HTMLButtonElement);
  const status = byId('scene-status', HTMLOutputElement);
  const fallbackNote = byId('fallback-note', HTMLElement);
  const palette = getPalette();

  let share = readShare();
  let current: { url: string; qr: QrMatrix } | null = null;
  let scene: QrTreeScene | null = null;
  let mode: Mode = 'tree';
  let announce = false;

  const describe = (): void => {
    if (!current) return;
    const what = mode === 'qr' || !scene ? 'QR 코드' : 'QR 코드 위의 나무';
    canvas.setAttribute('aria-label', `${what}. 링크: ${current.url}`);
  };

  const onSceneChange = (state: SceneState): void => {
    mode = state.mode;
    sceneBox.dataset['mode'] = state.mode;
    sceneBox.dataset['state'] = state.idle ? 'idle' : 'busy';
    toggle.textContent = TOGGLE_TEXT[state.mode];
    describe();
    if (state.idle && announce) {
      announce = false;
      status.textContent = STATUS_TEXT[state.mode];
    }
  };

  try {
    scene = new QrTreeScene(canvas, {
      palette,
      reducedMotion: prefersReducedMotion,
      onChange: onSceneChange,
    });
  } catch {
    scene = null;
  }

  let drawFallback = (): void => {};
  if (!scene) {
    // A failed WebGL attempt can leave the canvas bound to a dead context; start clean.
    const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    canvas = fresh;
    canvas.style.cursor = 'default';
    toggle.hidden = true;
    fallbackNote.hidden = false;
    drawFallback = () => {
      if (!current) return;
      drawFlatQr(canvas, current.qr, palette.ground, palette.background);
      sceneBox.dataset['mode'] = 'qr';
      sceneBox.dataset['state'] = 'idle';
    };
    new ResizeObserver(() => drawFallback()).observe(canvas);
    watchPixelRatio(() => drawFallback());
  }

  const show = (url: string): void => {
    if (current?.url === url) return;
    const result = encodeQr(url);
    if (!result.ok) {
      showError('too-long');
      return;
    }
    current = { url, qr: result.qr };
    input.value = url;
    describe();
    if (scene) scene.setLink(url, result.qr);
    else drawFallback();
    toggle.disabled = false;
    // First called after `tools` is set up, below.
    tools.setReady(true);
  };

  const showError = (reason: LinkError | null): void => {
    error.textContent = reason ? ERROR_TEXT[reason] : '';
    if (reason) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const result = normalizeLink(input.value);
    if (!result.ok) {
      showError(result.reason);
      return;
    }
    showError(null);
    share = { ...share, url: result.url };
    // replaceState does not fire hashchange; show() runs directly.
    replaceShareHash(share);
    show(result.url);
  });

  const tools = mountCheckTools({
    getShare: () => share,
    onSeason: (season) => {
      share = { ...share, season, color: defaultColor(season) };
      replaceShareHash(share);
    },
    getQr: () => current?.qr ?? null,
    scene,
    qrColors: {
      light: palette.ground.light,
      quiet: palette.ground.quiet,
      dark: palette.ground.dark,
    },
  });

  const switchMode = (): void => {
    if (!scene || !current) return;
    announce = true;
    status.textContent = '';
    tools.transition(mode === 'tree' ? 'qr' : 'tree');
    scene.toggle();
  };
  toggle.addEventListener('click', switchMode);
  canvas.addEventListener('click', switchMode);

  window.addEventListener('hashchange', () => {
    showError(null);
    share = readShare();
    tools.showSeason(share.season);
    show(share.url);
  });

  show(share.url);
}

function readShare(): ShareState {
  const { url, season, color } = parseShareHash(location.hash);
  return { url, season, color };
}

import { createAmbience, type Ambience } from './audio/ambience';
import { copyText, type CopyResult } from './export/clipboard';
import {
  makeQrImage,
  makeSceneImage,
  type ImageResult,
  type TreeImageSource,
} from './export/images';
import type { QrImageColors } from './export/qr-image';
import { saveBlob } from './export/save';
import type { QrMatrix } from './qr';
import { shareUrl, type ShareState } from './share';
import { isSeason, type Season } from './theme/seasons';

/**
 * Temporary controls on the bare page (season, sound, save, copy) so the modules of
 * this step can be tried in a browser. The screen design (2b) replaces the markup and
 * the wording; the modules stay.
 */

const IMAGE_FAIL_TEXT: Record<Exclude<ImageResult, { ok: true }>['reason'], string> = {
  'no-webgl': '이 브라우저에서는 3D 화면을 쓸 수 없어서 장면 이미지를 만들 수 없어요.',
  'not-ready': '나무가 아직 준비되지 않았어요. 잠시 뒤에 다시 눌러 주세요.',
  'encode-failed': '이미지를 만들지 못했어요. 다시 눌러 주세요.',
};

const COPY_FAIL_TEXT: Record<Exclude<CopyResult, { ok: true }>['reason'], string> = {
  unsupported: '이 브라우저에서는 바로 복사할 수 없어요. 주소창의 주소를 복사해 주세요.',
  denied: '브라우저가 복사를 막았어요. 주소창의 주소를 복사해 주세요.',
  timeout: '복사가 끝나지 않았어요. 주소창의 주소를 복사해 주세요.',
  failed: '복사하지 못했어요. 주소창의 주소를 복사해 주세요.',
};

const SOUND_TEXT = { on: '배경음 끄기', off: '배경음 켜기' } as const;

/** An empty line, then the text a beat later, so the same text twice is still announced. */
const ANNOUNCE_DELAY_MS = 60;

export interface CheckToolsOptions {
  getShare: () => ShareState;
  /** Called when the season select changes; the app updates the hash. */
  onSeason: (season: Season) => void;
  getQr: () => QrMatrix | null;
  /** The WebGL scene, or null when the page fell back to 2D. */
  scene: TreeImageSource | null;
  qrColors: QrImageColors;
}

export interface CheckTools {
  /** Enable the controls once a code is on screen. */
  setReady(ready: boolean): void;
  /** Follow a season that came from the hash. */
  showSeason(season: Season): void;
  /** Play the transition sound for the direction the scene now heads to. */
  transition(to: 'tree' | 'qr'): void;
}

function byId<T extends HTMLElement>(id: string, type: { new (): T }): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`#${id} is missing`);
  return element;
}

export function mountCheckTools(options: CheckToolsOptions): CheckTools {
  const season = byId('season-select', HTMLSelectElement);
  const sound = byId('sound-toggle', HTMLButtonElement);
  const saveQr = byId('save-qr', HTMLButtonElement);
  const saveScene = byId('save-scene', HTMLButtonElement);
  const copy = byId('copy-link', HTMLButtonElement);
  const status = byId('tool-status', HTMLOutputElement);

  const ambience: Ambience = createAmbience({ season: options.getShare().season });
  season.value = options.getShare().season;
  sound.textContent = SOUND_TEXT.off;

  let presses = 0;
  /** Empty the line now; returns a writer that drops the text if a newer press came. */
  const begin = (): ((text: string) => void) => {
    const press = ++presses;
    status.textContent = '';
    return (text) => {
      window.setTimeout(() => {
        if (press === presses) status.textContent = text;
      }, ANNOUNCE_DELAY_MS);
    };
  };

  let ready = false;
  let working = false;
  const sync = (): void => {
    for (const button of [saveQr, saveScene, copy]) button.disabled = !ready || working;
  };

  const run = async (task: () => Promise<string>): Promise<void> => {
    if (working) return;
    const write = begin();
    working = true;
    sync();
    try {
      write(await task());
    } finally {
      working = false;
      sync();
    }
  };

  const save = (result: ImageResult, done: string): string => {
    if (!result.ok) return IMAGE_FAIL_TEXT[result.reason];
    saveBlob(result.blob, result.fileName);
    return done;
  };

  saveQr.addEventListener('click', () => {
    const qr = options.getQr();
    if (!qr) return;
    void run(async () =>
      save(
        await makeQrImage(qr, options.getShare(), options.qrColors),
        'QR 이미지를 내려받았어요.',
      ),
    );
  });

  saveScene.addEventListener('click', () => {
    void run(async () => {
      // The render blocks the page for a moment; let the disabled buttons paint first.
      await new Promise((resolve) => window.setTimeout(resolve, 30));
      return save(
        await makeSceneImage(options.scene, options.getShare()),
        '장면 이미지를 내려받았어요.',
      );
    });
  });

  copy.addEventListener('click', () => {
    void run(async () => {
      const result = await copyText(shareUrl(options.getShare(), location.href));
      return result.ok ? '공유 링크를 복사했어요.' : COPY_FAIL_TEXT[result.reason];
    });
  });

  sound.addEventListener('click', () => {
    // Inside the click: browsers start audio only after a user gesture.
    ambience.setEnabled(!ambience.enabled);
    sound.textContent = ambience.enabled ? SOUND_TEXT.on : SOUND_TEXT.off;
  });

  season.addEventListener('change', () => {
    if (!isSeason(season.value)) return;
    ambience.setSeason(season.value);
    options.onSeason(season.value);
  });

  return {
    setReady(value) {
      ready = value;
      sync();
    },
    showSeason(value) {
      season.value = value;
      ambience.setSeason(value);
    },
    transition(to) {
      if (to === 'qr') ambience.playFold();
      else ambience.playUnfold();
    },
  };
}

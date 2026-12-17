import { createAmbience } from './audio/ambience';
import { classifyModules } from './cells';
import { copyText } from './export/clipboard';
import { makeQrImage, makeSceneImage, type ImageResult } from './export/images';
import { cellImageColors } from './export/qr-image';
import { saveBlob } from './export/save';
import { encodeQr } from './qr';
import type { SceneState } from './scene/scene';
import { DEFAULT_LINK, parseShareHash, replaceShareHash, shareUrl, type ShareState } from './share';
import { flatColors, PALETTE, type Season } from './theme/palette';
import { defaultColor, isColorOf, SEASONS } from './theme/seasons';
import { byId, el, prefersReducedMotion } from './ui/dom';
import { icon } from './ui/icons';
import { mountLinkField } from './ui/link-field';
import { Pill } from './ui/pill';
import { BRAND_BAND_PX, brandAbove } from './ui/brand-place';
import { PILL_TEXT } from './ui/pill-state';
import { mountRadioGroup, type RadioGroup } from './ui/radio-group';
import { mountShareMenu, type ShareAction, type ShareMenu } from './ui/share-menu';
import { Stage, type StageContent } from './ui/stage';

export function startApp(): void {
  const root = byId('stage', HTMLElement);
  const input = byId('url', HTMLInputElement);
  const field = byId('field', HTMLElement);
  const soundButton = byId('sound', HTMLButtonElement);
  const dots = byId('dots', HTMLElement);
  const dotsLabel = byId('leaf-label', HTMLElement);

  let share: ShareState = readShare();
  /** The last color picked in each season; the first visit uses the default. */
  const colorOf = new Map<Season, string>([[share.season, share.color]]);
  let content: StageContent | null = null;

  const pill = new Pill({
    slot: byId('pill-slot', HTMLElement),
    announcer: byId('announcer', HTMLElement),
    input,
    field,
    onHint: () => toggle(),
    fallbackFocus: () => (stage.canTurn ? root : input),
  });

  const ambience = createAmbience({ season: share.season });
  /** Set once the menu is mounted below; the stage reports states before that. */
  let shareMenu: ShareMenu | null = null;

  const stage = new Stage(
    {
      root,
      view: byId('stage-view', HTMLElement),
      vignette: byId('vignette', HTMLElement),
      sceneCanvas: byId('scene-canvas', HTMLCanvasElement),
      rainCanvas: byId('rain-canvas', HTMLCanvasElement),
      flatCanvas: byId('flat-canvas', HTMLCanvasElement),
      reducedMotion: prefersReducedMotion,
      onToggle: () => toggle(),
      onState: (state: SceneState) => {
        root.dataset['mode'] = state.mode;
        root.dataset['state'] = state.idle ? 'idle' : 'busy';
        if (state.tree) root.dataset['tree'] = state.tree;
        pill.setMode(state.mode);
        shareMenu?.refresh();
      },
      onInfo: (text) => pill.setInfo(text),
    },
    { season: share.season, color: share.color },
  );

  const toggle = (): void => {
    const to = stage.toggle();
    if (to === 'qr') ambience.playFold();
    else if (to === 'tree') ambience.playUnfold();
  };

  const link = mountLinkField({
    form: byId('url-row', HTMLFormElement),
    input,
    field,
    count: byId('count', HTMLElement),
    onPlant: (url) => {
      share = { ...share, url };
      replaceShareHash(share);
      plant(url, true);
    },
    onError: (reason) =>
      pill.setFieldError(
        reason === null ? null : reason === 'too-long' ? PILL_TEXT.tooLong : PILL_TEXT.notALink,
      ),
  });

  /** Show `url` (already normalized and at most 200 characters). */
  const plant = (url: string, grow: boolean): void => {
    const result = encodeQr(url);
    if (!result.ok) return;
    content = {
      url,
      qr: result.qr,
      cells: classifyModules(result.qr, url, PALETTE.voxel.grassBand),
    };
    link.show(url);
    pill.setFieldError(null);
    stage.show(content, { season: share.season, color: share.color }, grow);
  };

  // Seasons and colors.
  const seasons = mountRadioGroup(
    byId('seasons', HTMLElement),
    'tab',
    SEASONS.map((season) => ({
      id: season,
      build: (button) => {
        const info = PALETTE.seasons[season];
        button.append(icon(info.icon), el('span', {}, info.label));
      },
    })),
    share.season,
    (id) => setSeason(id as Season),
  );

  let colorGroup: RadioGroup | null = null;
  const buildDots = (): void => {
    const info = PALETTE.seasons[share.season];
    dotsLabel.textContent = info.leafLabel;
    const holder = el('div', { className: 'dot-list' });
    colorGroup = mountRadioGroup(
      holder,
      'dot',
      info.leaf.options.map((option) => ({
        id: option.id,
        build: (button) => {
          button.setAttribute('aria-label', option.label);
          button.style.background = option.color;
        },
      })),
      share.color,
      (id) => setColor(id),
    );
    dots.replaceChildren(dotsLabel, ...holder.children);
  };

  const applyStyle = (): void => {
    replaceShareHash(share);
    stage.setStyle({ season: share.season, color: share.color });
  };

  const setSeason = (season: Season): void => {
    if (season === share.season) return;
    share = { ...share, season, color: colorOf.get(season) ?? defaultColor(season) };
    colorOf.set(season, share.color);
    ambience.setSeason(season);
    buildDots();
    applyStyle();
  };

  const setColor = (color: string): void => {
    if (color === share.color || !isColorOf(share.season, color)) return;
    share = { ...share, color };
    colorOf.set(share.season, color);
    applyStyle();
  };

  // Sound.
  const syncSound = (): void => {
    soundButton.setAttribute('aria-pressed', String(ambience.enabled));
    soundButton.replaceChildren(icon(ambience.enabled ? 'soundOn' : 'soundOff'));
  };
  soundButton.addEventListener('click', () => {
    // Inside the click: browsers start audio only after a user gesture.
    ambience.setEnabled(!ambience.enabled);
    syncSound();
  });
  syncSound();

  // Save and share.
  const saved = (result: ImageResult, done: string): void => {
    if (!result.ok) {
      pill.flash(PILL_TEXT.saveFailed, 'failed');
      return;
    }
    saveBlob(result.blob, result.fileName);
    pill.flash(done, 'done');
  };
  let working = false;
  const run = async (action: ShareAction): Promise<void> => {
    if (working || !content) return;
    working = true;
    // What was planted last, even while the field shows an error (design rule).
    const state = share;
    const { qr, cells } = content;
    try {
      if (action === 'save-qr') {
        const colors = cellImageColors(
          cells,
          flatColors(state.season, state.color),
          PALETTE.scene.flatLight,
        );
        saved(await makeQrImage(qr, state, colors), PILL_TEXT.savedQr);
      } else if (action === 'save-scene') {
        // The render holds the page for a moment; let the menu close first.
        await new Promise((resolve) => window.setTimeout(resolve, 30));
        saved(await makeSceneImage(stage.scene, state), PILL_TEXT.savedScene);
      } else {
        const result = await copyText(shareUrl(state, location.href));
        if (result.ok) pill.flash(PILL_TEXT.copied, 'done');
        else pill.flash(PILL_TEXT.copyFailed, 'failed');
      }
    } finally {
      working = false;
    }
  };
  // The scene image needs the tree: like presses on the stage, its item waits for it.
  shareMenu = mountShareMenu({
    button: byId('share', HTMLButtonElement),
    host: byId('url-row', HTMLFormElement),
    canSaveScene: () => stage.scene !== null && !stage.scene.growing,
    // A press on the stage while the menu is open only closes the menu (issue #11).
    closeOnlyIn: [root],
    onAction: (action) => void run(action),
  });

  // The logo sits over the stage corner only where it stays clear of the code.
  const brand = byId('brand', HTMLAnchorElement);
  const placeBrand = (): void => {
    const app = root.parentElement;
    if (!app) return;
    const stageBox = root.getBoundingClientRect();
    const above = app.dataset['brand'] === 'above';
    const next = brandAbove({
      stageWidth: stageBox.width,
      stageHeight: stageBox.height,
      band: above ? BRAND_BAND_PX : 0,
      brandRight: brand.getBoundingClientRect().right - stageBox.left,
    });
    const place = next ? 'above' : 'over';
    if (app.dataset['brand'] !== place) app.dataset['brand'] = place;
  };
  new ResizeObserver(placeBrand).observe(root);
  placeBrand();

  // The brand goes back to the default link and season.
  brand.addEventListener('click', (event) => {
    event.preventDefault();
    applyShare({ url: DEFAULT_LINK, season: 'spring', color: defaultColor('spring') });
  });

  const applyShare = (next: ShareState): void => {
    const seasonChanged = next.season !== share.season;
    share = next;
    colorOf.set(next.season, next.color);
    replaceShareHash(share);
    seasons.select(next.season);
    ambience.setSeason(next.season);
    if (seasonChanged) buildDots();
    else colorGroup?.select(next.color);
    if (next.url !== content?.url) plant(next.url, true);
    else stage.setStyle({ season: next.season, color: next.color });
  };

  window.addEventListener('hashchange', () => applyShare(readShare()));

  buildDots();
  plant(share.url, true);
}

function readShare(): ShareState {
  return parseShareHash(location.hash);
}

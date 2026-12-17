import { el } from './dom';
import { icon } from './icons';
import { moveIndex } from './roving';

export type ShareAction = 'save-qr' | 'save-scene' | 'copy-link';

export interface ShareMenuOptions {
  button: HTMLButtonElement;
  /** The menu opens inside this box, above the button, right edges aligned. */
  host: HTMLElement;
  /**
   * False without WebGL, and while the shown link's tree is still being grown: the scene
   * item stays, disabled. Read when the menu opens and on `refresh`.
   */
  canSaveScene: () => boolean;
  onAction: (action: ShareAction) => void;
}

export interface ShareMenu {
  /** Read `canSaveScene` again for an open menu (the tree arrived, or a new one is grown). */
  refresh(): void;
}

/**
 * The save and share menu (design handoff, "메뉴"). Up and down arrows move, Enter runs
 * the item, Esc or a click outside closes it and gives focus back to the button.
 */
export function mountShareMenu(options: ShareMenuOptions): ShareMenu {
  const { button, host } = options;
  let menu: HTMLElement | null = null;

  const item = (action: ShareAction, iconName: 'qr' | 'image' | 'link', text: string) => {
    const node = el(
      'button',
      { attrs: { type: 'button', role: 'menuitem', tabindex: '-1', 'data-action': action } },
      icon(iconName),
      el('span', {}, text),
    );
    node.addEventListener('click', () => {
      close(true);
      options.onAction(action);
    });
    return node;
  };

  const enabledItems = (): HTMLButtonElement[] =>
    menu ? [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')] : [];

  const close = (focusButton: boolean): void => {
    if (!menu) return;
    menu.remove();
    menu = null;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside, true);
    if (focusButton) button.focus({ preventScroll: true });
  };

  const onOutside = (event: PointerEvent): void => {
    const target = event.target;
    if (target instanceof Node && (menu?.contains(target) || button.contains(target))) return;
    close(false);
    // The press itself moves focus next (to what was pressed, or to the page): give it
    // back to the button afterwards unless another control took it.
    window.setTimeout(() => {
      const active = document.activeElement;
      if (active === null || active === document.body) button.focus({ preventScroll: true });
    }, 0);
  };

  const open = (focus: 'first' | 'last'): void => {
    if (menu) return;
    const scene = item('save-scene', 'image', '장면 이미지 저장');
    scene.disabled = !options.canSaveScene();
    menu = el(
      'div',
      { className: 'menu', attrs: { role: 'menu', id: 'share-menu', 'aria-label': '저장과 공유' } },
      item('save-qr', 'qr', 'QR 이미지 저장'),
      scene,
      el('hr', { attrs: { role: 'separator' } }),
      item('copy-link', 'link', '공유 링크 복사'),
    );
    menu.addEventListener('keydown', onMenuKey);
    menu.addEventListener('focusout', (event) => {
      // Tab out of the menu closes it; focus goes where Tab sent it.
      const to = event.relatedTarget;
      if (to instanceof Node && (menu?.contains(to) || to === button)) return;
      if (to !== null) close(false);
    });
    host.append(menu);
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutside, true);
    const items = enabledItems();
    (focus === 'first' ? items[0] : items[items.length - 1])?.focus();
  };

  const onMenuKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
      return;
    }
    const items = enabledItems();
    const index = items.findIndex((node) => node === document.activeElement);
    const target = moveIndex(Math.max(0, index), event.key, items.length, 'vertical');
    if (target === null) return;
    event.preventDefault();
    items[target]?.focus();
  };

  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'share-menu');
  button.addEventListener('click', () => {
    if (menu) close(true);
    else open('first');
  });
  button.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      open(event.key === 'ArrowDown' ? 'first' : 'last');
    } else if (event.key === 'Escape' && menu) {
      event.preventDefault();
      close(true);
    }
  });

  return {
    refresh(): void {
      const scene = menu?.querySelector<HTMLButtonElement>('[data-action="save-scene"]');
      if (!scene) return;
      const disabled = !options.canSaveScene();
      if (scene.disabled === disabled) return;
      const hadFocus = document.activeElement === scene;
      scene.disabled = disabled;
      // A disabled item cannot keep the focus; the first item takes it.
      if (hadFocus) enabledItems()[0]?.focus();
    },
  };
}

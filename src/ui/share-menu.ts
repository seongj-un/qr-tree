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
  /**
   * Places where a press outside only closes the menu: the press does nothing else there
   * and the focus goes back to the button. The stage goes here: a tap anywhere on it turns
   * the view, and on a phone most presses meant to close the menu land on it.
   */
  closeOnlyIn?: readonly HTMLElement[];
  onAction: (action: ShareAction) => void;
}

export interface ShareMenu {
  /** Read `canSaveScene` again for an open menu (the tree arrived, or a new one is grown). */
  refresh(): void;
}

/**
 * The save and share menu (design handoff, "메뉴"). Up and down arrows move, Enter runs
 * the item, Esc or a click outside closes it and gives focus back to the button. A press
 * inside the menu that is not on an enabled item (the padding, the separator, a disabled
 * item) leaves the focus where it was, and Esc closes the menu wherever the focus is.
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
    document.removeEventListener('keydown', onEscape);
    if (focusButton) button.focus({ preventScroll: true });
  };

  /** Esc closes the open menu wherever the focus is (also on the page body). */
  const onEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !menu || event.defaultPrevented) return;
    event.preventDefault();
    close(true);
  };

  /**
   * A press inside the menu off its enabled items would move the focus out of it (to the
   * page body): keep it on the item that has it. The menu itself also takes focus
   * (tabindex -1), for a press whose default cannot be stopped.
   */
  const onInsidePress = (event: Event): void => {
    const target = event.target;
    const onItem =
      target instanceof Element && target.closest('[role="menuitem"]:not(:disabled)') !== null;
    if (!onItem) event.preventDefault();
  };

  /** Drop the click that ends the press which closed the menu (and only that one). */
  const swallowClick = (): void => {
    const stop = (event: Event): void => {
      event.stopPropagation();
      event.preventDefault();
      done();
    };
    const done = (): void => {
      document.removeEventListener('click', stop, true);
      document.removeEventListener('pointerdown', done, true);
    };
    document.addEventListener('click', stop, true);
    // A press that ends without a click (a drag off the stage) must not eat the next one.
    window.setTimeout(() => document.addEventListener('pointerdown', done, true), 0);
  };

  const onOutside = (event: PointerEvent): void => {
    const target = event.target;
    if (target instanceof Node && (menu?.contains(target) || button.contains(target))) return;
    const quiet =
      target instanceof Node && (options.closeOnlyIn ?? []).some((area) => area.contains(target));
    close(false);
    if (quiet) {
      // The same press must not also act there (turn the stage) or take the focus.
      event.preventDefault();
      swallowClick();
    }
    // The press itself moves focus next (to what was pressed, or to the page): give it
    // back to the button afterwards unless another control took it.
    window.setTimeout(() => {
      const active = document.activeElement;
      if (quiet || active === null || active === document.body) {
        button.focus({ preventScroll: true });
      }
    }, 0);
  };

  const open = (focus: 'first' | 'last'): void => {
    if (menu) return;
    const scene = item('save-scene', 'image', '장면 이미지 저장');
    scene.disabled = !options.canSaveScene();
    menu = el(
      'div',
      {
        className: 'menu',
        attrs: { role: 'menu', id: 'share-menu', 'aria-label': '저장과 공유', tabindex: '-1' },
      },
      item('save-qr', 'qr', 'QR 이미지 저장'),
      scene,
      el('hr', { attrs: { role: 'separator' } }),
      item('copy-link', 'link', '공유 링크 복사'),
    );
    menu.addEventListener('keydown', onMenuKey);
    menu.addEventListener('pointerdown', onInsidePress);
    menu.addEventListener('mousedown', onInsidePress);
    menu.addEventListener('focusout', (event) => {
      // Tab out of the menu closes it; focus goes where Tab sent it.
      const to = event.relatedTarget;
      if (to instanceof Node && (menu?.contains(to) || to === button)) return;
      if (to !== null) close(false);
    });
    host.append(menu);
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onEscape);
    const items = enabledItems();
    (focus === 'first' ? items[0] : items[items.length - 1])?.focus();
  };

  const onMenuKey = (event: KeyboardEvent): void => {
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

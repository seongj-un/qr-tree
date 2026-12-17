import { moveIndex } from './roving';

export interface RadioItem {
  id: string;
  /** Fill the button (label, icon, color). */
  build: (button: HTMLButtonElement) => void;
}

export interface RadioGroup {
  select(id: string): void;
}

/**
 * Buttons with role=radio in `container` (which has role=radiogroup): one tab stop on
 * the checked one, arrows move and select, as native radios do.
 */
export function mountRadioGroup(
  container: HTMLElement,
  className: string,
  items: readonly RadioItem[],
  selected: string,
  onSelect: (id: string) => void,
): RadioGroup {
  const buttons = items.map((item) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.setAttribute('role', 'radio');
    button.dataset['id'] = item.id;
    item.build(button);
    return button;
  });

  const select = (id: string): void => {
    for (const button of buttons) {
      const on = button.dataset['id'] === id;
      button.setAttribute('aria-checked', String(on));
      button.tabIndex = on ? 0 : -1;
    }
  };

  buttons.forEach((button, index) => {
    button.addEventListener('click', () => {
      const id = button.dataset['id'] ?? '';
      select(id);
      onSelect(id);
    });
    button.addEventListener('keydown', (event) => {
      const target = moveIndex(index, event.key, buttons.length);
      if (target === null) return;
      event.preventDefault();
      const next = buttons[target];
      if (!next) return;
      next.focus();
      next.click();
    });
  });

  container.replaceChildren(...buttons);
  select(selected);
  return { select };
}

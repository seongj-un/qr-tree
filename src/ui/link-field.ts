import type { LinkError } from '../link';
import { counterView, decideCommit, type CommitTrigger } from './link-commit';

export interface LinkFieldOptions {
  form: HTMLFormElement;
  input: HTMLInputElement;
  field: HTMLElement;
  count: HTMLElement;
  /** Plant a new link (already normalized). */
  onPlant: (url: string) => void;
  /** Show a link error; null clears it (the field is being edited). */
  onError: (reason: Exclude<LinkError, 'empty'> | null) => void;
}

export interface LinkField {
  /** Show the link of the tree on screen (after planting, or from the address). */
  show(url: string): void;
}

/** The link field and its commit rules (link-commit.ts). */
export function mountLinkField(options: LinkFieldOptions): LinkField {
  const { form, input, field, count } = options;
  let shown = '';

  const updateCount = (): void => {
    const view = counterView(input.value);
    count.hidden = !view.show;
    count.textContent = view.show ? view.text : '';
    field.classList.toggle('is-over', view.over);
  };

  const commit = (trigger: CommitTrigger): boolean => {
    const decision = decideCommit(input.value, shown, trigger);
    switch (decision.kind) {
      case 'plant':
        options.onPlant(decision.url);
        return true;
      case 'keep':
      case 'restore':
        input.value = shown;
        updateCount();
        options.onError(null);
        return true;
      case 'error':
        options.onError(decision.reason);
        return false;
    }
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    // Planted: let go of the field, which also closes a phone keyboard.
    if (commit('enter')) input.blur();
  });

  input.addEventListener('blur', (event) => {
    // Another window or tab took the focus: the field keeps it inside the page, and the
    // link is still being written (often while copying the rest from elsewhere).
    if (document.activeElement === input) return;
    if (commit('blur')) return;
    // The error replaced the hint button the focus was moving to (Shift+Tab): it would
    // drop to the page, so give it back to the field, as an error on Enter does.
    const next = event.relatedTarget;
    if (next instanceof HTMLElement) {
      window.setTimeout(() => {
        if (document.activeElement === next) return;
        const active = document.activeElement;
        if (active === null || active === document.body) input.focus();
      }, 0);
    }
  });

  input.addEventListener('input', () => {
    options.onError(null);
    updateCount();
  });

  return {
    show(url) {
      shown = url;
      input.value = url;
      updateCount();
    },
  };
}

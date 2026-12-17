import type { Mode } from '../scene/timeline';
import { PALETTE } from '../theme/palette';
import { el } from './dom';
import { icon } from './icons';
import { pillView, samePillView, type Flash, type PillView } from './pill-state';

/** An empty line, then the text a beat later, so the same text twice is still announced. */
const ANNOUNCE_DELAY_MS = 60;

export interface PillOptions {
  slot: HTMLElement;
  /** A live region that stays mounted (role=status); pills come and go. */
  announcer: HTMLElement;
  /** The link field and its box, marked while a link error shows. */
  input: HTMLInputElement;
  field: HTMLElement;
  /** The hint pill was pressed. */
  onHint: () => void;
  /** Where focus goes if the focused hint pill turns into text. */
  fallbackFocus: () => HTMLElement | null;
}

/** The one pill slot under the stage. Its height is fixed in CSS; only its content changes. */
export class Pill {
  private mode: Mode = 'tree';
  private fieldError: string | null = null;
  private flashed: Flash | null = null;
  private info: string | null = null;
  private shown: PillView | null = null;
  private flashTimer = 0;
  private announceTimer = 0;

  constructor(private readonly options: PillOptions) {
    this.render();
  }

  setMode(mode: Mode): void {
    this.mode = mode;
    this.render();
  }

  setInfo(text: string | null): void {
    this.info = text;
    this.render();
  }

  /** A link error stays until the field is edited (null clears it). */
  setFieldError(text: string | null): void {
    this.fieldError = text;
    this.render();
    if (text) this.announce(text);
  }

  /** A short message after an action; failures stay twice as long. */
  flash(text: string, tone: Flash['tone']): void {
    window.clearTimeout(this.flashTimer);
    this.flashed = { text, tone };
    this.render();
    this.announce(text);
    const ms = PALETTE.motion.toastMs * (tone === 'failed' ? 2 : 1);
    this.flashTimer = window.setTimeout(() => {
      this.flashed = null;
      this.render();
    }, ms);
  }

  private announce(text: string): void {
    const { announcer } = this.options;
    window.clearTimeout(this.announceTimer);
    announcer.textContent = '';
    this.announceTimer = window.setTimeout(() => {
      announcer.textContent = text;
    }, ANNOUNCE_DELAY_MS);
  }

  private render(): void {
    const view = pillView({
      mode: this.mode,
      fieldError: this.fieldError,
      flash: this.flashed,
      info: this.info,
    });
    this.markField(view.kind === 'error' && view.field);
    if (samePillView(this.shown, view)) return;
    const { slot } = this.options;
    const current = slot.firstElementChild;

    // The hint stays the same button when only its text changes, so focus stays on it.
    if (view.kind === 'hint' && current instanceof HTMLButtonElement) {
      const label = current.querySelector('span');
      if (label) label.textContent = view.text;
      this.shown = view;
      return;
    }

    const hadFocus = current !== null && current.contains(document.activeElement);
    const node = this.build(view);
    slot.replaceChildren(node);
    this.shown = view;
    if (hadFocus) {
      if (node instanceof HTMLButtonElement) node.focus({ preventScroll: true });
      else this.options.fallbackFocus()?.focus({ preventScroll: true });
    }
  }

  private build(view: PillView): HTMLElement {
    const text = el('span', {}, view.text);
    if (view.kind === 'hint') {
      const button = el(
        'button',
        { className: 'pill', attrs: { type: 'button', id: 'pill' } },
        text,
      );
      button.addEventListener('click', () => this.options.onHint());
      return button;
    }
    const kind =
      view.kind === 'status' ? 'is-status' : view.kind === 'error' ? 'is-error' : 'is-info';
    const p = el('p', { className: `pill ${kind}` }, icon(view.icon), text);
    if (view.kind === 'error' && view.field) p.id = 'url-error';
    return p;
  }

  private markField(on: boolean): void {
    const { input, field } = this.options;
    field.classList.toggle('is-invalid', on);
    if (on) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'url-error');
    } else {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  }
}

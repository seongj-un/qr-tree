/**
 * When the link field plants a tree (design handoff, "입력칸 확정 규칙").
 *
 * - Enter: a valid link is planted; an invalid one shows the error and keeps focus.
 * - Leaving the field: only a changed value counts; valid is planted, invalid shows the
 *   same error and keeps the text.
 * - An empty field goes quietly back to the current link (Enter or leaving).
 */
import { linkLength, normalizeLink, type LinkError } from '../link';
import { MAX_LINK_CHARS } from '../qr';

export type CommitTrigger = 'enter' | 'blur';

export type CommitDecision =
  | { kind: 'plant'; url: string }
  | { kind: 'keep' }
  | { kind: 'restore' }
  | { kind: 'error'; reason: Exclude<LinkError, 'empty'> };

/**
 * `shown` is what the field showed for the tree on screen (the current link). A value
 * that normalizes to the current link is kept, not planted again.
 */
export function decideCommit(text: string, shown: string, trigger: CommitTrigger): CommitDecision {
  if (trigger === 'blur' && text === shown) return { kind: 'keep' };
  const result = normalizeLink(text);
  if (!result.ok) {
    return result.reason === 'empty'
      ? { kind: 'restore' }
      : { kind: 'error', reason: result.reason };
  }
  return result.url === shown ? { kind: 'keep' } : { kind: 'plant', url: result.url };
}

/** The counter shows from this many characters on. */
export const COUNT_FROM = 150;

export interface CounterView {
  show: boolean;
  text: string;
  /** Over the limit: border and number turn red while typing. */
  over: boolean;
}

/** "182/200", counting the link as it will be stored (https:// and percent-encoding included). */
export function counterView(text: string): CounterView {
  const length = linkLength(text);
  return {
    show: length >= COUNT_FROM,
    text: `${length}/${MAX_LINK_CHARS}`,
    over: length > MAX_LINK_CHARS,
  };
}

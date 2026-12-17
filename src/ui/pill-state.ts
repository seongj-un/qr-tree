/**
 * What the pill slot shows (design handoff, "안내 알약"). One slot, one message;
 * priority error > done > info > hint.
 *
 * - hint: a button that toggles the view; its name is its text
 * - done / failed: a short message after an action (copy, save), gone after a while
 * - error: a link error, tied to the field (aria-invalid, aria-describedby); it stays
 *   until the field is edited
 * - info: why only the code shows (no WebGL, small window); it stays
 */
import type { Mode } from '../scene/timeline';
import type { IconName } from './icons';

export const PILL_TEXT = {
  hint: { tree: '나무를 누르면 QR 코드가 보여요', qr: '누르면 나무로 돌아가요' },
  copied: '링크를 복사했어요',
  savedQr: 'QR 이미지를 저장했어요',
  savedScene: '장면 이미지를 저장했어요',
  copyFailed: '복사하지 못했어요. 주소창 링크를 써 주세요',
  saveFailed: '이미지를 만들지 못했어요. 다시 눌러 주세요',
  notALink: '링크 형식이 아니에요',
  tooLong: '링크가 너무 길어요 · 200자까지',
  noWebgl: '이 브라우저에서는 QR 코드만 보여요',
  small: '창이 작아 QR 코드만 보여요',
} as const;

export interface Flash {
  text: string;
  tone: 'done' | 'failed';
}

export interface PillInput {
  mode: Mode;
  fieldError: string | null;
  flash: Flash | null;
  info: string | null;
}

export type PillView =
  | { kind: 'hint'; text: string; icon: null }
  | { kind: 'error'; text: string; icon: 'alert'; field: boolean }
  | { kind: 'status'; text: string; icon: 'check' }
  | { kind: 'info'; text: string; icon: Extract<IconName, 'info'> };

export function pillView({ mode, fieldError, flash, info }: PillInput): PillView {
  if (fieldError) return { kind: 'error', text: fieldError, icon: 'alert', field: true };
  if (flash?.tone === 'failed')
    return { kind: 'error', text: flash.text, icon: 'alert', field: false };
  if (flash) return { kind: 'status', text: flash.text, icon: 'check' };
  if (info) return { kind: 'info', text: info, icon: 'info' };
  return { kind: 'hint', text: PILL_TEXT.hint[mode], icon: null };
}

export function samePillView(a: PillView | null, b: PillView): boolean {
  return a !== null && a.kind === b.kind && a.text === b.text;
}

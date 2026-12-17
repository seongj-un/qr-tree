import { describe, expect, it } from 'vitest';
import { counterView, decideCommit } from './link-commit';
import { PILL_TEXT, pillView } from './pill-state';
import { moveIndex } from './roving';

const CURRENT = 'https://seongj-un.github.io/qr-tree/';

describe('pillView', () => {
  const base = { mode: 'tree' as const, fieldError: null, flash: null, info: null };

  it('shows the hint for the mode when nothing else applies', () => {
    expect(pillView(base)).toEqual({ kind: 'hint', text: PILL_TEXT.hint.tree, icon: null });
    expect(pillView({ ...base, mode: 'qr' }).text).toBe('누르면 나무로 돌아가요');
  });

  it('ranks error over done over info over hint', () => {
    const all = {
      mode: 'tree' as const,
      fieldError: PILL_TEXT.notALink,
      flash: { text: PILL_TEXT.copied, tone: 'done' as const },
      info: PILL_TEXT.small,
    };
    expect(pillView(all)).toMatchObject({ kind: 'error', field: true, text: PILL_TEXT.notALink });
    expect(pillView({ ...all, fieldError: null })).toMatchObject({ kind: 'status' });
    expect(pillView({ ...all, fieldError: null, flash: null })).toMatchObject({ kind: 'info' });
  });

  it('shows a failed action as an error that is not tied to the field', () => {
    const view = pillView({
      ...base,
      info: PILL_TEXT.noWebgl,
      flash: { text: PILL_TEXT.copyFailed, tone: 'failed' },
    });
    expect(view).toEqual({
      kind: 'error',
      text: PILL_TEXT.copyFailed,
      icon: 'alert',
      field: false,
    });
  });
});

describe('decideCommit', () => {
  it('plants a valid new link on Enter and on leaving the field', () => {
    for (const trigger of ['enter', 'blur'] as const) {
      expect(decideCommit('naver.com', CURRENT, trigger)).toEqual({
        kind: 'plant',
        url: 'https://naver.com/',
      });
    }
  });

  it('keeps an unchanged value or one that is the current link', () => {
    expect(decideCommit(CURRENT, CURRENT, 'blur')).toEqual({ kind: 'keep' });
    expect(decideCommit(CURRENT, CURRENT, 'enter')).toEqual({ kind: 'keep' });
    expect(decideCommit('  seongj-un.github.io/qr-tree/ ', CURRENT, 'blur')).toEqual({
      kind: 'keep',
    });
  });

  it('goes quietly back to the current link when the field is empty', () => {
    expect(decideCommit('', CURRENT, 'blur')).toEqual({ kind: 'restore' });
    expect(decideCommit('   ', CURRENT, 'enter')).toEqual({ kind: 'restore' });
  });

  it('reports an invalid or too long link on both triggers', () => {
    expect(decideCommit('나무 심는 날', CURRENT, 'blur')).toEqual({
      kind: 'error',
      reason: 'not-a-link',
    });
    expect(decideCommit('ftp://a.io', CURRENT, 'enter')).toEqual({
      kind: 'error',
      reason: 'not-a-link',
    });
    const long = `https://example.com/${'a'.repeat(181)}`;
    expect(decideCommit(long, CURRENT, 'enter')).toEqual({ kind: 'error', reason: 'too-long' });
  });
});

describe('counterView', () => {
  it('appears from 150 characters and turns red past 200', () => {
    expect(counterView(`https://a.io/${'a'.repeat(100)}`).show).toBe(false);
    const at150 = `https://a.io/${'a'.repeat(137)}`;
    expect(counterView(at150)).toEqual({ show: true, text: '150/200', over: false });
    expect(counterView(`https://a.io/${'a'.repeat(188)}`)).toEqual({
      show: true,
      text: '201/200',
      over: true,
    });
  });

  it('counts https:// that will be added', () => {
    const bare = `a.io/${'a'.repeat(140)}`;
    expect(bare.length).toBe(145);
    expect(counterView(bare).text).toBe('153/200');
  });
});

describe('moveIndex', () => {
  it('wraps with all four arrows in a radio group', () => {
    expect(moveIndex(2, 'ArrowRight', 3)).toBe(0);
    expect(moveIndex(0, 'ArrowLeft', 3)).toBe(2);
    expect(moveIndex(0, 'ArrowDown', 3)).toBe(1);
    expect(moveIndex(1, 'ArrowUp', 3)).toBe(0);
    expect(moveIndex(1, 'End', 3)).toBe(2);
    expect(moveIndex(1, 'Home', 3)).toBe(0);
    expect(moveIndex(1, 'Enter', 3)).toBeNull();
  });

  it('moves only up and down in a menu', () => {
    expect(moveIndex(0, 'ArrowDown', 3, 'vertical')).toBe(1);
    expect(moveIndex(0, 'ArrowRight', 3, 'vertical')).toBeNull();
  });
});

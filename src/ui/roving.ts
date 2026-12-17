/**
 * Arrow-key movement inside a radio group or a menu: the next index for `key`, wrapping
 * at both ends, or null when the key does not move. `vertical` keys only (a menu) or
 * all four arrows (a radio group, as in native radios).
 */
export function moveIndex(
  index: number,
  key: string,
  count: number,
  arrows: 'all' | 'vertical' = 'all',
): number | null {
  if (count <= 0) return null;
  const forward = arrows === 'all' ? ['ArrowRight', 'ArrowDown'] : ['ArrowDown'];
  const back = arrows === 'all' ? ['ArrowLeft', 'ArrowUp'] : ['ArrowUp'];
  if (forward.includes(key)) return (index + 1) % count;
  if (back.includes(key)) return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

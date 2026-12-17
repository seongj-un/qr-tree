/**
 * Call `onChange` whenever `devicePixelRatio` changes (browser zoom, or the window moving
 * to a monitor with another scale). A ResizeObserver on the CSS size does not fire then,
 * so the drawing buffer would keep the old resolution and the flat QR would be scaled.
 * Returns a function that stops watching.
 */
export function watchPixelRatio(onChange: () => void): () => void {
  let stop = (): void => {};
  const arm = (): void => {
    // Matches only the current ratio, so its `change` fires once the ratio moves away.
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    const handle = (): void => {
      query.removeEventListener('change', handle);
      arm();
      onChange();
    };
    query.addEventListener('change', handle);
    stop = () => query.removeEventListener('change', handle);
  };
  arm();
  return () => stop();
}

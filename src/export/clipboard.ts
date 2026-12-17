export type CopyResult =
  { ok: true } | { ok: false; reason: 'unsupported' | 'denied' | 'timeout' | 'failed' };

/** Give up waiting after this long (a permission prompt the person ignores). */
export const COPY_TIMEOUT_MS = 5000;

/**
 * Copy text with the async clipboard API. The screen turns the reason into words (2b):
 * - unsupported: no clipboard API (old browser, or not a secure context)
 * - denied: the browser refused (no user gesture, permission blocked)
 * - timeout: no answer in COPY_TIMEOUT_MS; the copy may still happen later
 * - failed: any other error
 */
export async function copyText(
  text: string,
  clipboard: Pick<Clipboard, 'writeText'> | undefined = globalThis.navigator?.clipboard,
  timeoutMs = COPY_TIMEOUT_MS,
): Promise<CopyResult> {
  if (!clipboard || typeof clipboard.writeText !== 'function') {
    return { ok: false, reason: 'unsupported' };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<CopyResult>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, reason: 'timeout' }), timeoutMs);
  });
  const write = clipboard.writeText(text).then(
    (): CopyResult => ({ ok: true }),
    (error: unknown): CopyResult => ({
      ok: false,
      reason: error instanceof Error && error.name === 'NotAllowedError' ? 'denied' : 'failed',
    }),
  );
  try {
    return await Promise.race([write, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

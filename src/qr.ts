import qrcode from 'qrcode-generator';

export type EcLevel = 'L' | 'M' | 'Q' | 'H';

/** Strongest first. Text that does not fit at H falls back to Q, then M, then L. */
export const EC_LEVELS: readonly EcLevel[] = ['H', 'Q', 'M', 'L'];

/**
 * Byte-mode capacity of a version 40 symbol per level (ISO/IEC 18004 table 7).
 * The text is always written as one byte-mode segment, so these are exact limits.
 */
export const MAX_BYTES: Readonly<Record<EcLevel, number>> = { H: 1273, Q: 1663, M: 2331, L: 2953 };

/** Width of the light border every QR reader expects, in modules. */
export const QUIET_ZONE = 4;

export interface QrMatrix {
  /** Modules per side, quiet zone excluded. */
  readonly size: number;
  readonly version: number;
  readonly ecLevel: EcLevel;
  /** Row-major, `size * size` entries, 1 = dark module. */
  readonly modules: Uint8Array;
}

export type QrResult = { ok: true; qr: QrMatrix } | { ok: false; reason: 'too-long' };

const encoder = new TextEncoder();

export function utf8Length(text: string): number {
  return encoder.encode(text).length;
}

/** The strongest level the text fits at, or null when it does not fit at L. */
export function pickLevel(text: string): EcLevel | null {
  const bytes = utf8Length(text);
  return EC_LEVELS.find((level) => bytes <= MAX_BYTES[level]) ?? null;
}

export function fitsInQr(text: string): boolean {
  return pickLevel(text) !== null;
}

/**
 * qrcode-generator writes each UTF-16 code unit as one byte (`charCode & 0xff`).
 * Hand it one character per UTF-8 byte so non-ASCII text is stored as UTF-8.
 */
function toByteString(text: string): string {
  let out = '';
  for (const byte of encoder.encode(text)) out += String.fromCharCode(byte);
  return out;
}

export function encodeQr(text: string): QrResult {
  const level = pickLevel(text);
  if (level === null) return { ok: false, reason: 'too-long' };

  const code = qrcode(0, level);
  code.addData(toByteString(text), 'Byte');
  code.make();

  const size = code.getModuleCount();
  const modules = new Uint8Array(size * size);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      modules[row * size + col] = code.isDark(row, col) ? 1 : 0;
    }
  }
  return { ok: true, qr: { size, version: (size - 17) / 4, ecLevel: level, modules } };
}

export function isDark(qr: QrMatrix, row: number, col: number): boolean {
  return qr.modules[row * qr.size + col] === 1;
}

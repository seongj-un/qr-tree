import qrcode from 'qrcode-generator';

export type EcLevel = 'L' | 'M' | 'Q' | 'H';

/**
 * Fixed at M, versions 1-10, links of 200 characters at most: the same code the
 * reference reel shows (design palette `qr`). Every link the app accepts fits.
 */
export const EC_LEVEL: EcLevel = 'M';
export const MAX_VERSION = 10;
export const MAX_LINK_CHARS = 200;

/** Byte-mode capacity of a version 10 symbol at level M (ISO/IEC 18004 table 7). */
export const MAX_BYTES = 213;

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

export function fitsInQr(text: string): boolean {
  return utf8Length(text) <= MAX_BYTES;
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
  if (!fitsInQr(text)) return { ok: false, reason: 'too-long' };

  const code = qrcode(0, EC_LEVEL);
  code.addData(toByteString(text), 'Byte');
  code.make();

  const size = code.getModuleCount();
  const version = (size - 17) / 4;
  if (version > MAX_VERSION) return { ok: false, reason: 'too-long' };
  const modules = new Uint8Array(size * size);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      modules[row * size + col] = code.isDark(row, col) ? 1 : 0;
    }
  }
  return { ok: true, qr: { size, version, ecLevel: EC_LEVEL, modules } };
}

export function isDark(qr: QrMatrix, row: number, col: number): boolean {
  return qr.modules[row * qr.size + col] === 1;
}

/**
 * Autumn rain: thin streaks on a 2D canvas over the WebGL one (design handoff, "가을 비").
 * Ported from the design prototype's drawRain. The width is split into one column per
 * streak with the streak at 15-85% of its column, so streaks never bunch to one side.
 */
import { mulberry32 } from '../cells';
import { PALETTE } from '../theme/palette';

const RAIN = PALETTE.scene.rain;

export interface RainOptions {
  /** Streaks per 900 x 700 CSS px. */
  per900x700?: number;
  seed?: number;
  /** 0-1, multiplies every streak's own opacity. */
  alpha?: number;
  /** How far the rain has fallen, in CSS px. */
  offset?: number;
}

/** Draw rain over `width` x `height` CSS px of `ctx` (scale the context for device pixels). */
export function drawRain(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  { per900x700 = RAIN.per900x700, seed = 7, alpha = 1, offset = 0 }: RainOptions = {},
): number {
  if (alpha <= 0) return 0;
  const rand = mulberry32(seed);
  const count = Math.max(8, Math.round((per900x700 * (width * height)) / (900 * 700)));
  const column = width / count;
  const [minLength, maxLength] = RAIN.lengthPx;
  ctx.save();
  ctx.strokeStyle = RAIN.color;
  ctx.lineWidth = 1;
  for (let i = 0; i < count; i++) {
    const x = Math.round((i + 0.15 + rand() * 0.7) * column) + 0.5;
    const length = minLength + rand() * (maxLength - minLength);
    const y = ((rand() * (height + length) + offset) % (height + length)) - length;
    ctx.globalAlpha = alpha * (0.45 + rand() * 0.55);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + length);
    ctx.stroke();
  }
  ctx.restore();
  return count;
}

export const RAIN_SPEED_PX_PER_S = RAIN.speedPxPerSec;

import { noise1 } from '../noise1';
import type { SnowConditions } from '../types';

/**
 * 這一刻聲音該是什麼樣子。全部由雪的條件算出來，
 * 所以實際模式的風聲就是札幌現在的風。
 */
export interface SoundParams {
  /** 悶住的安靜：很低、很輕的空氣聲 */
  airGain: number;
  /** Hz。雪越大越悶 */
  airCutoff: number;
  /** 風的低鳴 */
  windGain: number;
  /** Hz。風越大越高 */
  windFreq: number;
  /** 風夠大時才有的一點哨音 */
  whistleGain: number;
  /** 雪落下的細碎聲：每秒幾聲 */
  tickRate: number;
  /** Hz。乾雪清脆，濕雪悶 */
  tickFreq: number;
  tickGain: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function soundParams(c: SnowConditions): SoundParams {
  // 風的大小只看強弱，不看方向；斜 1.5（約 56°）以上當作最大
  const wind = Math.min(1, Math.hypot(c.windX, c.windY) / 1.5);
  return {
    airGain: 0.05,
    airCutoff: lerp(700, 300, clamp(c.amount, 0, 1)),
    windGain: 0.015 + 0.16 * wind,
    windFreq: lerp(220, 520, wind),
    whistleGain: Math.max(0, wind - 0.5) * 0.06,
    // 沒有雪就沒有雪的聲音
    tickRate: clamp(c.amount, 0, 1) * 14,
    tickFreq: lerp(5200, 1600, clamp(c.wetness, 0, 1)),
    tickGain: lerp(0.03, 0.05, clamp(c.wetness, 0, 1)),
  };
}

/** 陣風：風聲一陣一陣的倍率。gust 是 0 時永遠是 1。 */
export function windSwell(tSec: number, gust: number): number {
  const n = 0.65 * noise1(tSec / 2.5) + 0.35 * noise1(tSec / 0.9 + 50);
  return 1 + gust * (n * 1.5 - 0.6);
}

const MAX_TICKS_PER_FRAME = 4;

/** 這一格該響幾聲。用亂數決定小數部分，長期平均剛好是 rate。 */
export function tickCount(rate: number, dt: number, rng: () => number): number {
  return Math.min(MAX_TICKS_PER_FRAME, Math.floor(rate * dt + rng()));
}

import { noise1 } from '../noise1';
import type { SnowConditions } from '../types';

/**
 * 常雪模式：雪一直下，雪量、風、冷暖各自很慢地起伏（幾分鐘一個週期）。
 * tSec 是作品開始後的秒數。風往前後的分量比左右小。
 */
export function driftConditions(tSec: number): SnowConditions {
  return {
    amount: 0.25 + 0.75 * noise1(tSec / 240),
    windX: noise1(tSec / 300 + 100) * 2 - 1,
    windY: (noise1(tSec / 350 + 400) * 2 - 1) * 0.6,
    gust: noise1(tSec / 180 + 200),
    wetness: 0.7 * noise1(tSec / 400 + 300),
  };
}

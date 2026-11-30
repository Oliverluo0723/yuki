import type { SnowConditions } from '../types';

/**
 * 雪片的位置在顯示卡上算，處理器只累積這幾個數：
 * fall 是「落了多久」，drift 是「被風帶了多遠」，單位都是「一片標準落速的雪」的秒數與公尺數。
 * 每片雪自己的落速是常數倍，所以在顯示卡上乘上那個倍數，就是它真正落下和被帶走的距離；
 * 濕度和風改變時這仍然是正確的積分，雪不會跳。
 */
export interface SnowClock {
  fall: number;
  driftX: number;
  driftY: number;
}

export const startClock = (): SnowClock => ({ fall: 0, driftX: 0, driftY: 0 });

/** 濕的雪重，落得快。 */
export function fallRate(wetness: number): number {
  return 1 + 0.8 * wetness;
}

/** 這一刻的變化率。風是「水平速度 ÷ 落下速度」，所以也乘上落速；swell 是陣風的倍率。 */
function rates(c: SnowConditions, swell: number) {
  const f = fallRate(c.wetness);
  return { fall: f, x: c.windX * swell * f, y: c.windY * swell * f };
}

export function stepClock(k: SnowClock, c: SnowConditions, swell: number, dt: number): SnowClock {
  const r = rates(c, swell);
  return { fall: k.fall + r.fall * dt, driftX: k.driftX + r.x * dt, driftY: k.driftY + r.y * dt };
}

/** seconds 秒前大約在哪裡：畫短線用（短線就是雪片在這段時間裡走過的路）。 */
export function clockAgo(
  k: SnowClock,
  c: SnowConditions,
  swell: number,
  seconds: number,
): SnowClock {
  return stepClock(k, c, swell, -seconds);
}

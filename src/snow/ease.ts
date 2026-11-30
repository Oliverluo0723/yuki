import type { SnowConditions } from '../types';

const MAX_DT = 1 / 15;
const STOP_TAU = 1.2; // 雪停時雪量退場的時間常數（秒）

/** 分頁切到背景再回來時 dt 會是好幾秒；不擋掉，雪會瞬間移動、拉出很長的線。 */
export function clampDt(dt: number): number {
  if (!(dt > 0)) return 0; // 負值和 NaN
  return Math.min(dt, MAX_DT);
}

/** 條件改變時用幾秒鐘漸變過去，不能跳。tau 秒後追上約 63%。 */
export function easeConditions(
  cur: SnowConditions,
  target: SnowConditions,
  dt: number,
  tau = 3,
): SnowConditions {
  const k = 1 - Math.exp(-dt / tau);
  const to = (a: number, b: number) => a + (b - a) * k;
  // 雪停了（實際模式沒下雪、讀不到天氣）：快一點退場，而且真的歸零。
  // 否則標籤已經寫「現在沒有下雪」，畫面上的雪還要飄二十秒。
  let amount = to(cur.amount, target.amount);
  if (target.amount === 0) {
    amount = cur.amount * Math.exp(-dt / STOP_TAU);
    if (amount < 0.02) amount = 0;
  }
  return {
    amount,
    windX: to(cur.windX, target.windX),
    windY: to(cur.windY, target.windY),
    gust: to(cur.gust, target.gust),
    wetness: to(cur.wetness, target.wetness),
  };
}

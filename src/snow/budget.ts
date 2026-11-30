/**
 * 每秒調一次雪片的數量。雪片在顯示卡上算和畫，處理器每一格幾乎不花時間，
 * 所以只能看幀率：
 * - 55 fps 以上：還有餘裕，加一點。
 * - 穩定在 30 附近：多半是省電模式把畫面鎖在 30，不能因此把雪砍光，維持不動。
 * - 其他：畫不完所以掉幀，減少；低於可接受的下限時減多一點。
 */
export function adjustBudget(budget: number, fps: number, min: number, max: number): number {
  let next = budget;
  if (fps >= 55) next = Math.round(budget * 1.05);
  else if (Math.abs(fps - 30) <= 3) next = budget;
  else if (fps < 26) next = Math.round(budget * 0.88);
  else next = Math.round(budget * 0.9);
  return Math.min(max, Math.max(min, next));
}

/** 雪量 0–1 → 現在該有幾片。 */
export function activeCount(amount: number, budget: number): number {
  return Math.round(Math.min(1, Math.max(0, amount)) * budget);
}

/**
 * 實際畫的片數慢慢追上該有的片數（tau 秒後追上約 63%），預算一次跳一成時雪才不會一下子變少。
 * 該有的是 0 時也會真的歸零。
 */
export function followCount(shown: number, wanted: number, dt: number, tau = 1): number {
  const next = shown + (wanted - shown) * (1 - Math.exp(-dt / tau));
  return wanted === 0 && next < 1 ? 0 : next;
}

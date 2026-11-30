import { expect, test } from 'vitest';
import { driftConditions } from './drift';

test('常雪模式：永遠有雪、在範圍內、變得很慢、可重現', () => {
  let prev = driftConditions(0);
  for (let t = 1; t <= 3600; t++) {
    const c = driftConditions(t);
    expect(c.amount).toBeGreaterThanOrEqual(0.25);
    expect(c.amount).toBeLessThanOrEqual(1);
    expect(Math.abs(c.windX)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.windY)).toBeLessThanOrEqual(0.6);
    expect(c.gust).toBeGreaterThanOrEqual(0);
    expect(c.gust).toBeLessThanOrEqual(1);
    expect(c.wetness).toBeGreaterThanOrEqual(0);
    expect(c.wetness).toBeLessThanOrEqual(0.7);
    expect(Math.abs(c.amount - prev.amount)).toBeLessThan(0.02);
    expect(Math.abs(c.windX - prev.windX)).toBeLessThan(0.04);
    expect(Math.abs(c.windY - prev.windY)).toBeLessThan(0.04);
    prev = c;
  }
  expect(driftConditions(500)).toEqual(driftConditions(500));
  const amounts = Array.from({ length: 60 }, (_, i) => driftConditions(i * 60).amount);
  expect(Math.max(...amounts) - Math.min(...amounts)).toBeGreaterThan(0.3); // 一小時內確實有起伏
});

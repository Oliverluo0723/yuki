import { expect, test } from 'vitest';
import type { SnowConditions } from '../types';
import { clockAgo, startClock, stepClock } from './clock';

const c = (o: Partial<SnowConditions> = {}): SnowConditions => ({
  amount: 1,
  windX: 0,
  windY: 0,
  gust: 0,
  wetness: 0,
  ...o,
});

test('沒有風就只往下落；濕的雪落得快', () => {
  const dry = stepClock(startClock(), c(), 1, 2);
  expect(dry).toEqual({ fall: 2, driftX: 0, driftY: 0 });
  expect(stepClock(startClock(), c({ wetness: 1 }), 1, 2).fall).toBeCloseTo(3.6);
});

test('風照方向帶走雪；斜角是相對落速，陣風放大它', () => {
  const k = stepClock(startClock(), c({ windX: 1, windY: -0.5 }), 1, 1);
  expect(k.driftX).toBeCloseTo(1); // 斜 45°：水平走的和落下的一樣多
  expect(k.driftY).toBeCloseTo(-0.5);
  expect(stepClock(startClock(), c({ windX: 1 }), 1.5, 1).driftX).toBeCloseTo(1.5);
});

test('條件改變時只改變之後的速度，不會讓已經累積的距離跳', () => {
  let k = startClock();
  for (let i = 0; i < 60; i++) k = stepClock(k, c({ windX: 1 }), 1, 1 / 60);
  const before = k.driftX;
  k = stepClock(k, c({ windX: -1, wetness: 1 }), 1, 1 / 60);
  expect(Math.abs(k.driftX - before)).toBeLessThan(0.05);
});

test('clockAgo：往回推一小段，畫短線用', () => {
  const now = stepClock(startClock(), c({ windX: 1 }), 1, 1);
  const ago = clockAgo(now, c({ windX: 1 }), 1, 0.25);
  expect(ago.fall).toBeCloseTo(0.75);
  expect(ago.driftX).toBeCloseTo(0.75);
});

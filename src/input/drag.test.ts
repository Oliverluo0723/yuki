import { expect, test } from 'vitest';
import { dragBy, isTap } from './drag';

test('往右拖視線往左轉，往下拖視線往上抬', () => {
  const s = dragBy({ yaw: 0, pitch: 0 }, 100, 50);
  expect(s.yaw).toBeCloseTo(-20);
  expect(s.pitch).toBeCloseTo(10);
});

test('可以轉一整圈，上下有上限', () => {
  let s = { yaw: 0, pitch: 0 };
  for (let i = 0; i < 20; i++) s = dragBy(s, -100, 100);
  expect(s.yaw).toBeCloseTo(400);
  expect(s.pitch).toBe(85);
  expect(dragBy({ yaw: 0, pitch: -80 }, 0, -100).pitch).toBe(-85);
});

test('移動很少就放開算是點一下', () => {
  expect(isTap(3, 4)).toBe(true);
  expect(isTap(30, 0)).toBe(false);
});

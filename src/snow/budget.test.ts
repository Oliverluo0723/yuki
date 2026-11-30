import { expect, test } from 'vitest';
import { activeCount, adjustBudget, followCount } from './budget';

test('幀率高就加，畫不完就減', () => {
  expect(adjustBudget(10000, 60, 1500, 16000)).toBe(10500);
  expect(adjustBudget(10000, 45, 1500, 16000)).toBe(9000);
  expect(adjustBudget(10000, 20, 1500, 16000)).toBe(8800);
  expect(adjustBudget(15900, 60, 1500, 16000)).toBe(16000);
  expect(adjustBudget(1600, 20, 1500, 16000)).toBe(1500);
});

test('鎖在 30 fps 附近（省電模式）：不動', () => {
  expect(adjustBudget(10000, 30, 1500, 16000)).toBe(10000);
  expect(adjustBudget(10000, 32.5, 1500, 16000)).toBe(10000);
});

test('120 Hz 的螢幕也算有餘裕', () => {
  expect(adjustBudget(10000, 120, 1500, 16000)).toBe(10500);
});

test('雪量 → 片數', () => {
  expect(activeCount(0.5, 9000)).toBe(4500);
  expect(activeCount(0, 9000)).toBe(0);
  expect(activeCount(1.2, 9000)).toBe(9000);
});

test('片數慢慢追上，沒有雪時真的歸零', () => {
  let n = 1000;
  n = followCount(n, 2000, 1);
  expect(n).toBeGreaterThan(1500);
  expect(n).toBeLessThan(1700);
  let m = 5;
  for (let i = 0; i < 300; i++) m = followCount(m, 0, 1 / 60);
  expect(m).toBe(0);
});

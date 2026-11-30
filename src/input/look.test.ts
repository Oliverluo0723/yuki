import { expect, test } from 'vitest';
import type { V3, View } from '../types';
import {
  headingOf,
  readOrientation,
  rightOf,
  smoothView,
  tiltUp,
  turn,
  viewFromOrientation,
  viewFromYawPitch,
} from './look';

const near = (a: V3, b: V3) => {
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i], 5);
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const orthonormal = (v: View) => {
  expect(dot(v.g, v.g)).toBeCloseTo(1, 6);
  expect(dot(v.u, v.u)).toBeCloseTo(1, 6);
  expect(dot(v.g, v.u)).toBeCloseTo(0, 6);
};

test('直立拿著面向北：看向前方，螢幕的上是天空', () => {
  const v = viewFromOrientation(0, 90, 0, 0);
  near(v.g, [0, 1, 0]);
  near(v.u, [0, 0, 1]);
  near(rightOf(v), [1, 0, 0]);
});

test('平放、螢幕朝上：往下看，手機頂端指著前方', () => {
  const v = viewFromOrientation(0, 0, 0, 0);
  near(v.g, [0, 0, -1]);
  near(v.u, [0, 1, 0]);
});

test('alpha 是逆時針轉：直立、alpha 90 是面向西', () => {
  near(viewFromOrientation(90, 90, 0, 0).g, [-1, 0, 0]);
});

test('往後仰 30°：視線往上抬 30°', () => {
  const v = viewFromOrientation(0, 120, 0, 0);
  expect(v.g[2]).toBeCloseTo(0.5, 5);
  orthonormal(v);
});

test('橫拿（畫面轉 90°）：螢幕的上仍然是天空', () => {
  // 手機往左轉 90° 拿著：手機的右邊朝上
  const v = viewFromOrientation(0, 0, -90, 90);
  near(v.u, [0, 0, 1]);
  near(v.g, [1, 0, 0]);
});

test('任意姿態都是互相垂直的單位向量', () => {
  orthonormal(viewFromOrientation(37, 71, -23, 0));
  orthonormal(viewFromOrientation(210, -40, 80, 270));
});

test('把現在面對的方向轉成「前」', () => {
  for (const alpha of [0, 45, 170, 300]) {
    for (const beta of [90, 30]) {
      const v = viewFromOrientation(alpha, beta, 0, 0);
      expect(headingOf(turn(v, -headingOf(v)))).toBeCloseTo(0, 5);
    }
  }
  // 平放時也量得到方向
  const flat = viewFromOrientation(90, 0, 0, 0);
  near(turn(flat, -headingOf(flat)).u, [0, 1, 0]);
});

test('tiltUp：一般拿手機往後仰的角度補回平視', () => {
  const held = viewFromOrientation(0, 90 - 22, 0, 0); // 螢幕往後仰 22°，視線往下 22°
  const v = tiltUp(held, 22);
  near(v.g, [0, 1, 0]);
  near(v.u, [0, 0, 1]);
});

test('拖曳：yaw 往右、pitch 往上', () => {
  const front = viewFromYawPitch(0, 0);
  near(front.g, [0, 1, 0]);
  near(front.u, [0, 0, 1]);
  near(viewFromYawPitch(90, 0).g, [1, 0, 0]);
  expect(viewFromYawPitch(0, 30).g[2]).toBeCloseTo(0.5, 5);
  orthonormal(viewFromYawPitch(123, -60));
  // 看正上方附近不翻過去
  expect(viewFromYawPitch(0, 120).g[1]).toBeGreaterThan(0);
});

test('平滑：逐漸追上，而且一直是互相垂直的單位向量', () => {
  let v = viewFromYawPitch(0, 0);
  const target = viewFromYawPitch(170, 40);
  for (let i = 0; i < 120; i++) {
    v = smoothView(v, target, 1 / 60);
    orthonormal(v);
  }
  near(v.g, target.g);
  near(v.u, target.u);
});

test('readOrientation：桌面瀏覽器的 null 事件當作沒有感測器', () => {
  expect(readOrientation({ alpha: null, beta: null, gamma: null })).toBeNull();
  expect(readOrientation({ alpha: null, beta: 10, gamma: 5 })).toEqual({
    alpha: 0,
    beta: 10,
    gamma: 5,
  });
  expect(readOrientation({ alpha: 1, beta: Number.NaN, gamma: 5 })).toBeNull();
});

test('turn：往右轉為正', () => {
  near(turn(viewFromYawPitch(0, 0), Math.PI / 2).g, [1, 0, 0]);
});

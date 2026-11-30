import { expect, test } from 'vitest';
import { isSnowing, pickHeaviest, toConditions } from './conditions';
import type { WeatherNow } from './openMeteo';
import { SAMPLE_PLACES as PLACES } from './places.fixture';

const w = (o: Partial<WeatherNow>): WeatherNow => ({
  time: '2026-11-21T15:00',
  temperature: -3,
  snowfall: 0,
  weatherCode: 1,
  windSpeed: 0,
  windDirection: 0,
  windGusts: 0,
  isDay: true,
  ...o,
});

test('isSnowing：有降雪量，或代碼是 71 73 75 77 85 86', () => {
  expect(isSnowing(w({}))).toBe(false);
  expect(isSnowing(w({ snowfall: 0.01 }))).toBe(true);
  for (const c of [71, 73, 75, 77, 85, 86]) expect(isSnowing(w({ weatherCode: c }))).toBe(true);
  expect(isSnowing(w({ weatherCode: 61 }))).toBe(false); // 雨
});

test('amount', () => {
  const a = (o: Partial<WeatherNow>) => toConditions(w(o)).amount;
  expect(a({})).toBe(0);
  expect(a({ weatherCode: 71 })).toBeCloseTo(0.15); // 代碼下限：小雪
  expect(a({ weatherCode: 73 })).toBeCloseTo(0.5); // 中雪
  expect(a({ weatherCode: 75 })).toBeCloseTo(0.8); // 大雪
  expect(a({ snowfall: 0.25, weatherCode: 71 })).toBeCloseTo(0.575);
  expect(a({ snowfall: 0.01, weatherCode: 3 })).toBeCloseTo(0.235);
  expect(a({ snowfall: 1 })).toBeCloseTo(1);
  expect(a({ snowfall: 5, weatherCode: 75 })).toBe(1);
});

test('風：風向是吹來的方向，觀眾一開始面向北（東是右、北是前）', () => {
  const at = (dir: number, speed: number) =>
    toConditions(w({ windDirection: dir, windSpeed: speed }));
  expect(at(270, 20).windX).toBeCloseTo(1, 3); // 西風 20 km/h → 往右斜 45°
  expect(at(270, 20).windY).toBeCloseTo(0, 3);
  expect(at(90, 20).windX).toBeCloseTo(-1, 3);
  expect(at(0, 20).windX).toBeCloseTo(0, 3); // 北風：雪往你這邊（往後）來
  expect(at(0, 20).windY).toBeCloseTo(-1, 3);
  expect(at(180, 20).windY).toBeCloseTo(1, 3); // 南風：雪往前走
  expect(at(270, 100).windX).toBeCloseTo(2.7475, 3); // 上限 70°
  // 斜吹：方向保留，大小照總風速壓縮
  const sw = at(225, 20);
  expect(Math.hypot(sw.windX, sw.windY)).toBeCloseTo(1, 3);
  expect(sw.windX).toBeCloseTo(sw.windY, 3);
  expect(at(0, 0)).toMatchObject({ windX: 0, windY: 0 });
});

test('gust、wetness', () => {
  expect(toConditions(w({ windSpeed: 7.3, windGusts: 18.7 })).gust).toBeCloseTo(0.38);
  expect(toConditions(w({ windSpeed: 10, windGusts: 100 })).gust).toBe(1);
  expect(toConditions(w({ windSpeed: 10, windGusts: 0 })).gust).toBe(0);
  expect(toConditions(w({ temperature: -8 })).wetness).toBe(0);
  expect(toConditions(w({ temperature: -2.5 })).wetness).toBeCloseTo(0.5);
  expect(toConditions(w({ temperature: 1.3 })).wetness).toBe(1);
  expect(toConditions(w({ temperature: null })).wetness).toBe(0.5);
});

test('pickHeaviest', () => {
  const at = (i: number, o: Partial<WeatherNow>) => ({ place: PLACES[i], now: w(o) });
  expect(
    pickHeaviest([at(0, {}), at(1, { snowfall: 0.1 }), at(2, { snowfall: 0.4 })]).place.name,
  ).toBe('小樽');
  expect(pickHeaviest([at(0, { weatherCode: 71 }), at(1, { weatherCode: 75 })]).place.name).toBe(
    '旭川',
  ); // 降雪量相同比代碼
  expect(pickHeaviest([at(0, { weatherCode: 71 }), at(1, { weatherCode: 77 })]).place.name).toBe(
    '札幌',
  ); // 再相同照順序
  expect(pickHeaviest([at(0, {}), at(1, {})]).place.name).toBe('札幌'); // 都沒下：第一個
});

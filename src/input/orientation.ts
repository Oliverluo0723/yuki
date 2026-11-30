import type { View } from '../types';
import { headingOf, readOrientation, tiltUp, turn, viewFromOrientation } from './look';

export type OrientationPermission = 'granted' | 'denied' | 'unsupported';

/**
 * iPhone 規定必須在使用者點擊的處理函式裡直接呼叫（前面不能有 await）。
 * Android Chrome 不用請求，直接算 granted。
 */
export function requestOrientation(): Promise<OrientationPermission> {
  if (typeof DeviceOrientationEvent === 'undefined') return Promise.resolve('unsupported');
  const ctor = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
  if (typeof ctor.requestPermission !== 'function') return Promise.resolve('granted');
  let asked: Promise<string>;
  try {
    asked = ctor.requestPermission();
  } catch {
    return Promise.resolve('denied');
  }
  return asked.then(
    (r) => (r === 'granted' ? 'granted' : 'denied'),
    () => 'denied',
  );
}

/**
 * 手機姿態感測器 → 視線。第一次讀到資料時面對的方向就是「前」（路燈在那邊）；
 * 之後 recenter() 可以把現在面對的方向重新當成「前」。
 */
export class OrientationSource {
  private angles: { alpha: number; beta: number; gamma: number } | null = null;
  private front: number | null = null;

  start(): void {
    window.addEventListener('deviceorientation', (e) => {
      const a = readOrientation(e);
      if (a) this.angles = a; // 桌面瀏覽器會發 null 的事件：當作沒有感測器
    });
  }

  recenter(): void {
    this.front = null;
  }

  /** 還沒收過有效的感測器資料時回 null。holdDeg：一般拿手機時往後仰的角度，算作平視。 */
  current(holdDeg: number): View | null {
    const a = this.angles;
    if (!a) return null;
    const raw = viewFromOrientation(a.alpha, a.beta, a.gamma, screen.orientation?.angle ?? 0);
    if (this.front === null) this.front = headingOf(raw);
    return tiltUp(turn(raw, -this.front), holdDeg);
  }
}

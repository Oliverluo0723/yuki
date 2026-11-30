import type { View } from '../types';
import { viewFromYawPitch } from './look';

/** 拖曳轉頭的狀態（度）。 */
export interface Gaze {
  yaw: number;
  pitch: number;
}

const DEG_PER_PX = 0.2;
const MAX_PITCH = 85;
/** 移動不到這麼多 px 就放開，算是點一下，不是拖曳。 */
const TAP_PX = 8;

/** 像抓著畫面拖：往右拖，視線往左轉；往下拖，視線往上抬。 */
export function dragBy(s: Gaze, dxPx: number, dyPx: number): Gaze {
  return {
    yaw: s.yaw - dxPx * DEG_PER_PX,
    pitch: Math.min(MAX_PITCH, Math.max(-MAX_PITCH, s.pitch + dyPx * DEG_PER_PX)),
  };
}

export function isTap(dxPx: number, dyPx: number): boolean {
  return Math.hypot(dxPx, dyPx) < TAP_PX;
}

/**
 * 滑鼠或手指拖曳 → 視線；點一下呼叫 onTap。
 * 沒有感測器時（電腦、權限被拒）用拖曳轉頭；有感測器時拖曳不用，點一下用來重設方向。
 */
export class DragSource {
  private gaze: Gaze;
  private down: { id: number; x: number; y: number; startX: number; startY: number } | null = null;

  constructor(target: HTMLElement, start: Gaze, onTap: () => void) {
    this.gaze = start;
    target.addEventListener('pointerdown', (e) => {
      if (this.down) return; // 只跟著第一根手指
      this.down = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
      };
      target.setPointerCapture(e.pointerId);
    });
    target.addEventListener('pointermove', (e) => {
      const d = this.down;
      if (!d || d.id !== e.pointerId) return;
      // 放開的事件沒送到（例如在視窗外放開）：按鈕已經沒按著，就當作拖曳結束，不能讓滑鼠經過就轉頭
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        this.down = null;
        return;
      }
      this.gaze = dragBy(this.gaze, e.clientX - d.x, e.clientY - d.y);
      d.x = e.clientX;
      d.y = e.clientY;
    });
    const end = (e: PointerEvent, tapped: boolean) => {
      const d = this.down;
      if (!d || d.id !== e.pointerId) return;
      this.down = null;
      if (tapped && isTap(e.clientX - d.startX, e.clientY - d.startY)) onTap();
    };
    target.addEventListener('pointerup', (e) => end(e, true));
    target.addEventListener('pointercancel', (e) => end(e, false));
  }

  current(): View {
    return viewFromYawPitch(this.gaze.yaw, this.gaze.pitch);
  }
}

import type { V3, View } from '../types';

const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalized = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** 螢幕的「右」。 */
export function rightOf(v: View): V3 {
  return cross(v.g, v.u);
}

/** 桌面瀏覽器會發出角度是 null 的事件；那種當作沒有感測器。alpha 缺了當 0。 */
export function readOrientation(e: {
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
}): { alpha: number; beta: number; gamma: number } | null {
  const { beta, gamma } = e;
  if (beta === null || gamma === null) return null;
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
  const alpha = e.alpha !== null && Number.isFinite(e.alpha) ? e.alpha : 0;
  return { alpha, beta, gamma };
}

/**
 * deviceorientation 的角度 → 視線（地面座標：x 東、y 北、z 上）。
 * W3C 的旋轉矩陣是 R = Rz(alpha)·Rx(beta)·Ry(gamma)，每一欄是手機的一個軸在地面座標裡的方向。
 * 視線從手機背面出去；screenAngleDeg 是 screen.orientation.angle（畫面自動旋轉）。
 */
export function viewFromOrientation(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenAngleDeg: number,
): View {
  const a = alphaDeg * RAD;
  const b = betaDeg * RAD;
  const c = gammaDeg * RAD;
  const cA = Math.cos(a);
  const sA = Math.sin(a);
  const cB = Math.cos(b);
  const sB = Math.sin(b);
  const cG = Math.cos(c);
  const sG = Math.sin(c);
  const dx: V3 = [cA * cG - sA * sB * sG, cG * sA + cA * sB * sG, -cB * sG];
  const dy: V3 = [-cB * sA, cA * cB, sB];
  const dz: V3 = [cG * sA * sB + cA * sG, sA * sG - cA * cG * sB, cB * cG];
  // 畫面轉了 t 度（逆時針）：螢幕的「上」從手機的頂端轉向手機的右邊
  const t = screenAngleDeg * RAD;
  const ct = Math.cos(t);
  const st = Math.sin(t);
  return {
    g: [-dz[0], -dz[1], -dz[2]],
    u: [st * dx[0] + ct * dy[0], st * dx[1] + ct * dy[1], st * dx[2] + ct * dy[2]],
  };
}

/**
 * 面對的水平方向（弧度，從前方往右量）。用「看出去的方向 + 螢幕的上」，
 * 這樣不論手機直立還是平放，都量得到一個可靠的方向。
 */
export function headingOf(v: View): number {
  return Math.atan2(v.g[0] + v.u[0], v.g[1] + v.u[1]);
}

/** 整個視線繞著垂直軸轉 rad（往右為正）。 */
export function turn(v: View, rad: number): View {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const r = (p: V3): V3 => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c, p[2]];
  return { g: r(v.g), u: r(v.u) };
}

/** 視線往上抬 deg 度（繞著螢幕的「右」轉）。 */
export function tiltUp(v: View, deg: number): View {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return {
    g: [v.g[0] * c + v.u[0] * s, v.g[1] * c + v.u[1] * s, v.g[2] * c + v.u[2] * s],
    u: [v.u[0] * c - v.g[0] * s, v.u[1] * c - v.g[1] * s, v.u[2] * c - v.g[2] * s],
  };
}

/** 拖曳用：yaw 往右為正，pitch 往上為正（度）。pitch 限制在 ±88°，避免看正上方時方向翻轉。 */
export function viewFromYawPitch(yawDeg: number, pitchDeg: number): View {
  const yaw = yawDeg * RAD;
  const pitch = clamp(pitchDeg, -88, 88) * RAD;
  const g: V3 = [Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)];
  const right: V3 = [Math.cos(yaw), -Math.sin(yaw), 0];
  return { g, u: cross(right, g) };
}

/** 指數平滑：tau 秒後追上約 63%。結果重新整理成互相垂直的單位向量。 */
export function smoothView(prev: View, next: View, dt: number, tau = 0.08): View {
  const k = 1 - Math.exp(-dt / tau);
  const mix = (a: V3, b: V3): V3 => [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
  const g = normalized(mix(prev.g, next.g));
  const u0 = mix(prev.u, next.u);
  const d = dot(u0, g);
  const u = normalized([u0[0] - g[0] * d, u0[1] - g[1] * d, u0[2] - g[2] * d]);
  return { g, u };
}

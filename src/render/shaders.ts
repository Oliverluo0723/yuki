// 著色器。世界座標：x 向右、y 向前、z 向上，眼睛在原點，單位是公尺。
// 不用 p5 的相機和矩陣：每一格把視線的三個軸（uR 右、uU 上、uG 前）和焦距 uF 傳進來，自己投影。
// 數值都取自習作一（spike/main.ts），之後在手機上用眼睛調。
import type { V3 } from '../types';

/** 燈：前方 5.2 m、右邊 0.8 m、比眼睛高 3.4 m。 */
export const LAMP: V3 = [0.8, 5.2, 3.4];
/** 鈉燈的暖色，和很靠近燈時幾乎白的顏色。 */
export const LAMP_COLOR: V3 = [1.0, 0.698, 0.376];
export const LAMP_HOT: V3 = [1.0, 0.91, 0.769];
/** 雪片在這個箱子裡繞回。 */
const BOX_MIN: V3 = [-6, -6, -4];
const BOX_SIZE: V3 = [12, 16, 10];
/** 短線＝雪片在這麼多秒裡走的路。main.ts 用同一個數往回推。 */
export const SHUTTER = 1 / 48;

const v3 = (v: readonly number[]) => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;

const CAMERA = /* glsl */ `
uniform vec3 uR;
uniform vec3 uU;
uniform vec3 uG;
uniform vec2 uF;

// 深度沒有用到（每一格關掉深度測試，照畫的順序疊），只是讓 w 正確
vec4 project(vec3 p) {
  float zc = dot(p, uG);
  return vec4(uF.x * dot(p, uR), uF.y * dot(p, uU), 0.0, zc);
}
`;

const FULLSCREEN_VERT = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPosition;
out vec2 vXY;
void main() {
  vXY = aPosition.xy;
  gl_Position = vec4(aPosition.xy, 0.0, 1.0);
}
`;

// ── 夜空：依仰角給顏色，接近地平線最亮 ────────────────────
export const SKY_VERT = FULLSCREEN_VERT;

export const SKY_FRAG = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
in vec2 vXY;
out vec4 o;

vec3 sky(float el) {
  vec3 c0 = vec3(3.0, 4.0, 7.0) / 255.0;    // 正下方
  vec3 c1 = vec3(6.0, 7.0, 12.0) / 255.0;   // 往下 25°
  vec3 c2 = vec3(12.0, 13.0, 21.0) / 255.0; // 地平線
  vec3 c3 = vec3(15.0, 14.0, 23.0) / 255.0; // 往上 30°
  vec3 c4 = vec3(9.0, 10.0, 17.0) / 255.0;  // 正上方
  if (el < -25.0) return mix(c0, c1, (el + 90.0) / 65.0);
  if (el < 0.0) return mix(c1, c2, (el + 25.0) / 25.0);
  if (el < 30.0) return mix(c2, c3, el / 30.0);
  return mix(c3, c4, (el - 30.0) / 60.0);
}

void main() {
  vec3 ray = normalize(uG + uR * (vXY.x / uF.x) + uU * (vXY.y / uF.y));
  o = vec4(sky(degrees(asin(clamp(ray.z, -1.0, 1.0)))), 1.0);
}
`;

// ── 燈和它在雪霧裡的光暈：面向你的柔光，疊加上去 ────────────
export const GLOW_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
in vec3 aPosition;
uniform vec3 uCenter;
uniform float uRadius;
out vec2 vXY;
void main() {
  vXY = aPosition.xy;
  gl_Position = project(uCenter + (uR * aPosition.x + uU * aPosition.y) * uRadius);
}
`;

export const GLOW_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vXY;
uniform vec3 uColor;
uniform float uAlpha;
out vec4 o;
void main() {
  float r = length(vXY);
  if (r >= 1.0) discard;
  // 從中心到邊緣：1 → 0.42 → 0.1 → 0
  float f = r < 0.22 ? mix(1.0, 0.42, r / 0.22)
          : r < 0.55 ? mix(0.42, 0.1, (r - 0.22) / 0.33)
          : mix(0.1, 0.0, (r - 0.55) / 0.45);
  o = vec4(uColor * (uAlpha * f), 0.0);
}
`;

// ── 雪：每一片是一個面向你的小方塊，一次畫 N 份 ───────────────
// 每片的初始位置、大小、節奏都由 gl_InstanceID 雜湊出來；位置是時間的函式。
export const SNOW_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
in vec3 aPosition;
uniform vec2 uRes;
uniform float uTime;
uniform float uFall;
uniform vec2 uDrift;
uniform float uFallPrev;
uniform vec2 uDriftPrev;
uniform float uWet;
uniform float uCount;
out vec2 vLocal;
out float vHalf;
out float vLen;
out float vAlpha;
out float vBlur;
out float vBoost;
out vec3 vTint;

const vec3 LAMP = ${v3(LAMP)};
const vec3 BOX_MIN = ${v3(BOX_MIN)};
const vec3 BOX_SIZE = ${v3(BOX_SIZE)};
const float LAMP_POWER = 3.0;
const float LAMP_REACH2 = 3.6 * 3.6; // 光衰減的尺度（公尺）的平方
const float AMBIENT = 0.045;         // 暗處的雪：幾乎看不見，但感覺得到
const float FOCUS = 6.0;             // 對焦距離（公尺）
const float APERTURE = 0.015;
const float SHUTTER = ${SHUTTER.toFixed(6)};
const float FADE_IDS = 400.0;        // 片數增減時，編號接近上限的這麼多片逐漸淡出
const vec3 COLD = vec3(150.0, 172.0, 212.0) / 255.0; // 沒被燈照到：夜裡的藍灰
const vec3 WARM = vec3(255.0, 200.0, 130.0) / 255.0; // 被燈照到：金色
const vec3 HOT = ${v3(LAMP_HOT)};                     // 很亮：接近白

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float rnd(uint i, uint k) {
  return float(pcg(i * 11u + k) >> 8u) / 16777216.0;
}

// 一片雪的位置。sp 是它自己的落速（倍），fall／drift 是處理器累積的「落了多久」「被風帶了多遠」
vec3 flakeAt(vec3 p0, float s, float sp, float q, float t, float fall, vec2 drift) {
  vec3 b = p0 * BOX_SIZE;
  vec3 p = b;
  p.z -= sp * fall;
  p.xy += drift * sp * (0.75 + 0.5 * s);
  // 每片自己打轉：乾的雪轉得多
  float w = 1.2 + 2.2 * s;
  float ph = t * w + s * 50.0;
  p.xy += ((0.15 + 0.3 * q) / w) * (1.0 - 0.7 * uWet) * vec2(cos(ph), sin(ph));
  // 空氣裡的渦
  p.x += 0.55 * sin(b.z * 0.9 + t * 0.45 + b.y * 0.5);
  p.y += 0.55 * cos(b.z * 0.8 - t * 0.38 + b.x * 0.5);
  p.z += 0.2 * sin(b.x * 0.7 + b.y * 0.6 + t * 0.5);
  return mod(p, BOX_SIZE) + BOX_MIN;
}

void main() {
  // 預設丟到畫面外：這一片不畫
  vLocal = vec2(0.0);
  vHalf = 1.0;
  vLen = 0.0;
  vAlpha = 0.0;
  vBlur = 0.0;
  vBoost = 0.0;
  vTint = vec3(0.0);
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);

  uint id = uint(gl_InstanceID);
  float count = clamp((uCount - float(gl_InstanceID)) / FADE_IDS, 0.0, 1.0);
  if (count <= 0.0) return;

  vec3 p0 = vec3(rnd(id, 0u), rnd(id, 1u), rnd(id, 2u));
  float s = rnd(id, 3u);
  float q = rnd(id, 4u);
  float sp = 0.5 + 0.45 * q;
  vec3 P = flakeAt(p0, s, sp, q, uTime, uFall, uDrift);

  float zc = dot(P, uG);
  if (zc < 0.25) return;

  float fpx = uF.y * uRes.y * 0.5; // 焦距（px）
  float k = fpx / zc;
  vec2 c = vec2(dot(P, uR), dot(P, uU)) * k;
  float rTrue = (0.005 + 0.007 * q) * (1.0 + 0.6 * uWet) * k; // 濕的雪片大
  float r = max(0.7, rTrue);
  float coc = abs(1.0 / zc - 1.0 / FOCUS) * APERTURE * fpx; // 失焦的圓
  float R = r + coc;
  float blur = coc / R;

  // 光：只有燈下面那一塊空間是亮的
  vec3 toF = P - LAMP;
  float d2 = dot(toF, toF);
  float dl = sqrt(d2);
  float cone = smoothstep(-0.25, 0.45, -toF.z / dl);
  float lamp = 0.0;
  if (cone > 0.0) {
    // 雪在你和燈之間時特別亮（光穿過雪片朝你來）
    float toward = -dot(toF, P) / (dl * length(P));
    float phase = 1.0 + (toward > 0.0 ? 1.6 * toward * toward * toward : 0.0);
    // 雪片翻轉：微微閃動，偶爾閃一下
    float twinkle = 0.72 + 0.28 * sin(uTime * (3.0 + s * 9.0) + s * 40.0);
    float gl = sin(uTime * (1.5 + q * 4.0) + s * 100.0);
    float glint = gl > 0.96 ? 1.0 + (gl - 0.96) * 40.0 : 1.0;
    lamp = LAMP_POWER * cone / (1.0 + d2 / LAMP_REACH2) * phase * twinkle * glint;
  }
  // 雪片在箱子的邊界繞回：靠近邊界時淡出，才不會一片片跳出來
  vec3 e = min(P - BOX_MIN, BOX_MIN + BOX_SIZE - P);
  float edge = smoothstep(0.0, 0.9, min(min(e.x, e.y), e.z));
  float alpha = (AMBIENT + lamp)
    * exp(-zc / 16.0)                  // 遠的被雪霧吃掉
    * min(1.0, (zc - 0.25) / 0.35)     // 貼到眼前的淡出
    * pow(r / R, 0.9)                  // 失焦：同樣的光攤在更大的面積
    * edge * count;
  if (rTrue < 0.7) alpha *= (rTrue / 0.7) * (rTrue / 0.7);
  if (alpha < 0.004) return;

  // 短線：這片雪在快門時間裡走的路（含朝你來或離你去）。對到焦的才拉長
  vec2 sv = vec2(0.0);
  if (blur < 0.3) {
    vec3 Pb = flakeAt(p0, s, sp, q, uTime - SHUTTER, uFallPrev, uDriftPrev);
    vec3 dP = P - Pb;
    float zb = dot(Pb, uG);
    if (dot(dP, dP) < 0.25 && zb > 0.2) sv = c - vec2(dot(Pb, uR), dot(Pb, uU)) * (fpx / zb);
  }
  float L = length(sv);
  vec2 dir = vec2(1.0, 0.0);
  if (L > 1.0) dir = sv / L;
  else L = 0.0;

  float spread = mix(mix(2.1, 1.6, smoothstep(0.25, 0.35, blur)), 1.12, smoothstep(0.6, 0.7, blur));
  float halfSize = R * spread;
  if (L > 0.0) alpha *= sqrt((halfSize * 2.0) / (halfSize * 2.0 + L)) * 1.25;
  // 特別亮的幾片多一圈光暈：方塊要放大才裝得下
  float boost = max(alpha - 1.0, 0.0);
  float grow = boost > 0.0 ? 3.2 : 1.0;

  vec2 local = aPosition.xy * vec2(halfSize * grow + L * 0.5, halfSize * grow);
  vec2 px = c + dir * local.x + vec2(-dir.y, dir.x) * local.y;

  // 冷暖：大部分被照到的雪是金色，只有很亮的才接近白
  float warmth = 0.8 * (lamp / (lamp + AMBIENT)) + 0.2 * clamp(lamp - 0.7, 0.0, 1.0);
  vTint = warmth < 0.8 ? mix(COLD, WARM, warmth / 0.8) : mix(WARM, HOT, (warmth - 0.8) / 0.2);
  vLocal = local;
  vHalf = halfSize;
  vLen = L;
  vAlpha = min(alpha, 1.0);
  vBlur = blur;
  vBoost = min(0.5, boost * 0.22);
  gl_Position = vec4(px / (uRes * 0.5) * zc, 0.0, zc);
}
`;

export const SNOW_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vLocal;
in float vHalf;
in float vLen;
in float vAlpha;
in float vBlur;
in float vBoost;
in vec3 vTint;
out vec4 o;
void main() {
  float d = length(vec2(max(abs(vLocal.x) - vLen * 0.5, 0.0), vLocal.y)) / vHalf;
  float a = 0.0;
  if (d < 1.0) {
    // 對到焦是一個點，有點失焦是柔邊，完全失焦是邊緣稍亮的圓盤
    float sharp = exp(-d * d / 0.18) * (1.0 - smoothstep(0.75, 1.0, d));
    float soft = 0.8 * exp(-d * d / 0.52) * (1.0 - smoothstep(0.8, 1.0, d));
    float disc = (0.5 + 0.22 * smoothstep(0.7, 0.88, d)) * (1.0 - smoothstep(0.9, 1.0, d));
    a = mix(mix(sharp, soft, smoothstep(0.25, 0.35, vBlur)), disc, smoothstep(0.6, 0.7, vBlur));
  }
  vec3 c = vTint * (vAlpha * a);
  if (vBoost > 0.0) {
    float h = d / 3.2;
    c += ${v3(LAMP_HOT)} * vBoost * 0.8 * exp(-h * h / 0.52) * (1.0 - smoothstep(0.8, 1.0, h));
  }
  if (c.r + c.g + c.b < 0.002) discard;
  o = vec4(c, 0.0);
}
`;

// ── 收尾：四角壓暗（相乘）、顆粒（一般混色） ─────────────────
export const POST_VERT = FULLSCREEN_VERT;

export const POST_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vXY;
uniform vec2 uRes;
uniform float uDensity;
uniform float uSeed;
uniform float uGrain;
out vec4 o;
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
void main() {
  if (uGrain > 0.5) {
    // 顆粒：暗的漸層在手機上會出現一圈一圈的色階，顆粒把它打散。每一格換一次
    vec2 cell = floor(gl_FragCoord.xy / uDensity) + uSeed;
    float bw = step(0.5, hash21(cell));
    float a = 0.055 * hash21(cell + 17.0);
    o = vec4(vec3(bw) * a, a);
  } else {
    float r = length(vXY * uRes) / length(uRes);
    o = vec4(vec3(1.0 - 0.5 * clamp((r - 0.45) / 0.55, 0.0, 1.0)), 1.0);
  }
}
`;

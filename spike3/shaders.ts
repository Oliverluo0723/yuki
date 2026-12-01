// 用完就丟的習作三：黑暗裡該有什麼。
// 只多一個背景著色器（天空的微光、雪地），雪和燈照用作品本體的。
// 規則：畫面上不能有任何邊線，也不能有任何認得出形狀的東西。
import { LAMP, LAMP_COLOR, LAMP_HOT, SNOW_VERT as SNOW_VERT_SRC } from '../src/render/shaders';

type V3 = [number, number, number];

/** 眼睛離雪地的高度（公尺）。 */
export const EYE = 1.6;

/** 這條路上其他的路燈：跟眼前這盞一樣高，一盞比一盞遠，稍微偏一點（路不是筆直的）。 */
export const FAR_LAMPS: V3[] = [
  [1.3, 39, 3.4],
  [2.2, 74, 3.4],
  [3.6, 112, 3.4],
  [0.5, -31, 3.4],
  [-0.4, -67, 3.4],
];

/** 更遠、更零星的光：看不出是窗戶還是什麼。位置、顏色、亮度（相對於路燈）。 */
export const FAR_LIGHTS: { at: V3; color: V3; power: number }[] = [
  { at: [-11, 29, 1.2], color: [1.0, 0.84, 0.62], power: 0.3 },
  { at: [17, 55, 3.8], color: [1.0, 0.88, 0.7], power: 0.35 },
  { at: [-34, 78, 2.5], color: [0.82, 0.9, 1.0], power: 0.5 },
  { at: [-24, -22, 1.5], color: [1.0, 0.84, 0.62], power: 0.3 },
  { at: [29, -48, 4.5], color: [1.0, 0.8, 0.55], power: 0.4 },
  { at: [-58, 12, 6], color: [1.0, 0.75, 0.5], power: 0.6 },
  { at: [64, 20, 5], color: [0.85, 0.92, 1.0], power: 0.5 },
];

/** 作品本體的雪，只多一件事：有雪地時，雪片落到地面就消失（不然會看到地面底下還在下雪）。 */
const patch = (src: string, from: string, to: string) => {
  if (!src.includes(from)) throw new Error(`習作三：找不到要換掉的那一行：${from}`);
  return src.replace(from, to);
};
export const SNOW_VERT = patch(
  patch(SNOW_VERT_SRC, 'uniform float uCount;', 'uniform float uCount;\nuniform float uFloor;'),
  '* edge * count;',
  '* edge * count * smoothstep(uFloor, uFloor + 0.15, P.z);',
);

const v3 = (v: readonly number[]) => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;

export const BACK_VERT = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPosition;
out vec2 vXY;
void main() {
  vXY = aPosition.xy;
  gl_Position = vec4(aPosition.xy, 0.0, 1.0);
}
`;

export const BACK_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform vec3 uR;
uniform vec3 uU;
uniform vec3 uG;
uniform vec2 uF;
uniform vec2 uRes;
uniform float uTime;
uniform float uSky;    // 0–1：天空的微光
uniform float uGround; // 0–1：雪地
uniform float uFar;    // 0–1：遠處的路燈（它們在雪地上的光）
uniform float uHaze;   // 0–1：雪量。雪越大，遠處越快被吃掉
in vec2 vXY;
out vec4 o;

const float EYE = ${EYE.toFixed(3)};
const vec3 LAMP = ${v3(LAMP)};
const vec3 LAMP_COLOR = ${v3(LAMP_COLOR)};
const vec3 LAMP_HOT = ${v3(LAMP_HOT)};
const int FAR_N = ${FAR_LAMPS.length};
const vec3 FAR[FAR_N] = vec3[FAR_N](${FAR_LAMPS.map(v3).join(', ')});
const float LAMP_E = 22.0; // 燈正下方的雪地有多亮

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
// 雪面很緩的起伏
// fine：腳邊才看得到的細小起伏，遠一點就收掉（不然斜著看會變成一條條橫紋）
float drifts(vec2 p, float fine) {
  p.x *= 0.7; // 被風吹過：順著一個方向拉長
  return 0.5 * vnoise(p * 0.6) + 0.2 * vnoise(p * 1.9 + 9.0) + 0.06 * fine * vnoise(p * 5.3 + 4.0);
}

// 原本的夜空：幾乎是黑的
vec3 skyDark(float el) {
  vec3 c2 = vec3(12.0, 13.0, 21.0) / 255.0; // 地平線
  vec3 c3 = vec3(15.0, 14.0, 23.0) / 255.0; // 往上 30°
  vec3 c4 = vec3(9.0, 10.0, 17.0) / 255.0;  // 正上方
  if (el < 30.0) return mix(c2, c3, max(el, 0.0) / 30.0);
  return mix(c3, c4, (el - 30.0) / 60.0);
}
// 下雪的城市夜空：低雲反射市區的光，暗暗的橘灰，接近地平線最亮。沒有雲的形狀
vec3 skyGlow(float el, float az) {
  vec3 hor = vec3(47.0, 36.0, 37.0) / 255.0;
  vec3 mid = vec3(33.0, 26.0, 30.0) / 255.0;
  vec3 zen = vec3(22.0, 18.0, 24.0) / 255.0;
  float e = max(el, 0.0);
  vec3 c = e < 25.0 ? mix(hor, mid, pow(e / 25.0, 0.7)) : mix(mid, zen, (e - 25.0) / 65.0);
  // 市區在某一邊：那邊的天亮一點、暖一點
  float city = 0.5 + 0.5 * cos(az - 0.7);
  return c * (0.82 + 0.3 * city) * mix(vec3(0.94, 0.98, 1.08), vec3(1.06, 1.0, 0.9), city);
}

// 一盞燈落在雪地上的光
float pool(vec3 P, vec3 lamp, vec3 n) {
  vec3 toL = lamp - P;
  float d2 = dot(toL, toL);
  float d = sqrt(d2);
  float cone = smoothstep(-0.25, 0.45, toL.z / d);
  return LAMP_E * max(dot(n, toL) / d, 0.0) / d2 * cone;
}

void main() {
  vec3 ray = normalize(uG + uR * (vXY.x / uF.x) + uU * (vXY.y / uF.y));
  float el = degrees(asin(clamp(ray.z, -1.0, 1.0)));
  float az = atan(ray.x, ray.y);

  // 地平線的顏色：天空和遠處的雪地都收到這裡，所以沒有一條線
  vec3 fog = mix(skyDark(0.0), skyGlow(0.0, az), uSky);
  vec3 col = mix(skyDark(el), skyGlow(el, az), uSky);

  if (ray.z < 0.0) {
    // 沒有地面時：往下越來越暗
    vec3 below = fog * mix(1.0, 0.28, smoothstep(0.0, 65.0, -el));

    float t = EYE / -ray.z;
    vec3 P = ray * t;
    // 一個像素在地面上蓋住多長：越遠越長，細節就要收掉
    float foot = t * t / (EYE * uF.y * uRes.y * 0.5);

    // 緩緩起伏的雪面：只影響明暗，遠處收平
    float eps = 0.12;
    float fine = exp(-t / 3.0);
    float h0 = drifts(P.xy, fine);
    vec2 grad = vec2(drifts(P.xy + vec2(eps, 0.0), fine) - h0, drifts(P.xy + vec2(0.0, eps), fine) - h0) / eps;
    vec3 n = normalize(vec3(-grad * 0.3 * exp(-t / 6.0), 1.0));

    float E = pool(P, LAMP, n);
    // 很遠的燈落在地上的光會細成一條線，所以只算近的幾盞
    for (int i = 0; i < FAR_N; i++) {
      E += uFar * 0.4 * smoothstep(62.0, 36.0, length(FAR[i].xy)) * pool(P, FAR[i], n);
    }

    // 雪面上零星的反光，慢慢地亮起又暗掉
    vec2 gp = P.xy * 90.0;
    vec2 cell = floor(gp);
    float hs = hash21(cell);
    float glint = 0.0;
    if (hs > 0.955) {
      float h2 = hash21(cell + 31.7);
      float tw = pow(max(sin(h2 * 6.2832 + uTime * (0.25 + 1.1 * hs * h2)), 0.0), 20.0);
      glint = tw * (0.3 + 0.7 * h2) * smoothstep(0.5, 0.12, length(fract(gp) - 0.5));
    }
    glint *= 1.0 - smoothstep(0.004, 0.016, foot);

    // 沒被燈照到的雪地：映著天空，幾乎跟天一樣亮、冷一點。這樣地平線不會變成一條線
    vec3 snow = dot(fog, vec3(0.3, 0.5, 0.2)) * vec3(0.86, 0.9, 1.02);
    // 被照到：亮的地方從橘色往白靠
    float soft = 1.0 - exp(-E * 1.5);
    snow += mix(LAMP_COLOR, LAMP_HOT, 0.3 + soft * 0.55) * soft;
    snow += LAMP_HOT * glint * soft * 2.2;

    // 遠處融進雪霧
    float reach = mix(70.0, 26.0, uHaze);
    vec3 ground = mix(fog, snow, exp(-t / reach));
    col = mix(below, ground, uGround);
  }
  o = vec4(col, 1.0);
}
`;

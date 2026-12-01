// 習作二的著色器。世界座標：x 向右、y 向前、z 向上，眼睛在原點，單位是公尺。
// 相機不走 p5 的矩陣，直接用三個軸（uR 右、uU 上、uG 視線）自己投影。

export const LAMP_POS: [number, number, number] = [0.8, 5.2, 3.36];
export const FENCE = { x: -2.5, y0: -14, y1: 46, top: -0.12, pitch: 0.13, picket: 0.08 };
export const CAR = { x: 1.25, y: -5.8 };
export const WINDOW_POS: [number, number, number] = [-7.6, 27.3, 2.05];
export const BOX_MIN: [number, number, number] = [-6, -7, -1.7];
export const BOX_SIZE: [number, number, number] = [12, 18, 8.7];

const v3 = (v: number[]) => `vec3(${v.map((n) => n.toFixed(3)).join(', ')})`;

const COMMON = /* glsl */ `
uniform vec3 uR;
uniform vec3 uU;
uniform vec3 uG;
uniform vec2 uF;

const vec3 LAMP = ${v3(LAMP_POS)};
const vec3 LAMP_C = vec3(1.0, 0.72, 0.42);
const vec3 FOG = vec3(0.055, 0.058, 0.090);

vec4 project(vec3 p) {
  float zc = dot(p, uG);
  float n = 0.1;
  float f = 300.0;
  return vec4(uF.x * dot(p, uR), uF.y * dot(p, uU), (zc * (f + n) - 2.0 * f * n) / (f - n), zc);
}
`;

// ── 夜空 ─────────────────────────────────────────────
export const SKY_VERT = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPosition;
out vec2 vXY;
void main() {
  vXY = aPosition.xy;
  gl_Position = vec4(aPosition.xy, 0.9999, 1.0);
}
`;

export const SKY_FRAG = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
in vec2 vXY;
out vec4 o;
void main() {
  vec3 ray = normalize(uG + uR * (vXY.x / uF.x) + uU * (vXY.y / uF.y));
  float el = degrees(asin(clamp(ray.z, -1.0, 1.0)));
  vec3 low = vec3(0.084, 0.080, 0.116);
  vec3 mid = vec3(0.060, 0.060, 0.096);
  vec3 top = vec3(0.036, 0.040, 0.068);
  vec3 c = FOG;
  c = mix(c, low, smoothstep(0.0, 10.0, el));
  c = mix(c, mid, smoothstep(10.0, 40.0, el));
  c = mix(c, top, smoothstep(40.0, 90.0, el));
  // 市中心那個方向的地平線微微偏暖
  float az = atan(ray.x, ray.y);
  c += vec3(0.022, 0.015, 0.010) * exp(-max(el, 0.0) / 12.0) * (0.5 + 0.5 * cos(az + 2.3));
  o = vec4(c, 1.0);
}
`;

// ── 場景：地面、柵欄、路燈、房子、車 ────────────────────
export const SCENE_VERT = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
in vec3 aPosition;
in vec3 aNormal;
in vec4 aVertexColor;
out vec3 vPos;
out vec3 vN;
out vec4 vCol;
void main() {
  vPos = aPosition;
  vN = aNormal;
  vCol = aVertexColor;
  gl_Position = project(aPosition);
}
`;

// 頂點顏色的 alpha 當作材質：0.2 自己發光、0.5 有光澤、0.75 雪、1 一般
export const SCENE_FRAG = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
uniform float uTime;
in vec3 vPos;
in vec3 vN;
in vec4 vCol;
out vec4 o;

const float FX = ${FENCE.x.toFixed(3)};
const float FY0 = ${FENCE.y0.toFixed(3)};
const float FY1 = ${FENCE.y1.toFixed(3)};
const float FTOP = ${FENCE.top.toFixed(3)};
const float PITCH = ${FENCE.pitch.toFixed(3)};
const float DUTY = ${(FENCE.picket / FENCE.pitch).toFixed(3)};
const vec2 CAR = vec2(${CAR.x.toFixed(3)}, ${CAR.y.toFixed(3)});
const vec3 WIN = vec3(-7.6, 26.6, 1.9);
// 照在東西表面上的燈色：比燈本身白一點，雪才像雪
const vec3 SURF_C = vec3(1.0, 0.87, 0.70);

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x),
             mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
}
// 一排等寬的板子，在寬度 w 的範圍裡平均遮住多少（避免遠處閃爍）
float stripes(float x, float duty, float w) {
  float a = x - w * 0.5;
  float b = x + w * 0.5;
  float ia = floor(a) * duty + min(fract(a), duty);
  float ib = floor(b) * duty + min(fract(b), duty);
  return (ib - ia) / w;
}
// 柵欄擋住路燈的影子：從這一點往燈看，視線穿過柵欄那個平面的位置有沒有板子
float fenceShadow(vec3 p) {
  if (p.x > FX - 0.06) return 0.0;
  float t = (FX - p.x) / (LAMP.x - p.x);
  vec3 q = p + (LAMP - p) * t;
  if (q.y < FY0 || q.y > FY1) return 0.0;
  float x = (q.y - FY0) / PITCH;
  float soft = 0.12 + 0.3 * (FX - p.x);
  float cover = stripes(x, DUTY, max(fwidth(x), soft));
  float rails = (1.0 - smoothstep(0.03, 0.06, abs(q.z - (FTOP - 0.2)))) +
                (1.0 - smoothstep(0.03, 0.06, abs(q.z - (FTOP - 0.85))));
  cover = max(cover, min(1.0, rails));
  return cover * (1.0 - smoothstep(FTOP - 0.04, FTOP + 0.04, q.z));
}

void main() {
  float mat = vCol.a;
  vec3 alb = vCol.rgb;
  float dist = length(vPos);
  float fog = 1.0 - exp(-dist / 42.0);

  if (mat < 0.3) {
    o = vec4(mix(alb, FOG, fog * 0.7), 1.0);
    return;
  }

  bool snow = mat > 0.6 && mat < 0.9;
  vec3 n = normalize(vN);
  if (snow) {
    // 雪面細小的起伏
    vec2 q = vPos.xy * 22.0;
    float e = 0.15;
    vec2 g = vec2(vnoise(q + vec2(e, 0.0)) - vnoise(q - vec2(e, 0.0)),
                  vnoise(q + vec2(0.0, e)) - vnoise(q - vec2(0.0, e)));
    n = normalize(n + vec3(g, 0.0) * 0.3 * exp(-dist / 6.0) * step(0.5, n.z));
  }

  // 路燈：只照亮它下方
  vec3 toL = LAMP - vPos;
  float d2 = dot(toL, toL);
  vec3 l = toL / sqrt(d2);
  // 燈罩讓光集中在正下方，越斜越弱
  float beam = smoothstep(-0.1, 0.1, l.z) * (0.35 + 0.65 * pow(max(l.z, 0.0), 1.5));
  // 近處很亮、掉得快；另外有一層很淡但照得遠的光，身後的車才看得見
  float lampI = beam * (2.4 / (1.0 + d2 / 10.0) + 0.5 / (1.0 + d2 / 200.0));
  float ndl = dot(n, l);
  float diff = snow ? clamp((ndl + 0.3) / 1.3, 0.0, 1.0) : max(ndl, 0.0);
  float shade = 1.0 - 0.88 * fenceShadow(vPos);
  // 車底下是暗的
  if (snow && vPos.z < -1.2) {
    vec2 c = abs(vPos.xy - CAR) - vec2(0.75, 1.85);
    shade *= mix(0.1, 1.0, smoothstep(0.0, 0.5, max(c.x, c.y)));
  }
  vec3 c = alb * SURF_C * lampI * diff * shade;

  // 遠處那扇窗的光
  vec3 toW = WIN - vPos;
  float w2 = dot(toW, toW);
  c += alb * vec3(1.0, 0.70, 0.40) * (1.1 / (1.0 + w2 / 6.0)) * max(dot(n, toW / sqrt(w2)), 0.0);

  // 夜空本身的一點點光
  c += alb * vec3(0.030, 0.034, 0.056) * (0.55 + 0.45 * n.z) * mix(0.5, 1.0, shade);

  vec3 v = normalize(-vPos);
  if (mat < 0.6) {
    // 車身、玻璃：路燈的反光
    vec3 h = normalize(l + v);
    c += LAMP_C * lampI * pow(max(dot(n, h), 0.0), 70.0) * 0.7;
  }
  if (snow) {
    // 雪面上零星的閃光
    vec2 g = vPos.xy * 70.0;
    float h = hash21(floor(g));
    float tw = 0.5 + 0.5 * sin(uTime * (0.6 + h * 3.0) + h * 90.0);
    float sp = smoothstep(0.992, 1.0, h) * tw * tw;
    sp *= exp(-dist / 7.0) * (1.0 - smoothstep(0.25, 0.5, length(fract(g) - 0.5)));
    c += vec3(1.0, 0.94, 0.82) * lampI * shade * sp * 2.0;
  }

  // 把暗部提亮一點：手機在亮的房間裡，太暗的地方會整片看不見
  c = pow(c, vec3(0.85));
  o = vec4(mix(c, FOG, fog), 1.0);
}
`;

// ── 光暈：面向相機的圓 ─────────────────────────────────
export const GLOW_VERT = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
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
  float k = 1.0 - r;
  float f = k * k * (0.12 + 0.88 * exp(-r * r * 12.0));
  o = vec4(uColor * uAlpha * f, 0.0);
}
`;

// ── 雪：每一片是一個面向相機的小方塊，位置在顯示卡上算 ─────────
export const SNOW_VERT = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
in vec3 aPosition;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uDrift;
uniform vec3 uDriftPrev;
out vec2 vLocal;
out float vHalf;
out float vLen;
out float vAlpha;
out float vBlur;
out float vBoost;
out vec3 vTint;

const vec3 BOX_MIN = ${v3(BOX_MIN)};
const vec3 BOX_SIZE = ${v3(BOX_SIZE)};
const float AMBIENT = 0.045;
const float FOCUS = 6.0;
const float APERTURE = 0.015;
const float SHUTTER = 1.0 / 48.0;
const vec3 COLD = vec3(0.588, 0.675, 0.831);
const vec3 WARM = vec3(1.0, 0.784, 0.510);
const vec3 HOT = vec3(1.0, 0.910, 0.769);

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float rnd(uint i, uint k) {
  return float(pcg(i * 11u + k) >> 8u) / 16777216.0;
}

// 一片雪在時間 t 的位置：整片的風、每片自己的落速和打轉、空氣裡的渦
vec3 flakeAt(vec3 p0, float s, float q, float t, vec3 drift) {
  vec3 b = p0 * BOX_SIZE;
  vec3 p = b;
  p.xy += drift.xy * (0.75 + 0.5 * s);
  p.z -= (0.5 + 0.45 * q) * t;
  float w = 1.2 + 2.2 * s;
  float ph = t * w + s * 50.0;
  p.xy += ((0.15 + 0.3 * q) / w) * vec2(cos(ph), sin(ph));
  p.x += 0.55 * sin(b.z * 0.9 + t * 0.45 + b.y * 0.5);
  p.y += 0.55 * cos(b.z * 0.8 - t * 0.38 + b.x * 0.5);
  p.z += 0.2 * sin(b.x * 0.7 + b.y * 0.6 + t * 0.5);
  return mod(p, BOX_SIZE) + BOX_MIN;
}

void main() {
  uint id = uint(gl_InstanceID);
  vec3 p0 = vec3(rnd(id, 0u), rnd(id, 1u), rnd(id, 2u));
  float s = rnd(id, 3u);
  float q = rnd(id, 4u);
  vec3 P = flakeAt(p0, s, q, uTime, uDrift);

  vLocal = vec2(0.0);
  vHalf = 1.0;
  vLen = 0.0;
  vAlpha = 0.0;
  vBlur = 0.0;
  vBoost = 0.0;
  vTint = vec3(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

  float zc = dot(P, uG);
  if (zc < 0.25) return;

  float fpx = uF.y * uRes.y * 0.5;
  float k = fpx / zc;
  vec2 c = vec2(dot(P, uR), dot(P, uU)) * k;
  float rTrue = (0.005 + 0.007 * q) * k;
  float r = max(0.7, rTrue);
  float coc = abs(1.0 / zc - 1.0 / FOCUS) * APERTURE * fpx;
  float R = r + coc;
  float blur = coc / R;

  // 光：只有燈下面那一塊空間是亮的
  vec3 toF = P - LAMP;
  float d2 = dot(toF, toF);
  float dl = sqrt(d2);
  float cone = smoothstep(-0.25, 0.45, -toF.z / dl);
  float lamp = 0.0;
  if (cone > 0.0) {
    // 雪在你和燈之間時特別亮
    float toward = -dot(toF, P) / (dl * length(P));
    float phase = 1.0 + (toward > 0.0 ? 1.6 * toward * toward * toward : 0.0);
    // 雪片翻轉：微微閃動，偶爾閃一下
    float twinkle = 0.72 + 0.28 * sin(uTime * (3.0 + s * 9.0) + s * 40.0);
    float gl = sin(uTime * (1.5 + q * 4.0) + s * 100.0);
    float glint = gl > 0.96 ? 1.0 + (gl - 0.96) * 40.0 : 1.0;
    lamp = 3.0 * cone / (1.0 + d2 / 12.96) * phase * twinkle * glint;
  }
  // 箱子的邊界（雪片從另一邊繞回來的地方）和地面附近淡出
  vec3 e = min(P - BOX_MIN, BOX_MIN + BOX_SIZE - P);
  float edge = smoothstep(0.0, 0.9, min(e.x, e.y)) * smoothstep(0.0, 0.45, e.z);
  float alpha = (AMBIENT + lamp)
    * exp(-zc / 16.0)
    * min(1.0, (zc - 0.25) / 0.35)
    * pow(r / R, 0.9)
    * edge;
  if (rTrue < 0.7) alpha *= (rTrue / 0.7) * (rTrue / 0.7);
  if (alpha < 0.004) return;

  // 短線：這片雪在快門時間裡走的路
  vec2 sv = vec2(0.0);
  if (blur < 0.3) {
    vec3 Pb = flakeAt(p0, s, q, uTime - SHUTTER, uDriftPrev);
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
  float boost = max(alpha - 1.0, 0.0);
  float grow = boost > 0.0 ? 3.2 : 1.0;

  vec2 local = aPosition.xy * vec2(halfSize * grow + L * 0.5, halfSize * grow);
  vec2 px = c + dir * local.x + vec2(-dir.y, dir.x) * local.y;

  float warmth = 0.8 * (lamp / (lamp + AMBIENT)) + 0.2 * clamp(lamp - 0.7, 0.0, 1.0);
  vTint = warmth < 0.8 ? mix(COLD, WARM, warmth / 0.8) : mix(WARM, HOT, (warmth - 0.8) / 0.2);
  vLocal = local;
  vHalf = halfSize;
  vLen = L;
  vAlpha = min(alpha, 1.0);
  vBlur = blur;
  vBoost = min(0.5, boost * 0.22);
  float n = 0.1;
  float f = 300.0;
  gl_Position = vec4(px / (uRes * 0.5) * zc, (zc * (f + n) - 2.0 * f * n) / (f - n), zc);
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
    // 對到焦是一個點，失焦是一個邊緣稍亮的圓盤
    float sharp = exp(-d * d / 0.18) * (1.0 - smoothstep(0.75, 1.0, d));
    float soft = 0.8 * exp(-d * d / 0.52) * (1.0 - smoothstep(0.8, 1.0, d));
    float disc = (0.5 + 0.22 * smoothstep(0.7, 0.88, d)) * (1.0 - smoothstep(0.9, 1.0, d));
    a = mix(mix(sharp, soft, smoothstep(0.25, 0.35, vBlur)), disc, smoothstep(0.6, 0.7, vBlur));
  }
  vec3 c = vTint * (vAlpha * a);
  if (vBoost > 0.0) {
    // 特別亮的幾片：多一圈光暈
    float h = d / 3.2;
    c += vec3(1.0, 0.910, 0.769) * vBoost * 0.8 * exp(-h * h / 0.52) * (1.0 - smoothstep(0.8, 1.0, h));
  }
  if (c.r + c.g + c.b < 0.002) discard;
  o = vec4(c, 0.0);
}
`;

// ── 最後：四角壓暗、顆粒 ───────────────────────────────
export const POST_VERT = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPosition;
out vec2 vXY;
void main() {
  vXY = aPosition.xy;
  gl_Position = vec4(aPosition.xy, -0.999, 1.0);
}
`;

export const POST_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vXY;
uniform vec2 uRes;
uniform float uTime;
uniform float uGrain;
out vec4 o;
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
void main() {
  if (uGrain > 0.5) {
    // 顆粒：暗的漸層在手機上會出現一圈一圈的色階，顆粒把它打散（用相加）
    float n = hash21(gl_FragCoord.xy + fract(uTime) * 91.7);
    o = vec4(vec3(n * 0.02), 0.0);
  } else {
    // 四角壓暗（用相乘）
    float r = length(vXY * uRes) / length(uRes);
    o = vec4(vec3(1.0 - 0.5 * smoothstep(0.45, 1.0, r)), 1.0);
  }
}
`;

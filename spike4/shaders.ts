// 習作四的著色器。世界座標：x 向右、y 向前（往盒子裡）、z 向上，盒子中心在原點，單位隨意（照片高 1）。
// 相機自己算：每一格把眼睛位置 uEye、視線三軸（uR 右、uU 上、uG 前）、焦距 uF 傳進來。
// 半透明一律用「網點」：依透明度丟掉一部分像素，這樣可以開深度測試、不用排序，也順便有顆粒感。

const COMMON = /* glsl */ `
uniform vec3 uEye;
uniform vec3 uR;
uniform vec3 uU;
uniform vec3 uG;
uniform vec2 uF;

vec4 project(vec3 p) {
  vec3 d = p - uEye;
  float zc = dot(d, uG);
  const float N = 0.05;
  const float F = 20.0;
  return vec4(uF.x * dot(d, uR), uF.y * dot(d, uU), ((zc - N) / (F - N) * 2.0 - 1.0) * zc, zc);
}

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float rnd(uint i, uint k) {
  return float(pcg(i * 13u + k) >> 8u) / 16777216.0;
}
float h2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
// 超出盒子的就反射回來：散開的東西永遠關在盒子裡
vec3 fold(vec3 p, vec3 b) {
  vec3 q = mod(p + b, 4.0 * b);
  return b - abs(q - 2.0 * b);
}
`;

const DITHER = /* glsl */ `
uniform float uFrame;
// 每一格換一組網點，畫面上就是細細的顆粒在動
float dither() {
  vec2 p = gl_FragCoord.xy + vec2(47.0, 17.0) * mod(uFrame, 64.0);
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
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

// ── 背景：很淺的灰綠白，中間稍亮 ─────────────────────────
export const BG_VERT = FULLSCREEN_VERT;
export const BG_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vXY;
out vec4 o;
uniform vec2 uRes;
uniform float uLift;
void main() {
  vec2 q = vXY * vec2(uRes.x / uRes.y, 1.0);
  float v = 1.0 - 0.07 * dot(q, q) * 0.5;
  vec3 base = vec3(0.866, 0.882, 0.874);
  o = vec4(base * v + uLift, 1.0);
}
`;

// ── 照片：每個像素是一顆點。同一批點在 A、B 兩張圖之間重組 ──────
// 每顆點同時知道自己在 A 的位置、顏色，和在 B 的位置、顏色。
// uMix 0 = 全部在 A，1 = 全部在 B。每顆點各自在不同的時候起飛（一塊一塊、先後錯開），
// 飛在空中時像雪景球裡被攪起的雪：往上、繞著中心轉一點、褪成接近白，再落到 B。
const PICTURE = /* glsl */ `
uniform sampler2D uImg__;
uniform sampler2D uDepth__;
uniform vec2 uGrid__;
uniform vec2 uPhoto__;
uniform vec4 uCard__;
uniform float uCut__;
uniform float uSat__;
`;
export const PHOTO_VERT = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
in vec3 aPosition;
${PICTURE.replaceAll('__', 'A')}
${PICTURE.replaceAll('__', 'B')}
uniform vec3 uBox;
uniform float uDepthAmt;
uniform float uMix;
uniform float uTime;
uniform float uSizeA;
uniform float uSizeB;
out vec2 vL;
out vec3 vCol;
out float vA;

struct Pt {
  vec3 P;
  vec3 c;
  float on;
};

// 這顆點在一張圖上的位置和顏色。on = 0：這張圖上沒有它（被拿掉的白、卡片的位置、或這張圖用不到這麼多點）
Pt pointOf(int idx, sampler2D img, sampler2D dep, vec2 grid, vec2 photo, vec4 card, float cut, float satDepth,
           float j0, float j1, float r2) {
  Pt o;
  int gw = int(grid.x);
  if (idx >= gw * int(grid.y)) {
    o.P = (vec3(j0, j1, r2) * 2.0 - 1.0) * uBox * 0.9;
    o.c = vec3(0.97);
    o.on = 0.0;
    return o;
  }
  vec2 uv = (vec2(float(idx % gw), float(idx / gw)) + vec2(j0, j1)) / grid;
  vec3 c = texture(img, uv).rgb;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  float mx = max(c.r, max(c.g, c.b));
  float sat = mx > 0.0 ? (mx - min(c.r, min(c.g, c.b))) / mx : 0.0;
  float white = smoothstep(cut - 0.08, cut, lum) * (1.0 - smoothstep(0.06, 0.18, sat));
  bool inCard = uv.x > card.x && uv.x < card.z && uv.y > card.y && uv.y < card.w;
  o.on = (inCard || r2 < white) ? 0.0 : 1.0;

  // 假的深度：越下面越近；有顏色的地方往前；上半部霧白的地方往後
  vec3 cd = texture(dep, uv).rgb;
  float lumD = dot(cd, vec3(0.299, 0.587, 0.114));
  float mxD = max(cd.r, max(cd.g, cd.b));
  float satD = mxD > 0.0 ? (mxD - min(cd.r, min(cd.g, cd.b))) / mxD : 0.0;
  float d = 0.12 + 0.6 * smoothstep(0.3, 1.0, uv.y);
  d += satDepth * smoothstep(0.15, 0.6, satD) * (1.0 - smoothstep(0.66, 0.8, uv.y));
  d -= 0.15 * (1.0 - satD) * smoothstep(0.75, 0.95, lumD) * (1.0 - smoothstep(0.45, 0.6, uv.y));
  d += 0.06 * (lum - 0.5);
  o.P = vec3((uv.x - 0.5) * photo.x, (0.5 - d) * uDepthAmt, (0.5 - uv.y) * photo.y);
  o.c = c;
  return o;
}

void main() {
  vL = vec2(0.0);
  vCol = vec3(0.0);
  vA = 0.0;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

  int idx = gl_InstanceID;
  uint id = uint(idx);
  float r0 = rnd(id, 0u), r1 = rnd(id, 1u), r2 = rnd(id, 2u), r3 = rnd(id, 3u), r4 = rnd(id, 4u);
  Pt A = pointOf(idx, uImgA, uDepthA, uGridA, uPhotoA, uCardA, uCutA, uSatA, r0, r1, r2);
  Pt B = pointOf(idx, uImgB, uDepthB, uGridB, uPhotoB, uCardB, uCutB, uSatB, r0, r1, r2);

  // 什麼時候起飛：一塊一塊（雜訊），塊裡再稍微錯開
  vec2 q = vec2(float(idx % int(uGridA.x)), float(idx / int(uGridA.x))) / uGridA;
  float th = 0.75 * smoothstep(0.25, 0.75, vnoise(q * 3.2 + 7.0)) + 0.25 * r3;
  const float SPREAD = 0.55; // 最早和最晚起飛的差多少；剩下的是每顆點自己飛的時間
  float p = clamp((uMix - th * SPREAD) / (1.0 - SPREAD), 0.0, 1.0);
  float f = sin(3.14159265 * p); // 在空中的程度：起飛和落地時是 0，正中間是 1

  vec3 P = mix(A.P, B.P, smoothstep(0.2, 0.8, p));
  // 雪景球裡被攪起來：繞著垂直軸轉一點、往上揚、在空中打轉
  float ang = f * (0.6 + 2.4 * (r4 - 0.5));
  float cs = cos(ang);
  float sn = sin(ang);
  P.xy = vec2(cs * P.x - sn * P.y, sn * P.x + cs * P.y);
  float tt = uTime * 0.35 + r1 * 6.2831;
  vec3 swirl = vec3(sin(tt * 1.3 + P.z * 4.0), cos(tt * 1.1 + P.x * 4.0), sin(tt * 0.9 + P.y * 5.0));
  P += f * (vec3(0.0, 0.0, 0.1 + 0.22 * r2) + 0.07 * swirl);
  P = fold(P, uBox * 0.97);

  float on = mix(A.on, B.on, smoothstep(0.3, 0.7, p));
  vec3 c = mix(A.c, B.c, smoothstep(0.35, 0.65, p));
  // 在空中的點褪成接近白，但留一點原本的顏色
  vCol = mix(c, vec3(0.97, 0.975, 0.975), f * mix(0.2, 0.8, r2));
  vA = on * (1.0 - f * (0.3 + 0.6 * r1));
  if (vA <= 0.0) return;
  float s = mix(uSizeA, uSizeB, smoothstep(0.2, 0.8, p)) * mix(1.0, 0.6, f) * (0.8 + 0.4 * r0);
  vL = aPosition.xy;
  gl_Position = project(P + (uR * aPosition.x + uU * aPosition.y) * s);
}
`;

export const PHOTO_FRAG = /* glsl */ `#version 300 es
precision highp float;
${DITHER}
in vec2 vL;
in vec3 vCol;
in float vA;
out vec4 o;
void main() {
  float r = length(vL);
  if (r > 1.0) discard;
  if (vA * (1.0 - smoothstep(0.75, 1.0, r)) < dither()) discard;
  o = vec4(vCol, 1.0);
}
`;

// ── 卡片：清楚的一張紙，比樹晚散、比樹早回來 ───────────────
export const CARD_VERT = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
in vec3 aPosition;
uniform vec4 uCard;
uniform vec2 uPhoto;
uniform float uDepthAmt;
out vec2 vUV;
void main() {
  vec2 t = aPosition.xy * 0.5 + 0.5;
  vUV = vec2(mix(uCard.x, uCard.z, t.x), mix(uCard.w, uCard.y, t.y));
  vec3 P = vec3((vUV.x - 0.5) * uPhoto.x, (0.5 - 0.86) * uDepthAmt, (0.5 - vUV.y) * uPhoto.y);
  gl_Position = project(P);
}
`;

export const CARD_FRAG = /* glsl */ `#version 300 es
precision highp float;
${DITHER}
float h2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
in vec2 vUV;
uniform sampler2D uFull;
uniform float uVis;
out vec4 o;
void main() {
  float n = 0.6 * vnoise(vUV * 60.0) + 0.4 * vnoise(vUV * 9.0);
  // uVis 1 = 整張在，0 = 整張不在；中間是一塊一塊地缺
  float a = clamp(((1.0 - uVis) - (0.05 + 0.9 * n)) / 0.08 + 0.5, 0.0, 1.0);
  if (a > dither()) discard;
  o = vec4(texture(uFull, vUV).rgb, 1.0);
}
`;

// ── 盒子裡的雪：雪景球，搖一下會揚起來 ─────────────────────
export const SNOW_VERT = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
in vec3 aPosition;
uniform vec3 uBox;
uniform float uTime;
uniform float uFall;
uniform float uStir;
uniform float uCount;
out vec2 vL;
out float vA;
void main() {
  vL = vec2(0.0);
  vA = 0.0;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (float(gl_InstanceID) >= uCount) return;

  uint id = uint(gl_InstanceID);
  float r0 = rnd(id, 0u), r1 = rnd(id, 1u), r2 = rnd(id, 2u), r3 = rnd(id, 3u), r4 = rnd(id, 4u);
  vec3 b = uBox * 0.96;
  vec3 p0 = (vec3(r0, r1, r2) * 2.0 - 1.0) * b;
  float sp = 0.55 + 0.45 * r3;
  vec3 P = p0;
  P.z = mod(p0.z + b.z - uFall * sp, 2.0 * b.z) - b.z;
  float tt = uTime * (0.35 + 0.3 * r4) + r3 * 6.2831;
  P.xy += 0.035 * vec2(sin(tt), cos(tt * 0.8));
  // 搖過之後的亂流
  vec3 q = p0 * 4.0 + uTime * vec3(0.9, 0.7, 1.1);
  P += uStir * 0.35 * vec3(sin(q.y + q.z), sin(q.z * 1.3 + q.x), 0.6 * sin(q.x * 0.9 + q.y));
  P = fold(P, b);

  // 碰到上下邊時淡出，繞回去時不會跳
  vA = smoothstep(-b.z, -b.z + 0.06, P.z) * (1.0 - smoothstep(b.z - 0.06, b.z, P.z));
  float s = 0.0016 + 0.0024 * r4;
  vL = aPosition.xy;
  gl_Position = project(P + (uR * aPosition.x + uU * aPosition.y) * s);
}
`;

export const SNOW_FRAG = /* glsl */ `#version 300 es
precision highp float;
${DITHER}
in vec2 vL;
in float vA;
out vec4 o;
void main() {
  float r = length(vL);
  if (r > 1.0) discard;
  if (vA * (1.0 - smoothstep(0.35, 1.0, r)) < dither()) discard;
  o = vec4(1.0, 1.0, 1.0, 1.0);
}
`;

// ── 壓克力盒的一面：細亮的邊、很淡的面、斜看時反光 ─────────
export const FACE_VERT = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
in vec3 aPosition;
uniform vec3 uC;
uniform vec3 uE1;
uniform vec3 uE2;
out vec2 vXY;
out vec3 vP;
void main() {
  vXY = aPosition.xy;
  vP = uC + uE1 * aPosition.x + uE2 * aPosition.y;
  gl_Position = project(vP);
}
`;

export const FACE_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vXY;
in vec3 vP;
uniform vec3 uE1;
uniform vec3 uE2;
uniform vec3 uEye;
uniform vec3 uN;
uniform float uAlpha;
out vec4 o;
void main() {
  vec2 len = vec2(length(uE1), length(uE2));
  vec2 dEdge = (1.0 - abs(vXY)) * len;
  float d = min(dEdge.x, dEdge.y);
  float aa = fwidth(d);
  float edge = 1.0 - smoothstep(0.0015, 0.0015 + aa * 1.5, d);
  float inner = 1.0 - smoothstep(0.004, 0.004 + aa * 1.5, abs(d - 0.012));
  vec3 v = normalize(vP - uEye);
  float fres = pow(1.0 - abs(dot(v, uN)), 3.0);
  // 一道斜斜的反光
  float sheen = smoothstep(0.25, 0.0, abs(vXY.x * 0.6 + vXY.y * 0.8 - 0.25)) * 0.5;
  float a = 0.05 + 0.25 * fres + 0.08 * sheen + 0.55 * edge + 0.12 * inner;
  // p5 的 BLEND 是預乘透明度：顏色要先乘上 a
  float k = a * uAlpha;
  o = vec4(vec3(k), k);
}
`;

// ── 最後：一層很淡的顆粒 ───────────────────────────────────
export const GRAIN_VERT = FULLSCREEN_VERT;
export const GRAIN_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform float uFrame;
out vec4 o;
float h(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
void main() {
  float n = h(gl_FragCoord.xy + mod(uFrame, 97.0) * 7.31);
  o = vec4(vec3(n) * 0.045, 0.045);
}
`;

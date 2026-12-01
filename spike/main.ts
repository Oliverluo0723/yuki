// 用完就丟的習作：同一個夜晚、同一盞路燈，兩種畫法。
//   甲：雪照現在的平面落法（src/snow/field.ts），只加上光、暗處和霧。
//   乙：雪在立體空間裡，手機是窗，轉向哪裡就看到哪裡。
// 不進作品本體，沒有測試。
import p5 from 'p5';
import { requestOrientation } from '../src/input/orientation';
import { keepAwake } from '../src/input/wakeLock';
import { noise1 } from '../src/noise1';
import { createField, type Flake, flakeRadius, isNear, stepField } from '../src/snow/field';

type V3 = [number, number, number];
type RGB = [number, number, number];

const RAD = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (v: V3) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  v[0] /= l;
  v[1] /= l;
  v[2] /= l;
};

const params = new URLSearchParams(location.search);
const coarse = window.matchMedia('(pointer: coarse)').matches;
// 在電腦上檢查直式畫面用：?w=430
const viewW = () => Number(params.get('w')) || window.innerWidth;

// ── 模式 ─────────────────────────────────────────────
let mode: 'flat' | 'space' = params.get('m') === 'a' ? 'flat' : 'space';
const modeButton = document.getElementById('mode') as HTMLButtonElement;
const showMode = () => {
  modeButton.textContent = mode === 'flat' ? '甲　只加光' : '乙　光＋立體';
};
showMode();
modeButton.addEventListener('click', (e) => {
  e.stopPropagation();
  mode = mode === 'flat' ? 'space' : 'flat';
  showMode();
});

// ── 視線：手機姿態（或滑鼠）→ 相機的三個軸 ────────────────
// 世界座標：x 向右、y 向前（一開始面對的方向）、z 向上。眼睛在原點。
const cam = { r: [1, 0, 0] as V3, u: [0, 0, 1] as V3, g: [0, 1, 0] as V3 };
let sensor: { a: number; b: number; g: number } | null = null;
let yaw0: number | null = null;
const mouse = { x: 0.5, y: 0.5 };
const forced =
  params.has('pitch') || params.has('yaw')
    ? { pitch: Number(params.get('pitch') ?? 0), yaw: Number(params.get('yaw') ?? 0) }
    : null;

const HOLD = 22;

function fromYawPitch(yawDeg: number, pitchDeg: number): { g: V3; u: V3 } {
  const yaw = yawDeg * RAD;
  const pitch = clamp(pitchDeg, -88, 88) * RAD;
  const g: V3 = [
    Math.sin(yaw) * Math.cos(pitch),
    Math.cos(yaw) * Math.cos(pitch),
    Math.sin(pitch),
  ];
  const r: V3 = [Math.cos(yaw), -Math.sin(yaw), 0];
  return { g, u: cross(r, g) };
}

function targetView(): { g: V3; u: V3 } {
  if (forced) return fromYawPitch(forced.yaw, forced.pitch);
  if (!sensor) return fromYawPitch((mouse.x - 0.5) * 150, (0.5 - mouse.y) * 160);

  // W3C 的旋轉矩陣 R = Rz(alpha) Rx(beta) Ry(gamma)；每一欄是裝置的一個軸在地面座標裡的方向
  const a = sensor.a * RAD;
  const b = sensor.b * RAD;
  const c = sensor.g * RAD;
  const cA = Math.cos(a);
  const sA = Math.sin(a);
  const cB = Math.cos(b);
  const sB = Math.sin(b);
  const cG = Math.cos(c);
  const sG = Math.sin(c);
  const dx: V3 = [cA * cG - sA * sB * sG, cG * sA + cA * sB * sG, -cB * sG];
  const dy: V3 = [-cB * sA, cA * cB, sB];
  const dz: V3 = [cG * sA * sB + cA * sG, sA * sG - cA * cG * sB, cB * cG];
  // 螢幕自動旋轉
  const t = (screen.orientation?.angle ?? 0) * RAD;
  const u: V3 = [
    Math.sin(t) * dx[0] + Math.cos(t) * dy[0],
    Math.sin(t) * dx[1] + Math.cos(t) * dy[1],
    Math.sin(t) * dx[2] + Math.cos(t) * dy[2],
  ];
  // 視線從手機背面出去
  const g: V3 = [-dz[0], -dz[1], -dz[2]];
  // 第一次讀到資料（或點畫面重設）時，把當下面對的方向當成「前」，路燈就在前面
  if (yaw0 === null) yaw0 = Math.atan2(g[0] + u[0], g[1] + u[1]);
  const cs = Math.cos(yaw0);
  const sn = Math.sin(yaw0);
  const turn = (v: V3): V3 => [v[0] * cs - v[1] * sn, v[0] * sn + v[1] * cs, v[2]];
  const g1 = turn(g);
  const u1 = turn(u);
  // 一般拿手機時螢幕會往後仰二十幾度；把那個姿勢當成平視，不然看到的都是腳邊
  const co = Math.cos(HOLD * RAD);
  const si = Math.sin(HOLD * RAD);
  return {
    g: [g1[0] * co + u1[0] * si, g1[1] * co + u1[1] * si, g1[2] * co + u1[2] * si],
    u: [u1[0] * co - g1[0] * si, u1[1] * co - g1[1] * si, u1[2] * co - g1[2] * si],
  };
}

function stepCamera(dt: number): void {
  const t = targetView();
  const k = 1 - Math.exp(-dt / 0.08);
  for (let i = 0; i < 3; i++) {
    cam.g[i] += (t.g[i] - cam.g[i]) * k;
    cam.u[i] += (t.u[i] - cam.u[i]) * k;
  }
  normalize(cam.g);
  const d = cam.u[0] * cam.g[0] + cam.u[1] * cam.g[1] + cam.u[2] * cam.g[2];
  for (let i = 0; i < 3; i++) cam.u[i] -= cam.g[i] * d;
  normalize(cam.u);
  cam.r = cross(cam.g, cam.u);
}

window.addEventListener('pointermove', (e) => {
  mouse.x = e.clientX / window.innerWidth;
  mouse.y = e.clientY / window.innerHeight;
});

const entry = document.getElementById('entry') as HTMLElement;
entry.addEventListener('click', () => {
  // iPhone：必須在這一下點擊裡直接請求
  requestOrientation().then((result) => {
    if (result !== 'granted') return;
    window.addEventListener('deviceorientation', (e) => {
      if (e.beta === null || e.gamma === null) return;
      sensor = { a: e.alpha ?? 0, b: e.beta, g: e.gamma };
    });
  });
  keepAwake();
  entry.classList.add('leaving');
  // 之後點畫面：把現在面對的方向重新當成「前」
  document.getElementById('stage')?.addEventListener('click', () => {
    yaw0 = null;
  });
});

// ── 小圖：三種焦距 × 幾種冷暖 ────────────────────────────
const TINTS = 6;
const COLD: RGB = [150, 172, 212]; // 沒被燈照到：夜裡的藍灰
const WARM: RGB = [255, 200, 130]; // 被燈照到：鈉燈的暖色
const HOT: RGB = [255, 232, 196]; // 很靠近燈：幾乎白
const LAMP: RGB = [255, 178, 96];

/** 0 = 冷（沒被照到）… 0.8 = 金色 … 1 = 很亮、接近白 */
const warmthOf = (lamp: number, amb: number) =>
  0.8 * (lamp / (lamp + amb)) + 0.2 * clamp(lamp - 0.7, 0, 1);

function tintColor(i: number): RGB {
  const t = i / (TINTS - 1);
  return t < 0.8 ? mixRGB(COLD, WARM, t / 0.8) : mixRGB(WARM, HOT, (t - 0.8) / 0.2);
}

// 每一種的透明度曲線：[離中心的比例, 透明度]
const PROFILES: [number, number][][] = [
  // 對到焦：一個點，邊緣很快淡掉
  [
    [0, 1],
    [0.2, 0.9],
    [0.45, 0.35],
    [0.75, 0.08],
    [1, 0],
  ],
  // 有點失焦
  [
    [0, 0.8],
    [0.45, 0.6],
    [0.8, 0.2],
    [1, 0],
  ],
  // 完全失焦：一個圓盤，邊緣稍亮
  [
    [0, 0.5],
    [0.7, 0.55],
    [0.88, 0.72],
    [0.96, 0.3],
    [1, 0],
  ],
];
// 畫的時候要比「半徑」大多少，才裝得下柔邊
const SPREAD = [2.1, 1.6, 1.12];
const SPRITE = 64;

function makeSprites(): HTMLCanvasElement[][] {
  return PROFILES.map((profile) =>
    Array.from({ length: TINTS }, (_, i) => {
      const cv = document.createElement('canvas');
      cv.width = SPRITE;
      cv.height = SPRITE;
      const c = cv.getContext('2d') as CanvasRenderingContext2D;
      const h = SPRITE / 2;
      const grad = c.createRadialGradient(h, h, 0, h, h, h);
      const col = tintColor(i);
      for (const [at, alpha] of profile) grad.addColorStop(at, rgba(col, alpha));
      c.fillStyle = grad;
      c.fillRect(0, 0, SPRITE, SPRITE);
      return cv;
    }),
  );
}

function makeGrain(): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const c = cv.getContext('2d') as CanvasRenderingContext2D;
  const img = c.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() < 0.5 ? 0 : 255;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = Math.random() * 255;
  }
  c.putImageData(img, 0, 0);
  return cv;
}

// ── 夜空：依仰角給顏色 ─────────────────────────────────
const SKY: [number, RGB][] = [
  [-90, [3, 4, 7]],
  [-25, [6, 7, 12]],
  [0, [12, 13, 21]],
  [30, [15, 14, 23]],
  [90, [9, 10, 17]],
];

function skyColor(elDeg: number): RGB {
  for (let i = 1; i < SKY.length; i++) {
    if (elDeg <= SKY[i][0]) {
      const [e0, c0] = SKY[i - 1];
      const [e1, c1] = SKY[i];
      return mixRGB(c0, c1, clamp((elDeg - e0) / (e1 - e0), 0, 1));
    }
  }
  return SKY[SKY.length - 1][1];
}

// ── 路燈 ─────────────────────────────────────────────
const LX = 0.8; // 右邊一點
const LY = 5.2; // 前面 5 公尺
const LZ = 3.4; // 比眼睛高 3.4 公尺
const LAMP_REACH = 3.6; // 光衰減的尺度（公尺）
const LAMP_POWER = 3.0;
const AMBIENT = 0.045; // 暗處的雪：幾乎看不見，但感覺得到
const FOCUS = 6; // 對焦距離（公尺）
const APERTURE = 0.015;
const SHUTTER = 1 / 48; // 每片雪拉出的短線＝這麼久的移動
const FOV = 62; // 長邊的視角

// 乙：立體的雪
const BOX = { x0: -5, x1: 5, y0: -3, y1: 11, z0: -3, z1: 7 };
const N = Number(params.get('n')) || (coarse ? 6000 : 11000);
const X = new Float32Array(N);
const Y = new Float32Array(N);
const Z = new Float32Array(N);
const S = new Float32Array(N); // 每片自己的節奏
const Q = new Float32Array(N); // 每片自己的大小和重量
for (let i = 0; i < N; i++) {
  X[i] = lerp(BOX.x0, BOX.x1, Math.random());
  Y[i] = lerp(BOX.y0, BOX.y1, Math.random());
  Z[i] = lerp(BOX.z0, BOX.z1, Math.random());
  S[i] = Math.random();
  Q[i] = Math.random();
}

// 甲：平面的雪，用作品現在的落法
const flat: Flake[] = createField(coarse ? 1100 : 1600, Math.random);
let down2 = { x: 0, y: 1 };

new p5(
  (p: p5) => {
    let sprites: HTMLCanvasElement[][] = [];
    let grain: CanvasPattern | null = null;
    let t = Math.random() * 1000;
    let dens = 1;
    let active = N; // 乙實際在算、在畫的片數；手機跑不動就減少

    p.setup = () => {
      dens = Math.min(2, window.devicePixelRatio || 1);
      p.pixelDensity(dens);
      p.createCanvas(viewW(), window.innerHeight);
      sprites = makeSprites();
      grain = (p.drawingContext as CanvasRenderingContext2D).createPattern(makeGrain(), 'repeat');
    };
    p.windowResized = () => p.resizeCanvas(viewW(), window.innerHeight);

    function glow(
      ctx: CanvasRenderingContext2D,
      x: number,
      y: number,
      radius: number,
      col: RGB,
      a: number,
    ): void {
      if (a <= 0.002 || radius <= 0) return;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
      grad.addColorStop(0, rgba(col, a));
      grad.addColorStop(0.22, rgba(col, a * 0.42));
      grad.addColorStop(0.55, rgba(col, a * 0.1));
      grad.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    /** 一片雪：位置、對焦時的半徑、失焦的量、短線的向量、亮度、冷暖。 */
    function drawFlake(
      ctx: CanvasRenderingContext2D,
      sx: number,
      sy: number,
      r: number,
      coc: number,
      svx: number,
      svy: number,
      alpha: number,
      warmth: number,
    ): void {
      const R = r + coc;
      const blur = coc / R;
      const kind = blur < 0.3 ? 0 : blur < 0.65 ? 1 : 2;
      const img = sprites[kind][Math.min(TINTS - 1, (warmth * TINTS) | 0)];
      const half = R * SPREAD[kind];
      const L = kind === 0 ? Math.hypot(svx, svy) : 0;
      if (L > 1) {
        const c = svx / L;
        const s = svy / L;
        ctx.globalAlpha = Math.min(1, alpha * Math.sqrt((half * 2) / (half * 2 + L)) * 1.25);
        ctx.setTransform(dens * c, dens * s, -dens * s, dens * c, dens * sx, dens * sy);
        ctx.drawImage(img, -half - L / 2, -half, half * 2 + L, half * 2);
      } else {
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.setTransform(dens, 0, 0, dens, 0, 0);
        ctx.drawImage(img, sx - half, sy - half, half * 2, half * 2);
      }
      // 特別亮的幾片：多一圈光暈
      if (alpha > 1) {
        ctx.setTransform(dens, 0, 0, dens, 0, 0);
        ctx.globalAlpha = Math.min(0.5, (alpha - 1) * 0.22);
        const b = half * 3.2;
        ctx.drawImage(sprites[1][TINTS - 1], sx - b, sy - b, b * 2, b * 2);
      }
    }

    function finish(ctx: CanvasRenderingContext2D, W: number, H: number): void {
      ctx.setTransform(dens, 0, 0, dens, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      // 四角壓暗
      ctx.globalAlpha = 1;
      const D = Math.hypot(W, H) / 2;
      const v = ctx.createRadialGradient(W / 2, H / 2, D * 0.45, W / 2, H / 2, D);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,0.5)');
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, W, H);
      // 顆粒：暗的漸層在手機上會出現一圈一圈的色階，顆粒把它打散
      if (grain) {
        const ox = (Math.random() * 128) | 0;
        const oy = (Math.random() * 128) | 0;
        ctx.globalAlpha = 0.055;
        ctx.fillStyle = grain;
        ctx.translate(-ox, -oy);
        ctx.fillRect(ox, oy, W, H);
        ctx.setTransform(dens, 0, 0, dens, 0, 0);
      }
      ctx.globalAlpha = 1;
    }

    // ── 乙：立體 ───────────────────────────────────────
    function drawSpace(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number): void {
      const cx = W / 2;
      const cy = H / 2;
      const f = Math.max(W, H) / 2 / Math.tan((FOV / 2) * RAD);
      const [r0, r1, r2] = cam.r;
      const [u0, u1, u2] = cam.u;
      const [g0, g1, g2] = cam.g;

      // 夜空：沿著螢幕上「往上」的方向做漸層
      ctx.setTransform(dens, 0, 0, dens, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      const tilt = Math.hypot(r2, u2);
      if (tilt < 0.04) {
        ctx.fillStyle = rgba(skyColor(Math.asin(clamp(g2, -1, 1)) / RAD), 1);
      } else {
        const ex = r2 / tilt;
        const ey = -u2 / tilt;
        const D = Math.hypot(W, H) / 2;
        const grad = ctx.createLinearGradient(cx - ex * D, cy - ey * D, cx + ex * D, cy + ey * D);
        for (let i = 0; i <= 8; i++) {
          const s = (i / 8) * 2 - 1;
          const el = Math.asin((s * D * tilt + f * g2) / Math.hypot(s * D, f)) / RAD;
          grad.addColorStop(i / 8, rgba(skyColor(el), 1));
        }
        ctx.fillStyle = grad;
      }
      ctx.fillRect(0, 0, W, H);

      // 路燈和它在雪霧裡的光暈
      ctx.globalCompositeOperation = 'lighter';
      const lampDist = Math.hypot(LX, LY, LZ);
      const lzc = LX * g0 + LY * g1 + LZ * g2;
      if (lzc > 0.3) {
        const k = f / lzc;
        const lsx = cx + (LX * r0 + LY * r1 + LZ * r2) * k;
        const lsy = cy - (LX * u0 + LY * u1 + LZ * u2) * k;
        const fade = smooth(0.04, 0.3, lzc / lampDist);
        const unit = f / lampDist; // 1 公尺在燈那個距離是幾 px
        glow(ctx, lsx, lsy, 4.2 * unit, LAMP, 0.2 * fade);
        glow(ctx, lsx, lsy, 1.1 * unit, LAMP, 0.55 * fade);
        glow(ctx, lsx, lsy, 0.3 * unit, HOT, 1 * fade);
        // 燈下那一團被照亮的空氣
        const bz = LZ - 2.4;
        const bzc = LX * g0 + LY * g1 + bz * g2;
        if (bzc > 0.3) {
          const bk = f / bzc;
          glow(
            ctx,
            cx + (LX * r0 + LY * r1 + bz * r2) * bk,
            cy - (LX * u0 + LY * u1 + bz * u2) * bk,
            4.5 * unit,
            LAMP,
            0.07 * fade,
          );
        }
      }

      // 風：強弱和方向都慢慢變
      const strength = 0.25 + 1.5 * noise1(t * 0.07);
      const heading = (noise1(t * 0.03 + 50) - 0.5) * 1.8;
      const windX = strength * Math.cos(heading);
      const windY = strength * Math.sin(heading);
      const reach2 = LAMP_REACH * LAMP_REACH;

      for (let i = 0; i < active; i++) {
        const s = S[i];
        const q = Q[i];
        let x = X[i];
        let y = Y[i];
        let z = Z[i];

        // 落下：整片的風、一塊一塊的陣風、空氣裡的渦、每片自己打轉
        const local = 1 + 0.6 * Math.sin(x * 0.35 + t * 0.6) * Math.sin(y * 0.28 - t * 0.45 + 1.3);
        const ph = t * (1.2 + s * 2.2) + s * 50;
        const amp = 0.15 + 0.3 * q;
        const vx =
          windX * local + 0.35 * Math.sin(z * 0.9 + t * 0.7 + y * 0.5) + amp * Math.cos(ph);
        const vy =
          windY * local + 0.35 * Math.cos(z * 0.8 - t * 0.6 + x * 0.5) + amp * Math.sin(ph);
        const vz = -(0.5 + 0.45 * q) + 0.15 * Math.sin(x * 0.7 + y * 0.6 + t * 0.5);
        x += vx * dt;
        y += vy * dt;
        z += vz * dt;
        if (x < BOX.x0) x += BOX.x1 - BOX.x0;
        else if (x > BOX.x1) x -= BOX.x1 - BOX.x0;
        if (y < BOX.y0) y += BOX.y1 - BOX.y0;
        else if (y > BOX.y1) y -= BOX.y1 - BOX.y0;
        if (z < BOX.z0) z += BOX.z1 - BOX.z0;
        else if (z > BOX.z1) z -= BOX.z1 - BOX.z0;
        X[i] = x;
        Y[i] = y;
        Z[i] = z;

        // 投影到螢幕
        const zc = x * g0 + y * g1 + z * g2;
        if (zc < 0.25) continue;
        const xc = x * r0 + y * r1 + z * r2;
        const yc = x * u0 + y * u1 + z * u2;
        const k = f / zc;
        const sx = cx + xc * k;
        const sy = cy - yc * k;
        const rTrue = (0.005 + 0.007 * q) * k;
        const r = Math.max(0.7, rTrue);
        const coc = Math.abs(1 / zc - 1 / FOCUS) * APERTURE * f;
        const R = (r + coc) * 2.1;
        if (sx < -R || sx > W + R || sy < -R || sy > H + R) continue;

        // 光：只有燈下面那一塊空間是亮的
        const lx = x - LX;
        const ly = y - LY;
        const lz = z - LZ;
        const d2 = lx * lx + ly * ly + lz * lz;
        const dl = Math.sqrt(d2);
        const cone = smooth(-0.25, 0.45, -lz / dl);
        let lamp = 0;
        if (cone > 0) {
          // 雪在你和燈之間時特別亮（光穿過雪片朝你來）
          const toward = -(lx * x + ly * y + lz * z) / (dl * Math.hypot(x, y, z));
          const phase = 1 + (toward > 0 ? 1.6 * toward * toward * toward : 0);
          // 雪片翻轉：亮度微微閃動，偶爾閃一下
          const twinkle = 0.72 + 0.28 * Math.sin(t * (3 + s * 9) + s * 40);
          const gl = Math.sin(t * (1.5 + q * 4) + s * 100);
          const glint = gl > 0.96 ? 1 + (gl - 0.96) * 40 : 1;
          lamp = ((LAMP_POWER * cone) / (1 + d2 / reach2)) * phase * twinkle * glint;
        }
        let alpha =
          (AMBIENT + lamp) *
          Math.exp(-zc / 16) * // 遠的被雪霧吃掉
          Math.min(1, (zc - 0.25) / 0.35) * // 貼到眼前的淡出
          (r / (r + coc)) ** 0.9; // 失焦：同樣的光攤在更大的面積
        if (rTrue < 0.7) alpha *= (rTrue / 0.7) ** 2;
        if (alpha < 0.004) continue;

        // 短線：這片雪在快門時間裡走的路（含朝你來或離你去）
        const vxc = vx * r0 + vy * r1 + vz * r2;
        const vyc = vx * u0 + vy * u1 + vz * u2;
        const vzc = vx * g0 + vy * g1 + vz * g2;
        const svx = (vxc - (xc * vzc) / zc) * k * SHUTTER;
        const svy = -(vyc - (yc * vzc) / zc) * k * SHUTTER;

        drawFlake(ctx, sx, sy, r, coc, svx, svy, alpha, warmthOf(lamp, AMBIENT));
      }
    }

    // ── 甲：平面 ───────────────────────────────────────
    function drawFlat(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number): void {
      // 手機歪了，雪朝真正的地面斜（跟作品現在一樣）
      const len = Math.hypot(cam.r[2], cam.u[2]);
      if (len > 0.15) down2 = { x: -cam.r[2] / len, y: cam.u[2] / len };
      const cond = {
        amount: 1,
        windX: (noise1(t * 0.07) - 0.35) * 1.4,
        gust: 0.7,
        wetness: 0.1,
        dayness: 0,
      };
      stepField(flat, flat.length, cond, down2, dt, t, (a, b, c) => p.noise(a, b, c), W / H);

      ctx.setTransform(dens, 0, 0, dens, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      for (let i = 0; i <= 6; i++) grad.addColorStop(i / 6, rgba(skyColor(31 - (i / 6) * 62), 1));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      const lsx = W * 0.6;
      const lsy = H * 0.07;
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, lsx, lsy, H * 0.6, LAMP, 0.2);
      glow(ctx, lsx, lsy, H * 0.16, LAMP, 0.55);
      glow(ctx, lsx, lsy, H * 0.04, HOT, 1);
      glow(ctx, lsx, lsy + H * 0.3, H * 0.55, LAMP, 0.07);

      const scale = SHUTTER / Math.max(dt, 1 / 120);
      for (const fl of flat) {
        if (fl.life < 0.01) continue;
        const x = fl.x * W;
        const y = fl.y * H;
        const dx = (x - lsx) / H;
        const dy = (y - lsy) / H;
        const d2 = dx * dx + dy * dy;
        const cone = smooth(-0.05, 0.55, dy / Math.sqrt(d2));
        // 燈在中間的深度；離那個深度越遠照到的光越少
        const depth = 1 - 0.6 * Math.min(1, Math.abs(fl.z - 0.5) * 1.4);
        const twinkle = 0.72 + 0.28 * Math.sin(t * (3 + fl.seed * 9) + fl.seed * 40);
        const gl = Math.sin(t * (1.5 + fl.seed * 4) + fl.seed * 100);
        const glint = gl > 0.96 ? 1 + (gl - 0.96) * 40 : 1;
        const lamp = ((LAMP_POWER * cone) / (1 + d2 / 0.1)) * depth * twinkle * glint;
        const amb = AMBIENT * (0.5 + 0.5 * fl.z);

        const full = flakeRadius(fl.z, cond.wetness);
        let r = full;
        let coc = 0;
        if (isNear(fl.z)) {
          r = 3;
          coc = full - 3;
        } else if (fl.z > 0.7) {
          coc = full * lerp(0.3, 1.4, (fl.z - 0.7) / 0.27);
        }
        const alpha = (amb + lamp) * fl.life * (r / (r + coc)) ** 0.9;
        if (alpha < 0.004) continue;
        drawFlake(
          ctx,
          x,
          y,
          Math.max(0.7, r),
          coc,
          (fl.x - fl.px) * W * scale,
          (fl.y - fl.py) * H * scale,
          alpha,
          warmthOf(lamp, amb),
        );
      }
    }

    p.draw = () => {
      const dt = Math.min(0.05, p.deltaTime / 1000);
      t += dt;
      stepCamera(dt);
      const ctx = p.drawingContext as CanvasRenderingContext2D;
      const W = p.width;
      const H = p.height;
      if (mode === 'space') drawSpace(ctx, W, H, dt);
      else drawFlat(ctx, W, H, dt);
      finish(ctx, W, H);
      if (p.frameCount % 30 === 0) {
        const fps = p.frameRate();
        if (fps < 45) active = Math.max(1500, Math.round(active * 0.88));
        else if (fps > 56) active = Math.min(N, Math.round(active * 1.05));
        if (params.has('fps')) modeButton.textContent = `${fps.toFixed(0)} fps · ${active}`;
      }
    };
  },
  document.getElementById('stage') as HTMLElement,
);

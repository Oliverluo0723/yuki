// 用完就丟的習作二：用 p5 的 WEBGL 把札幌的小路搭出來，加上雪。
// 要回答兩件事：場景看起來對不對；幾千片雪加上場景在手機上順不順。
// 不進作品本體，沒有測試。
import p5 from 'p5';
import { requestOrientation } from '../src/input/orientation';
import { keepAwake } from '../src/input/wakeLock';
import { noise1 } from '../src/noise1';
import {
  CAR,
  FENCE,
  GLOW_FRAG,
  GLOW_VERT,
  LAMP_POS,
  POST_FRAG,
  POST_VERT,
  SCENE_FRAG,
  SCENE_VERT,
  SKY_FRAG,
  SKY_VERT,
  SNOW_FRAG,
  SNOW_VERT,
  WINDOW_POS,
} from './shaders';

type V3 = [number, number, number];

const RAD = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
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
const info = document.getElementById('info') as HTMLElement;

// ── 視線：手機姿態（或拖曳）→ 相機的三個軸 ────────────────
const cam = { r: [1, 0, 0] as V3, u: [0, 0, 1] as V3, g: [0, 1, 0] as V3 };
let sensor: { a: number; b: number; g: number } | null = null;
let yaw0: number | null = null;
// 沒有感測器時：按住拖曳轉頭
const look = { yaw: Number(params.get('yaw') ?? 0), pitch: Number(params.get('pitch') ?? 0) };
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
  if (!sensor) return fromYawPitch(look.yaw, look.pitch);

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
  const t = (screen.orientation?.angle ?? 0) * RAD;
  const u: V3 = [
    Math.sin(t) * dx[0] + Math.cos(t) * dy[0],
    Math.sin(t) * dx[1] + Math.cos(t) * dy[1],
    Math.sin(t) * dx[2] + Math.cos(t) * dy[2],
  ];
  const g: V3 = [-dz[0], -dz[1], -dz[2]];
  // 第一次讀到資料（或點畫面重設）時，把當下面對的方向當成「前」
  if (yaw0 === null) yaw0 = Math.atan2(g[0] + u[0], g[1] + u[1]);
  const cs = Math.cos(yaw0);
  const sn = Math.sin(yaw0);
  const turn = (v: V3): V3 => [v[0] * cs - v[1] * sn, v[0] * sn + v[1] * cs, v[2]];
  const g1 = turn(g);
  const u1 = turn(u);
  // 一般拿手機時螢幕會往後仰二十幾度；把那個姿勢當成平視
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

const stage = document.getElementById('stage') as HTMLElement;
let dragging = false;
stage.addEventListener('pointerdown', (e) => {
  dragging = true;
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointerup', () => {
  dragging = false;
});
stage.addEventListener('pointermove', (e) => {
  if (!dragging || sensor) return;
  // 像抓著畫面拖：往右拖，視線往左轉
  look.yaw -= e.movementX * 0.2;
  look.pitch = clamp(look.pitch + e.movementY * 0.2, -85, 85);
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
  stage.addEventListener('click', () => {
    yaw0 = null;
  });
});

// ── 幾何：全部直接用世界座標 ─────────────────────────────
const EMIT = 0.2;
const GLOSS = 0.5;
const SNOW = 0.75;
const MATTE = 1;
const SNOW_C: V3 = [0.9, 0.93, 1.0];

class Mesh {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  faces: number[][] = [];

  private vert(p: V3, n: V3, c: V3, mat: number): number {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2], mat);
    return this.pos.length / 3 - 1;
  }

  /** 四個角照逆時針（從外面看）給。 */
  quad(a: V3, b: V3, c: V3, d: V3, color: V3, mat: number): void {
    let n = cross(sub(b, a), sub(c, a));
    if (Math.hypot(n[0], n[1], n[2]) < 1e-9) n = cross(sub(c, a), sub(d, a));
    if (Math.hypot(n[0], n[1], n[2]) < 1e-9) return;
    normalize(n);
    const i = this.vert(a, n, color, mat);
    this.vert(b, n, color, mat);
    this.vert(c, n, color, mat);
    this.vert(d, n, color, mat);
    this.faces.push([i, i + 1, i + 2], [i, i + 2, i + 3]);
  }

  /** 六面體。k[0..3] 是底面（從上面看逆時針），k[4..7] 是頂面。 */
  hexa(k: V3[], color: V3, mat: number): void {
    this.quad(k[0], k[3], k[2], k[1], color, mat);
    this.quad(k[4], k[5], k[6], k[7], color, mat);
    this.quad(k[0], k[1], k[5], k[4], color, mat);
    this.quad(k[1], k[2], k[6], k[5], color, mat);
    this.quad(k[2], k[3], k[7], k[6], color, mat);
    this.quad(k[3], k[0], k[4], k[7], color, mat);
  }

  box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    color: V3,
    mat: number,
  ): void {
    this.hexa(
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y1, z0],
        [x0, y1, z0],
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      color,
      mat,
    );
  }

  /** 八角柱。axis 'z' 是直立的（燈柱），'x' 是橫的（輪子）。 */
  prism(c: V3, radius: number, len: number, axis: 'x' | 'z', color: V3, mat: number): void {
    const sides = 8;
    const at = (i: number, end: number): V3 => {
      const a = (i / sides) * Math.PI * 2;
      const p = Math.cos(a) * radius;
      const q = Math.sin(a) * radius;
      return axis === 'z' ? [c[0] + p, c[1] + q, c[2] + end] : [c[0] + end, c[1] + p, c[2] + q];
    };
    for (let i = 0; i < sides; i++) {
      this.quad(at(i, 0), at(i + 1, 0), at(i + 1, len), at(i, len), color, mat);
      const lo: V3 = axis === 'z' ? [c[0], c[1], c[2]] : [c[0], c[1], c[2]];
      const hi: V3 = axis === 'z' ? [c[0], c[1], c[2] + len] : [c[0] + len, c[1], c[2]];
      this.quad(lo, at(i + 1, 0), at(i, 0), lo, color, mat);
      this.quad(hi, at(i, len), at(i + 1, len), hi, color, mat);
    }
  }
}

const quadMesh = (): Mesh => {
  const m = new Mesh();
  m.pos = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
  m.faces = [
    [0, 1, 2],
    [0, 2, 3],
  ];
  return m;
};

function buildScene(noise: (x: number, y: number) => number): Mesh {
  const m = new Mesh();
  const G = -1.6; // 路面在眼睛下面 1.6 公尺

  // 地面的高度
  const road = 1.7;
  const ground = (x: number, y: number): number => {
    const ax = Math.abs(x);
    let z = G + 0.03 * (noise(x * 1.3, y * 1.3) - 0.5);
    // 車輪壓出來的兩道溝
    z -= 0.035 * Math.exp(-(((ax - 0.75) / 0.2) ** 2)) * (0.6 + 0.4 * noise(x * 0.5, y * 0.4 + 7));
    // 路邊剷起來的雪堆
    const bank = smooth(road, road + 0.9, ax) * (1 - 0.55 * smooth(road + 1.2, road + 3.2, ax));
    z += bank * (0.34 + 0.22 * noise(x * 0.4 + 10, y * 0.35));
    // 更遠：院子、空地，緩緩起伏
    z += smooth(road + 1.5, road + 8, ax) * 0.3 * (noise(x * 0.12 + 30, y * 0.12) - 0.3);
    return z;
  };

  // 地面：靠近的地方格子細，遠處粗
  const NX = 120;
  const NY = 140;
  const gx = (i: number) => {
    const s = (i / NX) * 2 - 1;
    return 14 * s + 66 * s * s * s;
  };
  const gy = (j: number) => {
    const s = (j / NY) * 2 - 1;
    return 2 + 16 * s + 84 * s * s * s;
  };
  const base = m.pos.length / 3;
  for (let j = 0; j <= NY; j++) {
    for (let i = 0; i <= NX; i++) {
      const x = gx(i);
      const y = gy(j);
      const z = ground(x, y);
      const e = 0.08;
      const n: V3 = [
        ground(x - e, y) - ground(x + e, y),
        ground(x, y - e) - ground(x, y + e),
        2 * e,
      ];
      normalize(n);
      // 路面是壓實的雪，比旁邊暗一點
      const fresh = smooth(road - 0.4, road + 0.5, Math.abs(x));
      m.pos.push(x, y, z);
      m.nor.push(n[0], n[1], n[2]);
      m.col.push(0.78 + 0.12 * fresh, 0.81 + 0.12 * fresh, 0.9 + 0.1 * fresh, SNOW);
    }
  }
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const a = base + j * (NX + 1) + i;
      const b = a + 1;
      const c = a + NX + 2;
      const d = a + NX + 1;
      m.faces.push([a, b, c], [a, c, d]);
    }
  }

  // 柵欄：頂端是平的，板子往下伸到地面
  const wood: V3 = [0.42, 0.34, 0.26];
  const { x: FX, y0, y1, top, pitch, picket } = FENCE;
  for (let y = y0; y < y1; y += pitch) {
    m.box(FX, y, ground(FX, y) - 0.08, FX + 0.02, y + picket, top, wood, MATTE);
  }
  m.box(FX - 0.045, y0, top - 0.24, FX, y1, top - 0.17, wood, MATTE);
  m.box(FX - 0.045, y0, top - 0.89, FX, y1, top - 0.82, wood, MATTE);
  for (let y = y0; y <= y1; y += 1.8) {
    m.box(FX - 0.11, y, ground(FX, y) - 0.1, FX - 0.01, y + 0.1, top + 0.06, wood, MATTE);
    m.box(FX - 0.13, y - 0.02, top + 0.06, FX + 0.01, y + 0.12, top + 0.13, SNOW_C, SNOW);
  }
  m.box(FX - 0.05, y0, top, FX + 0.06, y1, top + 0.09, SNOW_C, SNOW);

  // 路燈：燈柱、橫臂、燈頭
  const metal: V3 = [0.22, 0.23, 0.24];
  const [lx, ly, lz] = LAMP_POS;
  const poleX = 2.4;
  const poleBase = ground(poleX, ly) - 0.1;
  m.prism([poleX, ly, poleBase], 0.07, lz + 0.24 - poleBase, 'z', metal, MATTE);
  m.box(lx - 0.2, ly - 0.03, lz + 0.12, poleX, ly + 0.03, lz + 0.18, metal, MATTE);
  m.box(lx - 0.25, ly - 0.12, lz + 0.04, lx + 0.25, ly + 0.12, lz + 0.12, metal, MATTE);
  m.box(lx - 0.22, ly - 0.09, lz + 0.025, lx + 0.22, ly + 0.09, lz + 0.04, [1, 0.91, 0.77], EMIT);
  m.box(lx - 0.25, ly - 0.12, lz + 0.12, lx + 0.25, ly + 0.12, lz + 0.18, SNOW_C, SNOW);

  // 房子：兩層樓，屋頂積雪，二樓一扇亮著的窗
  const wall: V3 = [0.13, 0.12, 0.12];
  m.box(-13, 27.5, -1.9, -5, 34.5, 3.6, wall, MATTE);
  m.hexa(
    [
      [-13.5, 27, 3.5],
      [-4.5, 27, 3.5],
      [-4.5, 35, 3.5],
      [-13.5, 35, 3.5],
      [-13.5, 31, 5.3],
      [-4.5, 31, 5.3],
      [-4.5, 31, 5.3],
      [-13.5, 31, 5.3],
    ],
    SNOW_C,
    SNOW,
  );
  m.box(-8.4, 27.46, 1.5, -6.8, 27.5, 2.6, [1.5, 1.08, 0.6], EMIT);
  m.box(-7.63, 27.43, 1.5, -7.57, 27.46, 2.6, wall, MATTE);
  m.box(-8.4, 27.43, 2.02, -6.8, 27.46, 2.08, wall, MATTE);

  // 車：停在身後的路邊，車尾朝你，車頂積雪
  const paint: V3 = [0.1, 0.11, 0.13];
  const glass: V3 = [0.03, 0.04, 0.05];
  const { x: cx, y: cy } = CAR;
  m.box(cx - 0.82, cy - 1.95, G + 0.22, cx + 0.82, cy + 1.95, G + 0.88, paint, GLOSS);
  const cabin = (inset: number, zTop: number): V3[] => [
    [cx - 0.8 + inset, cy - 1.25 + inset, G + 0.88],
    [cx + 0.8 - inset, cy - 1.25 + inset, G + 0.88],
    [cx + 0.8 - inset, cy + 1.05 - inset, G + 0.88],
    [cx - 0.8 + inset, cy + 1.05 - inset, G + 0.88],
    [cx - 0.68 + inset, cy - 0.95 + inset, zTop],
    [cx + 0.68 - inset, cy - 0.95 + inset, zTop],
    [cx + 0.68 - inset, cy + 0.6 - inset, zTop],
    [cx - 0.68 + inset, cy + 0.6 - inset, zTop],
  ];
  m.hexa(cabin(0, G + 1.48), paint, GLOSS);
  // 四面車窗：比車身往外一點點的深色玻璃
  const k = cabin(-0.012, G + 1.43);
  const lift = (p: V3): V3 => [p[0], p[1], p[2] + 0.08];
  m.quad(lift(k[0]), lift(k[1]), k[5], k[4], glass, GLOSS);
  m.quad(lift(k[1]), lift(k[2]), k[6], k[5], glass, GLOSS);
  m.quad(lift(k[2]), lift(k[3]), k[7], k[6], glass, GLOSS);
  m.quad(lift(k[3]), lift(k[0]), k[4], k[7], glass, GLOSS);
  // 積雪：車頂厚，引擎蓋和後車廂薄
  m.box(cx - 0.66, cy - 0.93, G + 1.48, cx + 0.66, cy + 0.58, G + 1.62, SNOW_C, SNOW);
  m.box(cx - 0.78, cy + 1.08, G + 0.88, cx + 0.78, cy + 1.9, G + 0.96, SNOW_C, SNOW);
  m.box(cx - 0.78, cy - 1.9, G + 0.88, cx + 0.78, cy - 1.28, G + 0.96, SNOW_C, SNOW);
  // 輪子
  for (const wy of [cy - 1.25, cy + 1.25]) {
    m.prism([cx - 0.84, wy, G + 0.3], 0.31, 0.22, 'x', [0.03, 0.03, 0.03], MATTE);
    m.prism([cx + 0.62, wy, G + 0.3], 0.31, 0.22, 'x', [0.03, 0.03, 0.03], MATTE);
  }
  // 尾燈和車牌（車尾朝 +y，也就是朝你）
  const tail: V3 = [0.42, 0.03, 0.03];
  m.box(cx - 0.78, cy + 1.95, G + 0.6, cx - 0.48, cy + 1.965, G + 0.78, tail, MATTE);
  m.box(cx + 0.48, cy + 1.95, G + 0.6, cx + 0.78, cy + 1.965, G + 0.78, tail, MATTE);
  m.box(cx - 0.17, cy + 1.95, G + 0.36, cx + 0.17, cy + 1.965, G + 0.52, [0.6, 0.6, 0.55], MATTE);

  return m;
}

// ── p5 ───────────────────────────────────────────────
// p5 的型別沒有涵蓋這裡用到的幾個 WEBGL 細節，習作裡直接用 any
// biome-ignore lint/suspicious/noExplicitAny: 習作
type Any = any;

new p5((p: p5) => {
  const q = p as Any;
  let gl: WebGL2RenderingContext;
  let scene: Any;
  let quad: Any;
  let skyShader: Any;
  let sceneShader: Any;
  let glowShader: Any;
  let snowShader: Any;
  let postShader: Any;
  let t = Math.random() * 100;
  const drift: V3 = [0, 0, 0];
  const N = Number(params.get('n')) || (coarse ? 9000 : 14000);
  let active = N;

  const toGeometry = (m: Mesh): Any => {
    const geom = new (p5 as Any).Geometry();
    for (let i = 0; i < m.pos.length; i += 3) {
      geom.vertices.push(p.createVector(m.pos[i], m.pos[i + 1], m.pos[i + 2]));
    }
    for (let i = 0; i < m.nor.length; i += 3) {
      geom.vertexNormals.push(p.createVector(m.nor[i], m.nor[i + 1], m.nor[i + 2]));
    }
    geom.vertexColors = m.col;
    geom.faces = m.faces;
    return geom;
  };

  p.setup = () => {
    p.pixelDensity(Math.min(2, window.devicePixelRatio || 1));
    p.createCanvas(viewW(), window.innerHeight, p.WEBGL);
    gl = p.drawingContext as WebGL2RenderingContext;
    p.noStroke();
    p.noiseSeed(7);
    scene = toGeometry(buildScene((x, y) => p.noise(x + 100, y + 100)));
    quad = toGeometry(quadMesh());
    skyShader = q.createShader(SKY_VERT, SKY_FRAG);
    sceneShader = q.createShader(SCENE_VERT, SCENE_FRAG);
    glowShader = q.createShader(GLOW_VERT, GLOW_FRAG);
    snowShader = q.createShader(SNOW_VERT, SNOW_FRAG);
    postShader = q.createShader(POST_VERT, POST_FRAG);
  };
  p.windowResized = () => p.resizeCanvas(viewW(), window.innerHeight);

  p.draw = () => {
    const dt = Math.min(0.05, p.deltaTime / 1000);
    t += dt;
    stepCamera(dt);

    // 風：強弱和方向都慢慢變。雪的位置在顯示卡上算，這裡只累積風把整片雪帶了多遠
    const strength = 0.25 + 1.5 * noise1(t * 0.07);
    const heading = (noise1(t * 0.03 + 50) - 0.5) * 1.8;
    const wind: V3 = [strength * Math.cos(heading), strength * Math.sin(heading), 0];
    drift[0] += wind[0] * dt;
    drift[1] += wind[1] * dt;
    const shutter = 1 / 48;
    const driftPrev: V3 = [drift[0] - wind[0] * shutter, drift[1] - wind[1] * shutter, 0];

    // 長邊的視角 62 度
    const W = p.width;
    const H = p.height;
    const fl = 1 / Math.tan(31 * RAD);
    const F = H >= W ? [(fl * H) / W, fl] : [fl, (fl * W) / H];
    const camera = (s: Any) => {
      s.setUniform('uR', cam.r);
      s.setUniform('uU', cam.u);
      s.setUniform('uG', cam.g);
      s.setUniform('uF', F);
    };

    gl.depthMask(true);
    p.blendMode(p.BLEND);
    p.background(0);

    // 夜空
    q.shader(skyShader);
    camera(skyShader);
    q.model(quad);

    // 場景
    q.shader(sceneShader);
    camera(sceneShader);
    sceneShader.setUniform('uTime', t);
    q.model(scene);

    // 從這裡開始都是疊加上去的光，不寫入深度。
    // p5 每次換著色器後的第一次繪製，都會把「寫入深度」重新打開；
    // 所以換上之後先空畫一次（0 份），再關掉。不這樣做，前面的雪片會擋掉後面的，周圍出現暗圈。
    const overlay = (s: Any) => {
      q.shader(s);
      q.model(quad, 0);
      gl.depthMask(false);
    };
    p.blendMode(p.ADD);

    // 路燈和窗的光暈
    overlay(glowShader);
    camera(glowShader);
    const glow = (c: V3, radius: number, color: V3, alpha: number) => {
      glowShader.setUniform('uCenter', c);
      glowShader.setUniform('uRadius', radius);
      glowShader.setUniform('uColor', color);
      glowShader.setUniform('uAlpha', alpha);
      q.model(quad);
    };
    const lampC: V3 = [1, 0.7, 0.38];
    glow(LAMP_POS, 4.6, lampC, 0.24);
    glow(LAMP_POS, 1.5, lampC, 0.6);
    glow(LAMP_POS, 0.5, [1, 0.91, 0.77], 1);
    glow([LAMP_POS[0], LAMP_POS[1], LAMP_POS[2] - 2.4], 4.5, lampC, 0.07);
    glow(WINDOW_POS, 1.8, lampC, 0.2);

    // 雪
    overlay(snowShader);
    camera(snowShader);
    snowShader.setUniform('uRes', [W, H]);
    snowShader.setUniform('uTime', t);
    snowShader.setUniform('uDrift', drift);
    snowShader.setUniform('uDriftPrev', driftPrev);
    q.model(quad, active);

    // 四角壓暗（相乘）、顆粒（相加）
    q.shader(postShader);
    postShader.setUniform('uRes', [W, H]);
    postShader.setUniform('uTime', t);
    p.blendMode(p.MULTIPLY);
    postShader.setUniform('uGrain', 0);
    q.model(quad);
    p.blendMode(p.ADD);
    postShader.setUniform('uGrain', 1);
    q.model(quad);

    gl.depthMask(true);
    p.blendMode(p.BLEND);

    // 手機跑不動就少畫幾片
    if (p.frameCount % 30 === 0) {
      const fps = p.frameRate();
      if (fps < 45) active = Math.max(2000, Math.round(active * 0.88));
      else if (fps > 56) active = Math.min(N, Math.round(active * 1.05));
      if (params.has('fps')) info.textContent = `${fps.toFixed(0)} fps · ${active} 片`;
    }
  };
}, stage);

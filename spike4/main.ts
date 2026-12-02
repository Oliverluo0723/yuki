// 用完就丟的習作四：雪景球。
// 要回答一件事：過去的圖做成立體的點、關在壓克力盒裡、盒裡下雪，
// 同一批點在兩張圖之間重組（A 飛起來、落下來變成 B），這個方向對不對。
// 圖是假深度（照位置、顏色猜的），不是真的高斯潑濺。
// 不進作品本體，沒有測試。
import GUI from 'lil-gui';
import p5 from 'p5';
import { clampDt, easeConditions } from '../src/snow/ease';
import type { Mode, SnowConditions } from '../src/types';
import { labelText } from '../src/ui/labelText';
import { browserFetchJson, LiveWeather, liveConditions } from '../src/weather/live';
import { PLACES } from '../src/weather/places';
import { Music } from './music';
import {
  BG_FRAG,
  BG_VERT,
  CARD_FRAG,
  CARD_VERT,
  FACE_FRAG,
  FACE_VERT,
  GRAIN_FRAG,
  GRAIN_VERT,
  PHOTO_FRAG,
  PHOTO_VERT,
  SNOW_FRAG,
  SNOW_VERT,
} from './shaders';

type V3 = [number, number, number];
const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

const params = new URLSearchParams(location.search);
/** 測試用的圖，輪流出現。網址 ?img=roses 從那張開始，預設從 1588 開始 */
interface Pic {
  url: string;
  /** Depth Anything V2 事先估好的深度（白 = 近），已經照 cropTop 裁過 */
  depthUrl: string;
  w: number;
  h: number;
  /** 上面裁掉多少（0–1）：1588 是限時動態的截圖，上面那條介面不要 */
  cropTop: number;
  /** 另外畫成清楚紙張的卡片（0–1，左上角是原點）：u0, v0, u1, v1 */
  card: number[] | null;
  /** 多亮、多沒顏色的點要拿掉。超過 1 = 不拿 */
  cut: number;
  /** 右邊說明裡寫的名字 */
  label: string;
}
const PICS: Record<string, Pic> = {
  tree: {
    url: new URL('./tree.png', import.meta.url).href,
    depthUrl: new URL('./tree.depth.png', import.meta.url).href,
    w: 1630,
    h: 2262,
    cropTop: 0,
    card: [0.4185, 0.462, 0.6974, 0.7775],
    cut: 0.9,
    label: 'tree.png',
  },
  '1588': {
    url: new URL('./1588.jpg', import.meta.url).href,
    depthUrl: new URL('./1588.depth.png', import.meta.url).href,
    w: 1320,
    h: 2342,
    cropTop: 0.075,
    card: null,
    cut: 1.01, // 小熊是白的，不能拿掉白色
    label: '1588.jpg',
  },
  roses: {
    url: new URL('./roses.jpg', import.meta.url).href,
    depthUrl: new URL('./roses.depth.png', import.meta.url).href,
    w: 1320,
    h: 2247,
    cropTop: 0,
    card: null,
    cut: 1.01, // 花是白的，不能拿掉白色
    label: 'roses.jpg',
  },
  sign: {
    url: new URL('./sign.jpg', import.meta.url).href,
    depthUrl: new URL('./sign.depth.png', import.meta.url).href,
    w: 1728,
    h: 2204,
    cropTop: 0,
    // 站牌的牌面：深度圖裡它本來就在最前面，另外畫成清楚的一張，字才讀得出來
    card: [0.29, 0.472, 0.752, 0.743],
    cut: 1.01, // 牌面和雲是白的
    label: 'sign.jpg',
  },
  rabbit: {
    url: new URL('./rabbit.jpg', import.meta.url).href,
    depthUrl: new URL('./rabbit.depth.png', import.meta.url).href,
    w: 1170,
    h: 2080,
    cropTop: 0,
    card: null,
    cut: 1.01, // 兔子是白的
    label: 'rabbit.jpg',
  },
};
/** 出現的順序；?img= 指定的那張排到最前面，後面的照原本的順序接下去 */
const NAMES = ['1588', 'roses', 'sign', 'rabbit', 'tree'];
const first = Math.max(0, NAMES.indexOf(params.get('img') ?? ''));
const ORDER = [...NAMES.slice(first), ...NAMES.slice(0, first)];
/** 盒子的半邊長 */
const BOX: V3 = [0.46, 0.32, 0.6];
const GRID_W = Number(params.get('grid')) || 300;
/** 左邊那塊長方形的寬高比（固定，換圖時不跟著變） */
const PANEL_ASPECT = 0.68;

/** 一張圖載入後要交給著色器的東西 */
interface Loaded {
  pic: Pic;
  full: p5.Image;
  color: p5.Image;
  depth: p5.Image;
  /** 照片高 1 時的寬、高 */
  photo: [number, number];
  grid: [number, number];
  /** 沒有卡片時放到圖外面，等於沒有 */
  card: number[];
}
const SNOW_MAX = 6000;
const FOV_V = 38;

// ── 一個循環 40 秒：A 停著 → 一塊一塊飛起來、在盒子裡繞、落下變成 B → B 停著。下一圈 B → 下一張 ──
const LOOP = 40;
const MIX = [
  [0, 0],
  [10, 0],
  [32, 1],
  [40, 1],
] as const;
/** 相機不推近也不拉遠，只是很慢地、不停頓地繞著盒子轉 */
const DIST = 2.15;
const orbitYaw = (t: number) => -4 + 22 * Math.sin((2 * Math.PI * t) / LOOP);
const orbitPitch = (t: number) => 15 + 7 * Math.sin((2 * Math.PI * t) / (LOOP * 1.6) + 1);
/** track(MIX, s) = m 的反函數（只看重組那一段，二分搜尋） */
function timeForMix(m: number): number {
  const t0: number = MIX[1][0];
  const t1: number = MIX[2][0];
  if (m <= 0) return 0;
  if (m >= 1) return t1;
  let lo: number = t0;
  let hi: number = t1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (track(MIX, mid) < m) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
function track(keys: readonly (readonly number[])[], t: number): number {
  const s = ((t % LOOP) + LOOP) % LOOP;
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    const [t0, v0] = keys[i - 1];
    if (s <= t1) {
      const k = (s - t0) / (t1 - t0 || 1);
      const e = k * k * (3 - 2 * k);
      return v0 + (v1 - v0) * e;
    }
  }
  return keys[keys.length - 1][1];
}

// ── 面板：像影片左上角那排參數，數值會動 ───────────────────
const ctl = {
  auto: true,
  morph: 0,
  depth: 0.55,
  size: 2.4,
  snow: 0.5,
  volume: 0.8,
  tone: 0.45,
  repeats: 0.75,
  shake: () => {
    stir = 1;
  },
  /** 目前的手機姿勢重新當作正面，拖曳也歸零 */
  front: () => {
    tilt0 = null;
    tiltYaw = 0;
    tiltPitch = 0;
    dragYaw = 0;
    dragPitch = 0;
  },
};
let stir = 0;
/** 循環的時間（秒）。?t=20 從循環的第 20 秒開始 */
let t = Number(params.get('t')) || 0;
/** 第幾圈：決定現在是哪兩張圖。關掉 loop 時停住，不會自己換圖 */
let lap = Math.floor(t / LOOP);
// ── 兩個模式：常雪（預設，雪量照面板）與札幌（雪量、風照札幌現在的天氣）──
// 札幌模式沒下雪就沒有雪，讀不到天氣也沒有雪，絕不用模擬的雪補。?mode=sapporo 直接進札幌模式
let mode: Mode = params.get('mode') === 'sapporo' ? 'live' : 'free';
const live = new LiveWeather(browserFetchJson, PLACES, Date.now);
const sapporo = { on: mode === 'live' };
function setMode(m: Mode) {
  mode = m;
  sapporo.on = m === 'live';
  snowCtl.enable(m === 'free');
  // 一小時內切回來不用重抓；沒有可用的資料、或已滿 15 分鐘才重抓
  if (m === 'live' && (live.due() || live.view().kind === 'unavailable')) live.refresh();
}
const gui = new GUI({ title: 'yuki / study 4', width: 220 });
gui
  .add(ctl, 'auto')
  .name('loop')
  .onChange((on: boolean) => {
    if (on) {
      // 從目前 A → B 的位置接著走：找這一圈裡 morph 一樣的時間
      t = lap * LOOP + timeForMix(ctl.morph);
      dragYaw -= orbitYaw(t);
      dragPitch -= orbitPitch(t) - 14;
    } else {
      // 自動的繞行併進拖曳裡，畫面停在原地不跳
      dragYaw += orbitYaw(t);
      dragPitch += orbitPitch(t) - 14;
    }
  });
gui.add(ctl, 'morph', 0, 1, 0.001).name('A → B').listen();
gui.add(ctl, 'depth', 0, 1.2, 0.01).name('depth');
gui.add(ctl, 'size', 0.6, 3, 0.05).name('grain size');
gui
  .add(sapporo, 'on')
  .name('sapporo')
  .onChange((on: boolean) => setMode(on ? 'live' : 'free'));
const snowCtl = gui.add(ctl, 'snow', 0, 1, 0.01).name('snow');
setMode(mode);
gui.add(ctl, 'volume', 0, 1, 0.01).name('volume');
gui.add(ctl, 'tone', 0, 1, 0.01).name('tone');
gui.add(ctl, 'repeats', 0, 1, 0.01).name('repeats');
const music = new Music();
Object.assign(window, { music }); // 主控台裡看得到，除錯用
gui.add(ctl, 'shake').name('shake');
gui.add(ctl, 'front').name('reset view');
/** 面板疊在長方形的左上角，跟影片一樣 */
let placed = '';
function placePanel(left: number, top: number) {
  const key = `${left},${top}`;
  if (key === placed) return;
  placed = key;
  // 加上安全區域：有瀏海的 iPhone 直拿時，面板才不會被狀態列擋住
  gui.domElement.style.left = `calc(${left + 12}px + env(safe-area-inset-left))`;
  gui.domElement.style.top = `calc(${top + 12}px + env(safe-area-inset-top))`;
}

// ── 裝飾：四角對位記號、散在留白各處的小字、長方形底下的名字和時間碼 ──
const deco = document.getElementById('deco');
const $ = (id: string) => document.getElementById(id);
const decoA = $('deco-a');
const decoB = $('deco-b');
const decoBar = $('deco-bar');
const decoTc = $('deco-tc');
const decoTc2 = $('deco-tc2');
const decoLap = $('deco-lap');
const decoGeo = $('deco-geo');
const decoFoot = $('deco-foot');
const GEO = '43°03′N 141°21′E';
let decoPlaced = '';
let decoText = '';
const mmss = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function placeDeco(left: number, top: number, w: number, h: number, W: number, wide: boolean) {
  if (!deco) return;
  const key = `${left},${top},${w},${h},${W},${wide}`;
  if (key === decoPlaced) return;
  decoPlaced = key;
  // 右邊留白太窄時，直排標題和短句不出現
  const room = W - (left + w);
  deco.classList.toggle('tall', !wide);
  deco.classList.toggle('narrow', wide && room < 320);
  const s = deco.style;
  s.setProperty('--l', `${left}px`);
  s.setProperty('--t', `${top}px`);
  s.setProperty('--w', `${w}px`);
  s.setProperty('--h', `${h}px`);
  s.setProperty('--room', `${room}px`);
}
function updateDeco(a: Pic, b: Pic, morph: number, place: string) {
  const s = ((t % LOOP) + LOOP) % LOOP;
  if (decoBar) decoBar.style.transform = `scaleX(${(s / LOOP).toFixed(4)})`;
  // 正在離開的那張慢慢變淡、正要成形的那張慢慢變濃
  if (decoA) decoA.style.opacity = (1 - 0.65 * morph).toFixed(3);
  if (decoB) decoB.style.opacity = (0.35 + 0.65 * morph).toFixed(3);
  const text = `${a.label}|${b.label}|${mmss(s)}|${lap}|${place}`;
  if (text === decoText) return;
  decoText = text;
  if (decoGeo) decoGeo.textContent = `${GEO} · ${place}`;
  if (decoFoot) decoFoot.textContent = mode === 'live' ? place : '雪景球';
  if (decoA) decoA.textContent = a.label;
  if (decoB) decoB.textContent = b.label;
  if (decoTc) decoTc.textContent = mmss(s);
  if (decoTc2) decoTc2.textContent = mmss(s);
  if (decoLap) decoLap.textContent = String((((lap % 99) + 99) % 99) + 1).padStart(2, '0');
}

// ── 視角：電腦拖曳；手機傾斜（點一下開始之後）；搖一搖揚起雪 ──
let dragYaw = 0;
let dragPitch = 0;
let tiltYaw = 0;
let tiltPitch = 0;
let tilt0: { x: number; y: number; angle: number } | null = null;
let dragging: { x: number; y: number } | null = null;

const stage = document.getElementById('stage');
if (!stage) throw new Error('#stage not found');
stage.addEventListener('pointerdown', (e) => {
  dragging = { x: e.clientX, y: e.clientY };
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  dragYaw += (e.clientX - dragging.x) * 0.25;
  dragPitch = clamp(dragPitch + (e.clientY - dragging.y) * 0.2, -40, 50);
  dragging = { x: e.clientX, y: e.clientY };
});
const endDrag = () => {
  dragging = null;
};
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
stage.addEventListener('dblclick', () => {
  stir = 1;
});

function onOrientation(e: DeviceOrientationEvent) {
  if (e.beta === null || e.gamma === null) return;
  // 換成「從看的人來說」的左右傾（x）和前後傾（y）：橫拿時 beta、gamma 的角色對調
  const angle = screen.orientation?.angle ?? 0;
  let x = e.gamma;
  let y = e.beta;
  if (angle === 90) {
    x = e.beta;
    y = -e.gamma;
  } else if (angle === 270) {
    x = -e.beta;
    y = e.gamma;
  } else if (angle === 180) {
    x = -e.gamma;
    y = -e.beta;
  }
  // 畫面轉向時，當下的姿勢重新當作正面
  if (!tilt0 || tilt0.angle !== angle) tilt0 = { x, y, angle };
  tiltYaw = clamp((x - tilt0.x) * 1.1, -60, 60);
  tiltPitch = clamp((y - tilt0.y) * -0.7, -30, 40);
}
function onMotion(e: DeviceMotionEvent) {
  const a = e.acceleration;
  if (!a || a.x === null || a.y === null || a.z === null) return;
  if (Math.hypot(a.x, a.y, a.z) > 14) stir = 1;
}
const entry = document.getElementById('entry');
entry?.addEventListener('click', async () => {
  entry.classList.add('leaving');
  music.start(); // 要在點的這一下裡開始，iPhone 才會出聲
  type Req = { requestPermission?: () => Promise<string> };
  const O = DeviceOrientationEvent as unknown as Req;
  const M = DeviceMotionEvent as unknown as Req;
  // 兩個權限都在點的這一下裡同時問：等第一個問完再問第二個，那次點擊可能已經失效。
  // 各自處理結果，一個被拒絕不影響另一個；拒絕了就只能拖曳
  await Promise.all([
    O.requestPermission?.().catch(() => 'denied'),
    M.requestPermission?.().catch(() => 'denied'),
  ]);
  window.addEventListener('deviceorientation', onOrientation);
  window.addEventListener('devicemotion', onMotion);
});

p5.disableFriendlyErrors = true;

new p5((p: p5) => {
  let bg: p5.Shader;
  let photo: p5.Shader;
  let card: p5.Shader;
  let snow: p5.Shader;
  let face: p5.Shader;
  let grain: p5.Shader;
  let quad: p5.Geometry;
  let pics: Loaded[] = [];
  let count = 0; // 點的數量：兩張圖裡比較多的那張
  let fall = 0;
  /** 一直往前走的時間：雪、點在空中打轉用（關掉 loop 也繼續動） */
  let clock = 0;
  let frame = 0;
  /** 札幌模式的雪量和風，慢慢追上天氣資料；常雪模式時沒有風 */
  const calm: SnowConditions = { amount: 0, windX: 0, windY: 0, gust: 0, wetness: 0.5 };
  let weather = calm;
  /** 風累積下來的水平位移，跟 fall 一樣一直往前走，風變了也不會跳 */
  const drift: [number, number] = [0, 0];

  p.setup = async () => {
    p.pixelDensity(Math.min(2, window.devicePixelRatio || 1));
    p.createCanvas(window.innerWidth, window.innerHeight, p.WEBGL);
    p.noStroke();
    quad = p.buildGeometry(() => p.plane(2, 2));
    bg = p.createShader(BG_VERT, BG_FRAG);
    photo = p.createShader(PHOTO_VERT, PHOTO_FRAG);
    card = p.createShader(CARD_VERT, CARD_FRAG);
    snow = p.createShader(SNOW_VERT, SNOW_FRAG);
    face = p.createShader(FACE_VERT, FACE_FRAG);
    grain = p.createShader(GRAIN_VERT, GRAIN_FRAG);
    const settled = await Promise.allSettled(
      ORDER.map(async (name) => {
        const pic = PICS[name];
        const [img, depth] = await Promise.all([p.loadImage(pic.url), p.loadImage(pic.depthUrl)]);
        const top = Math.round(img.height * pic.cropTop);
        const full = img.get(0, top, img.width, img.height - top);
        const photo: [number, number] = [full.width / full.height, 1];
        const grid: [number, number] = [GRID_W, Math.round(GRID_W / photo[0])];
        const color = full.get();
        color.resize(grid[0], grid[1]);
        return { pic, full, color, depth, photo, grid, card: pic.card ?? [2, 2, 2, 2] };
      }),
    );
    // 讀不到的圖跳過；一張都讀不到就在畫面上說
    pics = settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const failed = ORDER.filter((_, i) => settled[i].status === 'rejected');
    if (failed.length) console.error('讀不到圖片：', failed);
    if (!pics.length) {
      const msg = document.createElement('p');
      msg.textContent = `讀不到圖片（${failed.join('、')}）`;
      msg.style.cssText =
        'position:fixed;inset:0;margin:auto;height:1em;text-align:center;color:#6c7472;font:14px Georgia,serif;z-index:20';
      document.body.appendChild(msg);
      return;
    }
    count = Math.max(...pics.map((l) => l.grid[0] * l.grid[1]));
  };
  p.windowResized = () => p.resizeCanvas(window.innerWidth, window.innerHeight);

  p.draw = () => {
    if (!count) return;
    const gl = p.drawingContext as WebGL2RenderingContext;
    const dt = Math.min(0.1, p.deltaTime / 1000);
    if (ctl.auto) t += dt;
    clock += dt;
    frame++;
    stir *= Math.exp(-dt / 2.8);
    // 搖得厲害時雪往上揚，之後慢慢落回
    fall += dt * 0.05 * (1 - 2.4 * stir);
    // 現在是哪兩張：每一圈往下一張走（A → B，下一圈 B → C，最後一張接回第一張）
    if (ctl.auto) lap = Math.floor(t / LOOP);
    const n = pics.length;
    const A = pics[((lap % n) + n) % n];
    const B = pics[(((lap + 1) % n) + n) % n];
    if (ctl.auto) ctl.morph = track(MIX, t);
    // 札幌模式：天氣 → 雪量和風
    if (mode === 'live' && document.visibilityState === 'visible' && live.due()) live.refresh();
    weather = easeConditions(weather, mode === 'live' ? liveConditions(live.view()) : calm, clampDt(dt));
    // 盒子是關起來的，風只讓雪微微往下風處斜：落下速度的三成
    drift[0] += dt * 0.05 * weather.windX * 0.3;
    drift[1] += dt * 0.05 * weather.windY * 0.3;
    // 在空中的點有多少：雪和聲音跟著它
    const cloud = Math.sin(Math.PI * ctl.morph);
    music.update(t, cloud, stir, ctl);

    // 相機：自動的慢鏡頭 + 拖曳 + 傾斜
    const auto = ctl.auto;
    const yaw = ((auto ? orbitYaw(t) : 0) + dragYaw + tiltYaw) * RAD;
    const pitch = clamp((auto ? orbitPitch(t) : 14) + dragPitch + tiltPitch, -45, 70) * RAD;
    const dist = DIST;
    const eye: V3 = [
      -Math.sin(yaw) * Math.cos(pitch) * dist,
      -Math.cos(yaw) * Math.cos(pitch) * dist,
      Math.sin(pitch) * dist,
    ];
    const g = norm(sub([0, 0, -0.02], eye));
    const r = norm(cross(g, [0, 0, 1]));
    const u = cross(r, g);
    const W = p.width;
    const H = p.height;
    // 構圖照影片：橫的畫面裡，左邊一塊和圖一樣比例的直長方形，右邊整片留白，畫面只在長方形裡。
    // 直拿手機時畫面本來就是直的，整個畫面就是那塊長方形。
    const wide = W / H > 1;
    const margin = wide ? H * 0.06 : 0;
    const ph = H - 2 * margin;
    const pw = wide ? ph * PANEL_ASPECT : W;
    placePanel(margin, margin);
    placeDeco(margin, margin, pw, ph, W, wide);
    updateDeco(A.pic, B.pic, ctl.morph, mode === 'live' ? labelText(mode, live.view()) : '札幌');
    const fy = 1 / Math.tan((FOV_V / 2) * RAD);
    // 長方形窄的時候退遠一點，讓盒子放得下
    const fit = Math.min(1, (pw / ph) * 1.25);
    const F: [number, number] = [(fy * fit * ph) / pw, fy * fit];
    const camera = (s: p5.Shader) => {
      s.setUniform('uEye', eye);
      s.setUniform('uR', r);
      s.setUniform('uU', u);
      s.setUniform('uG', g);
      s.setUniform('uF', F);
    };

    // 背景
    gl.disable(gl.DEPTH_TEST);
    p.blendMode(p.BLEND);
    p.shader(bg);
    bg.setUniform('uRes', [W, H]);
    bg.setUniform('uLift', 0);
    p.model(quad);
    // 之後只畫在左邊那塊長方形裡（稍亮一點，像影片裡那塊）
    const d = p.pixelDensity();
    const box = [margin * d, margin * d, pw * d, ph * d] as const;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(...box);
    gl.viewport(...box);
    if (wide) {
      bg.setUniform('uRes', [pw, ph]);
      bg.setUniform('uLift', 0.028);
      p.model(quad);
    }
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    // 照片的點
    p.shader(photo);
    camera(photo);
    for (const [k, l] of [
      ['A', A],
      ['B', B],
    ] as const) {
      photo.setUniform(`uImg${k}`, l.color);
      photo.setUniform(`uDepth${k}`, l.depth);
      photo.setUniform(`uGrid${k}`, l.grid);
      photo.setUniform(`uPhoto${k}`, l.photo);
      photo.setUniform(`uCut${k}`, l.pic.cut);
      photo.setUniform(`uCard${k}`, l.card);
      photo.setUniform(`uSize${k}`, ((l.photo[0] / l.grid[0]) * ctl.size) / 2);
    }
    photo.setUniform('uBox', BOX);
    photo.setUniform('uDepthAmt', ctl.depth);
    photo.setUniform('uMix', ctl.morph);
    photo.setUniform('uTime', clock);
    photo.setUniform('uFrame', frame);
    p.model(quad, count);

    // 卡片：所在的那張圖要飛走時最先走，要落定時最後才出現
    const smooth = (a: number, b: number, v: number) => {
      const k = clamp((v - a) / (b - a), 0, 1);
      return k * k * (3 - 2 * k);
    };
    for (const [l, vis] of [
      [A, 1 - smooth(0, 0.3, ctl.morph)],
      [B, smooth(0.7, 1, ctl.morph)],
    ] as const) {
      if (!l.pic.card || vis <= 0) continue;
      p.shader(card);
      camera(card);
      card.setUniform('uFull', l.full);
      card.setUniform('uCard', l.card);
      card.setUniform('uPhoto', l.photo);
      card.setUniform('uDepthAmt', ctl.depth);
      card.setUniform('uVis', vis);
      card.setUniform('uFrame', frame);
      p.model(quad);
    }

    // 雪：全白的時候最多。札幌模式的雪量照天氣；沒下雪時搖也搖不出雪
    const amount = mode === 'live' ? weather.amount : ctl.snow;
    const shaken = mode === 'live' ? Math.min(1, 3 * amount) : 1;
    const flakes = SNOW_MAX * clamp(amount * (0.35 + 0.65 * cloud) + 0.6 * stir * shaken, 0, 1);
    p.shader(snow);
    camera(snow);
    snow.setUniform('uBox', BOX);
    snow.setUniform('uTime', clock);
    snow.setUniform('uFall', fall);
    snow.setUniform('uStir', stir);
    snow.setUniform('uCount', flakes);
    snow.setUniform('uDrift', drift);
    snow.setUniform('uFrame', frame);
    p.model(quad, SNOW_MAX);

    // 壓克力盒：六面由遠到近畫
    const faces: { c: V3; e1: V3; e2: V3; n: V3 }[] = [
      { c: [BOX[0], 0, 0], e1: [0, BOX[1], 0], e2: [0, 0, BOX[2]], n: [1, 0, 0] },
      { c: [-BOX[0], 0, 0], e1: [0, BOX[1], 0], e2: [0, 0, BOX[2]], n: [-1, 0, 0] },
      { c: [0, BOX[1], 0], e1: [BOX[0], 0, 0], e2: [0, 0, BOX[2]], n: [0, 1, 0] },
      { c: [0, -BOX[1], 0], e1: [BOX[0], 0, 0], e2: [0, 0, BOX[2]], n: [0, -1, 0] },
      { c: [0, 0, BOX[2]], e1: [BOX[0], 0, 0], e2: [0, BOX[1], 0], n: [0, 0, 1] },
      { c: [0, 0, -BOX[2]], e1: [BOX[0], 0, 0], e2: [0, BOX[1], 0], n: [0, 0, -1] },
    ];
    faces.sort((a, b) => dot(sub(b.c, eye), sub(b.c, eye)) - dot(sub(a.c, eye), sub(a.c, eye)));
    p.shader(face);
    gl.depthMask(false); // p5 換著色器時會重新打開寫入深度，所以放在 shader() 之後
    camera(face);
    for (const f of faces) {
      face.setUniform('uC', f.c);
      face.setUniform('uE1', f.e1);
      face.setUniform('uE2', f.e2);
      face.setUniform('uN', f.n);
      face.setUniform('uAlpha', 1);
      p.model(quad);
    }
    gl.depthMask(true);

    // 顆粒（整個畫面）
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.DEPTH_TEST);
    p.shader(grain);
    grain.setUniform('uFrame', frame);
    p.model(quad);
  };
}, stage);

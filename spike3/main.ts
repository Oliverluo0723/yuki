// 用完就丟的習作三：黑暗裡該有什麼。
// 要回答一件事：天空的微光、雪地、遠處的光，哪些留、哪些不要。
// 左下角三個開關，一開始全關（＝作品現在的樣子）。網址加 ?on 則一開始全開。
// 不進作品本體，沒有測試。
import p5 from 'p5';
import { DragSource } from '../src/input/drag';
import { smoothView, viewFromYawPitch } from '../src/input/look';
import { OrientationSource } from '../src/input/orientation';
import { SHUTTER } from '../src/render/shaders';
import { activeCount, adjustBudget, followCount } from '../src/snow/budget';
import { clockAgo, startClock, stepClock } from '../src/snow/clock';
import { clampDt, easeConditions } from '../src/snow/ease';
import { SnowSound } from '../src/sound/engine';
import { soundParams, windSwell } from '../src/sound/params';
import type { SnowConditions, View } from '../src/types';
import { mountDevPanel, overrides, stats, tunables } from '../src/ui/devPanel';
import { noticeFor, showEntry, showNotice } from '../src/ui/entry';
import { driftConditions } from '../src/weather/drift';
import { type Layers, NightView } from './nightView';

const stage = document.getElementById('stage');
if (!stage) throw new Error('#stage not found');

p5.disableFriendlyErrors = true;

const sound = new SnowSound();
const params = new URLSearchParams(location.search);

// 三個開關
const wanted: Record<keyof Layers, boolean> = {
  sky: params.has('on'),
  ground: params.has('on'),
  far: params.has('on'),
};
const NAMES: Record<keyof Layers, string> = { sky: '天空', ground: '地面', far: '遠光' };
const bar = document.getElementById('switches');
for (const key of Object.keys(NAMES) as (keyof Layers)[]) {
  const b = document.createElement('button');
  b.type = 'button';
  const show = () => {
    b.textContent = `${NAMES[key]} ${wanted[key] ? '開' : '關'}`;
    b.classList.toggle('on', wanted[key]);
  };
  b.addEventListener('pointerdown', (e) => e.stopPropagation());
  b.addEventListener('click', () => {
    wanted[key] = !wanted[key];
    show();
  });
  show();
  bar?.appendChild(b);
}

if (params.has('dev')) {
  mountDevPanel();
  Object.assign(window, { yuki: { overrides, tunables, stats, sound, wanted } });
}

const orientation = new OrientationSource();
const drag = new DragSource(stage, { yaw: 0, pitch: 4 }, () => orientation.recenter());

const desktop = window.matchMedia('(pointer: fine)').matches;
showEntry({
  desktop,
  url: location.origin + location.pathname,
  onStart: () => sound.start(),
}).then((result) => {
  if (result === 'granted') orientation.start();
  const notice = noticeFor(result, desktop);
  if (notice) showNotice(notice);
});

new p5((p: p5) => {
  let night: NightView;
  let t = Math.random() * 10_000;
  const target = (): SnowConditions => ({ ...driftConditions(t), ...overrides.conditions });
  let eased = target();
  let clock = startClock();
  let view: View = drag.current();
  const layers: Layers = { sky: +wanted.sky, ground: +wanted.ground, far: +wanted.far };

  const BUDGET_MIN = 1500;
  let budget = Math.min(
    tunables.budgetMax,
    window.matchMedia('(pointer: coarse)').matches ? 9000 : 14000,
  );
  let flakes = 0;
  let frames = 0;
  let fpsSince = performance.now();

  p.setup = () => {
    p.pixelDensity(Math.min(2, window.devicePixelRatio || 1));
    p.createCanvas(window.innerWidth, window.innerHeight, p.WEBGL);
    night = new NightView(p);
  };
  p.windowResized = () => {
    p.resizeCanvas(window.innerWidth, window.innerHeight);
  };

  p.draw = () => {
    const dt = clampDt(p.deltaTime / 1000);
    t += dt;

    const o = overrides.look;
    const want = o
      ? viewFromYawPitch(o.yaw, o.pitch)
      : (orientation.current(tunables.holdDeg) ?? drag.current());
    view = smoothView(view, want, dt);

    eased = easeConditions(eased, target(), dt);
    const swell = windSwell(t, eased.gust);
    sound.update(soundParams(eased), swell, dt, tunables.volume);

    clock = stepClock(clock, eased, swell, dt);
    flakes = followCount(flakes, activeCount(eased.amount, budget), dt);

    // 開關用 0.3 秒左右漸變，切換時看得出差在哪，又不會閃一下
    const k = 1 - Math.exp(-dt / 0.12);
    for (const key of Object.keys(layers) as (keyof Layers)[]) {
      layers[key] += (+wanted[key] - layers[key]) * k;
    }

    night.draw({
      view,
      t,
      clock,
      before: clockAgo(clock, eased, swell, SHUTTER),
      wetness: eased.wetness,
      flakes,
      layers,
      haze: eased.amount,
    });

    frames++;
    const now = performance.now();
    const elapsed = now - fpsSince;
    if (elapsed >= 1000) {
      if (elapsed < 2000) {
        const fps = (frames * 1000) / elapsed;
        budget = adjustBudget(budget, fps, BUDGET_MIN, tunables.budgetMax);
        stats.fps = Math.round(fps);
        stats.flakes = Math.round(flakes);
        stats.budget = budget;
      }
      frames = 0;
      fpsSince = now;
    }
  };
}, stage);

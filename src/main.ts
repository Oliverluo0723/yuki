import p5 from 'p5';
import { DragSource } from './input/drag';
import { smoothView, viewFromYawPitch } from './input/look';
import { OrientationSource } from './input/orientation';
import { NightView } from './render/nightView';
import { SHUTTER } from './render/shaders';
import { activeCount, adjustBudget, followCount } from './snow/budget';
import { clockAgo, startClock, stepClock } from './snow/clock';
import { clampDt, easeConditions } from './snow/ease';
import { SnowSound } from './sound/engine';
import { soundParams, windSwell } from './sound/params';
import type { Mode, SnowConditions, View } from './types';
import { mountDevPanel, overrides, stats, tunables } from './ui/devPanel';
import { noticeFor, showEntry, showNotice, silentSensorNotice } from './ui/entry';
import { mountLabel } from './ui/label';
import { labelText } from './ui/labelText';
import { driftConditions } from './weather/drift';
import { browserFetchJson, LiveWeather, liveConditions } from './weather/live';
import { PLACES } from './weather/places';

const stage = document.getElementById('stage');
if (!stage) throw new Error('#stage not found');

// p5 預設每次呼叫都檢查參數，正式執行時不需要
p5.disableFriendlyErrors = true;

const sound = new SnowSound();

const dev = new URLSearchParams(location.search).has('dev');
if (dev) {
  mountDevPanel();
  // 開發時可以在主控台直接改：yuki.overrides.look = { yaw: 180, pitch: 0 }
  Object.assign(window, { yuki: { overrides, tunables, stats, sound } });
}

// 視線：有感測器就用手機的姿態；沒有（電腦、權限被拒）就按住拖曳轉頭。
// 有感測器時，點一下畫面把現在面對的方向重新當成「前」。
const orientation = new OrientationSource();
const DESKTOP_START_PITCH = 14; // 一開始稍微往上看，燈在畫面上緣
const drag = new DragSource(stage, { yaw: 0, pitch: DESKTOP_START_PITCH }, () =>
  orientation.recenter(),
);

// 兩個模式：常雪（預設）與札幌現在的天氣。點右下角的標籤切換。
let mode: Mode = 'free';
const live = new LiveWeather(browserFetchJson, PLACES, Date.now);
const label = mountLabel(() => {
  mode = mode === 'free' ? 'live' : 'free';
  // 切回常雪時不丟資料：一小時內再切回來不用等。
  // 沒有可用的資料、或已滿 15 分鐘才重新抓，連續切換不會送出一串請求。
  if (mode === 'live' && (live.due() || live.view().kind === 'unavailable')) live.refresh();
});

// 入口：點一下之後才能讀手機的姿態
const desktop = window.matchMedia('(pointer: fine)').matches;
showEntry({
  desktop,
  url: location.origin + location.pathname,
  onStart: () => sound.start(), // 聲音必須在這一下點擊裡開始
}).then((result) => {
  if (result === 'granted') orientation.start();
  const notice = noticeFor(result, desktop);
  if (notice) showNotice(notice);
  // Android 不會詢問權限，感測器被擋掉時只會一直沒有資料：等一下還是沒有就說明
  else if (result === 'granted') {
    setTimeout(() => {
      const silent = silentSensorNotice(orientation.current(0) !== null, desktop);
      if (silent) showNotice(silent);
    }, 2500);
  }
});

new p5((p: p5) => {
  let night: NightView;

  // 每次打開從不同的時間點開始，常雪模式的天氣才不會每次都一樣
  let t = Math.random() * 10_000;
  const target = (): SnowConditions => ({
    // 實際模式只讀天氣資料；沒有資料就沒有雪，絕不用模擬的補上
    ...(mode === 'live' ? liveConditions(live.view()) : driftConditions(t)),
    ...overrides.conditions,
  });
  let eased = target();
  let clock = startClock();
  let view: View = drag.current();

  // 雪片數量：手機先少一點，之後每秒依幀率調整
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

    // 視線
    const o = overrides.look;
    const wanted = o
      ? viewFromYawPitch(o.yaw, o.pitch)
      : (orientation.current(tunables.holdDeg) ?? drag.current());
    view = smoothView(view, wanted, dt);

    // 模式 → 條件
    if (mode === 'live' && document.visibilityState === 'visible' && live.due()) live.refresh();
    label.set(labelText(mode, live.view()));
    const goal = target();
    eased = easeConditions(eased, goal, dt);
    // 風聲和畫面上的陣風用同一條曲線，一起一陣一陣
    const swell = windSwell(t, eased.gust);
    sound.update(soundParams(eased), swell, dt, tunables.volume);

    // 雪
    clock = stepClock(clock, eased, swell, dt);
    flakes = followCount(flakes, activeCount(eased.amount, budget), dt);

    night.draw({
      view,
      t,
      clock,
      before: clockAgo(clock, eased, swell, SHUTTER),
      wetness: eased.wetness,
      flakes,
    });

    // 每秒量一次幀率，調整雪片數量
    frames++;
    const now = performance.now();
    const elapsed = now - fpsSince;
    if (elapsed >= 1000) {
      // 分頁剛從背景回來時這一秒不準，跳過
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

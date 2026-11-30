import GUI from 'lil-gui';
import type { SnowConditions } from '../types';

/** 要在裝置上用眼睛調的數值。 */
export interface Tunables {
  /** 一般拿手機時螢幕往後仰幾度算作平視 */
  holdDeg: number;
  /** 雪片數量的上限 */
  budgetMax: number;
  /** 聲音的整體音量，1 = 預設，0 = 靜音 */
  volume: number;
}

/** 開發面板蓋掉的值；null／沒有的欄位表示交還給裝置和天氣。 */
export interface Overrides {
  /** 固定視線（度）：yaw 往右為正，pitch 往上為正 */
  look: { yaw: number; pitch: number } | null;
  conditions: Partial<SnowConditions>;
}

export const tunables: Tunables = {
  holdDeg: 22,
  budgetMax: 16000,
  volume: 1,
};

export const overrides: Overrides = { look: null, conditions: {} };

/** 面板上顯示用，main 每秒更新。 */
export const stats = { fps: 0, flakes: 0, budget: 0 };

/** 只在網址有 ?dev 時呼叫。這個面板不給觀眾用。 */
export function mountDevPanel(): void {
  const gui = new GUI({ title: 'Yuki dev' });

  const look = { 覆寫: false, yaw: 0, pitch: 20 };
  const syncLook = () => {
    overrides.look = look.覆寫 ? { yaw: look.yaw, pitch: look.pitch } : null;
  };
  const lookFolder = gui.addFolder('視線');
  lookFolder.add(look, '覆寫').onChange(syncLook);
  lookFolder.add(look, 'yaw', -180, 180, 1).onChange(syncLook);
  lookFolder.add(look, 'pitch', -85, 85, 1).onChange(syncLook);

  const sky = { 覆寫: false, amount: 0.6, windX: 0, windY: 0, gust: 0.3, wetness: 0.2 };
  const syncSky = () => {
    const { 覆寫, ...values } = sky;
    overrides.conditions = 覆寫 ? values : {};
  };
  const skyFolder = gui.addFolder('天氣');
  skyFolder.add(sky, '覆寫').onChange(syncSky);
  skyFolder.add(sky, 'amount', 0, 1, 0.01).onChange(syncSky);
  skyFolder.add(sky, 'windX', -2.75, 2.75, 0.01).onChange(syncSky);
  skyFolder.add(sky, 'windY', -2.75, 2.75, 0.01).onChange(syncSky);
  skyFolder.add(sky, 'gust', 0, 1, 0.01).onChange(syncSky);
  skyFolder.add(sky, 'wetness', 0, 1, 0.01).onChange(syncSky);

  const tune = gui.addFolder('數值');
  tune.add(tunables, 'holdDeg', 0, 45, 1);
  tune.add(tunables, 'budgetMax', 1500, 30000, 500);
  tune.add(tunables, 'volume', 0, 3, 0.05);

  const info = gui.addFolder('狀態');
  info.add(stats, 'fps').listen().disable();
  info.add(stats, 'flakes').listen().disable();
  info.add(stats, 'budget').listen().disable();
}

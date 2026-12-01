// 用完就丟的習作三。照抄 src/render/nightView.ts，只換掉背景，並多畫遠處的光。
import type p5 from 'p5';
import { rightOf } from '../src/input/look';
import {
  GLOW_FRAG,
  GLOW_VERT,
  LAMP,
  LAMP_COLOR,
  LAMP_HOT,
  POST_FRAG,
  POST_VERT,
  SNOW_FRAG,
} from '../src/render/shaders';
import type { SnowClock } from '../src/snow/clock';
import type { V3, View } from '../src/types';
import { BACK_FRAG, BACK_VERT, EYE, FAR_LAMPS, FAR_LIGHTS, SNOW_VERT } from './shaders';

const RAD = Math.PI / 180;
const FOV_LONG_SIDE = 62;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 三個開關，各自 0–1（切換時用一點時間漸變）。 */
export interface Layers {
  sky: number;
  ground: number;
  far: number;
}

export interface NightFrame {
  view: View;
  t: number;
  clock: SnowClock;
  before: SnowClock;
  wetness: number;
  flakes: number;
  layers: Layers;
  /** 0–1：雪量。雪越大，遠處越快被吃掉 */
  haze: number;
}

export class NightView {
  private readonly back: p5.Shader;
  private readonly glow: p5.Shader;
  private readonly snow: p5.Shader;
  private readonly post: p5.Shader;
  private readonly quad: p5.Geometry;

  constructor(private readonly p: p5) {
    p.noStroke();
    this.quad = p.buildGeometry(() => p.plane(2, 2));
    this.back = p.createShader(BACK_VERT, BACK_FRAG);
    this.glow = p.createShader(GLOW_VERT, GLOW_FRAG);
    this.snow = p.createShader(SNOW_VERT, SNOW_FRAG);
    this.post = p.createShader(POST_VERT, POST_FRAG);
  }

  draw(f: NightFrame): void {
    const p = this.p;
    const gl = p.drawingContext as WebGL2RenderingContext;
    gl.disable(gl.DEPTH_TEST);

    const W = p.width;
    const H = p.height;
    const fl = 1 / Math.tan((FOV_LONG_SIDE / 2) * RAD);
    const F = H >= W ? [(fl * H) / W, fl] : [fl, (fl * W) / H];
    const r = rightOf(f.view);
    const camera = (s: p5.Shader) => {
      s.setUniform('uR', r);
      s.setUniform('uU', f.view.u);
      s.setUniform('uG', f.view.g);
      s.setUniform('uF', F);
    };

    // 背景：天空和雪地
    p.blendMode(p.BLEND);
    p.shader(this.back);
    camera(this.back);
    this.back.setUniform('uRes', [W, H]);
    this.back.setUniform('uTime', f.t);
    this.back.setUniform('uSky', f.layers.sky);
    this.back.setUniform('uGround', f.layers.ground);
    this.back.setUniform('uFar', f.layers.far);
    this.back.setUniform('uHaze', f.haze);
    p.model(this.quad);

    p.blendMode(p.ADD);
    p.shader(this.glow);
    camera(this.glow);
    const glow = (center: V3, radius: number, color: V3, alpha: number) => {
      if (alpha < 0.003) return;
      this.glow.setUniform('uCenter', center);
      this.glow.setUniform('uRadius', radius);
      this.glow.setUniform('uColor', color);
      this.glow.setUniform('uAlpha', alpha);
      p.model(this.quad);
    };

    // 遠處的光：每一個只是一個小亮點和一圈被雪霧暈開的光。隔著落雪看，會微微閃動
    if (f.layers.far > 0) {
      const reach = 95 - 50 * f.haze;
      const light = (at: V3, color: V3, power: number, i: number, lamp: boolean) => {
        const d = Math.hypot(at[0], at[1], at[2]);
        const facing = smooth(0.04, 0.3, dot(at, f.view.g) / d);
        if (facing <= 0) return;
        const flicker =
          0.86 + 0.09 * Math.sin(f.t * (5.1 + i * 1.3) + i * 4) + 0.05 * Math.sin(f.t * 13.7 + i);
        const a = power * Math.exp(-d / reach) * facing * f.layers.far * flicker;
        // 路燈下面那一團被照亮的落雪：把燈和它在地上的光連成一個柔和的形狀
        if (lamp) {
          const air = a * (0.4 + 0.9 * f.haze);
          glow([at[0], at[1], at[2] - 1.3], 1.5, color, 0.2 * air);
          glow([at[0], at[1], at[2] - 2.8], 2.3, color, 0.15 * air);
          glow([at[0], at[1], at[2] - 4.2], 3.0, color, 0.1 * air);
        }
        glow(at, 1.5 + 0.07 * d, color, 0.3 * a);
        glow(at, 0.6 + 0.02 * d, color, 0.7 * a);
        glow(at, 0.2 + 0.004 * d, LAMP_HOT, 2.4 * a);
      };
      FAR_LAMPS.forEach((at, i) => {
        light(at, LAMP_COLOR, 1, i, true);
      });
      FAR_LIGHTS.forEach((l, i) => {
        light(l.at, l.color, l.power, i + 7, false);
      });
    }

    // 眼前這盞燈
    const lampDist = Math.hypot(LAMP[0], LAMP[1], LAMP[2]);
    const facing = smooth(0.04, 0.3, dot(LAMP, f.view.g) / lampDist);
    if (facing > 0) {
      glow(LAMP, 4.2, LAMP_COLOR, 0.2 * facing);
      glow(LAMP, 1.1, LAMP_COLOR, 0.55 * facing);
      glow(LAMP, 0.3, LAMP_HOT, facing);
      glow([LAMP[0], LAMP[1], LAMP[2] - 2.4], 4.5, LAMP_COLOR, 0.07 * facing);
    }

    // 雪
    const count = Math.ceil(f.flakes);
    if (count > 0) {
      p.shader(this.snow);
      camera(this.snow);
      this.snow.setUniform('uRes', [W, H]);
      this.snow.setUniform('uTime', f.t);
      this.snow.setUniform('uFall', f.clock.fall);
      this.snow.setUniform('uDrift', [f.clock.driftX, f.clock.driftY]);
      this.snow.setUniform('uFallPrev', f.before.fall);
      this.snow.setUniform('uDriftPrev', [f.before.driftX, f.before.driftY]);
      this.snow.setUniform('uWet', f.wetness);
      this.snow.setUniform('uCount', f.flakes);
      this.snow.setUniform('uFloor', f.layers.ground > 0.5 ? -EYE : -100);
      p.model(this.quad, count);
    }

    // 四角壓暗、顆粒
    p.shader(this.post);
    this.post.setUniform('uRes', [W, H]);
    this.post.setUniform('uDensity', p.pixelDensity());
    this.post.setUniform('uSeed', Math.floor(Math.random() * 997));
    p.blendMode(p.MULTIPLY);
    this.post.setUniform('uGrain', 0);
    p.model(this.quad);
    p.blendMode(p.BLEND);
    this.post.setUniform('uGrain', 1);
    p.model(this.quad);
  }
}

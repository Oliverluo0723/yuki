import type p5 from 'p5';
import { rightOf } from '../input/look';
import type { SnowClock } from '../snow/clock';
import type { V3, View } from '../types';
import {
  GLOW_FRAG,
  GLOW_VERT,
  LAMP,
  LAMP_COLOR,
  LAMP_HOT,
  POST_FRAG,
  POST_VERT,
  SKY_FRAG,
  SKY_VERT,
  SNOW_FRAG,
  SNOW_VERT,
} from './shaders';

const RAD = Math.PI / 180;
const FOV_LONG_SIDE = 62; // 畫面長邊的視角（度）
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 這一格要畫的東西。 */
export interface NightFrame {
  view: View;
  /** 秒：雪片打轉、閃動用 */
  t: number;
  clock: SnowClock;
  /** SHUTTER 秒前的 clock：畫短線用 */
  before: SnowClock;
  wetness: number;
  /** 要畫幾片（可以有小數：最上面那幾百片逐漸淡入淡出） */
  flakes: number;
}

/**
 * 夜裡一盞燈和雪，用 p5 的 WEBGL 畫。只負責畫，不知道雪量從哪裡來、視線從哪裡來。
 * 每一格依序：夜空 → 燈的光暈（相加）→ 雪（相加，一次畫 N 份）→ 四角壓暗（相乘）→ 顆粒。
 */
export class NightView {
  private readonly sky: p5.Shader;
  private readonly glow: p5.Shader;
  private readonly snow: p5.Shader;
  private readonly post: p5.Shader;
  /** 一個 −1…1 的正方形：全螢幕、光暈、每一片雪都是它 */
  private readonly quad: p5.Geometry;

  constructor(private readonly p: p5) {
    p.noStroke(); // 不然 p5 會另外畫正方形的邊
    this.quad = p.buildGeometry(() => p.plane(2, 2));
    this.sky = p.createShader(SKY_VERT, SKY_FRAG);
    this.glow = p.createShader(GLOW_VERT, GLOW_FRAG);
    this.snow = p.createShader(SNOW_VERT, SNOW_FRAG);
    this.post = p.createShader(POST_VERT, POST_FRAG);
  }

  draw(f: NightFrame): void {
    const p = this.p;
    const gl = p.drawingContext as WebGL2RenderingContext;
    // 所有東西照畫的順序疊。不關掉的話，前面的雪片會擋掉後面的（p5 換著色器時會重新打開寫入深度）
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

    // 夜空
    p.blendMode(p.BLEND);
    p.shader(this.sky);
    camera(this.sky);
    p.model(this.quad);

    // 燈：燈本身和它在雪霧裡的光暈。燈在畫面邊緣或背後時淡出
    p.blendMode(p.ADD);
    const lampDist = Math.hypot(LAMP[0], LAMP[1], LAMP[2]);
    const facing = smooth(0.04, 0.3, dot(LAMP, f.view.g) / lampDist);
    if (facing > 0) {
      p.shader(this.glow);
      camera(this.glow);
      const glow = (center: V3, radius: number, color: V3, alpha: number) => {
        this.glow.setUniform('uCenter', center);
        this.glow.setUniform('uRadius', radius);
        this.glow.setUniform('uColor', color);
        this.glow.setUniform('uAlpha', alpha * facing);
        p.model(this.quad);
      };
      glow(LAMP, 4.2, LAMP_COLOR, 0.2);
      glow(LAMP, 1.1, LAMP_COLOR, 0.55);
      glow(LAMP, 0.3, LAMP_HOT, 1);
      // 燈下那一團被照亮的空氣
      glow([LAMP[0], LAMP[1], LAMP[2] - 2.4], 4.5, LAMP_COLOR, 0.07);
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

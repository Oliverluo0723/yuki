// 習作四的音樂，全部用 Web Audio 合成，照影片的聲音分析做的：
// - C 小調，主要是 C、E♭、G、B♭（Cm7）；中段加進 D♭，後段走到 B♭、E♭、F，再回到 C。
// - 很暖、很悶：能量幾乎都在 100–2000 Hz，2 kHz 以上幾乎沒有。
// - 是音符不是噪音；沒有鼓、沒有固定拍子。
// - 前段稀疏的單音，中段低音進來，後段是 0.2–0.45 秒一下的密集回音（磁帶延遲的 repeats）。
// 對到畫面：完整的時候稀疏、乾淨；散開時回音變多、顆粒變密、低音進來；全白時最滿；聚回時慢慢收。

type Chord = { root: number; pad: number[]; notes: number[] };

const C = 48; // MIDI C3
/** 40 秒一圈，跟畫面的循環一樣 */
const PLAN: { at: number; chord: Chord }[] = [
  // 完整：Cm9
  { at: 0, chord: { root: C - 12, pad: [C, C + 7, C + 10, C + 15], notes: [60, 63, 67, 70, 74, 75] } },
  // 開始散：D♭ 在 C 上面，凍住的感覺
  { at: 12, chord: { root: C - 12, pad: [C + 1, C + 5, C + 8, C + 12], notes: [60, 61, 65, 68, 72, 73] } },
  { at: 19, chord: { root: C - 11, pad: [C + 1, C + 5, C + 8, C + 13], notes: [61, 65, 68, 72, 77] } },
  // 聚回：A♭ → B♭
  { at: 26, chord: { root: C - 16, pad: [C - 4, C + 3, C + 7, C + 12], notes: [60, 63, 67, 68, 72, 75] } },
  { at: 30, chord: { root: C - 14, pad: [C - 2, C + 2, C + 5, C + 10], notes: [62, 65, 70, 74, 77] } },
  // 回到完整前：E♭ / G，然後循環回 Cm
  { at: 34, chord: { root: C - 5, pad: [C + 3, C + 7, C + 10, C + 14], notes: [63, 67, 70, 74, 79] } },
];
const LOOP = 40;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function chordAt(t: number): number {
  const s = ((t % LOOP) + LOOP) % LOOP;
  let i = 0;
  for (let k = 0; k < PLAN.length; k++) if (s >= PLAN[k].at) i = k;
  return i;
}

/** 4.5 秒、偏暗的殘響：雜訊乘上衰減，再做一點低通 */
function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const x = (Math.random() * 2 - 1) * (1 - i / n) ** 2.6;
      lp += (x - lp) * 0.22;
      d[i] = lp;
    }
  }
  return buf;
}

export interface MusicControls {
  /** 0–1，整體音量 */
  volume: number;
  /** 0–1，越大越亮 */
  tone: number;
  /** 0–1，回音重複多少 */
  repeats: number;
}

export class Music {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private tone!: BiquadFilterNode;
  private padBus!: GainNode;
  private padFilter!: BiquadFilterNode;
  private dry!: GainNode;
  private delay!: DelayNode;
  private feedback!: GainNode;
  private loopTone!: BiquadFilterNode;
  private sub!: OscillatorNode;
  private subGain!: GainNode;
  private air!: GainNode;
  private wow!: OscillatorNode;
  private pad: { oscs: OscillatorNode[]; gain: GainNode }[] = [];
  private chord = -1;
  private nextNote = 0;
  private stirred = 0;

  /** 一定要在使用者點畫面的那一下裡呼叫（iPhone 才會出聲） */
  start(): void {
    if (this.ctx) return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    void ctx.resume();
    const now = ctx.currentTime;

    // 輸出：音量 → 淡入 → 壓縮 → 整體低通（悶）→ 喇叭
    // 淡入獨立一個節點：音量每一格都在調，放在同一個節點上會蓋掉淡入
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const fade = ctx.createGain();
    fade.gain.setValueAtTime(0, now);
    fade.gain.linearRampToValueAtTime(1, now + 4); // 一開始慢慢進來
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 3;
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 3200;
    this.tone.Q.value = 0.4;
    this.master.connect(fade).connect(comp).connect(this.tone).connect(ctx.destination);

    // 殘響
    const verb = ctx.createConvolver();
    verb.buffer = makeImpulse(ctx, 4.5);
    const verbGain = ctx.createGain();
    verbGain.gain.value = 0.55;
    verb.connect(verbGain).connect(this.master);

    // 磁帶延遲：0.45 秒（影片裡回音的間隔），回授裡有低通，越後面的回音越暗；時間被慢慢搖動
    this.delay = ctx.createDelay(2);
    this.delay.delayTime.value = 0.45;
    this.feedback = ctx.createGain();
    this.feedback.gain.value = 0.35;
    this.loopTone = ctx.createBiquadFilter();
    this.loopTone.type = 'lowpass';
    this.loopTone.frequency.value = 1600;
    this.delay.connect(this.loopTone).connect(this.feedback).connect(this.delay);
    const delayOut = ctx.createGain();
    delayOut.gain.value = 0.6;
    this.loopTone.connect(delayOut);
    delayOut.connect(this.master);
    delayOut.connect(verb);

    this.wow = ctx.createOscillator();
    this.wow.frequency.value = 0.31;
    const wowDepth = ctx.createGain();
    wowDepth.gain.value = 0.003; // ±3 ms
    this.wow.connect(wowDepth).connect(this.delay.delayTime);
    const wowCents = ctx.createGain();
    wowCents.gain.value = 7; // 音高 ±7 cents，像磁帶
    this.wow.connect(wowCents);
    this.wow.start();

    // 單音：乾的一點點 + 送進延遲和殘響
    this.dry = ctx.createGain();
    this.dry.gain.value = 0.5;
    this.dry.connect(this.master);
    this.dry.connect(this.delay);
    this.dry.connect(verb);

    // 長音墊底
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 650;
    this.padFilter.Q.value = 0.3;
    this.padBus = ctx.createGain();
    this.padBus.gain.value = 0.16;
    this.padFilter.connect(this.padBus);
    this.padBus.connect(this.master);
    this.padBus.connect(verb);
    // 讓墊底的音高也跟著磁帶搖
    this.padWow = wowCents;

    // 低音：散開時進來
    this.sub = ctx.createOscillator();
    this.sub.type = 'sine';
    this.sub.frequency.value = hz(C - 12);
    this.subGain = ctx.createGain();
    this.subGain.gain.value = 0;
    this.sub.connect(this.subGain).connect(this.master);
    this.sub.start();

    // 空氣：很輕的帶通雜訊，全白時多一點
    const noise = ctx.createBufferSource();
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    noise.buffer = nb;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.6;
    this.air = ctx.createGain();
    this.air.gain.value = 0.004;
    noise.connect(bp).connect(this.air).connect(this.master);
    noise.start();
  }

  private padWow: GainNode | null = null;

  /** 每一格呼叫。t 是畫面循環的時間（秒），cloud 0–1，stir 0–1（搖過的程度） */
  update(t: number, cloud: number, stir: number, c: MusicControls): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const k = 0.15; // 參數變化的時間常數（秒）

    this.master.gain.setTargetAtTime(0.8 * c.volume, now, 0.3);
    this.tone.frequency.setTargetAtTime(1400 + 3400 * c.tone, now, k);
    this.padFilter.frequency.setTargetAtTime(450 + 500 * c.tone + 250 * cloud, now, k);
    this.loopTone.frequency.setTargetAtTime(900 + 1400 * c.tone, now, k);
    // 散開時回音變多
    this.feedback.gain.setTargetAtTime(Math.min(0.82, c.repeats * (0.45 + 0.45 * cloud)), now, k);
    this.subGain.gain.setTargetAtTime(0.22 * clamp01((cloud - 0.15) / 0.45), now, 0.6);
    this.air.gain.setTargetAtTime(0.004 + 0.02 * cloud + 0.03 * stir, now, 0.4);

    // 換和弦：新的長音慢慢進來，舊的慢慢走
    const i = chordAt(t);
    if (i !== this.chord) {
      this.chord = i;
      const ch = PLAN[i].chord;
      for (const v of this.pad) {
        v.gain.gain.cancelScheduledValues(now);
        v.gain.gain.setTargetAtTime(0, now, 1.6);
        for (const o of v.oscs) o.stop(now + 9);
      }
      this.pad = ch.pad.map((m) => this.padVoice(m, now));
      this.sub.frequency.setTargetAtTime(hz(ch.root), now, 0.8);
    }

    // 單音：完整時 1.5–4 秒一顆；越散越密，散到一半以上會一串一串地出來（像影片裡密集的回音）
    if (now >= this.nextNote) {
      const ch = PLAN[this.chord].chord;
      const burst = cloud > 0.45 && Math.random() < 0.35 * cloud;
      const n = burst ? 3 + Math.floor(Math.random() * 4) : 1;
      for (let j = 0; j < n; j++) {
        const m = ch.notes[Math.floor(Math.random() * ch.notes.length)] + (Math.random() < 0.25 ? 12 : 0);
        this.pluck(m, now + 0.03 + j * (0.18 + Math.random() * 0.12), burst ? 0.35 : 0.6 + Math.random() * 0.3);
      }
      const gap = (1.5 + Math.random() * 2.5) * (1 - 0.7 * cloud);
      this.nextNote = now + Math.max(0.25, gap) + (burst ? n * 0.25 : 0);
    }

    // 搖一下：一串往上的細碎音
    if (stir > 0.95 && now - this.stirred > 1.5) {
      this.stirred = now;
      const ch = PLAN[this.chord].chord;
      const ns = [...ch.notes].sort((a, b) => a - b);
      for (let j = 0; j < 10; j++) {
        this.pluck(ns[j % ns.length] + 12 * Math.floor(j / ns.length), now + j * 0.07, 0.25);
      }
    }
  }

  private padVoice(m: number, at: number): { oscs: OscillatorNode[]; gain: GainNode } {
    const ctx = this.ctx as AudioContext;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.setTargetAtTime(1, at, 2.2); // 很慢地進來
    gain.connect(this.padFilter);
    // 停掉之後把連線拆掉：磁帶搖晃的 LFO 一直在跑，不拆的話舊的聲音會一直留在音訊圖裡
    let alive = 2;
    const oscs = [-6, 6].map((cents) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(m);
      o.detune.value = cents;
      if (this.padWow) this.padWow.connect(o.detune);
      const g = ctx.createGain();
      g.gain.value = 0.12;
      o.connect(g).connect(gain);
      o.onended = () => {
        if (this.padWow) this.padWow.disconnect(o.detune);
        o.disconnect();
        g.disconnect();
        if (--alive === 0) gain.disconnect();
      };
      o.start(at);
      return o;
    });
    return { oscs, gain };
  }

  /** 一顆像悶住的鋼琴的音：基音 + 兩個泛音，馬上起音、慢慢衰減 */
  private pluck(m: number, at: number, vel: number): void {
    const ctx = this.ctx as AudioContext;
    const f = hz(m);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.22 * vel, at + 0.006);
    env.gain.setTargetAtTime(0, at + 0.006, 0.7);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(4000, f * 5), at);
    lp.frequency.setTargetAtTime(f * 1.5, at, 0.4); // 起音亮、很快變暗
    env.connect(lp).connect(this.dry);
    let alive = 3;
    const parts: [number, number, OscillatorType][] = [
      [1, 1, 'sine'],
      [2, 0.28, 'sine'],
      [3, 0.08, 'triangle'],
    ];
    for (const [mult, amp, type] of parts) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * mult;
      o.detune.value = (Math.random() - 0.5) * 8;
      const g = ctx.createGain();
      g.gain.value = amp;
      o.connect(g).connect(env);
      o.onended = () => {
        o.disconnect();
        g.disconnect();
        if (--alive === 0) {
          env.disconnect();
          lp.disconnect();
        }
      };
      o.start(at);
      o.stop(at + 4.5);
    }
  }
}

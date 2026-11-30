export type V3 = [number, number, number];

/**
 * 視線。世界座標 x 向右、y 向前（一開始面對的方向，當作北）、z 向上，眼睛在原點。
 * g 是看出去的方向，u 是螢幕的「上」；兩個都是單位向量，而且互相垂直。
 */
export interface View {
  g: V3;
  u: V3;
}

/**
 * 兩個模式都產生這份資料，之後所有程式只讀它。
 * windX、windY = 水平速度 ÷ 落下速度（tan 斜角）。windX 正值往右（東），windY 正值往前（北）。
 */
export interface SnowConditions {
  /** 0–1，雪量。0 = 沒有雪 */
  amount: number;
  windX: number;
  windY: number;
  /** 0–1，風忽強忽弱的程度 */
  gust: number;
  /** 0–1，0 = 又乾又輕，1 = 又濕又重 */
  wetness: number;
}

export type Mode = 'free' | 'live';

export interface Place {
  name: string;
  lat: number;
  lon: number;
}

/**
 * 實際模式看的地點：只看札幌，畫面和標籤才是同一個地方。
 * 程式仍然可以看好幾個地點、挑雪下得最大的那一個（見 live.ts），只是現在清單只有一筆。
 */
export const PLACES: Place[] = [{ name: '札幌', lat: 43.06, lon: 141.35 }];

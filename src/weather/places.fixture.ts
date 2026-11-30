import type { Place } from './places';

/** 測試用：好幾個地點，用來測「挑雪下得最大的那一個」。作品本身只看札幌。 */
export const SAMPLE_PLACES: Place[] = [
  { name: '札幌', lat: 43.06, lon: 141.35 },
  { name: '旭川', lat: 43.77, lon: 142.36 },
  { name: '小樽', lat: 43.19, lon: 141.0 },
];

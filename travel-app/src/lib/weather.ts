import type { IconName } from '../ui/Icon';
import { getCache, getCacheAny, setCache } from './db';
import { fetchJson } from './net';

export interface DayWeather {
  date: string;
  code: number;
  max: number;
  min: number;
  rain: number | null; // 降水確率 %
}
export interface WeatherData {
  current: { temp: number; code: number } | null;
  days: DayWeather[];
  fetchedAt: number;
}

interface OpenMeteo {
  current?: { temperature_2m: number; weather_code: number };
  daily?: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max?: (number | null)[];
  };
}

/** Open-Meteo（APIキー不要）から現在の天気と16日予報を取得。1時間キャッシュ・失敗時は前回値 */
export async function getWeather(lat: number, lng: number): Promise<{ data: WeatherData; stale: boolean } | null> {
  const key = `wx:${lat.toFixed(2)},${lng.toFixed(2)}`;
  const fresh = await getCache<WeatherData>(key, 3600 * 1000);
  if (fresh) return { data: fresh.value, stale: false };
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
      `&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=16`;
    const r = await fetchJson<OpenMeteo>(url);
    const d = r.daily;
    const data: WeatherData = {
      current: r.current ? { temp: r.current.temperature_2m, code: r.current.weather_code } : null,
      days: d
        ? d.time.map((date, i) => ({
            date,
            code: d.weather_code[i],
            max: d.temperature_2m_max[i],
            min: d.temperature_2m_min[i],
            rain: d.precipitation_probability_max?.[i] ?? null,
          }))
        : [],
      fetchedAt: Date.now(),
    };
    await setCache(key, data);
    return { data, stale: false };
  } catch {
    const old = await getCacheAny<WeatherData>(key);
    return old ? { data: old.value, stale: true } : null;
  }
}

/** WMO 天気コード → 絵文字とラベル */
export function weatherLabel(code: number): { emoji: string; icon: IconName; label: string; rainy: boolean } {
  if (code === 0) return { emoji: '☀️', icon: 'sun', label: '快晴', rainy: false };
  if (code === 1) return { emoji: '🌤️', icon: 'cloudsun', label: '晴れ', rainy: false };
  if (code === 2) return { emoji: '⛅️', icon: 'cloudsun', label: '晴れ時々曇り', rainy: false };
  if (code === 3) return { emoji: '☁️', icon: 'cloud', label: '曇り', rainy: false };
  if (code === 45 || code === 48) return { emoji: '🌫️', icon: 'fog', label: '霧', rainy: false };
  if (code >= 51 && code <= 57) return { emoji: '🌦️', icon: 'rain', label: '霧雨', rainy: true };
  if (code >= 61 && code <= 67) return { emoji: '🌧️', icon: 'rain', label: '雨', rainy: true };
  if (code >= 71 && code <= 77) return { emoji: '🌨️', icon: 'snow', label: '雪', rainy: true };
  if (code >= 80 && code <= 82) return { emoji: '🌦️', icon: 'rain', label: 'にわか雨', rainy: true };
  if (code === 85 || code === 86) return { emoji: '🌨️', icon: 'snow', label: 'にわか雪', rainy: true };
  if (code >= 95) return { emoji: '⛈️', icon: 'storm', label: '雷雨', rainy: true };
  return { emoji: '🌡️', icon: 'thermo', label: '—', rainy: false };
}

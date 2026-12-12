import { fetchJson } from './net';

export interface CityResult {
  name: string;
  admin: string;
  country: string;
  countryCode: string;
  lat: number;
  lng: number;
  timezone: string;
}

interface OMGeo {
  results?: { name: string; admin1?: string; country?: string; country_code?: string; latitude: number; longitude: number; timezone?: string }[];
}

/** 都市名検索（Open-Meteo Geocoding・APIキー不要）。目的地の座標・タイムゾーン・国を取得 */
export async function searchCity(q: string): Promise<CityResult[]> {
  const s = q.trim();
  if (s.length < 1) return [];
  const r = await fetchJson<OMGeo>(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(s)}&count=8&language=ja&format=json`);
  return (r.results ?? []).map((x) => ({
    name: x.name,
    admin: x.admin1 ?? '',
    country: x.country ?? '',
    countryCode: (x.country_code ?? '').toUpperCase(),
    lat: x.latitude,
    lng: x.longitude,
    timezone: x.timezone ?? 'UTC',
  }));
}

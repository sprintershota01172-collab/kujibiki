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

export interface PlaceResult {
  name: string;
  address: string;
  lat: number;
  lng: number;
}

interface Nominatim {
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
}

let lastPlaceSearch = 0;
/** 場所・住所検索（OpenStreetMap Nominatim・APIキー不要・1秒1回まで） */
export async function searchPlace(q: string, near?: { lat: number; lng: number } | null): Promise<PlaceResult[]> {
  const s = q.trim();
  if (s.length < 2) return [];
  const wait = 1100 - (Date.now() - lastPlaceSearch);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastPlaceSearch = Date.now();
  let url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=ja&q=${encodeURIComponent(s)}`;
  if (near) {
    const d = 0.6;
    url += `&viewbox=${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`;
  }
  const r = await fetchJson<Nominatim[]>(url);
  return r.map((x) => ({
    name: x.name || x.display_name.split(',')[0],
    address: x.display_name,
    lat: Number(x.lat),
    lng: Number(x.lon),
  }));
}

import type { MoveMode } from './types';

export interface LatLng {
  lat: number;
  lng: number;
}

export function isLatLng(lat: unknown, lng: unknown): boolean {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** 2点間の大圏距離(km) */
export function distanceKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * 移動時間の目安（分）。地図APIなしで計算できる推定値。
 * 直線距離に道路の迂回係数を掛け、移動手段ごとの平均速度と乗り換え等の固定時間を加える。
 */
export function estimateMinutes(km: number, mode: MoveMode): number {
  if (km <= 0.05) return 0;
  const road = km * 1.3;
  switch (mode) {
    case 'walk':
      return Math.round((road / 4.5) * 60);
    case 'car':
      return Math.round((road / (km < 10 ? 25 : 50)) * 60 + 5);
    case 'transit':
    default:
      if (km < 1.2) return Math.round((road / 4.5) * 60);
      return Math.round((road / (km < 15 ? 20 : 45)) * 60 + 10);
  }
}

/** 近距離は徒歩、それ以外は旅行の主な移動手段 */
export function suggestMode(km: number, preferred: MoveMode): MoveMode {
  if (km < 1.2) return 'walk';
  return preferred === 'walk' && km > 3 ? 'transit' : preferred;
}

export const MODE_LABEL: Record<MoveMode, string> = { walk: '徒歩', transit: '公共交通', car: '車' };

export function fmtKm(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)}m` : `${km < 10 ? km.toFixed(1) : Math.round(km)}km`;
}

export type MapApp = 'google' | 'apple';

function placeQuery(p: { lat?: number | null; lng?: number | null; address?: string; title?: string }): string {
  if (isLatLng(p.lat, p.lng)) return `${p.lat},${p.lng}`;
  return [p.title, p.address].filter(Boolean).join(' ').trim();
}

/** 場所を地図アプリで開くURL */
export function placeUrl(p: { lat?: number | null; lng?: number | null; address?: string; title?: string; mapUrl?: string }, app: MapApp = 'google'): string | null {
  if (p.mapUrl && safeUrl(p.mapUrl)) return p.mapUrl;
  const q = placeQuery(p);
  if (!q) return null;
  if (app === 'apple') return `https://maps.apple.com/?q=${encodeURIComponent(p.title || q)}${isLatLng(p.lat, p.lng) ? `&ll=${p.lat},${p.lng}` : `&address=${encodeURIComponent(q)}`}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

/** 経路案内URL。origin 省略時は現在地から */
export function directionsUrl(
  dest: { lat?: number | null; lng?: number | null; address?: string; title?: string },
  mode: MoveMode,
  app: MapApp = 'google',
  origin?: { lat?: number | null; lng?: number | null; address?: string; title?: string },
): string | null {
  const d = placeQuery(dest);
  if (!d) return null;
  const o = origin ? placeQuery(origin) : '';
  if (app === 'apple') {
    const dirflg = mode === 'walk' ? 'w' : mode === 'car' ? 'd' : 'r';
    return `https://maps.apple.com/?daddr=${encodeURIComponent(d)}${o ? `&saddr=${encodeURIComponent(o)}` : ''}&dirflg=${dirflg}`;
  }
  const travelmode = mode === 'walk' ? 'walking' : mode === 'car' ? 'driving' : 'transit';
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(d)}${o ? `&origin=${encodeURIComponent(o)}` : ''}&travelmode=${travelmode}`;
}

/** Google マップ等のURLや「35.68, 139.76」形式の文字列から座標を取り出す */
export function parseCoords(input: string): LatLng | null {
  const s = input.trim();
  const patterns = [
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/, // .../@35.68,139.76,15z
    /[?&](?:q|query|ll|destination|daddr)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /^(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)$/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (isLatLng(lat, lng)) return { lat, lng };
    }
  }
  return null;
}

/** http/https 以外（javascript: など）を拒否する。安全でなければ null */
export function safeUrl(input: string | undefined | null): string | null {
  if (!input) return null;
  try {
    const u = new URL(input.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function telUrl(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, '');
  return digits.length >= 3 ? `tel:${digits}` : null;
}

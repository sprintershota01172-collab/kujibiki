/**
 * 目的地・スポットの写真（Wikipedia / Wikimedia Commons）。
 *
 * 方針: 「無関係な写真を出すくらいなら出さない」。
 * - 記事名が完全一致（リダイレクトは可）した記事の代表画像だけを使う
 * - 曖昧さ回避ページ・地図・国旗・紋章・ロゴ・図版は除外
 * - 記事の座標が旅行先／スポットの座標から十分近いことを確認（座標が無ければ使わない）
 * - 自由ライセンス（pilicense=free）の画像だけ。撮影者・ライセンスを表示する
 * 結果（見つからなかった場合も）は端末にキャッシュし、同じ問い合わせを繰り返さない。
 */
import { getCache, getKV, setCache } from './db';
import { distanceKm, isLatLng } from './geo';
import { fetchJson } from './net';

export interface AutoPhoto {
  url: string;
  width: number;
  height: number;
  /** 記事名 */
  article: string;
  articleUrl: string;
  /** Commons のファイルページ（撮影者・ライセンスの詳細） */
  fileUrl: string;
  artist: string;
  license: string;
}

export type PhotoKind = 'destination' | 'place';

interface WikiPage {
  title: string;
  missing?: boolean;
  invalid?: boolean;
  pageprops?: { disambiguation?: string };
  coordinates?: { lat: number; lon: number }[];
  pageimage?: string;
  thumbnail?: { source: string; width: number; height: number };
  original?: { source: string; width: number; height: number };
}

const OK_DAYS = 30;
const MISS_DAYS = 7;
const DAY = 86400000;
/** 写真として不適切なファイル名（地図・旗・紋章・ロゴ・図など） */
const BAD_FILE = /(map|karte|carte|mapa|locator|location|flag|coat[ _]of[ _]arms|emblem|seal|logo|icon|symbol|diagram|plan[ _]|blank|montage|collage|地図|位置|旗|紋章|章|ロゴ|路線図|図)/i;
const PHOTO_EXT = /\.(jpe?g|webp)$/i;

/** 記事名として問い合わせる文字列（「台北, 台湾」→「台北」） */
export function photoQueryName(name: string): string {
  return name.split(/[,、，]/)[0].replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** 記事の代表画像が使えるかどうか（テスト用に公開） */
export function acceptPage(p: WikiPage, at: { lat: number; lng: number }, maxKm: number): boolean {
  if (!p || p.missing || p.invalid) return false;
  if (p.pageprops && 'disambiguation' in p.pageprops) return false;
  const img = p.original ?? p.thumbnail;
  if (!img || !p.thumbnail || !p.pageimage) return false;
  if (!PHOTO_EXT.test(p.pageimage) || BAD_FILE.test(p.pageimage)) return false;
  if (img.width < 640 || img.width / img.height < 1.05) return false;
  const c = p.coordinates?.[0];
  if (!c) return false;
  return distanceKm({ lat: c.lat, lng: c.lon }, at) <= maxKm;
}

function stripHtml(s: string): string {
  const t = s.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
  return t.replace(/\s+/g, ' ').trim().slice(0, 80);
}

async function credit(lang: string, file: string): Promise<{ artist: string; license: string }> {
  try {
    const u = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&origin=*&formatversion=2&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist|LicenseShortName&titles=${encodeURIComponent('File:' + file)}`;
    const r = await fetchJson<{ query?: { pages?: { imageinfo?: { extmetadata?: Record<string, { value: string }> }[] }[] } }>(u, {}, 8000);
    const m = r.query?.pages?.[0]?.imageinfo?.[0]?.extmetadata ?? {};
    return { artist: m.Artist ? stripHtml(m.Artist.value) : '', license: m.LicenseShortName ? stripHtml(m.LicenseShortName.value) : '' };
  } catch {
    return { artist: '', license: '' };
  }
}

async function lookup(names: string[], at: { lat: number; lng: number }, maxKm: number): Promise<AutoPhoto | null> {
  for (const lang of ['ja', 'en'])
    for (const name of names) {
    const u =
      `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&origin=*&formatversion=2&redirects=1` +
      `&prop=pageimages|coordinates|pageprops&piprop=thumbnail|name|original&pithumbsize=1600&pilicense=free&ppprop=disambiguation` +
      `&titles=${encodeURIComponent(name)}`;
    const r = await fetchJson<{ query?: { pages?: WikiPage[] } }>(u, {}, 8000);
    const page = r.query?.pages?.[0];
    if (!page || !acceptPage(page, at, maxKm)) continue;
    const c = await credit(lang, page.pageimage!);
    const file = page.pageimage!;
    return {
      url: page.thumbnail!.source,
      width: page.thumbnail!.width,
      height: page.thumbnail!.height,
      article: page.title,
      articleUrl: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
      fileUrl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`,
      artist: c.artist,
      license: c.license,
    };
    }
  return null;
}

/** 自動写真の設定（既定: オン） */
export async function autoPhotosEnabled(): Promise<boolean> {
  return getKV<boolean>('autoPhotos', true);
}

/**
 * 名前と座標から写真を探す。見つからない・確認できない場合は null。
 * destination: 記事座標が 400km 以内 / place: 2.5km 以内
 */
export async function findPhoto(rawName: string, lat: number | null, lng: number | null, kind: PhotoKind): Promise<AutoPhoto | null> {
  const name = photoQueryName(rawName);
  if (!name || !isLatLng(lat, lng)) return null;
  if (!(await autoPhotosEnabled())) return null;
  const key = `photo:v1:${kind}:${name}:${lat!.toFixed(2)},${lng!.toFixed(2)}`;
  const hit = await getCache<AutoPhoto | { none: true }>(key, OK_DAYS * DAY);
  if (hit) {
    if ('none' in hit.value) {
      if (Date.now() - hit.at < MISS_DAYS * DAY) return null;
    } else return hit.value;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  try {
    // 「台北・台湾」のような表記は「台北」でも探す（座標の確認は同じ）
    const short = name.split('・')[0].trim();
    const names = kind === 'destination' && short && short !== name ? [name, short] : [name];
    const photo = await lookup(names, { lat: lat!, lng: lng! }, kind === 'destination' ? 400 : 2.5);
    await setCache(key, photo ?? { none: true });
    return photo;
  } catch {
    // 通信エラーは記録しない（次回また試す）
    return null;
  }
}

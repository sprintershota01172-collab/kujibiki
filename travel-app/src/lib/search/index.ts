import { config } from '../config';
import { hasLatin, isJapanese, normalize, queryVariants } from './kana';
import { citySearch, googleAutocomplete, googleDetails, nominatimSearch, photonReverse, photonSearch, wikipediaSearch } from './providers';
import { rankCandidates, type PlaceCandidate } from './rank';

export type { PlaceCandidate, PlaceKind } from './rank';

export interface SearchOptions {
  near?: { lat: number; lng: number } | null;
  signal?: AbortSignal;
  /** Enter で「さらに検索」したとき（Nominatim も使う） */
  deep?: boolean;
}

export interface SearchState {
  results: PlaceCandidate[];
  /** まだ応答待ちの検索があるか */
  pending: boolean;
  /** すべて失敗した場合のエラー */
  error?: string;
}

// プロバイダ単位の結果キャッシュ（同じ語の再入力・バックスペースで再通信しない）
const cache = new Map<string, PlaceCandidate[]>();
const CACHE_MAX = 200;
async function cached(key: string, run: () => Promise<PlaceCandidate[]>): Promise<PlaceCandidate[]> {
  const hit = cache.get(key);
  if (hit) return hit;
  const r = await run();
  cache.set(key, r);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  return r;
}

let googleSession = '';
const newSession = () => (googleSession = crypto.randomUUID?.() ?? String(Math.random()).slice(2));

export const googleEnabled = () => Boolean(config.googleMapsKey);

/** 検索語として成立する最小長（漢字・カナは1文字、英字は2文字） */
export function searchable(q: string): boolean {
  const s = q.trim();
  if (!s) return false;
  if (/^https?:\/\//.test(s)) return false;
  return isJapanese(s) ? s.length >= 1 : s.length >= 2;
}

/**
 * 施設名・住所の検索。複数の情報源へ並列に問い合わせ、届いた順に onUpdate で途中結果を返す。
 * - Google Places（APIキー設定時）
 * - Wikipedia（日本語・英語。有名施設・別名・リダイレクトに強い）
 * - Photon / OpenStreetMap（世界中の施設・住所。あいまい検索。カナはローマ字・英語化した表記でも検索）
 * - Open-Meteo（都市名）
 * - Nominatim（deep のときだけ）
 */
export async function searchPlaces(q: string, opts: SearchOptions, onUpdate: (s: SearchState) => void): Promise<SearchState> {
  const { near, signal, deep } = opts;
  const v = queryVariants(q);
  const original = v.original;
  const jp = isJapanese(original);
  const queryForms = [...new Set([normalize(original), ...v.latin.map(normalize)])].filter(Boolean);

  const tasks: { key: string; run: () => Promise<PlaceCandidate[]> }[] = [];
  const add = (key: string, run: () => Promise<PlaceCandidate[]>) => tasks.push({ key, run });

  if (config.googleMapsKey) {
    if (!googleSession) newSession();
    add(`g:${original}:${near?.lat ?? ''}`, () => googleAutocomplete(original, config.googleMapsKey, googleSession, near, signal));
  }
  if (jp) add(`wja:${original}`, () => wikipediaSearch(original, 'ja', signal));
  const enWiki = v.latin[0] ?? (hasLatin(original) ? original : '');
  if (enWiki) add(`wen:${enWiki}`, () => wikipediaSearch(enWiki, 'en', signal));
  // Photon: 原文（日本の施設は日本語名で登録されている）＋ラテン文字の表記候補（最大2つ）
  add(`p:${original}:${jp ? 'default' : 'en'}:${near?.lat?.toFixed(1) ?? ''}`, () => photonSearch(original, jp ? 'default' : 'en', near, signal));
  for (const l of v.latin.slice(0, 2)) add(`p:${l}:en:${near?.lat?.toFixed(1) ?? ''}`, () => photonSearch(l, 'en', near, signal));
  if (original.length >= 2) add(`c:${original}`, () => citySearch(original, signal));
  if (deep) add(`n:${original}`, () => nominatimSearch(original, signal));

  const all: PlaceCandidate[] = [];
  let done = 0;
  let failedPlace = 0;
  let lastError = '';
  // 施設の情報源（都市名検索以外）がすべて失敗したら、0件ではなく通信エラーとして伝える
  const placeTasks = tasks.filter((t) => !t.key.startsWith('c:')).length;
  const state = (): SearchState => {
    const results = rankCandidates(all, queryForms, near);
    return {
      results,
      pending: done < tasks.length,
      error: failedPlace === placeTasks && !results.length ? lastError || '検索できませんでした' : undefined,
    };
  };

  await Promise.all(
    tasks.map(async (t) => {
      try {
        const r = await cached(t.key, t.run);
        all.push(...r);
      } catch (e) {
        if (!t.key.startsWith('c:')) failedPlace++;
        lastError = (e as Error).message === 'Failed to fetch' ? '通信できません' : (e as Error).message;
      } finally {
        done++;
        if (!signal?.aborted) onUpdate(state());
      }
    }),
  );
  return state();
}

export interface ResolvedPlace {
  name: string;
  address: string;
  lat: number;
  lng: number;
}

/** 候補を選んだときに住所・座標を確定する（Google は詳細取得、住所のない候補は逆ジオコーディング） */
export async function resolvePlace(c: PlaceCandidate, signal?: AbortSignal): Promise<ResolvedPlace> {
  if (c.source === 'google' && c.placeId) {
    const d = await googleDetails(c.placeId, config.googleMapsKey, googleSession, signal);
    newSession(); // 1回の検索〜選択で1セッション（課金単位）
    if (!d) throw new Error('場所の詳細を取得できませんでした');
    return { name: d.name || c.name, address: d.address, lat: d.lat, lng: d.lng };
  }
  if (c.lat === null || c.lng === null) throw new Error('この候補には位置情報がありません');
  let address = c.address;
  if (!address) {
    const r = await photonReverse(c.lat, c.lng, c.countryCode === 'JP' ? 'default' : 'en', signal).catch(() => null);
    address = r?.address ? r.address : [c.name, c.locality, c.country].filter(Boolean).join(', ');
  }
  return { name: c.name, address, lat: c.lat, lng: c.lng };
}

/** テスト用 */
export function clearSearchCache() {
  cache.clear();
}

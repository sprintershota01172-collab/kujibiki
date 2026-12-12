import { comparableForms, normalize } from './kana';

export type PlaceKind =
  | 'hotel' | 'airport' | 'station' | 'beach' | 'attraction' | 'museum' | 'park' | 'restaurant' | 'cafe' | 'shop'
  | 'venue' | 'religious' | 'city' | 'region' | 'address' | 'other';

export interface PlaceCandidate {
  /** プロバイダ内で一意なID */
  id: string;
  source: 'google' | 'wikipedia' | 'photon' | 'city' | 'nominatim';
  /** 表示名（日本語があれば日本語） */
  name: string;
  /** 別表記（英語名など） */
  altName?: string;
  kind: PlaceKind;
  /** 都市・州など（国は含めない） */
  locality: string;
  countryCode: string;
  country: string;
  /** 確定した住所（ない場合は選択時に逆ジオコーディング） */
  address: string;
  /** 補足説明（Wikipediaの短い説明など） */
  description?: string;
  lat: number | null;
  lng: number | null;
  /** Google の場合の place id（選択時に詳細取得） */
  placeId?: string;
  /** プロバイダの順位（0始まり） */
  rank: number;
  score?: number;
}

// ---- 文字列類似度 ----
function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  const la = a.length;
  const lb = b.length;
  if (!la || !lb) return 0;
  const win = Math.max(0, Math.floor(Math.max(la, lb) / 2) - 1);
  const ma = new Array<boolean>(la).fill(false);
  const mb = new Array<boolean>(lb).fill(false);
  let m = 0;
  for (let i = 0; i < la; i++) {
    for (let j = Math.max(0, i - win); j < Math.min(lb, i + win + 1); j++) {
      if (!mb[j] && a[i] === b[j]) {
        ma[i] = mb[j] = true;
        m++;
        break;
      }
    }
  }
  if (!m) return 0;
  let t = 0;
  let k = 0;
  for (let i = 0; i < la; i++) {
    if (!ma[i]) continue;
    while (!mb[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (m / la + m / lb + (m - t / 2) / m) / 3;
  let p = 0;
  while (p < Math.min(4, la, lb) && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}

/** 正規化済みの検索語 q と名称 n の近さ（0〜1） */
export function similarity(q: string, n: string): number {
  if (!q || !n) return 0;
  if (q === n) return 1;
  const cover = Math.min(q.length, n.length) / Math.max(q.length, n.length);
  if (n.startsWith(q)) return 0.86 + 0.1 * cover;
  if (q.startsWith(n) && n.length >= 3) return 0.72 + 0.15 * cover; // 「ハレクラニホテル」→「ハレクラニ」
  if (n.includes(q) && q.length >= 2) return 0.74 + 0.1 * cover;
  // 誤字・表記揺れ（同じ長さの先頭部分どうしでも比較）
  const jw = jaroWinkler(q, n);
  const head = jaroWinkler(q, n.slice(0, q.length + 1));
  const best = Math.max(jw, head * 0.97);
  return best >= 0.84 ? best * 0.86 : best * 0.55;
}

/** 名称の単語単位でも比較（"Halepuna Waikiki by Halekulani" に "waikiki" で当たるなど） */
function nameScore(queryForms: string[], name: string): number {
  const forms = new Set(comparableForms(name));
  for (const w of name.split(/[\s,/・]+/)) if (w.length >= 2) for (const f of comparableForms(w)) forms.add(f);
  let best = 0;
  for (const q of queryForms) for (const f of forms) best = Math.max(best, similarity(q, f));
  return best;
}

const KIND_BOOST: Partial<Record<PlaceKind, number>> = {
  hotel: 0.05, airport: 0.06, station: 0.04, beach: 0.04, attraction: 0.05, museum: 0.04, park: 0.03, venue: 0.03,
  restaurant: 0.02, cafe: 0.02, shop: 0.02, religious: 0.03, city: 0.03, region: 0.01, address: -0.04,
};
const SOURCE_BOOST: Record<PlaceCandidate['source'], number> = { google: 0.12, wikipedia: 0.05, photon: 0, city: 0.01, nominatim: 0 };

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** 候補に総合スコアを付ける */
export function scoreCandidate(c: PlaceCandidate, queryForms: string[], near?: { lat: number; lng: number } | null): number {
  const sim = Math.max(nameScore(queryForms, c.name), c.altName ? nameScore(queryForms, c.altName) : 0);
  let s = sim + (KIND_BOOST[c.kind] ?? 0) + SOURCE_BOOST[c.source] - Math.min(c.rank, 8) * 0.008;
  if (near && c.lat !== null && c.lng !== null) {
    const d = distanceKm(near, { lat: c.lat, lng: c.lng });
    s += d < 30 ? 0.08 : d < 150 ? 0.05 : d < 800 ? 0.02 : 0;
  }
  return s;
}

/** 同じ場所の重複をまとめる（近接＋名称類似）。情報の多い方を残し、足りない項目を補う */
export function mergeDuplicates(list: PlaceCandidate[]): PlaceCandidate[] {
  const out: PlaceCandidate[] = [];
  for (const c of list) {
    const dup = out.find((o) => {
      if (o.lat === null || c.lat === null || o.lng === null || c.lng === null) {
        return o.placeId === undefined && c.placeId === undefined ? false : normalize(o.name) === normalize(c.name);
      }
      const d = distanceKm({ lat: o.lat, lng: o.lng }, { lat: c.lat, lng: c.lng });
      if (d < 0.06) return true;
      if (d > 0.4) return false;
      const forms = [...comparableForms(o.name), ...(o.altName ? comparableForms(o.altName) : [])];
      return Math.max(nameScore(forms, c.name), c.altName ? nameScore(forms, c.altName) : 0) >= 0.6;
    });
    if (!dup) {
      out.push({ ...c });
      continue;
    }
    // 名称: 日本語名を主、もう一方を別表記に
    const jaFirst = /[぀-ヿ㐀-鿿]/;
    if (!jaFirst.test(dup.name) && jaFirst.test(c.name)) {
      dup.altName = dup.altName || dup.name;
      dup.name = c.name;
    } else if (!dup.altName && normalize(c.name) !== normalize(dup.name)) {
      dup.altName = c.name;
    }
    dup.address ||= c.address;
    dup.locality ||= c.locality;
    dup.country ||= c.country;
    dup.countryCode ||= c.countryCode;
    dup.description ||= c.description;
    if (dup.kind === 'other' || dup.kind === 'address') dup.kind = c.kind;
    dup.score = Math.max(dup.score ?? 0, c.score ?? 0) + 0.02; // 複数の情報源で見つかった場所は少し上げる
  }
  return out;
}

/** スコア付け → 重複統合 → 並べ替え → 足切り */
export function rankCandidates(list: PlaceCandidate[], queryForms: string[], near?: { lat: number; lng: number } | null, limit = 8): PlaceCandidate[] {
  const scored = list.map((c) => ({ ...c, score: scoreCandidate(c, queryForms, near) })).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const merged = mergeDuplicates(scored).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const top = merged[0]?.score ?? 0;
  // 上位と大きく離れた無関係な候補は出さない（ただし最低3件は残す）
  return merged.filter((c, i) => i < 3 || (c.score ?? 0) >= Math.max(0.45, top - 0.45)).slice(0, limit);
}

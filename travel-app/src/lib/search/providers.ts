import type { PlaceCandidate, PlaceKind } from './rank';

/** 外部の AbortSignal とタイムアウトの両方で中断できる fetch */
export async function getJson<T>(url: string, signal?: AbortSignal, init: RequestInit = {}, timeoutMs = 8000): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('オフラインです');
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new Error(`通信エラー (${res.status})`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

let regionNames: Intl.DisplayNames | null = null;
/** 国コード → 日本語の国名 */
export function countryJa(code: string, fallback = ''): string {
  if (!code) return fallback;
  try {
    regionNames ??= new Intl.DisplayNames(['ja'], { type: 'region' });
    return regionNames.of(code.toUpperCase()) ?? fallback;
  } catch {
    return fallback;
  }
}

// ---------------- Photon（OpenStreetMap・あいまい検索/入力補完に対応・APIキー不要） ----------------
interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_id?: number; osm_type?: string; osm_key?: string; osm_value?: string; type?: string; name?: string;
    housenumber?: string; street?: string; postcode?: string; city?: string; district?: string; locality?: string;
    county?: string; state?: string; country?: string; countrycode?: string;
  };
}

export function osmKind(key = '', value = '', type = ''): PlaceKind {
  if (key === 'tourism' && /hotel|motel|hostel|guest_house|apartment|resort|chalet/.test(value)) return 'hotel';
  if (key === 'aeroway' && /aerodrome|terminal/.test(value)) return 'airport';
  if ((key === 'railway' && /station|halt/.test(value)) || (key === 'public_transport' && value === 'station')) return 'station';
  if (key === 'natural' && value === 'beach') return 'beach';
  if (key === 'tourism' && /museum|gallery/.test(value)) return 'museum';
  if (key === 'tourism' && /attraction|viewpoint|theme_park|zoo|aquarium/.test(value)) return 'attraction';
  if (key === 'historic' || (key === 'natural' && /peak|volcano|bay|cape/.test(value))) return 'attraction';
  if (key === 'leisure' && /park|garden|nature_reserve/.test(value)) return 'park';
  if (key === 'amenity' && /restaurant|fast_food|food_court|bar|pub|biergarten/.test(value)) return 'restaurant';
  if (key === 'amenity' && /cafe|ice_cream/.test(value)) return 'cafe';
  if (key === 'shop' || (key === 'amenity' && value === 'marketplace')) return 'shop';
  if (key === 'amenity' && /place_of_worship/.test(value)) return 'religious';
  if (key === 'amenity' && /events_venue|theatre|cinema|arts_centre|conference_centre|community_centre/.test(value)) return 'venue';
  if (key === 'leisure' && /stadium|sports_centre|water_park/.test(value)) return 'venue';
  if (key === 'place' && /city|town|village|suburb|neighbourhood|quarter|hamlet|island/.test(value)) return 'city';
  if (key === 'boundary' || (key === 'place' && /state|region|province|county|country/.test(value))) return 'region';
  if (type === 'house' || type === 'street' || key === 'highway' || key === 'building') return 'address';
  return 'other';
}

/** 住所を国の書き方に合わせて組み立てる */
export function formatAddress(p: PhotonFeature['properties'], countryName: string): string {
  const cc = (p.countrycode ?? '').toUpperCase();
  const street = [p.street, p.housenumber].filter(Boolean);
  if (cc === 'JP') {
    const parts = [p.state, p.county, p.city, p.district ?? p.locality, p.street, p.housenumber ? `${p.housenumber}` : ''].filter(Boolean);
    return `${p.postcode ? `〒${p.postcode} ` : ''}${[...new Set(parts)].join('')}`.trim() || countryName;
  }
  const line1 = cc === 'US' || cc === 'GB' || cc === 'AU' || cc === 'CA' ? [p.housenumber, p.street].filter(Boolean).join(' ') : street.join(' ');
  const line2 = [p.city ?? p.locality ?? p.district, [p.state, p.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [line1, line2, countryName].filter(Boolean).join(', ');
}

function photonToCandidate(f: PhotonFeature, i: number): PlaceCandidate | null {
  const p = f.properties;
  const kind = osmKind(p.osm_key, p.osm_value, p.type);
  const name = p.name || [p.street, p.housenumber].filter(Boolean).join(' ');
  if (!name) return null;
  const cc = (p.countrycode ?? '').toUpperCase();
  const country = countryJa(cc, p.country ?? '');
  const locality = [...new Set([p.city ?? p.locality ?? p.district ?? p.county, p.state].filter((x): x is string => !!x && x !== name))].join(', ');
  return {
    id: `photon:${p.osm_type ?? ''}${p.osm_id ?? i}`,
    source: 'photon',
    name,
    kind,
    locality,
    countryCode: cc,
    country,
    address: formatAddress(p, country),
    lat: f.geometry.coordinates[1],
    lng: f.geometry.coordinates[0],
    rank: i,
  };
}

export async function photonSearch(q: string, lang: 'default' | 'en', near: { lat: number; lng: number } | null | undefined, signal?: AbortSignal): Promise<PlaceCandidate[]> {
  let url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=${lang}`;
  if (near) url += `&lat=${near.lat.toFixed(4)}&lon=${near.lng.toFixed(4)}&location_bias_scale=0.3&zoom=9`;
  const r = await getJson<{ features?: PhotonFeature[] }>(url, signal);
  return (r.features ?? []).map(photonToCandidate).filter((x): x is PlaceCandidate => !!x);
}

/** 座標 → 住所（Wikipedia など住所を持たない候補を選んだとき） */
export async function photonReverse(lat: number, lng: number, lang: 'default' | 'en', signal?: AbortSignal): Promise<{ address: string; locality: string; country: string; countryCode: string } | null> {
  const r = await getJson<{ features?: PhotonFeature[] }>(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&limit=1&lang=${lang}`, signal);
  const f = r.features?.[0];
  if (!f) return null;
  const p = f.properties;
  const cc = (p.countrycode ?? '').toUpperCase();
  const country = countryJa(cc, p.country ?? '');
  return { address: formatAddress(p, country), locality: [p.city ?? p.locality ?? p.district, p.state].filter(Boolean).join(', '), country, countryCode: cc };
}

// ---------------- Wikipedia（有名な施設・観光地。日本語名・別名・リダイレクトに強い） ----------------
interface WikiPage {
  pageid: number;
  title: string;
  index?: number;
  description?: string;
  coordinates?: { lat: number; lon: number; country?: string }[];
}

export function wikiKind(desc = ''): PlaceKind {
  const d = desc.toLowerCase();
  if (/ホテル|旅館|リゾート|hotel|resort|inn\b/.test(d)) return 'hotel';
  if (/空港|airport/.test(d)) return 'airport';
  if (/駅|station/.test(d)) return 'station';
  if (/ビーチ|海岸|浜|beach/.test(d)) return 'beach';
  if (/博物館|美術館|museum|gallery/.test(d)) return 'museum';
  if (/公園|庭園|park|garden/.test(d)) return 'park';
  if (/神社|寺|教会|大聖堂|shrine|temple|church|cathedral/.test(d)) return 'religious';
  if (/レストラン|料理店|restaurant/.test(d)) return 'restaurant';
  if (/商業施設|ショッピング|百貨店|モール|mall|shopping|department store/.test(d)) return 'shop';
  if (/式場|ホール|劇場|スタジアム|アリーナ|venue|theatre|theater|stadium|arena/.test(d)) return 'venue';
  if (/市|町|村|区|都市|city|town|village|capital/.test(d)) return 'city';
  if (/州|県|国|地方|state|prefecture|country|region|island|島/.test(d)) return 'region';
  return 'attraction';
}

export async function wikipediaSearch(q: string, lang: 'ja' | 'en', signal?: AbortSignal): Promise<PlaceCandidate[]> {
  const url =
    `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&redirects=1` +
    `&generator=prefixsearch&gpssearch=${encodeURIComponent(q)}&gpslimit=10` +
    `&prop=coordinates|description&coprimary=primary&colimit=max`;
  const r = await getJson<{ query?: { pages?: WikiPage[]; redirects?: { from: string; to: string }[] } }>(url, signal);
  // 「セントレア」→「中部国際空港」のような転送（略称・別名）は別表記として持ち、一致判定に使う
  const alias = new Map((r.query?.redirects ?? []).map((x) => [x.to, x.from]));
  const pages = (r.query?.pages ?? []).filter((p) => p.coordinates?.length).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
  return pages.map((p, i) => {
    const c = p.coordinates![0];
    const cc = (c.country ?? '').toUpperCase();
    return {
      id: `wiki:${lang}:${p.pageid}`,
      source: 'wikipedia' as const,
      name: p.title.replace(/\s*\((?:hotel|ホテル)\)$/i, ''),
      altName: alias.get(p.title),
      kind: wikiKind(p.description),
      locality: '',
      countryCode: cc,
      country: countryJa(cc),
      address: '',
      description: p.description,
      lat: c.lat,
      lng: c.lon,
      rank: i,
    };
  });
}

// ---------------- Open-Meteo（都市名・日本語可） ----------------
interface OMGeo {
  results?: { id: number; name: string; admin1?: string; admin2?: string; country?: string; country_code?: string; latitude: number; longitude: number; feature_code?: string }[];
}
export async function citySearch(q: string, signal?: AbortSignal): Promise<PlaceCandidate[]> {
  const r = await getJson<OMGeo>(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=ja&format=json`, signal);
  return (r.results ?? []).map((x, i) => {
    const cc = (x.country_code ?? '').toUpperCase();
    const country = countryJa(cc, x.country ?? '');
    const locality = [x.admin2, x.admin1].filter((v) => v && v !== x.name).join(', ');
    return {
      id: `city:${x.id}`,
      source: 'city' as const,
      name: x.name,
      kind: x.feature_code?.startsWith('PPL') ? ('city' as const) : x.feature_code === 'AIRP' ? ('airport' as const) : ('region' as const),
      locality,
      countryCode: cc,
      country,
      address: [x.name, locality, country].filter(Boolean).join(', '),
      lat: x.latitude,
      lng: x.longitude,
      rank: i,
    };
  });
}

// ---------------- Nominatim（Enterで「さらに検索」したときだけ。1秒1回まで） ----------------
interface Nominatim {
  place_id: number; display_name: string; name?: string; lat: string; lon: string; category?: string; type?: string;
  address?: { country_code?: string; country?: string; city?: string; town?: string; village?: string; state?: string };
  namedetails?: Record<string, string>;
}
let lastNominatim = 0;
export async function nominatimSearch(q: string, signal?: AbortSignal): Promise<PlaceCandidate[]> {
  const wait = 1100 - (Date.now() - lastNominatim);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNominatim = Date.now();
  const r = await getJson<Nominatim[]>(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&addressdetails=1&namedetails=1&accept-language=ja&q=${encodeURIComponent(q)}`,
    signal,
  );
  return r.map((x, i) => {
    const cc = (x.address?.country_code ?? '').toUpperCase();
    const country = countryJa(cc, x.address?.country ?? '');
    const en = x.namedetails?.['name:en'];
    const name = x.name || x.display_name.split(',')[0];
    return {
      id: `nom:${x.place_id}`,
      source: 'nominatim' as const,
      name,
      altName: en && en !== name ? en : undefined,
      kind: osmKind(x.category, x.type),
      locality: [x.address?.city ?? x.address?.town ?? x.address?.village, x.address?.state].filter(Boolean).join(', '),
      countryCode: cc,
      country,
      address: x.display_name,
      lat: Number(x.lat),
      lng: Number(x.lon),
      rank: i,
    };
  });
}

// ---------------- Google Places API (New)（APIキーを設定したときだけ有効） ----------------
interface GoogleSuggest {
  suggestions?: {
    placePrediction?: {
      placeId: string;
      text?: { text: string };
      structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } };
      types?: string[];
    };
  }[];
}
function googleKind(types: string[] = []): PlaceKind {
  const t = types.join(' ');
  if (/lodging|hotel|resort/.test(t)) return 'hotel';
  if (/airport/.test(t)) return 'airport';
  if (/station/.test(t)) return 'station';
  if (/beach/.test(t)) return 'beach';
  if (/museum|art_gallery/.test(t)) return 'museum';
  if (/park/.test(t)) return 'park';
  if (/restaurant|food|meal/.test(t)) return 'restaurant';
  if (/cafe|bakery/.test(t)) return 'cafe';
  if (/store|shopping|mall/.test(t)) return 'shop';
  if (/tourist_attraction|point_of_interest|landmark/.test(t)) return 'attraction';
  if (/wedding|event_venue|banquet/.test(t)) return 'venue';
  if (/locality|administrative_area/.test(t)) return 'city';
  if (/street_address|route|premise/.test(t)) return 'address';
  return 'other';
}

export async function googleAutocomplete(q: string, key: string, session: string, near: { lat: number; lng: number } | null | undefined, signal?: AbortSignal): Promise<PlaceCandidate[]> {
  const body: Record<string, unknown> = { input: q, languageCode: 'ja', sessionToken: session };
  if (near) body.locationBias = { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 50000 } };
  const r = await getJson<GoogleSuggest>('https://places.googleapis.com/v1/places:autocomplete', signal, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify(body),
  });
  return (r.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map((p, i) => ({
      id: `google:${p.placeId}`,
      source: 'google' as const,
      name: p.structuredFormat?.mainText?.text ?? p.text?.text ?? '',
      kind: googleKind(p.types),
      locality: p.structuredFormat?.secondaryText?.text ?? '',
      countryCode: '',
      country: '',
      address: '',
      lat: null,
      lng: null,
      placeId: p.placeId,
      rank: i,
    }));
}

export async function googleDetails(placeId: string, key: string, session: string, signal?: AbortSignal): Promise<{ address: string; lat: number; lng: number; name: string } | null> {
  const r = await getJson<{ displayName?: { text: string }; formattedAddress?: string; location?: { latitude: number; longitude: number } }>(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=ja&sessionToken=${encodeURIComponent(session)}`,
    signal,
    { headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'displayName,formattedAddress,location' } },
  );
  if (!r.location) return null;
  return { address: r.formattedAddress ?? '', lat: r.location.latitude, lng: r.location.longitude, name: r.displayName?.text ?? '' };
}

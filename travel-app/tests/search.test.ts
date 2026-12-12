import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loanwordVariants, normalize, queryVariants, toRomaji } from '../src/lib/search/kana';
import { similarity } from '../src/lib/search/rank';
import { clearSearchCache, resolvePlace, searchPlaces, type PlaceCandidate } from '../src/lib/search';

describe('カナ・ローマ字', () => {
  it('カタカナをヘボン式ローマ字に', () => {
    expect(toRomaji('ハレクラニ')).toBe('harekurani');
    expect(toRomaji('セントレア')).toBe('sentorea');
    expect(toRomaji('ビーチ')).toBe('biichi');
    expect(toRomaji('ビーチ', 'drop')).toBe('bichi');
    expect(toRomaji('ホッカイドウ')).toBe('hokkaidou');
    expect(toRomaji('ティファニー', 'drop')).toBe('tifani');
  });
  it('検索語の表記候補（r→l・外来語の英語化）', () => {
    expect(queryVariants('ハレクラニ').latin).toEqual(['halekulani', 'harekurani']);
    expect(queryVariants('はれくらに').latin[0]).toBe('halekulani');
    expect(queryVariants('ハレプナ').latin[0]).toBe('halepuna');
    expect(loanwordVariants('ワイキキビーチ')).toContain('waikiki beach');
    expect(queryVariants('ワイキキビーチ').latin[0]).toBe('waikiki beach');
    expect(queryVariants('中部国際空港').latin).toEqual([]);
    expect(queryVariants('Halekulani').latin).toEqual(['halekulani']);
  });
  it('正規化（全角・ひらがな・記号・アクセント）', () => {
    expect(normalize('ＨＡＬＥＫＵＬＡＮＩ')).toBe('halekulani');
    expect(normalize('はれくらに')).toBe('ハレクラニ');
    expect(normalize('Café de Flore')).toBe('cafedeflore');
  });
  it('類似度: 完全一致 > 前方一致 > 誤字', () => {
    expect(similarity('halekulani', 'halekulani')).toBe(1);
    const prefix = similarity('halek', 'halekulani');
    const typo = similarity('halekulany', 'halekulani');
    const other = similarity('halekulani', 'halekoa');
    expect(prefix).toBeGreaterThan(0.85);
    expect(typo).toBeGreaterThan(0.75);
    expect(other).toBeLessThan(typo);
  });
});

// ---- 外部サービスの応答（実際の形式に合わせた試験データ） ----
const photonFeature = (name: string, key: string, value: string, lat: number, lng: number, extra: Record<string, string> = {}) => ({
  geometry: { coordinates: [lng, lat] },
  properties: { osm_id: Math.round(lat * 1e5 + lng), osm_type: 'N', osm_key: key, osm_value: value, name, ...extra },
});
const HONOLULU = { city: 'Honolulu', state: 'Hawaii', country: 'United States', countrycode: 'US' };

const FIXTURES: { match: RegExp; body: unknown }[] = [
  // Photon: ローマ字・英語化した表記
  { match: /photon\.komoot\.io\/api\/\?q=halekulani&/, body: { features: [
    photonFeature('Halekulani', 'tourism', 'hotel', 21.2795, -157.8329, { ...HONOLULU, street: 'Kalia Road', housenumber: '2199', postcode: '96815' }),
    photonFeature('Halepuna Waikiki by Halekulani', 'tourism', 'hotel', 21.2802, -157.8318, { ...HONOLULU, street: 'Kalia Road', housenumber: '2233', postcode: '96815' }),
    photonFeature('Halekulani Golf Course', 'leisure', 'golf_course', 21.36, -158.02, { city: 'Ewa Beach', state: 'Hawaii', country: 'United States', countrycode: 'US' }),
  ] } },
  { match: /photon\.komoot\.io\/api\/\?q=halepuna&/, body: { features: [
    photonFeature('Halepuna Waikiki by Halekulani', 'tourism', 'hotel', 21.2802, -157.8318, { ...HONOLULU, street: 'Kalia Road', housenumber: '2233', postcode: '96815' }),
  ] } },
  { match: /photon\.komoot\.io\/api\/\?q=waikiki%20beach&/, body: { features: [
    photonFeature('Waikiki Beach', 'natural', 'beach', 21.2766, -157.8278, HONOLULU),
    photonFeature('Waikiki Beach Marriott Resort & Spa', 'tourism', 'hotel', 21.2741, -157.8228, { ...HONOLULU, street: 'Kalakaua Avenue', housenumber: '2552' }),
  ] } },
  // Photon: 日本語原文（日本の施設は日本語名で登録）
  { match: /photon\.komoot\.io\/api\/\?q=%E3%83%9F%E3%83%A9%E3%82%A4%E3%82%A8&/, body: { features: [
    photonFeature('ミライエウェディング', 'amenity', 'events_venue', 35.1626, 136.9066, { city: '名古屋市', district: '中区', state: '愛知県', country: '日本', countrycode: 'JP', postcode: '460-0008', street: '栄' }),
    photonFeature('ミライエ', 'building', 'apartments', 34.70, 135.50, { city: '大阪市', state: '大阪府', country: '日本', countrycode: 'JP' }),
  ] } },
  { match: /photon\.komoot\.io\/api\/\?q=%E3%82%BB%E3%83%B3%E3%83%88%E3%83%AC%E3%82%A2&/, body: { features: [
    photonFeature('セントレアホテル', 'tourism', 'hotel', 34.861, 136.81, { city: '常滑市', state: '愛知県', country: '日本', countrycode: 'JP' }),
  ] } },
  { match: /photon\.komoot\.io\/(api|reverse)/, body: { features: [] } },
  // Wikipedia 日本語版（リダイレクト解決済み・座標付き）
  { match: /ja\.wikipedia\.org.*gpssearch=%E3%83%8F%E3%83%AC%E3%82%AF%E3%83%A9%E3%83%8B/, body: { query: { pages: [
    { pageid: 1, title: 'ハレクラニ', index: 1, description: 'ハワイ州ホノルルのホテル', coordinates: [{ lat: 21.2794, lon: -157.8331, country: 'US' }] },
  ] } } },
  { match: /ja\.wikipedia\.org.*gpssearch=%E3%83%AF%E3%82%A4%E3%82%AD%E3%82%AD/, body: { query: { pages: [
    { pageid: 2, title: 'ワイキキビーチ', index: 1, description: 'ハワイ州ホノルルの海岸', coordinates: [{ lat: 21.2767, lon: -157.8276, country: 'US' }] },
  ] } } },
  { match: /ja\.wikipedia\.org.*gpssearch=%E3%82%BB%E3%83%B3%E3%83%88%E3%83%AC%E3%82%A2/, body: { query: { pages: [
    { pageid: 3, title: '中部国際空港', index: 1, description: '愛知県常滑市にある国際空港', coordinates: [{ lat: 34.8584, lon: 136.8054, country: 'JP' }] },
  ], redirects: [{ from: 'セントレア', to: '中部国際空港' }] } } },
  { match: /wikipedia\.org/, body: { query: { pages: [] } } },
  { match: /open-meteo/, body: { results: [] } },
];

function mockFetch() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const f = FIXTURES.find((x) => x.match.test(url));
    return new Response(JSON.stringify(f ? f.body : {}), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
}

describe('施設検索（複数の情報源の統合と順位付け）', () => {
  beforeEach(() => {
    clearSearchCache();
    vi.stubGlobal('fetch', mockFetch());
  });
  afterEach(() => vi.unstubAllGlobals());

  const top = async (q: string, near?: { lat: number; lng: number }) => (await searchPlaces(q, { near }, () => {})).results;

  it('ハレクラニ → Halekulani（ハワイ）が1位、日本語名・英語名・住所がそろう', async () => {
    const r = await top('ハレクラニ');
    expect(r[0].name).toBe('ハレクラニ');
    expect(r[0].altName).toBe('Halekulani');
    expect(r[0].kind).toBe('hotel');
    expect(r[0].country).toMatch(/アメリカ/);
    expect(r[0].locality).toContain('Honolulu');
    expect(r[0].address).toContain('2199 Kalia Road');
    // 同じ場所の重複（Wikipedia と OSM）は1件にまとまる
    expect(r.filter((x) => /halekulani$|ハレクラニ$/i.test(x.name)).length).toBe(1);
  });

  it('ハレプナ → Halepuna Waikiki', async () => {
    const r = await top('ハレプナ');
    expect(r[0].name).toContain('Halepuna Waikiki');
  });

  it('ワイキキビーチ → Waikiki Beach（ビーチがホテルより上）', async () => {
    const r = await top('ワイキキビーチ');
    expect(r[0].name).toBe('ワイキキビーチ');
    expect(r[0].altName).toBe('Waikiki Beach');
    expect(r[0].kind).toBe('beach');
  });

  it('ミライエ → ミライエウェディング（名古屋）、住所は日本式', async () => {
    const r = await top('ミライエ', { lat: 35.18, lng: 136.9 });
    expect(r[0].name).toBe('ミライエウェディング');
    expect(r[0].locality).toContain('名古屋市');
    expect(r[0].address.startsWith('〒460-0008 愛知県')).toBe(true);
  });

  it('セントレア（略称）→ 中部国際空港', async () => {
    const r = await top('セントレア');
    expect(r[0].name).toBe('中部国際空港');
    expect(r[0].kind).toBe('airport');
  });

  it('途中結果を順次返す', async () => {
    const updates: number[] = [];
    await searchPlaces('ハレクラニ', {}, (s) => updates.push(s.results.length));
    expect(updates.length).toBeGreaterThan(2);
  });

  it('住所のない候補は選択時に座標から住所を補う（失敗しても名称で代替）', async () => {
    const c: PlaceCandidate = { id: 'x', source: 'wikipedia', name: '中部国際空港', kind: 'airport', locality: '', countryCode: 'JP', country: '日本', address: '', lat: 34.85, lng: 136.8, rank: 0 };
    const p = await resolvePlace(c);
    expect(p.lat).toBe(34.85);
    expect(p.address).toContain('中部国際空港');
  });

  it('すべての情報源が失敗したらエラーを返す', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })));
    const s = await searchPlaces('テスト', {}, () => {});
    expect(s.error).toBeTruthy();
    expect(s.results).toEqual([]);
  });
});

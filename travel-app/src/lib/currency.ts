import { getCache, getCacheAny, setCache } from './db';
import { fetchJson } from './net';

export interface RateTable {
  base: string;
  /** 1 base = rates[code] code */
  rates: Record<string, number>;
  /** API側の更新時刻（ms） */
  updatedAt: number;
  /** 取得した時刻（ms） */
  fetchedAt: number;
  source: string;
}

interface ErApiResponse {
  result: string;
  base_code: string;
  time_last_update_unix: number;
  rates: Record<string, number>;
}

const SIX_HOURS = 6 * 3600 * 1000;

/**
 * 為替レートを取得（open.er-api.com、APIキー不要）。6時間キャッシュし、
 * 取得できないときは古いキャッシュを返す。どちらもなければ null（手動入力へ）。
 */
export async function getRates(base: string, force = false): Promise<{ table: RateTable; stale: boolean } | null> {
  const key = `rates:${base}`;
  if (!force) {
    const fresh = await getCache<RateTable>(key, SIX_HOURS);
    if (fresh) return { table: fresh.value, stale: false };
  }
  try {
    const r = await fetchJson<ErApiResponse>(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`);
    if (r.result !== 'success' || !r.rates) throw new Error('為替レートを取得できませんでした');
    const table: RateTable = { base: r.base_code, rates: r.rates, updatedAt: r.time_last_update_unix * 1000, fetchedAt: Date.now(), source: 'open.er-api.com' };
    await setCache(key, table);
    return { table, stale: false };
  } catch {
    const old = await getCacheAny<RateTable>(key);
    return old ? { table: old.value, stale: true } : null;
  }
}

/** 1 currency が何 home になるか */
export function rateToHome(table: RateTable, currency: string): number | null {
  if (currency === table.base) return 1;
  const r = table.rates[currency];
  if (!r || !Number.isFinite(r) || r <= 0) return null;
  return 1 / r;
}

export function convert(amount: number, rate: number): number {
  return amount * rate;
}

export function fmtRate(rate: number): string {
  if (rate >= 100) return rate.toFixed(1);
  if (rate >= 1) return rate.toFixed(3);
  return rate.toPrecision(4);
}

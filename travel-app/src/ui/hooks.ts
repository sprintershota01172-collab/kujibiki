import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useLayoutEffect, useState } from 'react';
import { db } from '../lib/db';
import { listByTrip } from '../lib/repo';
import type { ID, SyncTable, TableTypes, Trip } from '../lib/types';

export function useTrip(id: ID | undefined): Trip | null | undefined {
  return useLiveQuery(async () => {
    if (!id) return null;
    const t = await db.trips.get(id);
    return t && t.deleted !== 1 ? t : null;
  }, [id]);
}

export function useTripRows<K extends Exclude<SyncTable, 'trips'>>(table: K, tripId: ID | undefined): TableTypes[K][] | undefined {
  return useLiveQuery(() => (tripId ? listByTrip(table, tripId) : Promise.resolve([] as TableTypes[K][])), [table, tripId]);
}

export function useRecord<K extends SyncTable>(table: K, id: ID | null | undefined): TableTypes[K] | null | undefined {
  return useLiveQuery(async () => {
    if (!id) return null;
    const r = await (db[table] as unknown as import('dexie').Table<TableTypes[K], string>).get(id);
    return r && r.deleted !== 1 ? r : null;
  }, [table, id]);
}

/** 一定間隔で再描画（時計・カウントダウン用） */
export function useNow(intervalMs = 30000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    const vis = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [intervalMs]);
  return now;
}

export function useOnline(): boolean {
  const [on, setOn] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const a = () => setOn(true);
    const b = () => setOn(false);
    window.addEventListener('online', a);
    window.addEventListener('offline', b);
    return () => {
      window.removeEventListener('online', a);
      window.removeEventListener('offline', b);
    };
  }, []);
  return on;
}

/** 非同期取得（天気・為替など）。依存が変わると再取得 */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | undefined; loading: boolean; error: string | null; reload: () => void } {
  const [state, setState] = useState<{ data: T | undefined; loading: boolean; error: string | null }>({ data: undefined, loading: true, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn().then(
      (data) => alive && setState({ data, loading: false, error: null }),
      (e: Error) => alive && setState({ data: undefined, loading: false, error: e.message }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

/**
 * 画面を縦にスクロールさせずに収めるための段階（0 = いちばん多く表示）。
 * 描画のたびに「ページが画面より長いか」を確かめ、長ければ段階を1つ上げて表示件数を減らす。
 * レイアウト確定前（描画前）に調整するので、途中の状態がちらつくことはない。
 * 画面サイズ・フォント・deps（表示するデータの件数など）が変わると 0 からやり直す。
 */
export function useFitStep(max: number, deps: unknown[]): number {
  const [vh, setVh] = useState(() => (typeof window !== 'undefined' ? window.innerHeight : 0));
  const [fontTick, setFontTick] = useState(0);
  useEffect(() => {
    const on = () => setVh(window.innerHeight);
    window.addEventListener('resize', on);
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    const onFont = () => setFontTick((t) => t + 1);
    fonts?.addEventListener?.('loadingdone', onFont);
    return () => {
      window.removeEventListener('resize', on);
      fonts?.removeEventListener?.('loadingdone', onFont);
    };
  }, []);
  const sig = `${vh}|${fontTick}|${deps.map(String).join('|')}`;
  const [st, setSt] = useState({ sig, step: 0 });
  const step = st.sig === sig ? st.step : 0;
  useLayoutEffect(() => {
    if (st.sig !== sig) {
      setSt({ sig, step: 0 });
      return;
    }
    const el = document.documentElement;
    if (el.scrollHeight > window.innerHeight + 1 && st.step < max) setSt({ sig, step: st.step + 1 });
  });
  return step;
}

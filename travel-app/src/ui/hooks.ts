import { useLiveQuery } from 'dexie-react-hooks';
import { liveQuery } from 'dexie';
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { db } from '../lib/db';
import { listByTrip } from '../lib/repo';
import { SYNC_TABLES, type ID, type SyncTable, type TableTypes, type Trip } from '../lib/types';

export function useTrip(id: ID | undefined): Trip | null | undefined {
  return useLiveQuery(async () => {
    if (!id) return null;
    const t = await db.trips.get(id);
    return t && t.deleted !== 1 ? t : null;
  }, [id]);
}

/* ---------------------------------------------------------------
 * 旅行ごとのデータを「まとめて1回」読み、画面どうしで共有する。
 * 以前は画面ごと・表ごとに別々に読んでいたため、データが1つ届くたびに画面を描き直し
 * （概要では9回）、画面の切り替えや日付の切り替えがカクついていた。
 * - 1回の読み取り（1トランザクション）で全部の表を読む → 描き直しは1回
 * - タブを移っても読み直さない（購読をやめてから60秒は保持し、その間も変更は自動で反映）
 * - 旅行カードに触れた時点で読み始められる（warmTrip）
 * --------------------------------------------------------------- */
type TripTable = Exclude<SyncTable, 'trips'>;
const TRIP_TABLES = SYNC_TABLES.filter((t): t is TripTable => t !== 'trips');
export type TripData = { [K in TripTable]: TableTypes[K][] };
interface TripStore {
  data?: TripData;
  listeners: Set<() => void>;
  sub?: { unsubscribe(): void };
  idle?: ReturnType<typeof setTimeout>;
  holds: number;
}
const tripStores = new Map<ID, TripStore>();
const KEEP_MS = 60_000;
const EMPTY: never[] = [];

function tripStore(id: ID): TripStore {
  let s = tripStores.get(id);
  if (!s) {
    s = { listeners: new Set(), holds: 0 };
    tripStores.set(id, s);
  }
  return s;
}
function startStore(id: ID, s: TripStore) {
  if (s.idle) {
    clearTimeout(s.idle);
    s.idle = undefined;
  }
  if (s.sub) return;
  s.sub = liveQuery(() =>
    db.transaction('r', TRIP_TABLES.map((t) => db[t]), async () => {
      const rows = await Promise.all(TRIP_TABLES.map((t) => listByTrip(t, id)));
      return Object.fromEntries(TRIP_TABLES.map((t, i) => [t, rows[i]])) as TripData;
    }),
  ).subscribe({
    next: (d) => {
      s.data = d;
      s.listeners.forEach((fn) => fn());
    },
    error: () => {
      /* 読み取りに失敗しても画面は前のデータのまま */
    },
  });
}
function releaseStore(id: ID, s: TripStore) {
  if (s.listeners.size || s.holds) return;
  if (s.idle) clearTimeout(s.idle);
  s.idle = setTimeout(() => {
    if (s.listeners.size || s.holds) return;
    s.sub?.unsubscribe();
    tripStores.delete(id);
  }, KEEP_MS);
}
const subscribers = new Map<ID, (fn: () => void) => () => void>();
function subscribeTrip(id: ID) {
  let f = subscribers.get(id);
  if (!f) {
    f = (fn: () => void) => {
      const s = tripStore(id);
      s.listeners.add(fn);
      startStore(id, s);
      return () => {
        s.listeners.delete(fn);
        releaseStore(id, s);
      };
    };
    subscribers.set(id, f);
  }
  return f;
}
const noopSubscribe = () => () => {};

/** 旅行を開く前に読み始める（指が触れた時点で呼ぶと、開いたときにはデータが揃っている） */
export function warmTrip(id: ID) {
  const s = tripStore(id);
  s.holds++;
  startStore(id, s);
  setTimeout(() => {
    s.holds--;
    releaseStore(id, s);
  }, 3000);
}

/** 旅行の全データ（読み込み中は undefined） */
export function useTripData(tripId: ID | undefined): TripData | undefined {
  return useSyncExternalStore(tripId ? subscribeTrip(tripId) : noopSubscribe, () => (tripId ? tripStores.get(tripId)?.data : undefined));
}

export function useTripRows<K extends TripTable>(table: K, tripId: ID | undefined): TableTypes[K][] | undefined {
  const d = useTripData(tripId);
  if (!tripId) return EMPTY as TableTypes[K][];
  return d?.[table] as TableTypes[K][] | undefined;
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

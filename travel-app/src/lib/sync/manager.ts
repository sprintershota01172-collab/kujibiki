/** 同期の実行タイミングと状態を管理（ローカル変更・オンライン復帰・アプリ復帰・リアルタイム通知で同期） */
import { cloudEnabled } from '../config';
import { db } from '../db';
import { onLocalChange } from '../repo';
import { SYNC_TABLES, type ID, type Meta, type Role } from '../types';
import { pendingCount, syncTrip } from './engine';

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'error' | 'offline' | 'signed-out';
  lastSync: number | null;
  error: string | null;
  pending: number;
  lastConflicts: number;
}

const statuses = new Map<ID, SyncStatus>();
const subs = new Set<() => void>();
const timers = new Map<ID, ReturnType<typeof setTimeout>>();
const running = new Map<ID, Promise<void>>();
const realtime = new Map<ID, () => void>();
let signedIn = false;
let version = 0;

function notify() {
  version++;
  for (const fn of subs) fn();
}
export function subscribeSync(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
export function syncVersion() {
  return version;
}
export function getSyncStatus(tripId: ID): SyncStatus {
  return statuses.get(tripId) ?? { state: signedIn ? 'idle' : 'signed-out', lastSync: null, error: null, pending: 0, lastConflicts: 0 };
}
function setStatus(tripId: ID, patch: Partial<SyncStatus>) {
  statuses.set(tripId, { ...getSyncStatus(tripId), ...patch });
  notify();
}

export function setSignedIn(v: boolean) {
  signedIn = v;
  if (!v) {
    for (const stop of realtime.values()) stop();
    realtime.clear();
  }
  notify();
}

async function isShared(tripId: ID) {
  const t = await db.trips.get(tripId);
  return !!t && t._shared === 1;
}

export async function syncNow(tripId: ID): Promise<void> {
  if (!cloudEnabled || !signedIn) return;
  if (!(await isShared(tripId))) return;
  const existing = running.get(tripId);
  if (existing) return existing;
  const job = (async () => {
    if (navigator.onLine === false) {
      setStatus(tripId, { state: 'offline', pending: await pendingCount(tripId) });
      return;
    }
    setStatus(tripId, { state: 'syncing', error: null });
    try {
      const { supabaseRemote } = await import('./cloud');
      const r = await syncTrip(supabaseRemote, tripId);
      setStatus(tripId, { state: 'idle', lastSync: Date.now(), pending: await pendingCount(tripId), lastConflicts: r.conflicts });
    } catch (e) {
      setStatus(tripId, { state: 'error', error: (e as Error).message, pending: await pendingCount(tripId) });
    }
  })().finally(() => running.delete(tripId));
  running.set(tripId, job);
  return job;
}

export function scheduleSync(tripId: ID, delay = 1500) {
  if (!cloudEnabled || !signedIn) return;
  clearTimeout(timers.get(tripId));
  timers.set(
    tripId,
    setTimeout(() => {
      timers.delete(tripId);
      void syncNow(tripId);
    }, delay),
  );
}

export async function syncAll(): Promise<void> {
  if (!cloudEnabled || !signedIn) return;
  const trips = (await db.trips.toArray()).filter((t) => t._shared === 1);
  for (const t of trips) await syncNow(t.id);
}

/** 表示中の旅行のリアルタイム購読 */
export async function watchTrip(tripId: ID): Promise<() => void> {
  if (!cloudEnabled || !signedIn || !(await isShared(tripId))) return () => {};
  if (!realtime.has(tripId)) {
    const { subscribeTrip } = await import('./cloud');
    const stop = await subscribeTrip(tripId, () => scheduleSync(tripId, 400));
    realtime.set(tripId, stop);
  }
  void syncNow(tripId);
  return () => {
    realtime.get(tripId)?.();
    realtime.delete(tripId);
  };
}

/** ローカルの旅行をクラウド共有に切り替える */
export async function startSharing(tripId: ID): Promise<void> {
  const trip = await db.trips.get(tripId);
  if (!trip) throw new Error('旅行が見つかりません');
  const { createSharedTrip } = await import('./cloud');
  await createSharedTrip(tripId, trip.name);
  await db.transaction('rw', SYNC_TABLES.map((t) => db[t]), async () => {
    for (const name of SYNC_TABLES) {
      const t = db[name] as unknown as import('dexie').Table<Meta, string>;
      if (name === 'trips') continue;
      await t.where('tripId').equals(tripId).modify({ _dirty: 1, _ver: 0, _base: null });
    }
    await db.trips.update(tripId, { _shared: 1, _role: 'owner', _dirty: 1, _ver: 0, _base: null, _lastRev: 0 });
  });
  await syncNow(tripId);
}

/** 招待を受けた旅行をこの端末に取り込む */
export async function joinSharedTrip(tripId: ID, role: Role): Promise<void> {
  const existing = await db.trips.get(tripId);
  if (existing) {
    await db.trips.update(tripId, { _shared: 1, _role: role, deleted: 0 });
  } else {
    // サーバーから旅行本体を受信するまでの仮レコード（送信はしない）
    await db.trips.put({
      id: tripId,
      tripId,
      createdAt: Date.now(),
      updatedAt: 0,
      updatedBy: '',
      deleted: 0,
      name: '読み込み中…',
      destination: '',
      countryCode: '',
      lat: null,
      lng: null,
      timezone: 'Asia/Tokyo',
      startDate: '',
      endDate: '',
      homeCurrency: 'JPY',
      localCurrency: 'JPY',
      budget: 0,
      categoryBudgets: {},
      travelers: [],
      cover: { kind: 'gradient', value: 0 },
      moveMode: 'transit',
      notes: '',
      rating: 0,
      review: '',
      _shared: 1,
      _role: role,
      _lastRev: 0,
      _ver: 0,
      _dirty: 0,
    });
  }
  await syncNow(tripId);
}

export async function stopSharingLocal(tripId: ID) {
  await db.trips.update(tripId, { _shared: 0 });
  realtime.get(tripId)?.();
  realtime.delete(tripId);
  statuses.delete(tripId);
  notify();
}

let installed = false;
export function installSyncTriggers() {
  if (installed) return;
  installed = true;
  onLocalChange((tripId) => scheduleSync(tripId));
  window.addEventListener('online', () => void syncAll());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncAll();
  });
}

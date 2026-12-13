/** 旅行データの書き出し・読み込み（バックアップ／クラウドなしでの共有用） */
import { b64decode, b64encode } from './crypto';
import { db } from './db';
import { uuid } from './ids';
import { actor } from './repo';
import { SYNC_TABLES, type ID, type Meta, type SyncTable, type Trip } from './types';

export const BUNDLE_FORMAT = 'tabiori-trip';
const LOCAL_FIELDS = ['_dirty', '_ver', '_base', '_shared', '_role', '_lastRev', '_uploaded', '_sample'];
const MAX_BUNDLE_BYTES = 200 * 1024 * 1024;

export interface TripBundle {
  format: typeof BUNDLE_FORMAT;
  version: 1;
  exportedAt: string;
  trip: Trip;
  tables: Partial<Record<Exclude<SyncTable, 'trips'>, Meta[]>>;
  blobs: Record<ID, { mime: string; data: string }>;
}

function strip<T extends object>(r: T): T {
  const o = { ...r } as Record<string, unknown>;
  for (const k of LOCAL_FIELDS) delete o[k];
  return o as T;
}

export async function exportTrip(tripId: ID): Promise<Blob> {
  const trip = await db.trips.get(tripId);
  if (!trip) throw new Error('旅行が見つかりません');
  const tables: TripBundle['tables'] = {};
  for (const t of SYNC_TABLES) {
    if (t === 'trips') continue;
    const rows = (await (db[t] as unknown as import('dexie').Table<Meta, string>).where('tripId').equals(tripId).toArray()).filter((r) => r.deleted !== 1);
    tables[t] = rows.map(strip);
  }
  const blobs: TripBundle['blobs'] = {};
  for (const a of tables.attachments ?? []) {
    const row = await db.blobs.get(a.id);
    if (row) blobs[a.id] = { mime: row.blob.type, data: b64encode(new Uint8Array(await row.blob.arrayBuffer())) };
  }
  const bundle: TripBundle = { format: BUNDLE_FORMAT, version: 1, exportedAt: new Date().toISOString(), trip: strip(trip), tables, blobs };
  return new Blob([JSON.stringify(bundle)], { type: 'application/json' });
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseBundle(text: string): TripBundle {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('ファイルを読み込めません（JSONではありません）');
  }
  if (!isObj(data) || data.format !== BUNDLE_FORMAT || data.version !== 1) throw new Error('タビの旅行データではありません');
  const trip = data.trip;
  if (!isObj(trip) || typeof trip.id !== 'string' || typeof trip.name !== 'string' || typeof trip.startDate !== 'string') throw new Error('旅行データが壊れています');
  if (!isObj(data.tables) || !isObj(data.blobs)) throw new Error('旅行データが壊れています');
  for (const [name, rows] of Object.entries(data.tables)) {
    if (!(SYNC_TABLES as readonly string[]).includes(name) || name === 'trips') throw new Error(`不明なデータ種別: ${name}`);
    if (!Array.isArray(rows) || rows.some((r) => !isObj(r) || typeof r.id !== 'string' || r.tripId !== trip.id)) throw new Error('旅行データが壊れています');
  }
  for (const v of Object.values(data.blobs)) {
    if (!isObj(v) || typeof v.mime !== 'string' || typeof v.data !== 'string') throw new Error('添付ファイルが壊れています');
  }
  return data as unknown as TripBundle;
}

/** IDを振り直してコピーとして取り込む（既存データと衝突しない） */
function remapIds(bundle: TripBundle): TripBundle {
  const map = new Map<string, string>();
  map.set(bundle.trip.id, uuid());
  for (const rows of Object.values(bundle.tables)) for (const r of rows ?? []) map.set(r.id, uuid());
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return map.get(v) ?? v;
    if (Array.isArray(v)) return v.map(walk);
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const blobs: TripBundle['blobs'] = {};
  for (const [id, b] of Object.entries(bundle.blobs)) blobs[map.get(id) ?? id] = b;
  return { ...bundle, trip: walk(bundle.trip) as Trip, tables: walk(bundle.tables) as TripBundle['tables'], blobs };
}

export async function importBundle(file: File, mode: 'copy' | 'overwrite'): Promise<ID> {
  if (file.size > MAX_BUNDLE_BYTES) throw new Error('ファイルが大きすぎます（200MBまで）');
  let bundle = parseBundle(await file.text());
  if (mode === 'copy') {
    bundle = remapIds(bundle);
    bundle.trip.name = bundle.trip.name.endsWith('（コピー）') ? bundle.trip.name : `${bundle.trip.name}（コピー）`;
  }
  return writeBundle(bundle, mode);
}

/** 検証済みの旅行データを端末のデータベースに書き込む（サンプル旅行の追加にも使う） */
export async function writeBundle(bundle: TripBundle, mode: 'copy' | 'overwrite', extra: Partial<Trip> = {}): Promise<ID> {
  const who = await actor();
  const now = Date.now();
  const tripId = bundle.trip.id;
  const touch = <T extends Meta>(r: T): T => ({ ...r, tripId, updatedAt: now, updatedBy: who, deleted: 0, _dirty: 1 });
  const tableNames = SYNC_TABLES.filter((t) => t !== 'trips') as Exclude<SyncTable, 'trips'>[];
  await db.transaction('rw', [db.trips, db.blobs, ...tableNames.map((t) => db[t])], async () => {
    if (mode === 'overwrite') {
      for (const t of tableNames) await (db[t] as unknown as import('dexie').Table<Meta, string>).where('tripId').equals(tripId).delete();
    }
    await db.trips.put({ ...touch(bundle.trip), id: tripId, _shared: 0, ...extra });
    for (const t of tableNames) {
      const rows = bundle.tables[t] ?? [];
      await (db[t] as unknown as import('dexie').Table<Meta, string>).bulkPut(rows.map(touch));
    }
    for (const [id, b] of Object.entries(bundle.blobs)) {
      await db.blobs.put({ id, blob: new Blob([b64decode(b.data)], { type: b.mime }) });
    }
  });
  return tripId;
}

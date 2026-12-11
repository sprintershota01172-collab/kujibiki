import Dexie, { type Table } from 'dexie';
import type {
  Attachment,
  BlobRow,
  CacheRow,
  ConflictLog,
  Expense,
  Flight,
  Hotel,
  JournalEntry,
  KV,
  PackingItem,
  Plan,
  Task,
  TravelDoc,
  Trip,
  VaultEntry,
} from './types';

export class TabioriDB extends Dexie {
  trips!: Table<Trip, string>;
  plans!: Table<Plan, string>;
  flights!: Table<Flight, string>;
  hotels!: Table<Hotel, string>;
  expenses!: Table<Expense, string>;
  packing!: Table<PackingItem, string>;
  tasks!: Table<Task, string>;
  docs!: Table<TravelDoc, string>;
  journal!: Table<JournalEntry, string>;
  attachments!: Table<Attachment, string>;
  blobs!: Table<BlobRow, string>;
  vault!: Table<VaultEntry, string>;
  kv!: Table<KV, string>;
  cache!: Table<CacheRow, string>;
  conflicts!: Table<ConflictLog, string>;
  fired!: Table<{ id: string; at: number }, string>;

  constructor(name = 'tabiori') {
    super(name);
    const rec = 'id, tripId, _dirty';
    this.version(1).stores({
      trips: 'id, startDate, _dirty',
      plans: 'id, tripId, date, _dirty',
      flights: rec,
      hotels: rec,
      expenses: rec,
      packing: rec,
      tasks: rec,
      docs: rec,
      journal: rec,
      attachments: rec,
      blobs: 'id',
      vault: 'id, tripId',
      kv: 'key',
      cache: 'key',
      conflicts: 'id, tripId',
      fired: 'id',
    });
  }
}

export const db = new TabioriDB();

/** 端末ローカルの設定値 */
export async function getKV<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return row === undefined ? fallback : (row.value as T);
}
export async function setKV(key: string, value: unknown): Promise<void> {
  await db.kv.put({ key, value });
}

/** 外部APIのキャッシュ（天気・為替など） */
export async function getCache<T>(key: string, maxAgeMs: number): Promise<{ value: T; at: number } | null> {
  const row = await db.cache.get(key);
  if (!row) return null;
  if (Date.now() - row.at > maxAgeMs) return null;
  return { value: row.value as T, at: row.at };
}
export async function getCacheAny<T>(key: string): Promise<{ value: T; at: number } | null> {
  const row = await db.cache.get(key);
  return row ? { value: row.value as T, at: row.at } : null;
}
export async function setCache(key: string, value: unknown): Promise<void> {
  await db.cache.put({ key, value, at: Date.now() });
}

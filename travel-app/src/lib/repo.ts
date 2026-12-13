import type Dexie from 'dexie';
import { db, getKV } from './db';
import { uuid } from './ids';
import type { ID, Meta, SyncTable, TableTypes, Trip } from './types';

/** ローカル変更の通知（同期スケジューラ・UIが購読） */
type Listener = (tripId: ID) => void;
const listeners = new Set<Listener>();
export function onLocalChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit(tripId: ID) {
  for (const fn of listeners) {
    try {
      fn(tripId);
    } catch {
      /* 購読側のエラーで保存を失敗させない */
    }
  }
}

/** 端末のデータを直接書き換えたあと（サンプルの追加など）に購読側へ知らせる */
export const emitChange = emit;

let actorName: string | null = null;
/** 「誰が更新したか」に記録する表示名 */
export async function actor(): Promise<string> {
  if (actorName) return actorName;
  actorName = (await getKV<string>('userName', '')) || 'わたし';
  return actorName;
}
export function setActorName(name: string) {
  actorName = name.trim() || 'わたし';
}

export class ReadOnlyError extends Error {
  constructor() {
    super('この旅行は閲覧のみの権限です。編集するにはオーナーに編集権限を依頼してください。');
    this.name = 'ReadOnlyError';
  }
}

async function assertWritable(tripId: ID) {
  const trip = await db.trips.get(tripId);
  if (trip && trip._shared === 1 && trip._role === 'viewer') throw new ReadOnlyError();
}

type NewRecord<T extends Meta> = Omit<T, keyof Meta> & { id?: ID; tripId: ID };

export async function createRecord<K extends SyncTable>(table: K, data: NewRecord<TableTypes[K]>): Promise<TableTypes[K]> {
  if (table !== 'trips') await assertWritable(data.tripId);
  const now = Date.now();
  const id = data.id ?? uuid();
  const rec = {
    ...data,
    id,
    tripId: table === 'trips' ? id : data.tripId,
    createdAt: now,
    updatedAt: now,
    updatedBy: await actor(),
    deleted: 0,
    _dirty: 1,
  } as unknown as TableTypes[K];
  await (db[table] as unknown as Dexie.Table<TableTypes[K], string>).put(rec);
  emit(rec.tripId);
  return rec;
}

export async function updateRecord<K extends SyncTable>(
  table: K,
  id: ID,
  patch: Partial<TableTypes[K]>,
): Promise<TableTypes[K] | undefined> {
  const t = db[table] as unknown as Dexie.Table<TableTypes[K], string>;
  const cur = await t.get(id);
  if (!cur) return undefined;
  await assertWritable(cur.tripId);
  const next = { ...cur, ...patch, id: cur.id, tripId: cur.tripId, updatedAt: Date.now(), updatedBy: await actor(), _dirty: 1 } as TableTypes[K];
  await t.put(next);
  emit(cur.tripId);
  return next;
}

/** 論理削除（元に戻せる・同期で削除を伝播できる） */
export async function removeRecord(table: SyncTable, id: ID): Promise<void> {
  await updateRecord(table, id, { deleted: 1 } as Partial<TableTypes[typeof table]>);
}
export async function restoreRecord(table: SyncTable, id: ID): Promise<void> {
  await updateRecord(table, id, { deleted: 0 } as Partial<TableTypes[typeof table]>);
}

export async function listByTrip<K extends Exclude<SyncTable, 'trips'>>(table: K, tripId: ID): Promise<TableTypes[K][]> {
  const t = db[table] as unknown as Dexie.Table<TableTypes[K], string>;
  const rows = await t.where('tripId').equals(tripId).toArray();
  return rows.filter((r) => r.deleted !== 1);
}

export async function listTrips(): Promise<Trip[]> {
  const rows = await db.trips.toArray();
  return rows.filter((t) => t.deleted !== 1);
}

/** 旅行を削除（関連データもすべて論理削除）。共有旅行の場合は同期で他メンバーにも伝わる */
export async function deleteTrip(tripId: ID): Promise<void> {
  await assertWritable(tripId);
  const tables: Exclude<SyncTable, 'trips'>[] = ['plans', 'flights', 'hotels', 'expenses', 'packing', 'tasks', 'docs', 'journal', 'attachments'];
  const who = await actor();
  const now = Date.now();
  await db.transaction('rw', [db.trips, ...tables.map((t) => db[t])], async () => {
    for (const name of tables) {
      const t = db[name] as unknown as Dexie.Table<Meta, string>;
      await t.where('tripId').equals(tripId).modify({ deleted: 1, _dirty: 1, updatedAt: now, updatedBy: who });
    }
    await db.trips.update(tripId, { deleted: 1, _dirty: 1, updatedAt: now, updatedBy: who });
  });
  emit(tripId);
}

/** 旅行データを完全に消去（ローカルのみ・共有していない旅行や、共有から抜けた旅行の後片付けに使用） */
export async function purgeTripLocal(tripId: ID): Promise<void> {
  const tables: Exclude<SyncTable, 'trips'>[] = ['plans', 'flights', 'hotels', 'expenses', 'packing', 'tasks', 'docs', 'journal', 'attachments'];
  const attIds = (await db.attachments.where('tripId').equals(tripId).primaryKeys()) as string[];
  await db.transaction('rw', [db.trips, db.blobs, db.conflicts, ...tables.map((t) => db[t])], async () => {
    for (const name of tables) await (db[name] as unknown as Dexie.Table<Meta, string>).where('tripId').equals(tripId).delete();
    await db.blobs.bulkDelete(attIds);
    await db.conflicts.where('tripId').equals(tripId).delete();
    await db.trips.delete(tripId);
  });
}


import type { Table } from 'dexie';
import { db } from '../db';
import { uuid } from '../ids';
import { SYNC_TABLES, type ID, type Meta, type SyncTable } from '../types';
import { merge3 } from './merge';

/** サーバー上の1レコード */
export interface RemoteRecord {
  id: ID;
  trip_id: ID;
  kind: SyncTable;
  data: Record<string, unknown>;
  deleted: boolean;
  version: number;
  rev: number;
}

export type PushResult = { ok: true; version: number; rev: number } | { ok: false; current: RemoteRecord };

/** 同期先（Supabase 実装とテスト用のメモリ実装がある） */
export interface Remote {
  pull(tripId: ID, sinceRev: number): Promise<RemoteRecord[]>;
  push(input: { id: ID; tripId: ID; kind: SyncTable; data: Record<string, unknown>; deleted: boolean; baseVersion: number }): Promise<PushResult>;
  uploadBlob(tripId: ID, id: ID, blob: Blob): Promise<void>;
}

const LOCAL_ONLY = ['_dirty', '_ver', '_base', '_shared', '_role', '_lastRev', '_uploaded', '_sample'] as const;

/** サーバーへ送るデータ（ローカル専用フィールドを除く） */
export function toData(rec: object): Record<string, unknown> {
  const o: Record<string, unknown> = { ...(rec as Record<string, unknown>) };
  for (const k of LOCAL_ONLY) delete o[k];
  return o;
}
function localOnly(rec: object | undefined): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  if (!rec) return o;
  for (const k of LOCAL_ONLY) {
    const v = (rec as Record<string, unknown>)[k];
    if (v !== undefined && k !== '_dirty' && k !== '_ver' && k !== '_base') o[k] = v;
  }
  return o;
}

function table(name: SyncTable): Table<Meta, string> {
  return db[name] as unknown as Table<Meta, string>;
}

export interface SyncReport {
  pulled: number;
  pushed: number;
  conflicts: number;
}

/** リモートの1件をローカルへ反映（未送信の変更があれば3-wayマージ） */
export async function applyRemote(r: RemoteRecord): Promise<{ changed: boolean; conflicts: number }> {
  if (!(SYNC_TABLES as readonly string[]).includes(r.kind)) return { changed: false, conflicts: 0 };
  const t = table(r.kind);
  const local = await t.get(r.id);
  const theirs = { ...r.data, id: r.id, tripId: r.trip_id, deleted: r.deleted ? 1 : 0 } as Record<string, unknown>;
  if (local && (local._ver ?? 0) >= r.version) return { changed: false, conflicts: 0 };

  if (!local || local._dirty !== 1) {
    await t.put({ ...(theirs as unknown as Meta), ...localOnly(local), _ver: r.version, _base: toData(theirs), _dirty: 0 });
    return { changed: true, conflicts: 0 };
  }

  const res = merge3(local._base ?? null, toData(local), theirs);
  const now = Date.now();
  const logs = [
    ...res.conflicts.map((c) => ({ field: c.field, discarded: c.theirs, kept: c.mine, reason: 'both-edited' as const })),
    ...(res.deleteConflict ? [{ field: '(削除)', discarded: 'deleted', kept: 'kept', reason: res.deleteConflict }] : []),
  ];
  if (logs.length) {
    await db.conflicts.bulkPut(
      logs.map((l) => ({ id: uuid(), tripId: r.trip_id, table: r.kind, recordId: r.id, field: l.field, discarded: l.discarded, kept: l.kept, reason: l.reason, at: now, resolved: false })),
    );
  }
  await t.put({ ...(res.merged as unknown as Meta), ...localOnly(local), id: r.id, tripId: r.trip_id, _ver: r.version, _base: toData(theirs), _dirty: 1 });
  return { changed: true, conflicts: logs.length };
}

/** 旅行1件を同期: pull → push（衝突時はマージして再送） → 添付ファイルのアップロード */
export async function syncTrip(remote: Remote, tripId: ID): Promise<SyncReport> {
  const report: SyncReport = { pulled: 0, pushed: 0, conflicts: 0 };
  const trip = await db.trips.get(tripId);
  if (!trip) return report;

  // 1) pull
  const since = trip._lastRev ?? 0;
  const rows = await remote.pull(tripId, since);
  let maxRev = since;
  for (const r of rows) {
    const res = await applyRemote(r);
    if (res.changed) report.pulled++;
    report.conflicts += res.conflicts;
    maxRev = Math.max(maxRev, r.rev);
  }
  if (maxRev !== since) await db.trips.update(tripId, { _lastRev: maxRev });

  // 2) push（閲覧権限なら送らない）
  const fresh = await db.trips.get(tripId);
  if (fresh?._role !== 'viewer') {
    for (const name of SYNC_TABLES) {
      const t = table(name);
      const dirty = name === 'trips' ? (fresh && fresh._dirty === 1 ? [fresh] : []) : (await t.where('tripId').equals(tripId).toArray()).filter((x) => x._dirty === 1);
      for (const rec0 of dirty) {
        let rec: Meta | undefined = rec0;
        for (let attempt = 0; attempt < 3 && rec && rec._dirty === 1; attempt++) {
          const data = toData(rec);
          const res = await remote.push({ id: rec.id, tripId, kind: name, data, deleted: rec.deleted === 1, baseVersion: rec._ver ?? 0 });
          if (res.ok) {
            const pushedAt = rec.updatedAt;
            await db.transaction('rw', t, async () => {
              const cur = await t.get(rec!.id);
              if (!cur) return;
              const unchanged = cur.updatedAt === pushedAt;
              await t.put({ ...cur, _ver: res.version, _base: data, _dirty: unchanged ? 0 : 1 });
            });
            report.pushed++;
            break;
          }
          const m = await applyRemote(res.current);
          report.conflicts += m.conflicts;
          rec = await t.get(rec.id);
        }
      }
    }
  }

  // 3) 添付ファイルの実体をアップロード
  const atts = (await db.attachments.where('tripId').equals(tripId).toArray()).filter((a) => a._uploaded !== 1 && a.deleted !== 1 && a._dirty !== 1);
  for (const a of atts) {
    const b = await db.blobs.get(a.id);
    if (!b) continue;
    await remote.uploadBlob(tripId, a.id, b.blob);
    await db.attachments.update(a.id, { _uploaded: 1 });
  }
  return report;
}

/** 未送信の変更件数 */
export async function pendingCount(tripId: ID): Promise<number> {
  let n = 0;
  for (const name of SYNC_TABLES) {
    if (name === 'trips') {
      const t = await db.trips.get(tripId);
      if (t?._dirty === 1) n++;
      continue;
    }
    n += (await table(name).where('tripId').equals(tripId).toArray()).filter((x) => x._dirty === 1).length;
  }
  return n;
}

/**
 * パートナーとの共有（クラウドなし）。
 * 旅行プランをリンク（またはファイル）にして送り、受け取った側は自分の端末のデータとまとめる。
 * - 同じ旅行どうしは「新しく更新された方」を残す（項目ごと）。削除も伝わる。
 * - 書類（パスポートなど）と添付ファイルは送らない。
 * - データはリンクの # 以降に入るので、サーバーには送られない（圧縮して埋め込む）。
 */
import { b64decode, b64encode } from './crypto';
import { db } from './db';
import { BUNDLE_FORMAT, parseBundle, type TripBundle } from './transfer';
import { SYNC_TABLES, type ID, type Meta, type SyncTable, type Trip } from './types';

const LOCAL_FIELDS = ['_dirty', '_ver', '_base', '_shared', '_role', '_lastRev', '_uploaded', '_sample'];
/** 送らない表（個人情報・大きなファイル） */
const EXCLUDED: SyncTable[] = ['docs', 'attachments'];
type RowTable = Exclude<SyncTable, 'trips'>;
const PARTNER_TABLES = SYNC_TABLES.filter((t) => t !== 'trips' && !EXCLUDED.includes(t)) as RowTable[];
const MAX_TEXT = 4 * 1024 * 1024;
/** これより長いリンクは送れない場合があるので、ファイルで送る */
export const MAX_LINK = 60_000;

function strip<T extends object>(r: T): T {
  const o = { ...r } as Record<string, unknown>;
  for (const k of LOCAL_FIELDS) delete o[k];
  return o as T;
}

/** 送る内容（削除済みの項目も「削除した」という印として含める） */
export async function buildPartnerBundle(tripId: ID): Promise<TripBundle> {
  const trip = await db.trips.get(tripId);
  if (!trip || trip.deleted === 1) throw new Error('旅行が見つかりません');
  const tables: TripBundle['tables'] = {};
  for (const t of PARTNER_TABLES) {
    const rows = await (db[t] as unknown as import('dexie').Table<Meta, string>).where('tripId').equals(tripId).toArray();
    tables[t] = rows.map(strip);
  }
  return { format: BUNDLE_FORMAT, version: 1, exportedAt: new Date().toISOString(), trip: strip(trip), tables, blobs: {} };
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  const reader = out.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) throw new Error('データが大きすぎます');
    chunks.push(value);
  }
  const all = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) {
    all.set(c, o);
    o += c.length;
  }
  return all;
}

const toUrl = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromUrl = (s: string) => {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  return b + '='.repeat((4 - (b.length % 4)) % 4);
};

/** 旅行データ → リンクに埋め込める文字列（g: 圧縮あり、r: 圧縮なし） */
export async function encodePartner(b: TripBundle): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(b));
  if (typeof CompressionStream !== 'undefined') return 'g' + toUrl(b64encode(await pipe(raw, new CompressionStream('gzip'))));
  return 'r' + toUrl(b64encode(raw));
}

export async function decodePartner(s: string): Promise<TripBundle> {
  const t = s.trim();
  if (t.length < 2 || t.length > MAX_TEXT || !/^[gr][A-Za-z0-9_-]+$/.test(t)) throw new Error('共有リンクが正しくありません（途中で切れている可能性があります）');
  let bytes: Uint8Array;
  try {
    bytes = b64decode(fromUrl(t.slice(1)));
    if (t[0] === 'g') {
      if (typeof DecompressionStream === 'undefined') throw new Error('この端末のブラウザでは開けません。ファイルで受け取ってください');
      bytes = await pipe(bytes, new DecompressionStream('gzip'), MAX_TEXT * 4);
    }
  } catch (e) {
    if (e instanceof Error && /ブラウザ|大きすぎ/.test(e.message)) throw e;
    throw new Error('共有リンクが正しくありません（途中で切れている可能性があります）');
  }
  const bundle = parseBundle(new TextDecoder().decode(bytes));
  for (const name of Object.keys(bundle.tables)) if (EXCLUDED.includes(name as SyncTable)) delete bundle.tables[name as RowTable];
  bundle.blobs = {};
  return bundle;
}

export interface MergeStats {
  tripId: ID;
  created: boolean;
  added: number;
  updated: number;
  removed: number;
  kept: number;
}

/** 受け取ったデータを端末のデータとまとめる（新しく更新された方を残す） */
export async function mergePartnerBundle(bundle: TripBundle): Promise<MergeStats> {
  const tripId = bundle.trip.id;
  const stats: MergeStats = { tripId, created: false, added: 0, updated: 0, removed: 0, kept: 0 };
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  await db.transaction('rw', [db.trips, ...PARTNER_TABLES.map((t) => db[t])], async () => {
    const local = await db.trips.get(tripId);
    const inTrip = strip(bundle.trip) as Trip;
    if (!local) {
      stats.created = true;
      await db.trips.put({ ...inTrip, deleted: 0, _dirty: 1, _shared: 0 } as Trip);
    } else if (num(inTrip.updatedAt) > num(local.updatedAt)) {
      const keep = Object.fromEntries(LOCAL_FIELDS.filter((k) => k in local).map((k) => [k, (local as unknown as Record<string, unknown>)[k]]));
      await db.trips.put({ ...inTrip, ...keep, deleted: 0, _dirty: 1 } as Trip);
    }
    for (const t of PARTNER_TABLES) {
      const table = db[t] as unknown as import('dexie').Table<Meta & Record<string, unknown>, string>;
      for (const row of (bundle.tables[t] ?? []) as (Meta & Record<string, unknown>)[]) {
        if (row.tripId !== tripId) continue;
        const mine = await table.get(row.id);
        const incoming = strip(row);
        if (!mine) {
          await table.put({ ...incoming, _dirty: 1 });
          if (incoming.deleted !== 1) stats.added++;
          continue;
        }
        if (mine.tripId !== tripId) continue;
        if (num(incoming.updatedAt) <= num(mine.updatedAt)) {
          if (!(num(incoming.updatedAt) === num(mine.updatedAt))) stats.kept++;
          continue;
        }
        const keep = Object.fromEntries(LOCAL_FIELDS.filter((k) => k in mine).map((k) => [k, mine[k]]));
        await table.put({ ...incoming, ...keep, _dirty: 1 });
        if (incoming.deleted === 1 && mine.deleted !== 1) stats.removed++;
        else stats.updated++;
      }
    }
  });
  return stats;
}

/** 受け取る前の確認用: 件数 */
export function summarizeBundle(b: TripBundle): { plans: number; bookings: number; expenses: number; packing: number } {
  const live = (t: RowTable) => (b.tables[t] ?? []).filter((r) => r.deleted !== 1).length;
  return { plans: live('plans'), bookings: live('flights') + live('hotels'), expenses: live('expenses'), packing: live('packing') + live('tasks') };
}

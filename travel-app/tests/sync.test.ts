import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { createRecord, removeRecord, updateRecord } from '../src/lib/repo';
import { pendingCount, syncTrip, type PushResult, type Remote, type RemoteRecord } from '../src/lib/sync/engine';
import { blankPlan } from '../src/lib/defaults';
import { resetDb, trip } from './helpers';

/** Supabase の push_record / records と同じ規則で動くメモリ上のサーバー */
class MemoryRemote implements Remote {
  rows = new Map<string, RemoteRecord>();
  blobs = new Map<string, Blob>();
  rev = 0;
  async pull(tripId: string, since: number) {
    return [...this.rows.values()].filter((r) => r.trip_id === tripId && r.rev > since).sort((a, b) => a.rev - b.rev).map((r) => structuredClone(r));
  }
  async push(i: { id: string; tripId: string; kind: RemoteRecord['kind']; data: Record<string, unknown>; deleted: boolean; baseVersion: number }): Promise<PushResult> {
    const cur = this.rows.get(i.id);
    if (cur && cur.version !== i.baseVersion) return { ok: false, current: structuredClone(cur) };
    const version = (cur?.version ?? 0) + 1;
    const rev = ++this.rev;
    this.rows.set(i.id, { id: i.id, trip_id: i.tripId, kind: i.kind, data: structuredClone(i.data), deleted: i.deleted, version, rev });
    return { ok: true, version, rev };
  }
  async uploadBlob(tripId: string, id: string, blob: Blob) {
    this.blobs.set(`${tripId}/${id}`, blob);
  }
  /** 別の端末（他のメンバー）による変更 */
  otherEdit(id: string, patch: Record<string, unknown>, deleted = false) {
    const cur = this.rows.get(id)!;
    this.rows.set(id, { ...cur, data: { ...cur.data, ...patch, updatedBy: 'ほかのメンバー' }, deleted, version: cur.version + 1, rev: ++this.rev });
  }
}

async function setupShared() {
  await db.trips.put({ ...trip({ id: 'trip-1' }), _shared: 1, _role: 'owner', _dirty: 1, _ver: 0, _lastRev: 0 });
  return createRecord('plans', { ...blankPlan('trip-1', '2026-12-20', 'TWD'), title: '九份', startTime: '15:00' });
}

describe('sync engine', () => {
  let remote: MemoryRemote;
  beforeEach(async () => {
    await resetDb();
    remote = new MemoryRemote();
  });

  it('pushes local changes and clears the dirty flag', async () => {
    const p = await setupShared();
    expect(await pendingCount('trip-1')).toBe(2);
    const r = await syncTrip(remote, 'trip-1');
    expect(r.pushed).toBe(2);
    expect(remote.rows.get(p.id)!.data.title).toBe('九份');
    expect(remote.rows.get(p.id)!.data).not.toHaveProperty('_dirty');
    expect(await pendingCount('trip-1')).toBe(0);
  });

  it('pulls changes made by another member', async () => {
    const p = await setupShared();
    await syncTrip(remote, 'trip-1');
    remote.otherEdit(p.id, { memo: '雨なら延期' });
    const r = await syncTrip(remote, 'trip-1');
    expect(r.pulled).toBe(1);
    const local = await db.plans.get(p.id);
    expect(local).toMatchObject({ memo: '雨なら延期', title: '九份', _dirty: 0, updatedBy: 'ほかのメンバー' });
  });

  it('merges concurrent edits of different fields without losing either', async () => {
    const p = await setupShared();
    await syncTrip(remote, 'trip-1');
    remote.otherEdit(p.id, { memo: 'チケット購入済み' });
    await updateRecord('plans', p.id, { startTime: '16:00' });
    const r = await syncTrip(remote, 'trip-1');
    expect(r.conflicts).toBe(0);
    expect(remote.rows.get(p.id)!.data).toMatchObject({ memo: 'チケット購入済み', startTime: '16:00' });
    expect(await db.plans.get(p.id)).toMatchObject({ memo: 'チケット購入済み', startTime: '16:00', _dirty: 0 });
  });

  it('records a conflict instead of silently dropping a value', async () => {
    const p = await setupShared();
    await syncTrip(remote, 'trip-1');
    remote.otherEdit(p.id, { title: '九份老街' });
    await updateRecord('plans', p.id, { title: '九份と十分' });
    const r = await syncTrip(remote, 'trip-1');
    expect(r.conflicts).toBe(1);
    expect(remote.rows.get(p.id)!.data.title).toBe('九份と十分');
    const logs = await db.conflicts.toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ field: 'title', discarded: '九份老街', kept: '九份と十分', reason: 'both-edited' });
  });

  it('keeps a record that was deleted remotely while edited locally', async () => {
    const p = await setupShared();
    await syncTrip(remote, 'trip-1');
    remote.otherEdit(p.id, {}, true);
    await updateRecord('plans', p.id, { memo: '絶対行きたい' });
    await syncTrip(remote, 'trip-1');
    expect((await db.plans.get(p.id))!.deleted).toBe(0);
    expect(remote.rows.get(p.id)!.deleted).toBe(false);
    expect((await db.conflicts.toArray())[0].reason).toBe('remote-deleted');
  });

  it('propagates deletes', async () => {
    const p = await setupShared();
    await syncTrip(remote, 'trip-1');
    await removeRecord('plans', p.id);
    await syncTrip(remote, 'trip-1');
    expect(remote.rows.get(p.id)!.deleted).toBe(true);
  });

  it('viewers never push', async () => {
    await setupShared();
    await db.trips.update('trip-1', { _role: 'viewer' });
    const r = await syncTrip(remote, 'trip-1');
    expect(r.pushed).toBe(0);
    expect(remote.rows.size).toBe(0);
    await expect(createRecord('plans', { ...blankPlan('trip-1', '2026-12-20', 'TWD'), title: 'x' })).rejects.toThrow();
  });

  it('uploads attachment blobs after their metadata is synced', async () => {
    await setupShared();
    const a = await createRecord('attachments', { tripId: 'trip-1', name: 'a.png', mime: 'image/png', size: 3 });
    await db.blobs.put({ id: a.id, blob: new Blob(['abc'], { type: 'image/png' }) });
    await syncTrip(remote, 'trip-1');
    expect(remote.blobs.has(`trip-1/${a.id}`)).toBe(true);
    expect((await db.attachments.get(a.id))!._uploaded).toBe(1);
  });
});

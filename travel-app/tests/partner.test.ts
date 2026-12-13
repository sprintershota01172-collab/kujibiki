import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { blankPlan } from '../src/lib/defaults';
import { buildPartnerBundle, decodePartner, encodePartner, mergePartnerBundle } from '../src/lib/partner';
import { createRecord, removeRecord, updateRecord } from '../src/lib/repo';
import { resetDb, trip } from './helpers';

/** 相手の端末を再現: いったん全部消して、受け取ったデータだけにする */
async function otherDevice(code: string) {
  await resetDb();
  return mergePartnerBundle(await decodePartner(code));
}

describe('パートナー共有（クラウドなし）', () => {
  beforeEach(resetDb);

  it('リンク用の文字列にして戻せる・書類と添付は送らない', async () => {
    await db.trips.put({ ...trip({ id: 'trip-p' }), _shared: 0 });
    await createRecord('plans', { ...blankPlan('trip-p', '2026-12-20', 'TWD'), title: '士林夜市' });
    await db.docs.put({ id: 'doc1', tripId: 'trip-p', createdAt: 1, updatedAt: 1, updatedBy: 'me', deleted: 0, type: 'passport', title: 'パスポート' } as never);
    const code = await encodePartner(await buildPartnerBundle('trip-p'));
    expect(code).toMatch(/^[gr][A-Za-z0-9_-]+$/);
    const b = await decodePartner(code);
    expect(b.trip.id).toBe('trip-p');
    expect(b.tables.plans?.[0]).toMatchObject({ title: '士林夜市' });
    expect(b.tables.docs).toBeUndefined();
    expect(JSON.stringify(b)).not.toContain('パスポート');
  });

  it('相手の端末に新しい旅行として入り、送り返すと新しい方がまとまる', async () => {
    await db.trips.put({ ...trip({ id: 'trip-p' }), _shared: 0 });
    const a = await createRecord('plans', { ...blankPlan('trip-p', '2026-12-20', 'TWD'), title: '朝ごはん' });
    const b = await createRecord('plans', { ...blankPlan('trip-p', '2026-12-20', 'TWD'), title: '夜市' });
    const mine = await buildPartnerBundle('trip-p');

    // 相手: 受け取る → 予定を1つ直し、1つ消し、1つ足して送り返す
    const s1 = await otherDevice(await encodePartner(mine));
    expect(s1).toMatchObject({ created: true, added: 2 });
    await new Promise((r) => setTimeout(r, 5));
    await updateRecord('plans', a.id, { title: '朝ごはん（豆乳）' });
    await removeRecord('plans', b.id);
    await createRecord('plans', { ...blankPlan('trip-p', '2026-12-21', 'TWD'), title: '九份' });
    const back = await encodePartner(await buildPartnerBundle('trip-p'));

    // 自分: 元の状態に戻して受け取る
    await resetDb();
    await db.trips.put({ ...mine.trip, _shared: 0 });
    for (const p of mine.tables.plans ?? []) await db.plans.put(p as never);
    await createRecord('tasks', { tripId: 'trip-p', title: 'こちらだけのやること', done: false, due: '' } as never);
    const s2 = await mergePartnerBundle(await decodePartner(back));
    expect(s2).toMatchObject({ created: false, added: 1, updated: 1, removed: 1 });
    const live = (await db.plans.where('tripId').equals('trip-p').toArray()).filter((p) => p.deleted !== 1).map((p) => p.title).sort();
    expect(live).toEqual(['九份', '朝ごはん（豆乳）'].sort());
    // こちらにしかないデータは消えない
    expect((await db.tasks.where('tripId').equals('trip-p').toArray()).length).toBe(1);
  });

  it('こちらの方が新しい項目は上書きしない', async () => {
    await db.trips.put({ ...trip({ id: 'trip-p' }), _shared: 0 });
    const a = await createRecord('plans', { ...blankPlan('trip-p', '2026-12-20', 'TWD'), title: '古い名前' });
    const old = await buildPartnerBundle('trip-p');
    await new Promise((r) => setTimeout(r, 5));
    await updateRecord('plans', a.id, { title: '新しい名前' });
    const s = await mergePartnerBundle(old);
    expect(s.updated).toBe(0);
    expect((await db.plans.get(a.id))!.title).toBe('新しい名前');
  });

  it('壊れたリンクは分かりやすいエラーにする', async () => {
    await expect(decodePartner('gABC')).rejects.toThrow(/共有リンク/);
    await expect(decodePartner('<script>')).rejects.toThrow(/共有リンク/);
  });
});

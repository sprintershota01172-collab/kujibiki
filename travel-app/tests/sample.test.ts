import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { addHawaiiSample, buildHawaiiSample, listSampleTrips, removeSamples, seedSampleOnce } from '../src/lib/sample';
import { exportTrip, parseBundle } from '../src/lib/transfer';
import { resetDb, trip } from './helpers';

describe('Hawaii sample trip', () => {
  beforeEach(async () => {
    await resetDb();
    localStorage.clear();
  });

  it('builds a valid bundle relative to the given day', () => {
    const b = buildHawaiiSample(new Date(2027, 0, 1), 14);
    // 読み込みと同じ検証を通る（すべての行が旅行IDに属する）
    expect(() => parseBundle(JSON.stringify(b))).not.toThrow();
    expect(b.trip.startDate).toBe('2027-01-15');
    expect(b.trip.endDate).toBe('2027-01-21');
    expect(b.trip.timezone).toBe('Pacific/Honolulu');
    expect(b.tables.flights).toHaveLength(2);
    expect(b.tables.hotels).toHaveLength(1);
    expect(b.tables.plans!.length).toBeGreaterThan(10);
    // 予定はすべて旅行の期間内
    for (const p of b.tables.plans as unknown as { date: string }[]) {
      expect(p.date >= b.trip.startDate && p.date <= b.trip.endDate).toBe(true);
    }
  });

  it('adds a sample that is marked, kept out of exports, and removable without touching other trips', async () => {
    await db.trips.put(trip({ id: 'mine' }));
    const id = await addHawaiiSample();
    const t = await db.trips.get(id);
    expect(t!._sample).toBe(1);
    expect(t!.name).toContain('サンプル');
    expect(await db.plans.where('tripId').equals(id).count()).toBeGreaterThan(10);
    expect((await listSampleTrips()).map((x) => x.id)).toEqual([id]);

    // 書き出したファイルには「サンプル」の印を含めない
    expect(await (await exportTrip(id)).text()).not.toContain('"_sample"');

    expect(await removeSamples()).toBe(1);
    expect(await db.trips.get(id)).toBeUndefined();
    expect(await db.plans.where('tripId').equals(id).count()).toBe(0);
    expect(await db.trips.get('mine')).toBeDefined();
  });

  it('seeds only once per device and never after removal', async () => {
    expect(await seedSampleOnce()).toBe(true);
    expect(await listSampleTrips()).toHaveLength(1);
    expect(await seedSampleOnce()).toBe(false);
    await removeSamples();
    expect(await seedSampleOnce()).toBe(false);
    expect(await listSampleTrips()).toHaveLength(0);
  });
});

describe('uncoveredNights', () => {
  it('does not count a night spent on an overnight flight', async () => {
    const { uncoveredNights } = await import('../src/lib/schedule');
    const b = buildHawaiiSample(new Date(2027, 0, 1), 14);
    const hotels = b.tables.hotels as never[];
    const flights = b.tables.flights as never[];
    expect(uncoveredNights(b.trip.startDate, b.trip.endDate, hotels, flights)).toEqual([]);
    // 便がなければ、ホテルのない最後の夜は「未登録」
    expect(uncoveredNights(b.trip.startDate, b.trip.endDate, hotels, [])).toEqual(['2027-01-20']);
  });
});

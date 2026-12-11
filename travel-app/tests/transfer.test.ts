import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { blankPlan } from '../src/lib/defaults';
import { createRecord } from '../src/lib/repo';
import { exportTrip, importBundle, parseBundle } from '../src/lib/transfer';
import { resetDb, trip } from './helpers';

describe('trip export / import', () => {
  beforeEach(resetDb);
  it('exports and re-imports a trip as a copy with new ids', async () => {
    await db.trips.put({ ...trip({ id: 'trip-x' }), _shared: 1, _role: 'owner', _ver: 3 });
    const att = await createRecord('attachments', { tripId: 'trip-x', name: 'r.png', mime: 'image/png', size: 3 });
    await db.blobs.put({ id: att.id, blob: new Blob(['png'], { type: 'image/png' }) });
    await createRecord('plans', { ...blankPlan('trip-x', '2026-12-20', 'TWD'), title: '士林夜市', photoIds: [att.id] });

    const blob = await exportTrip('trip-x');
    const text = await blob.text();
    expect(text).not.toContain('"_shared"');
    expect(text).not.toContain('"_ver"');

    const id = await importBundle(new File([text], 'trip.json', { type: 'application/json' }), 'copy');
    expect(id).not.toBe('trip-x');
    const t = await db.trips.get(id);
    expect(t!.name).toBe('台北旅行（コピー）');
    expect(t!._shared).toBe(0);
    const plans = await db.plans.where('tripId').equals(id).toArray();
    expect(plans).toHaveLength(1);
    expect(plans[0].title).toBe('士林夜市');
    // 写真の参照も新しいIDに付け替えられ、実体も複製される
    const newAtt = plans[0].photoIds[0];
    expect(newAtt).not.toBe(att.id);
    expect(await (await db.blobs.get(newAtt))!.blob.text()).toBe('png');
  });
  it('rejects invalid files', () => {
    expect(() => parseBundle('{"format":"other"}')).toThrow();
    expect(() => parseBundle('not json')).toThrow();
  });
});

import { describe, expect, it } from 'vitest';
import { analyzeDay, flightTiming, orderForInsert, sortPlans, validateFlight } from '../src/lib/schedule';
import { plan } from './helpers';

describe('schedule analysis', () => {
  it('detects overlapping plans', () => {
    const a = plan({ title: 'A', startTime: '10:00', endTime: '12:00', order: 1 });
    const b = plan({ title: 'B', startTime: '11:00', endTime: '13:00', order: 2 });
    const { warnings } = analyzeDay([a, b], 'walk');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ planId: b.id, level: 'error' });
    expect(warnings[0].message).toContain('1時間');
  });
  it('reports the real overlap length, not until the end of the earlier plan', () => {
    const a = plan({ title: 'A', startTime: '10:00', endTime: '20:00', order: 1 });
    const b = plan({ title: 'B', startTime: '16:00', endTime: '18:00', order: 2 });
    const w = analyzeDay([a, b], 'walk').warnings;
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('2時間');
  });
  it('does not treat a hotel stay as conflicting with other plans', () => {
    const stay = plan({ title: 'ハレクラニ満喫！', type: 'hotel', startTime: '15:00', endTime: '07:00', order: 1 });
    const shop = plan({ title: 'スーパーに買い物', type: 'sightseeing', startTime: '16:00', endTime: '18:00', order: 2 });
    expect(analyzeDay([stay, shop], 'walk').warnings.filter((x) => x.message.includes('重複'))).toEqual([]);
  });
  it('still compares with the plan before a hotel stay', () => {
    const a = plan({ title: 'A', startTime: '14:00', endTime: '17:00', order: 1 });
    const stay = plan({ title: 'stay', type: 'hotel', startTime: '15:00', endTime: '07:00', order: 2 });
    const b = plan({ title: 'B', startTime: '16:00', endTime: '18:00', order: 3 });
    const w = analyzeDay([a, stay, b], 'walk').warnings.filter((x) => x.message.includes('重複'));
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ planId: b.id });
    expect(w[0].message).toContain('1時間');
  });
  it('warns when travel time between places is too short', () => {
    // 台北101 → 故宮博物院（約9km）に10分しかない
    const a = plan({ title: '台北101', startTime: '10:00', endTime: '11:00', lat: 25.0339, lng: 121.5645, order: 1 });
    const b = plan({ title: '故宮', startTime: '11:10', endTime: '13:00', lat: 25.1024, lng: 121.5485, order: 2 });
    const { warnings, segments } = analyzeDay([a, b], 'transit');
    expect(segments).toHaveLength(1);
    expect(segments[0].km).toBeGreaterThan(7);
    expect(warnings.some((w) => w.message.includes('移動時間が足りない'))).toBe(true);
  });
  it('no warnings for a realistic day', () => {
    const a = plan({ startTime: '09:00', endTime: '10:00', order: 1 });
    const b = plan({ startTime: '10:30', endTime: '12:00', order: 2 });
    expect(analyzeDay([a, b], 'walk').warnings).toEqual([]);
  });
  it('inserts new plans in time order', () => {
    const a = plan({ startTime: '09:00', order: 1000 });
    const b = plan({ startTime: '15:00', order: 2000 });
    const o = orderForInsert([a, b], '12:00');
    expect(o).toBeGreaterThan(1000);
    expect(o).toBeLessThan(2000);
    expect(orderForInsert([a, b], '')).toBe(3000);
    const c = plan({ startTime: '12:00', order: o });
    expect(sortPlans([b, c, a]).map((p) => p.startTime)).toEqual(['09:00', '12:00', '15:00']);
  });
});

describe('flight timing', () => {
  it('handles crossing the date line (Tokyo → Honolulu arrives "earlier" the same day)', () => {
    const f = { depDate: '2026-12-20', depTime: '21:00', depTz: 'Asia/Tokyo', arrDate: '2026-12-20', arrTime: '09:15', arrTz: 'Pacific/Honolulu' };
    const t = flightTiming(f);
    expect(t.minutes).toBe(435);
    expect(t.dayShift).toBe(0);
    expect(validateFlight(f)).toBeNull();
  });
  it('detects +1 day arrivals and impossible times', () => {
    const f = { depDate: '2026-12-20', depTime: '22:00', depTz: 'Asia/Tokyo', arrDate: '2026-12-21', arrTime: '05:30', arrTz: 'Europe/Paris' };
    const t = flightTiming(f);
    expect(t.dayShift).toBe(1);
    expect(t.minutes).toBe(15 * 60 + 30);
    expect(validateFlight({ ...f, arrDate: '2026-12-20' })).toContain('到着時刻');
  });
});

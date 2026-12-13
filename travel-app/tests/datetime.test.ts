import { describe, expect, it } from 'vitest';
import { addMonths, deltaLabel, monthGrid, shiftDateTime, shiftPlanTimes, spanMinutes } from '../src/lib/datetime';

describe('日時のずらし', () => {
  it('分単位で前後にずらす', () => {
    expect(shiftDateTime('2026-12-12', '09:00', 30)).toEqual({ date: '2026-12-12', time: '09:30' });
    expect(shiftDateTime('2026-12-12', '09:00', -15)).toEqual({ date: '2026-12-12', time: '08:45' });
  });
  it('日付をまたぐと日付も変わる', () => {
    expect(shiftDateTime('2026-12-12', '23:30', 60)).toEqual({ date: '2026-12-13', time: '00:30' });
    expect(shiftDateTime('2026-12-12', '00:10', -15)).toEqual({ date: '2026-12-11', time: '23:55' });
    expect(shiftDateTime('2026-12-31', '12:00', 1440)).toEqual({ date: '2027-01-01', time: '12:00' });
  });
  it('予定は開始・終了の間隔を保ってずらす', () => {
    expect(shiftPlanTimes({ date: '2026-12-12', startTime: '10:00', endTime: '11:30' }, 60)).toEqual({ date: '2026-12-12', startTime: '11:00', endTime: '12:30' });
    expect(shiftPlanTimes({ date: '2026-12-12', startTime: '23:30', endTime: '00:30' }, 60)).toEqual({ date: '2026-12-13', startTime: '00:30', endTime: '01:30' });
    expect(shiftPlanTimes({ date: '2026-12-12', startTime: '10:00', endTime: '11:00' }, -1440)).toEqual({ date: '2026-12-11', startTime: '10:00', endTime: '11:00' });
    expect(shiftPlanTimes({ date: '2026-12-12', startTime: '', endTime: '' }, 1440)).toEqual({ date: '2026-12-13', startTime: '', endTime: '' });
  });
  it('間隔の計算（日付またぎ）', () => {
    expect(spanMinutes('10:00', '11:30')).toBe(90);
    expect(spanMinutes('23:00', '01:00')).toBe(120);
    expect(spanMinutes('', '01:00')).toBeNull();
  });
  it('表記', () => {
    expect(deltaLabel(30)).toBe('+30分');
    expect(deltaLabel(-90)).toBe('−1時間30分');
    expect(deltaLabel(1440)).toBe('+1日');
  });
});

describe('カレンダー', () => {
  it('月の移動（年またぎ）', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });
  it('6週×7日・日曜始まり', () => {
    const g = monthGrid('2026-12');
    expect(g).toHaveLength(42);
    expect(g[0]).toBe('2026-11-29'); // 2026/12/1 は火曜
    expect(g).toContain('2026-12-31');
    expect(new Date(g[0] + 'T00:00:00Z').getUTCDay()).toBe(0);
  });
});

import { retimeAfterReorder } from '../src/lib/datetime';
describe('retimeAfterReorder', () => {
  const P = (id: string, s: string, e: string, d: number | null = null) => ({ id, startTime: s, endTime: e, durationMin: d });
  it('入れ替えた予定に元の時間枠を割り当て、長さは保つ', () => {
    const a = P('a', '10:00', '11:00');
    const b = P('b', '11:30', '12:00');
    const c = P('c', '13:00', '15:00');
    const r = retimeAfterReorder([a, b, c], [c, a, b]);
    expect(r).toEqual([
      { id: 'c', startTime: '10:00', endTime: '12:00' },
      { id: 'a', startTime: '12:00', endTime: '13:00' },
      { id: 'b', startTime: '13:00', endTime: '13:30' },
    ]);
  });
  it('隣どうしの入れ替え', () => {
    const r = retimeAfterReorder([P('a', '09:00', '10:00'), P('b', '10:30', '11:00')], [P('b', '10:30', '11:00'), P('a', '09:00', '10:00')]);
    expect(r).toEqual([
      { id: 'b', startTime: '09:00', endTime: '09:30' },
      { id: 'a', startTime: '10:30', endTime: '11:30' },
    ]);
  });
  it('時刻のない予定は変えず、終了のない予定は開始だけ変える', () => {
    const r = retimeAfterReorder([P('a', '08:00', ''), P('x', '', ''), P('b', '12:00', '', 60)], [P('b', '12:00', '', 60), P('x', '', ''), P('a', '08:00', '')]);
    expect(r).toEqual([
      { id: 'b', startTime: '08:00', endTime: '' },
      { id: 'a', startTime: '12:00', endTime: '' },
    ]);
  });
  it('並びが変わらなければ何も返さない', () => {
    const list = [P('a', '09:00', '10:00'), P('b', '11:00', '12:00')];
    expect(retimeAfterReorder(list, list)).toEqual([]);
  });
});

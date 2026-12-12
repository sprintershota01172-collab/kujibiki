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

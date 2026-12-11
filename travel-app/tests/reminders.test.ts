import { describe, expect, it } from 'vitest';
import { blankFlight, blankHotel, blankPacking } from '../src/lib/defaults';
import { buildIcs, computeReminders, DEFAULT_PREFS } from '../src/lib/reminders';
import { meta, plan, trip } from './helpers';

const t = trip({ name: '台北旅行', timezone: 'Asia/Taipei', startDate: '2026-12-20', endDate: '2026-12-23' });
const flight = { ...blankFlight('t1', '2026-12-20', 'JPY'), ...meta('t1'), airline: 'EVA', flightNo: 'BR191', fromCode: 'HND', toCode: 'TSA', depTime: '09:00', depTz: 'Asia/Tokyo', arrDate: '2026-12-20', arrTime: '12:00', arrTz: 'Asia/Taipei', bookingRef: 'ABC123' };
const hotel = { ...blankHotel('t1', '2026-12-20', '2026-12-23', 'TWD'), ...meta('t1'), name: '台北ホテル', checkInTime: '15:00' };
const p = plan({ title: '九份', date: '2026-12-21', startTime: '15:00', endTime: '18:00', address: '新北市瑞芳区; 九份' });

describe('reminders', () => {
  const data = { plans: [p], flights: [flight], hotels: [hotel], packing: [{ ...blankPacking('t1'), ...meta('t1'), name: '充電器' }], tasks: [] };
  it('computes reminders with lead times in the right timezones', () => {
    const list = computeReminders(t, data, DEFAULT_PREFS);
    const fl = list.find((r) => r.type === 'flight')!;
    expect(new Date(fl.eventStart!).toISOString()).toBe('2026-12-20T00:00:00.000Z'); // 09:00 JST
    expect(fl.eventStart! - fl.at).toBe(180 * 60000);
    const ci = list.find((r) => r.type === 'checkin')!;
    expect(new Date(ci.eventStart!).toISOString()).toBe('2026-12-20T07:00:00.000Z'); // 15:00 台北
    const pl = list.find((r) => r.type === 'plan')!;
    expect(pl.eventEnd! - pl.eventStart!).toBe(3 * 3600000);
    expect(list.some((r) => r.type === 'packing' && r.title.includes('1件'))).toBe(true);
    expect(list.some((r) => r.type === 'booking' && r.body.includes('台北ホテル'))).toBe(true);
    expect(list.map((r) => r.at)).toEqual([...list.map((r) => r.at)].sort((a, b) => a - b));
  });
  it('respects disabled reminder types', () => {
    const list = computeReminders(t, data, { ...DEFAULT_PREFS, flight: { on: false, leadMin: 0 }, plan: { on: false, leadMin: 0 } });
    expect(list.some((r) => r.type === 'flight' || r.type === 'plan')).toBe(false);
  });
  it('builds a valid iCalendar file with alarms and escaping', () => {
    const ics = buildIcs(t, computeReminders(t, data, DEFAULT_PREFS));
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.trim().endsWith('END:VCALENDAR')).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)!.length).toBe(ics.match(/BEGIN:VALARM/g)!.length);
    expect(ics).toContain('TRIGGER:-PT180M');
    expect(ics).toContain('LOCATION:新北市瑞芳区\\; 九份');
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});

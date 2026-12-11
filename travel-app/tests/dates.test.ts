import { describe, expect, it } from 'vitest';
import { addDays, dateInTz, diffDays, eachDate, isValidDate, isValidTime, timeInTz, zonedToUtc } from '../src/lib/dates';

describe('dates', () => {
  it('validates dates and times', () => {
    expect(isValidDate('2026-02-28')).toBe(true);
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('2026-2-3')).toBe(false);
    expect(isValidTime('23:59')).toBe(true);
    expect(isValidTime('24:00')).toBe(false);
  });
  it('adds and diffs days across months/years', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(diffDays('2026-12-30', '2027-01-02')).toBe(3);
    expect(eachDate('2026-12-30', '2027-01-01')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(eachDate('2027-01-02', '2027-01-01')).toEqual([]);
  });
  it('converts local time in a timezone to UTC', () => {
    expect(new Date(zonedToUtc('2026-12-20', '09:00', 'Asia/Tokyo')).toISOString()).toBe('2026-12-20T00:00:00.000Z');
    // ニューヨーク: 冬時間 UTC-5 / 夏時間 UTC-4
    expect(new Date(zonedToUtc('2026-01-15', '12:00', 'America/New_York')).toISOString()).toBe('2026-01-15T17:00:00.000Z');
    expect(new Date(zonedToUtc('2026-07-15', '12:00', 'America/New_York')).toISOString()).toBe('2026-07-15T16:00:00.000Z');
  });
  it('round-trips through dateInTz/timeInTz', () => {
    const ts = zonedToUtc('2026-03-08', '03:30', 'America/Los_Angeles');
    expect(dateInTz(ts, 'America/Los_Angeles')).toBe('2026-03-08');
    expect(timeInTz(ts, 'America/Los_Angeles')).toBe('03:30');
    expect(dateInTz(ts, 'Asia/Tokyo')).toBe('2026-03-08');
  });
});

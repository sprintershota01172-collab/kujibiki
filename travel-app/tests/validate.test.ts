import { describe, expect, it } from 'vitest';
import { directionsUrl, parseCoords, safeUrl } from '../src/lib/geo';
import { clean, parseAmount, validateTrip } from '../src/lib/validate';

describe('validation', () => {
  it('parses amounts including full-width digits and commas', () => {
    expect(parseAmount('１２,３４５')).toBe(12345);
    expect(parseAmount('3.5')).toBe(3.5);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('abc')).toBeNaN();
  });
  it('strips control characters and limits length', () => {
    expect(clean('  a\u0000b\u0007c  ')).toBe('abc');
    expect(clean('x'.repeat(500)).length).toBe(120);
  });
  it('validates trips', () => {
    const ok = { name: 'a', destination: 'b', startDate: '2026-12-20', endDate: '2026-12-22', budget: 0, timezone: 'Asia/Tokyo' };
    expect(validateTrip(ok)).toEqual({});
    expect(validateTrip({ ...ok, endDate: '2026-12-19' })).toHaveProperty('endDate');
    expect(validateTrip({ ...ok, timezone: 'Mars/Base' })).toHaveProperty('timezone');
    expect(validateTrip({ ...ok, budget: NaN })).toHaveProperty('budget');
  });
  it('rejects non-http URLs', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,x')).toBeNull();
    expect(safeUrl('https://example.com/a')).toBe('https://example.com/a');
  });
  it('extracts coordinates from map links', () => {
    expect(parseCoords('https://www.google.com/maps/place/x/@35.6812,139.7671,15z')).toEqual({ lat: 35.6812, lng: 139.7671 });
    expect(parseCoords('25.0339, 121.5645')).toEqual({ lat: 25.0339, lng: 121.5645 });
    expect(parseCoords('東京駅')).toBeNull();
  });
  it('builds directions links', () => {
    expect(directionsUrl({ lat: 1.5, lng: 2.5 }, 'walk')).toContain('travelmode=walking');
    expect(directionsUrl({ address: '東京駅' }, 'transit', 'apple')).toContain('dirflg=r');
    expect(directionsUrl({}, 'car')).toBeNull();
  });
});

import { blankPlan, blankTrip } from '../src/lib/defaults';
import { db } from '../src/lib/db';
import type { Plan, Trip } from '../src/lib/types';

let n = 0;
export function meta(tripId: string) {
  n++;
  return { id: `id-${n}`, tripId, createdAt: 1, updatedAt: 1, updatedBy: 'test', deleted: 0 as const };
}
export function plan(p: Partial<Plan> = {}): Plan {
  return { ...blankPlan('t1', '2026-12-20', 'JPY'), ...meta('t1'), ...p };
}
export function trip(p: Partial<Trip> = {}): Trip {
  const base = blankTrip('テスト');
  return { ...base, ...meta('x'), name: '台北旅行', destination: '台北', timezone: 'Asia/Taipei', startDate: '2026-12-20', endDate: '2026-12-23', ...p, id: p.id ?? 't1', tripId: p.id ?? 't1' } as Trip;
}
export async function resetDb() {
  await Promise.all(db.tables.map((t) => t.clear()));
}

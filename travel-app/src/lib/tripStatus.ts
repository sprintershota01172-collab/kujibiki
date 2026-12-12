import { deviceTimeZone, diffDays, isValidDate, todayIn } from './dates';
import { GRADIENTS } from './labels';
import type { Trip } from './types';

export interface TripPhase {
  phase: 'draft' | 'upcoming' | 'ongoing' | 'past';
  daysUntil: number; // 出発まで（今日出発なら0）
  dayIndex: number; // 旅行中なら何日目（1始まり）
  days: number;
  nights: number;
  today: string; // 旅行先での今日
}

export function tripPhase(t: Pick<Trip, 'startDate' | 'endDate' | 'timezone'>, now = Date.now()): TripPhase {
  const today = todayIn(t.timezone || deviceTimeZone(), now);
  if (!isValidDate(t.startDate) || !isValidDate(t.endDate)) return { phase: 'draft', daysUntil: 0, dayIndex: 0, days: 0, nights: 0, today };
  const days = diffDays(t.startDate, t.endDate) + 1;
  const homeToday = todayIn(deviceTimeZone(), now);
  const daysUntil = diffDays(homeToday, t.startDate);
  let phase: TripPhase['phase'] = 'upcoming';
  if (today > t.endDate) phase = 'past';
  else if (today >= t.startDate || daysUntil <= 0) phase = 'ongoing';
  const dayIndex = phase === 'ongoing' ? Math.min(days, Math.max(1, diffDays(t.startDate, today) + 1)) : 0;
  return { phase, daysUntil, dayIndex, days, nights: Math.max(0, days - 1), today };
}

export function phaseLabel(p: TripPhase): string {
  if (p.phase === 'draft') return '日程未定';
  if (p.phase === 'past') return '旅の記録';
  if (p.phase === 'ongoing') return `旅行中 ${p.dayIndex}日目`;
  if (p.daysUntil === 0) return '今日出発';
  if (p.daysUntil === 1) return '明日出発';
  return `あと${p.daysUntil}日`;
}

export function coverStyle(t: Pick<Trip, 'cover'>, photoUrl?: string | null): React.CSSProperties {
  if (t.cover.kind === 'photo' && photoUrl) return { backgroundImage: `url(${photoUrl})` };
  const idx = t.cover.kind === 'gradient' ? t.cover.value : 0;
  return { backgroundImage: GRADIENTS[((idx % GRADIENTS.length) + GRADIENTS.length) % GRADIENTS.length] };
}

/** 目的地の表記（「台北, 台湾」→「台北」）。未設定なら旅行名 */
export function destTitle(trip: Pick<Trip, 'destination' | 'name'>): string {
  return (trip.destination || '').split(/[,、，]/)[0].trim() || trip.name;
}

export type NodeKind = 'move' | 'stay' | 'plan';
/** 旅程の節点の種類: 移動 / 滞在（宿） / 予定 */
export function nodeKind(kind: string, planType?: string): NodeKind {
  if (kind === 'flight-dep' || kind === 'flight-arr') return 'move';
  if (kind === 'checkin' || kind === 'checkout' || kind === 'stay') return 'stay';
  if (planType === 'flight' || planType === 'train' || planType === 'bus' || planType === 'car') return 'move';
  if (planType === 'hotel') return 'stay';
  return 'plan';
}

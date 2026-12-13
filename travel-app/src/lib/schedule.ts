import type { IconName } from '../ui/Icon';
import { PLAN_LABEL } from './labels';
import { addDays, diffDays, fmtDuration, isValidDate, isValidTime, toMinutes, zonedToUtc } from './dates';
import { distanceKm, estimateMinutes, fmtKm, isLatLng, MODE_LABEL, suggestMode } from './geo';
import type { Flight, Hotel, MoveMode, Plan } from './types';

export function sortPlans(plans: Plan[]): Plan[] {
  return [...plans].sort((a, b) => a.order - b.order || (toMinutes(a.startTime) ?? 9999) - (toMinutes(b.startTime) ?? 9999) || a.createdAt - b.createdAt);
}

/** 予定の終了時刻（分）。終了時刻 → 所要時間 → 不明 の順で決める */
export function planEndMinutes(p: Plan): number | null {
  const s = toMinutes(p.startTime);
  const e = toMinutes(p.endTime);
  if (e !== null) return s !== null && e < s ? e + 1440 : e;
  if (s !== null && p.durationMin && p.durationMin > 0) return s + p.durationMin;
  return s;
}

/** 新しい予定を時刻順の位置に差し込むための order 値 */
export function orderForInsert(sameDay: Plan[], startTime: string): number {
  const sorted = sortPlans(sameDay);
  if (sorted.length === 0) return 1000;
  const s = toMinutes(startTime);
  if (s === null) return sorted[sorted.length - 1].order + 1000;
  let idx = sorted.findIndex((p) => {
    const ps = toMinutes(p.startTime);
    return ps !== null && ps > s;
  });
  if (idx === -1) return sorted[sorted.length - 1].order + 1000;
  const prev = idx === 0 ? sorted[0].order - 1000 : sorted[idx - 1].order;
  return (prev + sorted[idx].order) / 2;
}

export type WarningLevel = 'error' | 'warn';
export interface ScheduleWarning {
  planId: string;
  level: WarningLevel;
  message: string;
}

export interface Segment {
  fromId: string;
  toId: string;
  km: number;
  mode: MoveMode;
  minutes: number;
  /** 前の予定の終了から次の予定の開始までの余裕（分）。時刻不明なら null */
  gap: number | null;
}

/** 同じ日の予定（並び順どおり）について、時間の重複・順序・移動時間の不足をチェックする */
export function analyzeDay(plans: Plan[], mode: MoveMode): { warnings: ScheduleWarning[]; segments: Segment[] } {
  const list = sortPlans(plans);
  const warnings: ScheduleWarning[] = [];
  const segments: Segment[] = [];

  for (const p of list) {
    const s = toMinutes(p.startTime);
    const e = toMinutes(p.endTime);
    if (s !== null && e !== null && e < s && p.type !== 'flight' && p.type !== 'hotel' && p.type !== 'train' && p.type !== 'bus') {
      warnings.push({ planId: p.id, level: 'warn', message: '終了時刻が開始時刻より前です（日付をまたぐ予定でなければ確認してください）' });
    }
  }

  // 重なりを比べる相手: 直前の「時間を占める」予定。ホテル（滞在）は他の予定と並行するので比べない
  let block: Plan | null = null;
  for (let i = 1; i < list.length; i++) {
    const prev = list[i - 1];
    const cur = list[i];
    const ps = toMinutes(prev.startTime);
    const pe = planEndMinutes(prev);
    const cs = toMinutes(cur.startTime);
    if (prev.type !== 'hotel') block = prev;

    if (ps !== null && cs !== null && cs < ps) {
      warnings.push({ planId: cur.id, level: 'warn', message: `「${prev.title}」(${prev.startTime})より前の時刻ですが、後ろに並んでいます` });
    } else if (block && cur.type !== 'hotel') {
      const bs = toMinutes(block.startTime);
      const be = planEndMinutes(block);
      const ce = planEndMinutes(cur);
      // 実際に重なっている長さ = 早く終わる方の終了 − 遅く始まる方の開始
      const overlap = bs !== null && be !== null && cs !== null && be !== bs ? Math.min(be, ce !== null && ce > cs ? ce : cs + 1) - Math.max(bs, cs) : 0;
      if (overlap > 0) {
        warnings.push({ planId: cur.id, level: 'error', message: `「${block.title}」と時間が${fmtDuration(Math.max(overlap, 1))}重複しています` });
      }
    }

    if (isLatLng(prev.lat, prev.lng) && isLatLng(cur.lat, cur.lng)) {
      const km = distanceKm({ lat: prev.lat!, lng: prev.lng! }, { lat: cur.lat!, lng: cur.lng! });
      const m = suggestMode(km, mode);
      const minutes = estimateMinutes(km, m);
      const gap = pe !== null && cs !== null ? cs - pe : null;
      segments.push({ fromId: prev.id, toId: cur.id, km, mode: m, minutes, gap });
      if (gap !== null && gap >= 0 && minutes > 0 && gap < minutes) {
        warnings.push({
          planId: cur.id,
          level: 'warn',
          message: `移動時間が足りない可能性があります（${fmtKm(km)}・${MODE_LABEL[m]}で約${fmtDuration(minutes)}、余裕${fmtDuration(gap)}）`,
        });
      }
    }
  }
  return { warnings, segments };
}

/** フライトの所要時間（分）と到着日のズレ（日付変更線・時差を考慮） */
export function flightTiming(f: Pick<Flight, 'depDate' | 'depTime' | 'depTz' | 'arrDate' | 'arrTime' | 'arrTz'>): {
  depUtc: number | null;
  arrUtc: number | null;
  minutes: number | null;
  dayShift: number;
} {
  const ok = (d: string, t: string, tz: string) => isValidDate(d) && isValidTime(t) && !!tz;
  const depUtc = ok(f.depDate, f.depTime, f.depTz) ? safeZoned(f.depDate, f.depTime, f.depTz) : null;
  const arrUtc = ok(f.arrDate, f.arrTime, f.arrTz) ? safeZoned(f.arrDate, f.arrTime, f.arrTz) : null;
  const minutes = depUtc !== null && arrUtc !== null ? Math.round((arrUtc - depUtc) / 60000) : null;
  const dayShift = isValidDate(f.depDate) && isValidDate(f.arrDate) ? diffDays(f.depDate, f.arrDate) : 0;
  return { depUtc, arrUtc, minutes, dayShift };
}

function safeZoned(d: string, t: string, tz: string): number | null {
  try {
    return zonedToUtc(d, t, tz);
  } catch {
    return null;
  }
}

export function validateFlight(f: Pick<Flight, 'depDate' | 'depTime' | 'depTz' | 'arrDate' | 'arrTime' | 'arrTz'>): string | null {
  const t = flightTiming(f);
  if (t.minutes === null) return null;
  if (t.minutes <= 0) return '到着時刻が出発時刻より前になっています（現地時刻・日付・タイムゾーンを確認してください）';
  if (t.minutes > 24 * 60) return '飛行時間が24時間を超えています。日付を確認してください';
  return null;
}

/** タイムライン表示用の統合アイテム（予定＋フライト＋ホテル） */
export interface TimelineItem {
  key: string;
  kind: 'plan' | 'flight-dep' | 'flight-arr' | 'checkin' | 'checkout' | 'stay';
  time: string;
  title: string;
  sub: string;
  emoji: string;
  icon: IconName;
  refId: string;
  plan?: Plan;
}

export function bookingItemsForDate(date: string, flights: Flight[], hotels: Hotel[]): TimelineItem[] {
  const out: TimelineItem[] = [];
  for (const f of flights) {
    const name = [f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト';
    if (f.depDate === date)
      out.push({ key: `fd-${f.id}`, kind: 'flight-dep', time: f.depTime, title: `${name} 出発`, sub: `${f.fromCode || f.fromName} → ${f.toCode || f.toName}${f.depTerminal ? ` · ${f.depTerminal}` : ''}`, emoji: '🛫', icon: 'takeoff', refId: f.id });
    if (f.arrDate === date)
      out.push({ key: `fa-${f.id}`, kind: 'flight-arr', time: f.arrTime, title: `${name} 到着`, sub: `${f.toCode || f.toName}${f.arrTerminal ? ` · ${f.arrTerminal}` : ''}`, emoji: '🛬', icon: 'landing', refId: f.id });
  }
  for (const h of hotels) {
    if (h.checkInDate === date) out.push({ key: `ci-${h.id}`, kind: 'checkin', time: h.checkInTime, title: `チェックイン`, sub: h.name, emoji: '🏨', icon: 'building', refId: h.id });
    if (h.checkOutDate === date) out.push({ key: `co-${h.id}`, kind: 'checkout', time: h.checkOutTime, title: `チェックアウト`, sub: h.name, emoji: '🧳', icon: 'suitcase', refId: h.id });
    if (isValidDate(h.checkInDate) && isValidDate(h.checkOutDate) && date > h.checkInDate && date < h.checkOutDate)
      out.push({ key: `st-${h.id}`, kind: 'stay', time: '', title: '宿泊', sub: h.name, emoji: '🛏️', icon: 'bed', refId: h.id });
  }
  return out.sort((a, b) => (toMinutes(a.time) ?? -1) - (toMinutes(b.time) ?? -1));
}

/** その日の予定と予約を時刻順に統合（ダッシュボードの「今日の予定」用） */
export function mergedTimeline(date: string, plans: Plan[], flights: Flight[], hotels: Hotel[]): TimelineItem[] {
  const items: TimelineItem[] = sortPlans(plans.filter((p) => p.date === date)).map((p) => ({
    key: `p-${p.id}`,
    kind: 'plan',
    time: p.startTime,
    title: p.title,
    sub: p.address,
    emoji: '',
    icon: PLAN_LABEL[p.type].icon,
    refId: p.id,
    plan: p,
  }));
  const bookings = bookingItemsForDate(date, flights, hotels).filter((b) => b.kind !== 'stay');
  // 予約は時刻で、予定は並び順を保ったまま差し込む
  const result: TimelineItem[] = [];
  let bi = 0;
  const sortedB = bookings;
  for (const it of items) {
    const t = toMinutes(it.time);
    while (bi < sortedB.length && t !== null && (toMinutes(sortedB[bi].time) ?? -1) <= t) result.push(sortedB[bi++]);
    result.push(it);
  }
  while (bi < sortedB.length) result.push(sortedB[bi++]);
  return result;
}

/** その夜に泊まるホテル */
export function hotelForNight(date: string, hotels: Hotel[]): Hotel | undefined {
  return hotels.find((h) => isValidDate(h.checkInDate) && isValidDate(h.checkOutDate) && date >= h.checkInDate && date < h.checkOutDate);
}

/**
 * 宿泊先が決まっていない夜（旅行の初日〜最終日の前日）。
 * 夜をまたぐ便（出発日より後の日付に着く便）で機内にいる夜は、ホテルがなくても数えない。
 */
export function uncoveredNights(startDate: string, endDate: string, hotels: Hotel[], flights: Pick<Flight, 'depDate' | 'arrDate'>[] = []): string[] {
  if (!isValidDate(startDate) || !isValidDate(endDate)) return [];
  const out: string[] = [];
  for (let d = startDate; d < endDate; d = addDays(d, 1)) {
    if (hotelForNight(d, hotels)) continue;
    if (flights.some((f) => isValidDate(f.depDate) && isValidDate(f.arrDate) && f.depDate <= d && d < f.arrDate)) continue;
    out.push(d);
  }
  return out;
}

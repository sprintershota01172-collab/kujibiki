import { addDays, deviceTimeZone, isValidDate, isValidTime, zonedToUtc } from './dates';
import { flightTiming } from './schedule';
import type { Flight, Hotel, PackingItem, Plan, Task, Trip } from './types';

export type ReminderType = 'departure' | 'flight' | 'checkin' | 'plan' | 'packing' | 'booking';

export interface ReminderPref {
  on: boolean;
  leadMin: number;
}
export type NotifyPrefs = Record<ReminderType, ReminderPref>;

export const DEFAULT_PREFS: NotifyPrefs = {
  departure: { on: true, leadMin: 0 },
  flight: { on: true, leadMin: 180 },
  checkin: { on: true, leadMin: 60 },
  plan: { on: true, leadMin: 30 },
  packing: { on: true, leadMin: 0 },
  booking: { on: true, leadMin: 0 },
};

export const REMINDER_LABEL: Record<ReminderType, { label: string; desc: string; lead: boolean }> = {
  departure: { label: '出発前日', desc: '出発前日の20:00にお知らせ', lead: false },
  flight: { label: 'フライト出発', desc: '出発時刻の前にお知らせ', lead: true },
  checkin: { label: 'ホテルチェックイン', desc: 'チェックイン時刻の前にお知らせ', lead: true },
  plan: { label: '観光・予定', desc: '各予定の開始前にお知らせ', lead: true },
  packing: { label: '持ち物の未完了', desc: '出発2日前の20:00に未チェックの持ち物をお知らせ', lead: false },
  booking: { label: '予約の確認', desc: '要予約の予定・予約番号未登録を出発7日前にお知らせ', lead: false },
};

export interface Reminder {
  id: string;
  type: ReminderType;
  at: number; // UTC ms
  title: string;
  body: string;
  /** ICS 用: イベント本体の開始・終了（UTC ms）。リマインダーのみの場合は null */
  eventStart: number | null;
  eventEnd: number | null;
  location: string;
}

function at(date: string, time: string, tz: string): number | null {
  if (!isValidDate(date) || !isValidTime(time)) return null;
  try {
    return zonedToUtc(date, time, tz);
  } catch {
    return null;
  }
}

/** 旅行データから通知（リマインダー）一覧を計算する */
export function computeReminders(
  trip: Trip,
  data: { plans: Plan[]; flights: Flight[]; hotels: Hotel[]; packing: PackingItem[]; tasks: Task[] },
  prefs: NotifyPrefs,
): Reminder[] {
  const out: Reminder[] = [];
  const homeTz = deviceTimeZone();
  const tz = trip.timezone || homeTz;

  if (prefs.departure.on && isValidDate(trip.startDate)) {
    const t = at(addDays(trip.startDate, -1), '20:00', homeTz);
    if (t) out.push({ id: `dep:${trip.id}:${trip.startDate}`, type: 'departure', at: t, title: `明日から「${trip.name}」`, body: `${trip.destination}への旅行は明日出発です。持ち物と書類を最終確認しましょう。`, eventStart: null, eventEnd: null, location: '' });
  }

  if (prefs.flight.on) {
    for (const f of data.flights) {
      const { depUtc, arrUtc } = flightTiming(f);
      if (!depUtc) continue;
      const name = [f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト';
      out.push({
        id: `fl:${f.id}:${f.depDate}${f.depTime}`,
        type: 'flight',
        at: depUtc - prefs.flight.leadMin * 60000,
        title: `✈️ ${name} ${f.depTime} 発`,
        body: `${f.fromCode || f.fromName} → ${f.toCode || f.toName}${f.depTerminal ? ` / ${f.depTerminal}` : ''}${f.seat ? ` / 座席 ${f.seat}` : ''}`,
        eventStart: depUtc,
        eventEnd: arrUtc && arrUtc > depUtc ? arrUtc : depUtc + 3600000,
        location: f.fromName || f.fromCode,
      });
    }
  }

  if (prefs.checkin.on) {
    for (const h of data.hotels) {
      const t = at(h.checkInDate, h.checkInTime || '15:00', tz);
      if (!t) continue;
      out.push({
        id: `ci:${h.id}:${h.checkInDate}${h.checkInTime}`,
        type: 'checkin',
        at: t - prefs.checkin.leadMin * 60000,
        title: `🏨 ${h.name} チェックイン`,
        body: `${h.checkInTime || '15:00'} から${h.bookingRef ? ` / 予約番号 ${h.bookingRef}` : ''}`,
        eventStart: t,
        eventEnd: t + 30 * 60000,
        location: h.address || h.name,
      });
    }
  }

  if (prefs.plan.on) {
    for (const p of data.plans) {
      const t = at(p.date, p.startTime, tz);
      if (!t) continue;
      let end = at(p.date, p.endTime, tz);
      if (end !== null && end <= t) end += 86400000;
      if (end === null) end = t + (p.durationMin && p.durationMin > 0 ? p.durationMin : 60) * 60000;
      out.push({
        id: `pl:${p.id}:${p.date}${p.startTime}`,
        type: 'plan',
        at: t - prefs.plan.leadMin * 60000,
        title: `${p.startTime} ${p.title}`,
        body: [p.address, p.caution && `⚠️ ${p.caution}`].filter(Boolean).join(' / ') || 'まもなく開始します',
        eventStart: t,
        eventEnd: end,
        location: p.address,
      });
    }
  }

  if (prefs.packing.on && isValidDate(trip.startDate)) {
    const left = data.packing.filter((i) => !i.checked && i.list !== 'souvenir').length;
    const t = at(addDays(trip.startDate, -2), '20:00', homeTz);
    if (left > 0 && t) out.push({ id: `pk:${trip.id}:${trip.startDate}`, type: 'packing', at: t, title: `持ち物が${left}件 未準備です`, body: `「${trip.name}」の出発まであと2日。持ち物リストを確認しましょう。`, eventStart: null, eventEnd: null, location: '' });
  }

  if (prefs.booking.on && isValidDate(trip.startDate)) {
    const t = at(addDays(trip.startDate, -7), '12:00', homeTz);
    const needs = data.plans.filter((p) => p.needsBooking && !p.booked).map((p) => p.title);
    const noRef = [
      ...data.flights.filter((f) => !f.bookingRef).map((f) => [f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト'),
      ...data.hotels.filter((h) => !h.bookingRef).map((h) => h.name),
    ];
    if (t && (needs.length || noRef.length)) {
      const parts = [];
      if (needs.length) parts.push(`未予約: ${needs.slice(0, 3).join('、')}${needs.length > 3 ? ` ほか${needs.length - 3}件` : ''}`);
      if (noRef.length) parts.push(`予約番号未登録: ${noRef.slice(0, 3).join('、')}`);
      out.push({ id: `bk:${trip.id}:${needs.length}:${noRef.length}`, type: 'booking', at: t, title: '予約状況を確認しましょう', body: parts.join(' / '), eventStart: null, eventEnd: null, location: '' });
    }
  }

  return out.sort((a, b) => a.at - b.at);
}

function icsDate(ts: number): string {
  return new Date(ts).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}
function icsEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\r/g, '');
}
/** 75オクテットごとに折り返し（RFC 5545） */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (enc.encode(cur + ch).length > 74) {
      out.push(cur);
      cur = ' ' + ch;
    } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}

/**
 * カレンダー（.ics）を生成。予定・フライト・チェックインはイベント＋アラーム、
 * それ以外の通知はアラーム付きの短いイベントとして書き出す。
 * iPhoneのカレンダーに追加すると、アプリを閉じていても通知される。
 */
export function buildIcs(trip: Trip, reminders: Reminder[]): string {
  const now = icsDate(Date.now());
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tabi//Travel//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsEscape(trip.name)}`];
  for (const r of reminders) {
    const start = r.eventStart ?? r.at;
    const end = r.eventEnd ?? start + 15 * 60000;
    const leadMin = Math.max(0, Math.round((start - r.at) / 60000));
    lines.push(
      'BEGIN:VEVENT',
      `UID:${r.id.replace(/[^\w:.-]/g, '')}@tabiori`,
      `DTSTAMP:${now}`,
      `DTSTART:${icsDate(start)}`,
      `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsEscape(r.title)}`,
      `DESCRIPTION:${icsEscape(r.body)}`,
    );
    if (r.location) lines.push(`LOCATION:${icsEscape(r.location)}`);
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(r.title)}`, `TRIGGER:-PT${leadMin}M`, 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

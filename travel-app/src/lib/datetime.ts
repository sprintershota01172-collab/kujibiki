import { addDays, fromMinutes, isValidDate, toMinutes } from './dates';

/** 日付＋時刻を分単位でずらす（日付をまたぐ場合は日付も進める／戻す） */
export function shiftDateTime(date: string, time: string, deltaMin: number): { date: string; time: string } {
  const t = toMinutes(time);
  if (t === null) {
    // 時刻なし: 日単位の変更だけ反映
    const days = Math.trunc(deltaMin / 1440);
    return { date: isValidDate(date) && days ? addDays(date, days) : date, time };
  }
  const total = t + deltaMin;
  const dayShift = Math.floor(total / 1440);
  return { date: isValidDate(date) && dayShift ? addDays(date, dayShift) : date, time: fromMinutes(total) };
}

/**
 * 予定の日時をまとめてずらす（開始・終了の間隔は保つ）。
 * 例: 23:30–00:30 を +1時間 → 翌日 00:30–01:30
 */
export function shiftPlanTimes(p: { date: string; startTime: string; endTime: string }, deltaMin: number): { date: string; startTime: string; endTime: string } {
  if (toMinutes(p.startTime) === null) {
    const s = shiftDateTime(p.date, '', deltaMin);
    const endT = toMinutes(p.endTime);
    return { date: s.date, startTime: p.startTime, endTime: endT === null || deltaMin % 1440 === 0 ? p.endTime : fromMinutes(endT + deltaMin) };
  }
  const start = shiftDateTime(p.date, p.startTime, deltaMin);
  const endT = toMinutes(p.endTime);
  return { date: start.date, startTime: start.time, endTime: endT === null ? p.endTime : fromMinutes(endT + deltaMin) };
}

/** 開始と終了の間隔（分）。終了が開始より前なら日付をまたいだとみなす */
export function spanMinutes(start: string, end: string): number | null {
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (s === null || e === null) return null;
  return e >= s ? e - s : e + 1440 - s;
}

/** 'YYYY-MM' の月を n か月ずらす */
export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** カレンダー表示用: その月を含む 6週 × 7日（日曜始まり）の日付 */
export function monthGrid(ym: string): string[] {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const start = new Date(first);
  start.setUTCDate(1 - first.getUTCDay());
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
}

/** ローカル（端末）の今日 */
export function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** 現在時刻を step 分単位に丸める */
export function nowRounded(step = 5, now = new Date()): string {
  return fromMinutes(Math.round((now.getHours() * 60 + now.getMinutes()) / step) * step);
}

/** 符号付きの分を「+30分」「−1時間」の表記に */
export function deltaLabel(min: number): string {
  if (!min) return '';
  const sign = min > 0 ? '+' : '−';
  const a = Math.abs(min);
  if (a % 1440 === 0) return `${sign}${a / 1440}日`;
  const h = Math.floor(a / 60);
  const m = a % 60;
  return `${sign}${h ? `${h}時間` : ''}${m ? `${m}分` : ''}`;
}

type Timed = { id: string; startTime: string; endTime: string; durationMin: number | null };
export interface Retimed {
  id: string;
  startTime: string;
  endTime: string;
}

/**
 * 並べ替えた後の時刻を決める。
 * 時刻のある予定が使っていた開始時刻（早い順）を、新しい並び順に割り当て直す。
 * 各予定の長さは保ち、前の予定と重なる場合は前の予定の終わりまで後ろへずらす。
 * 時刻のない予定はそのまま（並び順だけ変わる）。変わる予定だけを返す。
 */
export function retimeAfterReorder(before: Timed[], after: Timed[]): Retimed[] {
  const slots = before
    .map((p) => toMinutes(p.startTime))
    .filter((t): t is number => t !== null)
    .sort((a, b) => a - b);
  const out: Retimed[] = [];
  let i = 0;
  let prevEnd = -1;
  for (const p of after) {
    const s0 = toMinutes(p.startTime);
    if (s0 === null) continue;
    const dur = spanMinutes(p.startTime, p.endTime) ?? p.durationMin ?? null;
    const start = Math.min(23 * 60 + 59, Math.max(slots[i++] ?? s0, prevEnd));
    const startTime = fromMinutes(start);
    const endTime = dur !== null && p.endTime ? fromMinutes(start + dur) : p.endTime;
    prevEnd = dur !== null ? start + dur : start;
    if (startTime !== p.startTime || endTime !== p.endTime) out.push({ id: p.id, startTime, endTime });
  }
  return out;
}

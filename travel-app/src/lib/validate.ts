import { diffDays, isValidDate, isValidTime, isValidTimeZone } from './dates';
import { safeUrl } from './geo';

export type Errors = Record<string, string>;

export const LIMITS = { short: 120, long: 4000 };

export function clean(s: string, max = LIMITS.short): string {
  // 制御文字を除去し、長さを制限
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}

export function parseAmount(input: string): number | null {
  const s = input.replace(/[,\s，]/g, '').replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (s === '') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : NaN;
}

export function validateTrip(t: { name: string; destination: string; startDate: string; endDate: string; budget: number; timezone: string }): Errors {
  const e: Errors = {};
  if (!t.name.trim()) e.name = '旅行名を入力してください';
  if (!t.destination.trim()) e.destination = '目的地を入力してください';
  if (!isValidDate(t.startDate)) e.startDate = '出発日を選択してください';
  if (!isValidDate(t.endDate)) e.endDate = '帰宅日を選択してください';
  if (isValidDate(t.startDate) && isValidDate(t.endDate)) {
    const n = diffDays(t.startDate, t.endDate);
    if (n < 0) e.endDate = '帰宅日は出発日以降にしてください';
    else if (n > 365) e.endDate = '旅行期間は1年以内にしてください';
  }
  if (!Number.isFinite(t.budget) || t.budget < 0) e.budget = '予算は0以上の数値で入力してください';
  if (!isValidTimeZone(t.timezone)) e.timezone = 'タイムゾーンが正しくありません';
  return e;
}

export function validateTimes(start: string, end: string): Errors {
  const e: Errors = {};
  if (start && !isValidTime(start)) e.startTime = '時刻の形式が正しくありません';
  if (end && !isValidTime(end)) e.endTime = '時刻の形式が正しくありません';
  return e;
}

export function validateUrl(u: string, field = 'url'): Errors {
  if (!u.trim()) return {};
  return safeUrl(u) ? {} : { [field]: 'http(s):// で始まるURLを入力してください' };
}

export function validateMoney(v: number | null, field: string, required = false): Errors {
  if (v === null) return required ? { [field]: '金額を入力してください' } : {};
  if (!Number.isFinite(v)) return { [field]: '数値で入力してください' };
  if (v < 0) return { [field]: '0以上で入力してください' };
  if (v > 1e11) return { [field]: '金額が大きすぎます' };
  return {};
}

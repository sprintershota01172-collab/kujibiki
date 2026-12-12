/** 日付・タイムゾーン処理。日付は 'YYYY-MM-DD'、時刻は 'HH:mm' の文字列で扱う。 */

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
export function isValidTime(s: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Tokyo';
}

function parts(ts: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(ts))) o[p.type] = p.value;
  return {
    y: Number(o.year),
    m: Number(o.month),
    d: Number(o.day),
    h: Number(o.hour) % 24,
    mi: Number(o.minute),
    s: Number(o.second),
  };
}

/** あるタイムゾーンのUTCからのオフセット（ミリ秒） */
export function tzOffsetMs(ts: number, tz: string): number {
  const p = parts(ts, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/** 現地の日付・時刻 → UTCのタイムスタンプ */
export function zonedToUtc(date: string, time: string, tz: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off1 = tzOffsetMs(guess - 0, tz);
  let ts = guess - off1;
  const off2 = tzOffsetMs(ts, tz);
  if (off2 !== off1) ts = guess - off2;
  return ts;
}

export function dateInTz(ts: number, tz: string): string {
  const p = parts(ts, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}
export function timeInTz(ts: number, tz: string): string {
  const p = parts(ts, tz);
  return `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
}

export function todayIn(tz: string, now = Date.now()): string {
  return dateInTz(now, tz);
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** b - a（日数） */
export function diffDays(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function eachDate(start: string, end: string): string[] {
  if (!isValidDate(start) || !isValidDate(end)) return [];
  const n = diffDays(start, end);
  if (n < 0 || n > 366) return [];
  return Array.from({ length: n + 1 }, (_, i) => addDays(start, i));
}

export function weekday(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** 12月11日(金) */
export function fmtDate(date: string, withYear = false): string {
  if (!isValidDate(date)) return '';
  const [y, m, d] = date.split('-').map(Number);
  return `${withYear ? `${y}年` : ''}${m}月${d}日(${weekday(date)})`;
}
/** 12/11(金) */
export function fmtDateShort(date: string): string {
  if (!isValidDate(date)) return '';
  const [, m, d] = date.split('-').map(Number);
  return `${m}/${d}(${weekday(date)})`;
}

export function fmtRange(start: string, end: string): string {
  if (!isValidDate(start)) return '';
  if (start === end) return fmtDate(start, true);
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${fmtDate(start, true)} – ${sameYear ? fmtDate(end) : fmtDate(end, true)}`;
}

/** 一覧・見出し用の短い期間表記: 12/10(木)–13(日)、年が違えば 2027/7/1(木)– */
export function fmtRangeCompact(start: string, end: string, now = Date.now()): string {
  if (!isValidDate(start)) return '日程未定';
  const thisYear = String(new Date(now).getFullYear());
  const [y1, m1, d1] = start.split('-').map(Number);
  const head = `${start.slice(0, 4) === thisYear ? '' : `${y1}/`}${m1}/${d1}(${weekday(start)})`;
  if (!isValidDate(end) || start === end) return head;
  const [y2, m2, d2] = end.split('-').map(Number);
  const tail = y2 !== y1 ? `${y2}/${m2}/${d2}` : m2 !== m1 ? `${m2}/${d2}` : `${d2}`;
  return `${head}–${tail}(${weekday(end)})`;
}

export function toMinutes(t: string): number | null {
  if (!isValidTime(t)) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}
export function fromMinutes(n: number): string {
  const v = ((Math.round(n) % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}

export function fmtDuration(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}分`;
  return r === 0 ? `${h}時間` : `${h}時間${r}分`;
}

/** 現在時刻を旅行先タイムゾーンで表示（例: 14:05） */
export function nowLabel(tz: string, now = Date.now()): string {
  return timeInTz(now, tz);
}

/** UTC+9 のようなオフセット表記 */
export function offsetLabel(tz: string, at = Date.now()): string {
  const off = Math.round(tzOffsetMs(at, tz) / 60000);
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  const h = Math.floor(a / 60);
  const m = a % 60;
  return `UTC${sign}${h}${m ? ':' + String(m).padStart(2, '0') : ''}`;
}

/** 2つのタイムゾーンの時差（時間）。b が a より進んでいれば正 */
export function tzDiffHours(a: string, b: string, at = Date.now()): number {
  return (tzOffsetMs(at, b) - tzOffsetMs(at, a)) / 3600000;
}

export function fmtDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function listTimeZones(): string[] {
  const anyIntl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  try {
    if (anyIntl.supportedValuesOf) return anyIntl.supportedValuesOf('timeZone');
  } catch {
    /* 古いブラウザ */
  }
  return ['Asia/Tokyo', 'Asia/Seoul', 'Asia/Taipei', 'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Bangkok', 'Asia/Singapore', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'Pacific/Honolulu', 'Australia/Sydney', 'UTC'];
}

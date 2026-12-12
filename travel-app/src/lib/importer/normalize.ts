/**
 * 読み取り結果（Extraction）を、登録前の確認リスト（Candidate）に変換する。
 * - 日付・時刻・金額・通貨・空港コードを検証・正規化（読めない値は空にして「要確認」）
 * - フライトは空港からタイムゾーンを決め、日本時間表記なら現地時間に換算
 * - 日時の矛盾・旅行期間外・既存データとの重複・資料内の重複を検出
 * ここでは DB に触れない（テスト可能な純粋関数）
 */
import { findAirport, searchAirports } from '../airports';
import { addDays, dateInTz, isValidDate, isValidTime, timeInTz, zonedToUtc } from '../dates';
import { CURRENCIES } from '../labels';
import { validateFlight } from '../schedule';
import type { Expense, ExpenseCategory, Flight, Hotel, Plan, PlanType, Task } from '../types';
import type { Extraction, ExtractedItem, ItemKind } from './schema';

export type Target = 'flights' | 'hotels' | 'plans' | 'expenses' | 'tasks' | 'note';

export interface Money {
  amount: number;
  currency: string;
  paid: boolean | null;
}

export interface Candidate {
  key: string;
  fileIndex: number;
  target: Target;
  kind: ItemKind;
  title: string;
  /** 登録するレコードの値（target のテーブルの項目名） */
  fields: Record<string, unknown>;
  /** フライト・ホテル・予定の料金（予算に連動させる） */
  money: Money | null;
  page: number | null;
  confidence: 'high' | 'medium' | 'low';
  /** 要確認の項目（target の項目名） */
  unverified: string[];
  warnings: string[];
  duplicate: { table: Target | 'batch'; id: string; label: string } | null;
  selected: boolean;
  evidence: string;
}

export interface TripInfo {
  destination: string;
  startDate: string;
  endDate: string;
  travelers: number | null;
  budget: number | null;
  totalCost: number | null;
  paid: number | null;
  balance: number | null;
  balanceDue: string;
  currency: string;
  notes: string;
  /** 資料に旅行期間がなく、各項目の日付から求めた場合 true */
  datesDerived: boolean;
  warnings: string[];
}

export interface ExistingData {
  flights: Flight[];
  hotels: Hotel[];
  plans: Plan[];
  expenses: Expense[];
  tasks: Task[];
}

export interface TripLike {
  startDate: string;
  endDate: string;
  localCurrency: string;
  homeCurrency: string;
  timezone: string;
}

/* ---------- 値の正規化 ---------- */

const z2 = (n: number) => String(n).padStart(2, '0');

/** 2026-12-11 / 2026/12/11 / 2026.12.11 / 2026年12月11日 → YYYY-MM-DD（読めなければ ''） */
export function normDate(v: string): string {
  const t = (v ?? '').trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const m = t.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/);
  if (!m) return '';
  const d = `${m[1]}-${z2(Number(m[2]))}-${z2(Number(m[3]))}`;
  return isValidDate(d) ? d : '';
}

/** 9:05 / 09:05 / 0905 / 9時5分 / 21：30 → HH:mm（読めなければ ''） */
export function normTime(v: string): string {
  const t = (v ?? '').trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace('：', ':');
  let m = t.match(/^(\d{1,2}):(\d{2})/) ?? t.match(/^(\d{1,2})時(\d{1,2})?分?/);
  if (!m && /^\d{4}$/.test(t)) m = [t, t.slice(0, 2), t.slice(2)] as unknown as RegExpMatchArray;
  if (!m) return '';
  const r = `${z2(Number(m[1]))}:${z2(Number(m[2] ?? 0))}`;
  return isValidTime(r) ? r : '';
}

/** "128,000" / "¥128,000" / "12.5" → 数値（読めなければ null） */
export function normAmount(v: string): number | null {
  const t = (v ?? '').replace(/[０-９．，]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,\s]/g, '');
  const m = t.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function normInt(v: string): number | null {
  const n = normAmount(v);
  return n !== null && Number.isInteger(n) && n > 0 && n < 1000 ? n : null;
}

const CURRENCY_ALIASES: [RegExp, string][] = [
  [/^(JPY|円|¥|￥|YEN)$/i, 'JPY'],
  [/^(NT\$|NTD|TWD|台湾ドル|元\(台湾\))$/i, 'TWD'],
  [/^(US\$|USD|米ドル|アメリカドル)$/i, 'USD'],
  [/^(€|EUR|ユーロ)$/i, 'EUR'],
  [/^(£|GBP|ポンド)$/i, 'GBP'],
  [/^(₩|KRW|ウォン)$/i, 'KRW'],
  [/^(HK\$|HKD|香港ドル)$/i, 'HKD'],
  [/^(S\$|SGD)$/i, 'SGD'],
  [/^(A\$|AUD|豪ドル)$/i, 'AUD'],
  [/^(C\$|CAD)$/i, 'CAD'],
  [/^(฿|THB|バーツ)$/i, 'THB'],
  [/^(RMB|CNY|人民元)$/i, 'CNY'],
  [/^(₫|VND|ドン)$/i, 'VND'],
];

/** 通貨を ISO 4217 に。曖昧な表記（"$" "元" など）は '' を返す */
export function normCurrency(v: string): string {
  const t = (v ?? '').trim();
  if (!t) return '';
  for (const [re, code] of CURRENCY_ALIASES) if (re.test(t)) return code;
  const up = t.toUpperCase();
  if (/^[A-Z]{3}$/.test(up) && CURRENCIES.some((c) => c.code === up)) return up;
  return '';
}

/** 便名: 大文字・前後空白なし（航空会社コードと数字の間の空白は1つ） */
export function normFlightNo(v: string): string {
  const t = (v ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  const m = t.match(/^([A-Z0-9]{2})\s?(\d{1,4}[A-Z]?)$/);
  return m ? `${m[1]} ${m[2]}` : t;
}

/** 比較用（空白・記号・大文字小文字を無視） */
export function keyOf(v: string | null | undefined): string {
  return (v ?? '').normalize('NFKC').toLowerCase().replace(/[\s\-‐ー－・,.、。()（）「」『』]/g, '');
}

/* ---------- 種類の判定 ---------- */

export function targetOf(kind: ItemKind, it: Pick<ExtractedItem, 'amount'>): Target {
  switch (kind) {
    case 'flight':
      return 'flights';
    case 'hotel':
      return 'hotels';
    case 'restaurant':
    case 'sightseeing':
    case 'activity':
    case 'transport':
      return 'plans';
    case 'payment':
      return 'expenses';
    case 'insurance':
      return normAmount(it.amount) !== null ? 'expenses' : 'note';
    case 'todo':
      return 'tasks';
    default:
      return 'note';
  }
}

export function planTypeOf(kind: ItemKind, title: string): PlanType {
  if (kind === 'restaurant') return 'restaurant';
  if (kind === 'transport') {
    if (/新幹線|鉄道|電車|列車|特急|MRT|地下鉄|train|rail|metro/i.test(title)) return 'train';
    if (/バス|bus|シャトル/i.test(title)) return 'bus';
    if (/レンタカー|送迎|タクシー|ハイヤー|car|taxi|transfer/i.test(title)) return 'car';
    return 'other';
  }
  if (/買い物|ショッピング|免税|市場|shopping|outlet/i.test(title)) return 'shopping';
  return 'sightseeing';
}

export function expenseCategoryOf(kind: ItemKind, title: string): ExpenseCategory {
  if (kind === 'insurance' || /保険/.test(title)) return 'insurance';
  if (/航空|フライト|便|air|flight/i.test(title)) return 'flight';
  if (/ホテル|宿泊|旅館|hotel|inn/i.test(title)) return 'hotel';
  if (/食事|レストラン|ディナー|ランチ|meal/i.test(title)) return 'food';
  if (/鉄道|バス|送迎|タクシー|レンタカー|交通|transfer|train/i.test(title)) return 'transport';
  if (/ツアー|入場|チケット|体験|tour|ticket/i.test(title)) return 'activity';
  if (/wi-?fi|sim|通信/i.test(title)) return 'telecom';
  return 'other';
}

/** 抽出結果の項目名 → 登録するレコードの項目名 */
function mapField(target: Target, f: string): string {
  if (target === 'hotels') return ({ title: 'name', amount: 'price', paymentStatus: 'payment', date: 'checkInDate' } as Record<string, string>)[f] ?? f;
  if (target === 'flights') return ({ amount: 'price', title: 'flightNo' } as Record<string, string>)[f] ?? f;
  if (target === 'plans') return ({ amount: 'cost', partySize: 'partySize', bookingStatus: 'needsBooking' } as Record<string, string>)[f] ?? f;
  if (target === 'expenses') return ({ dueDate: 'date' } as Record<string, string>)[f] ?? f;
  if (target === 'tasks') return ({ dueDate: 'due' } as Record<string, string>)[f] ?? f;
  return f;
}

const KIND_LABEL: Record<ItemKind, string> = {
  flight: 'フライト',
  hotel: 'ホテル',
  restaurant: 'レストラン',
  sightseeing: '観光',
  activity: 'アクティビティ',
  transport: '交通',
  payment: '支払い',
  todo: 'やること',
  insurance: '保険',
  other: 'メモ',
};
export function kindLabel(k: ItemKind): string {
  return KIND_LABEL[k];
}

/* ---------- 変換 ---------- */

let seq = 0;
const newKey = () => `c${Date.now().toString(36)}${(seq++).toString(36)}`;

function moneyOf(it: ExtractedItem, unverified: Set<string>, fallbackCur: string, warnings: string[]): Money | null {
  const amount = normAmount(it.amount);
  if (amount === null || amount === 0) return null;
  let currency = normCurrency(it.currency);
  if (!currency) {
    currency = fallbackCur;
    unverified.add('currency');
    warnings.push(`通貨が読み取れなかったため ${fallbackCur} として扱っています`);
  }
  const paid = it.paymentStatus === 'paid' ? true : it.paymentStatus === 'unpaid' || it.paymentStatus === 'onsite' ? false : null;
  return { amount, currency, paid };
}

function dateField(raw: string, field: string, unverified: Set<string>, warnings: string[], label: string): string {
  const d = normDate(raw);
  if (raw.trim() && !d) {
    unverified.add(field);
    warnings.push(`${label}「${raw.slice(0, 20)}」を日付として読み取れませんでした`);
  }
  return d;
}
function timeField(raw: string, field: string, unverified: Set<string>, warnings: string[], label: string): string {
  const t = normTime(raw);
  if (raw.trim() && !t) {
    unverified.add(field);
    warnings.push(`${label}「${raw.slice(0, 12)}」を時刻として読み取れませんでした`);
  }
  return t;
}

function airportOf(code: string, name: string, side: 'from' | 'to', unverified: Set<string>): { code: string; name: string; tz: string } {
  const c = code.trim().toUpperCase();
  const a = /^[A-Z]{3}$/.test(c) ? findAirport(c) : undefined;
  if (a) return { code: a.code, name: name.trim() || a.name, tz: a.tz };
  if (!c && name.trim()) {
    const hit = searchAirports(name.trim(), 1)[0];
    if (hit) {
      unverified.add(`${side}Code`);
      return { code: hit.code, name: name.trim(), tz: hit.tz };
    }
  }
  // 空港の一覧にない → タイムゾーンは要確認
  unverified.add(side === 'from' ? 'depTz' : 'arrTz');
  return { code: /^[A-Z]{3}$/.test(c) ? c : '', name: name.trim(), tz: '' };
}

function convertJst(date: string, time: string, tz: string): { date: string; time: string } | null {
  if (!date || !time || !tz || tz === 'Asia/Tokyo') return null;
  try {
    const ts = zonedToUtc(date, time, 'Asia/Tokyo');
    return { date: dateInTz(ts, tz), time: timeInTz(ts, tz) };
  } catch {
    return null;
  }
}

export function itemToCandidate(it: ExtractedItem, fileIndex: number, trip: TripLike): Candidate {
  const target = targetOf(it.kind, it);
  const unverified = new Set<string>();
  for (const f of it.uncertainFields ?? []) unverified.add(mapField(target, f));
  const warnings: string[] = [];
  const title = (it.title ?? '').trim().slice(0, 120);
  const ref = (it.bookingRef ?? '').trim();
  const notes = (it.notes ?? '').trim();
  const fields: Record<string, unknown> = {};
  let money: Money | null = null;
  let display = title;

  if (target === 'flights') {
    const from = airportOf(it.fromCode, it.fromName, 'from', unverified);
    const to = airportOf(it.toCode, it.toName, 'to', unverified);
    let depDate = dateField(it.depDate, 'depDate', unverified, warnings, '出発日');
    let depTime = timeField(it.depTime, 'depTime', unverified, warnings, '出発時刻');
    let arrDate = dateField(it.arrDate, 'arrDate', unverified, warnings, '到着日');
    let arrTime = timeField(it.arrTime, 'arrTime', unverified, warnings, '到着時刻');
    if (it.timeBasis === 'jst') {
      const d = convertJst(depDate, depTime, from.tz);
      const a = convertJst(arrDate, arrTime, to.tz);
      if (d) ({ date: depDate, time: depTime } = d);
      if (a) ({ date: arrDate, time: arrTime } = a);
      if (d || a) {
        warnings.push('資料の日本時間表記を各空港の現地時間に換算しました');
        if (d) unverified.add('depTime');
        if (a) unverified.add('arrTime');
      }
    }
    if (!arrDate && depDate && arrTime) {
      arrDate = depDate;
      unverified.add('arrDate');
    }
    const flightNo = normFlightNo(it.flightNo || title);
    Object.assign(fields, {
      airline: it.airline.trim(),
      flightNo,
      fromCode: from.code,
      fromName: from.name,
      depDate,
      depTime,
      depTz: from.tz || trip.timezone,
      depTerminal: it.depTerminal.trim(),
      toCode: to.code,
      toName: to.name,
      arrDate,
      arrTime,
      arrTz: to.tz || trip.timezone,
      arrTerminal: it.arrTerminal.trim(),
      seat: it.seat.trim(),
      cabin: it.cabin.trim(),
      bookingRef: ref,
      baggage: it.baggage.trim(),
      checkin: it.checkin.trim(),
      memo: notes,
    });
    if (!depDate) unverified.add('depDate');
    if (!flightNo) unverified.add('flightNo');
    const bad = validateFlight(fields as unknown as Flight);
    if (bad) warnings.push(bad);
    money = moneyOf(it, unverified, trip.homeCurrency, warnings);
    display = [flightNo, from.code || from.name, '→', to.code || to.name].filter(Boolean).join(' ');
  } else if (target === 'hotels') {
    const checkInDate = dateField(it.checkInDate || it.date, 'checkInDate', unverified, warnings, 'チェックイン日');
    const checkOutDate = dateField(it.checkOutDate, 'checkOutDate', unverified, warnings, 'チェックアウト日');
    Object.assign(fields, {
      name: title,
      address: it.address.trim(),
      checkInDate,
      checkInTime: timeField(it.checkInTime, 'checkInTime', unverified, warnings, 'チェックイン時刻'),
      checkOutDate,
      checkOutTime: timeField(it.checkOutTime, 'checkOutTime', unverified, warnings, 'チェックアウト時刻'),
      bookingRef: ref,
      roomType: it.roomType.trim(),
      phone: it.phone.trim(),
      url: /^https?:\/\//.test(it.url.trim()) ? it.url.trim() : '',
      guests: normInt(it.guests),
      payment: it.paymentStatus === 'unknown' ? '' : it.paymentStatus,
      requests: it.requests.trim(),
      memo: notes,
    });
    if (!checkInDate) unverified.add('checkInDate');
    if (!checkOutDate) unverified.add('checkOutDate');
    if (checkInDate && checkOutDate && checkOutDate <= checkInDate) warnings.push('チェックアウト日がチェックイン日以前になっています');
    money = moneyOf(it, unverified, trip.localCurrency, warnings);
  } else if (target === 'plans') {
    const date = dateField(it.date, 'date', unverified, warnings, '日付');
    const startTime = timeField(it.startTime, 'startTime', unverified, warnings, '開始時刻');
    const endTime = timeField(it.endTime, 'endTime', unverified, warnings, '終了時刻');
    if (startTime && endTime && endTime < startTime) warnings.push('終了時刻が開始時刻より前になっています');
    const dur = normInt(it.durationMin);
    const booked = it.bookingStatus === 'booked' || !!ref;
    const needsBooking = booked || it.bookingStatus === 'needed';
    Object.assign(fields, {
      type: planTypeOf(it.kind, title),
      title,
      date,
      startTime,
      endTime,
      durationMin: dur && dur < 1440 ? dur : null,
      address: it.address.trim(),
      bookingRef: ref,
      url: /^https?:\/\//.test(it.url.trim()) ? it.url.trim() : '',
      memo: [notes, it.phone.trim() ? `電話: ${it.phone.trim()}` : ''].filter(Boolean).join('\n'),
      hours: it.hours.trim(),
      partySize: normInt(it.partySize),
      needsBooking,
      booked,
    });
    if (!date) warnings.push('日付が書かれていないため「日付未定」で登録します');
    money = moneyOf(it, unverified, trip.localCurrency, warnings);
    if (money) Object.assign(fields, { cost: money.amount, currency: money.currency });
  } else if (target === 'expenses') {
    const amount = normAmount(it.amount);
    let currency = normCurrency(it.currency);
    if (!currency) {
      currency = trip.homeCurrency;
      unverified.add('currency');
      warnings.push(`通貨が読み取れなかったため ${trip.homeCurrency} として扱っています`);
    }
    const paid = it.paymentStatus === 'paid';
    Object.assign(fields, {
      title: title || '旅行代金',
      category: expenseCategoryOf(it.kind, title),
      amount: amount ?? 0,
      currency,
      date: dateField(it.dueDate || it.date, 'date', unverified, warnings, '日付'),
      status: paid ? 'confirmed' : 'planned',
      paid,
      memo: [ref ? `予約番号: ${ref}` : '', notes].filter(Boolean).join('\n'),
    });
    if (amount === null) unverified.add('amount');
    if (it.paymentStatus === 'unknown') unverified.add('paid');
  } else if (target === 'tasks') {
    Object.assign(fields, { title: [title, notes && notes !== title ? `（${notes.slice(0, 60)}）` : ''].join('').slice(0, 200), due: dateField(it.dueDate || it.date, 'due', unverified, warnings, '期限'), done: false });
  } else {
    Object.assign(fields, { text: [title, notes, ref ? `番号: ${ref}` : ''].filter(Boolean).join(' / ') });
  }

  // 旅行期間外の日付
  const mainDate = (fields.depDate ?? fields.checkInDate ?? fields.date) as string | undefined;
  if (mainDate && isValidDate(trip.startDate) && isValidDate(trip.endDate) && (target === 'flights' || target === 'hotels' || target === 'plans')) {
    if (mainDate < addDays(trip.startDate, -1) || mainDate > addDays(trip.endDate, 1)) warnings.push(`旅行期間（${trip.startDate}〜${trip.endDate}）の外の日付です`);
  }

  const page = Number.isInteger(it.page) && it.page > 0 ? it.page : null;
  const cand: Candidate = {
    key: newKey(),
    fileIndex,
    target,
    kind: it.kind,
    title: display || title || kindLabel(it.kind),
    fields,
    money,
    page,
    confidence: it.confidence,
    unverified: [...unverified].filter((f) => f && f !== 'evidence'),
    warnings,
    duplicate: null,
    selected: target !== 'note' && it.confidence !== 'low',
    evidence: (it.evidence ?? '').slice(0, 120),
  };
  return cand;
}

/* ---------- 重複の検出 ---------- */

function dupInExisting(c: Candidate, ex: ExistingData): Candidate['duplicate'] {
  const f = c.fields;
  const ref = keyOf(f.bookingRef as string);
  if (c.target === 'flights') {
    const fn = keyOf(f.flightNo as string);
    const hit = ex.flights.find((x) => fn && keyOf(x.flightNo) === fn && (x.depDate === f.depDate || (!!ref && keyOf(x.bookingRef) === ref)));
    return hit ? { table: 'flights', id: hit.id, label: `${hit.flightNo} ${hit.depDate}` } : null;
  }
  if (c.target === 'hotels') {
    const name = keyOf(f.name as string);
    const hit = ex.hotels.find((x) => (ref && keyOf(x.bookingRef) === ref) || (name && keyOf(x.name) === name && x.checkInDate === f.checkInDate));
    return hit ? { table: 'hotels', id: hit.id, label: `${hit.name} ${hit.checkInDate}` } : null;
  }
  if (c.target === 'plans') {
    const t = keyOf(f.title as string);
    const hit = ex.plans.find((x) => (ref && keyOf(x.bookingRef) === ref) || (t && keyOf(x.title) === t && x.date === f.date && (!f.startTime || !x.startTime || x.startTime === f.startTime)));
    return hit ? { table: 'plans', id: hit.id, label: `${hit.title} ${hit.date}` } : null;
  }
  if (c.target === 'expenses') {
    const t = keyOf(f.title as string);
    const hit = ex.expenses.find((x) => x.amount === f.amount && x.currency === f.currency && (keyOf(x.title) === t || x.date === f.date));
    return hit ? { table: 'expenses', id: hit.id, label: `${hit.title}` } : null;
  }
  if (c.target === 'tasks') {
    const t = keyOf(f.title as string);
    const hit = ex.tasks.find((x) => keyOf(x.title) === t);
    return hit ? { table: 'tasks', id: hit.id, label: hit.title } : null;
  }
  return null;
}

function sameCandidate(a: Candidate, b: Candidate): boolean {
  if (a.target !== b.target) return false;
  const fa = a.fields;
  const fb = b.fields;
  const refA = keyOf(fa.bookingRef as string);
  if (a.target === 'flights') return !!keyOf(fa.flightNo as string) && keyOf(fa.flightNo as string) === keyOf(fb.flightNo as string) && fa.depDate === fb.depDate;
  if (a.target === 'hotels') return (!!refA && refA === keyOf(fb.bookingRef as string)) || (keyOf(fa.name as string) === keyOf(fb.name as string) && fa.checkInDate === fb.checkInDate);
  if (a.target === 'plans') return keyOf(fa.title as string) === keyOf(fb.title as string) && fa.date === fb.date && fa.startTime === fb.startTime;
  if (a.target === 'expenses') return keyOf(fa.title as string) === keyOf(fb.title as string) && fa.amount === fb.amount;
  if (a.target === 'tasks') return keyOf(fa.title as string) === keyOf(fb.title as string);
  return false;
}

/** 既存データ・同じ取り込み内での重複に印をつけ、選択を外す */
export function markDuplicates(cands: Candidate[], ex: ExistingData): Candidate[] {
  const out: Candidate[] = [];
  for (const c of cands) {
    const d = dupInExisting(c, ex);
    const inBatch = out.find((o) => !o.duplicate && sameCandidate(o, c));
    if (d) out.push({ ...c, duplicate: d, selected: false });
    else if (inBatch) out.push({ ...c, duplicate: { table: 'batch', id: inBatch.key, label: inBatch.title }, selected: false });
    else out.push(c);
  }
  return out;
}

/* ---------- 旅行全体の情報 ---------- */

export function tripInfoOf(exs: Extraction[], cands: Candidate[]): TripInfo {
  const info: TripInfo = { destination: '', startDate: '', endDate: '', travelers: null, budget: null, totalCost: null, paid: null, balance: null, balanceDue: '', currency: '', notes: '', datesDerived: false, warnings: [] };
  const notes: string[] = [];
  for (const e of exs) {
    const t = e.trip;
    const pick = <K extends keyof TripInfo>(k: K, v: TripInfo[K], label: string) => {
      if (v === '' || v === null) return;
      if (info[k] === '' || info[k] === null) info[k] = v;
      else if (info[k] !== v) info.warnings.push(`資料によって${label}が異なります（${String(info[k])} / ${String(v)}）`);
    };
    pick('destination', t.destination.trim(), '旅行先');
    pick('startDate', normDate(t.startDate), '出発日');
    pick('endDate', normDate(t.endDate), '帰着日');
    pick('travelers', normInt(t.travelers), '人数');
    pick('budget', normAmount(t.budget), '予算');
    pick('totalCost', normAmount(t.totalCost), '旅行代金');
    pick('paid', normAmount(t.paid), '支払い済み金額');
    pick('balance', normAmount(t.balance), '残金');
    pick('balanceDue', normDate(t.balanceDue), '残金の期限');
    pick('currency', normCurrency(t.currency), '通貨');
    if (t.notes.trim()) notes.push(t.notes.trim());
  }
  info.notes = [...new Set(notes)].join('\n').slice(0, 2000);
  if (info.startDate && info.endDate && info.endDate < info.startDate) {
    info.warnings.push('帰着日が出発日より前になっています');
  }
  if (!info.startDate || !info.endDate) {
    const dates = cands
      .filter((c) => c.target === 'flights' || c.target === 'hotels' || c.target === 'plans')
      .flatMap((c) => [c.fields.depDate, c.fields.arrDate, c.fields.checkInDate, c.fields.checkOutDate, c.fields.date] as (string | undefined)[])
      .filter((d): d is string => !!d && isValidDate(d))
      .sort();
    if (dates.length) {
      if (!info.startDate) info.startDate = dates[0];
      if (!info.endDate) info.endDate = dates[dates.length - 1];
      info.datesDerived = true;
    }
  }
  return info;
}

/** 同じ資料に料金つきのフライト・ホテルと「支払い」が両方ある場合、二重計上を避けるため支払いの選択を外す */
export function guardDoubleCount(cands: Candidate[]): Candidate[] {
  const priced = new Set(cands.filter((c) => (c.target === 'flights' || c.target === 'hotels') && c.money).map((c) => c.fileIndex));
  return cands.map((c) =>
    c.target === 'expenses' && c.kind === 'payment' && priced.has(c.fileIndex)
      ? { ...c, selected: false, warnings: [...c.warnings, 'フライト・ホテルの料金と重複する可能性があるため、選択を外しています'] }
      : c,
  );
}

/** 残金があれば「残金の支払い」をやることに追加する候補 */
export function balanceTask(info: TripInfo, fileIndex: number, cands: Candidate[]): Candidate | null {
  if (!info.balance || info.balance <= 0) return null;
  if (cands.some((c) => c.target === 'tasks' && /残金|残額|支払/.test(String(c.fields.title)))) return null;
  const cur = info.currency || 'JPY';
  return {
    key: newKey(),
    fileIndex,
    target: 'tasks',
    kind: 'todo',
    title: '残金の支払い',
    fields: { title: `残金の支払い（${cur} ${info.balance.toLocaleString()}）`, due: info.balanceDue, done: false },
    money: null,
    page: null,
    confidence: 'high',
    unverified: info.currency ? [] : ['title'],
    warnings: [],
    duplicate: null,
    selected: true,
    evidence: '',
  };
}

/** 読み取り結果一式 → 確認リスト */
export function buildCandidates(exs: Extraction[], trip: TripLike, existing: ExistingData): { candidates: Candidate[]; info: TripInfo } {
  let cands = exs.flatMap((e, i) => e.items.map((it) => itemToCandidate(it, i, trip)));
  cands = guardDoubleCount(cands);
  const info = tripInfoOf(exs, cands);
  const bt = balanceTask(info, 0, cands);
  if (bt) cands.push(bt);
  cands = markDuplicates(cands, existing);
  return { candidates: cands, info };
}

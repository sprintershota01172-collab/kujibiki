/**
 * 登録済みの旅行データから、よくある質問に端末内で即答する（AI不要・データを外部に送らない）。
 * 例: 明日の予定は？ / チェックイン時間は？ / 航空券の予約番号は？ / 支払った金額は？
 *     予約が必要なレストランは？ / まだ予約していない場所は？ / 旅行までにやることは？
 */
import { addDays, fmtDateShort, todayIn } from './dates';
import { fmtMoney, PLAN_LABEL } from './labels';
import { mergedTimeline } from './schedule';
import type { Expense, Flight, Hotel, Plan, Task, Trip } from './types';

export interface AnswerData {
  trip: Trip;
  plans: Plan[];
  flights: Flight[];
  hotels: Hotel[];
  expenses: Expense[];
  tasks: Task[];
}

export type Intent = 'tomorrow' | 'today' | 'checkin' | 'refs' | 'paid' | 'needBooking' | 'unbooked' | 'todo';

export const QUICK: { intent: Intent; label: string }[] = [
  { intent: 'tomorrow', label: '明日の予定は？' },
  { intent: 'checkin', label: 'チェックイン時間は？' },
  { intent: 'refs', label: '予約番号は？' },
  { intent: 'paid', label: '支払った金額は？' },
  { intent: 'needBooking', label: '予約が必要なレストランは？' },
  { intent: 'unbooked', label: 'まだ予約していない場所は？' },
  { intent: 'todo', label: '旅行までにやることは？' },
];

/** 質問文から意図を推定（当てはまらなければ null） */
export function detectIntent(q: string): Intent | null {
  const t = q.replace(/\s/g, '');
  if (/まだ予約(して|し)?(い)?ない|未予約/.test(t)) return 'unbooked';
  if (/予約が?必要|要予約/.test(t)) return 'needBooking';
  if (/予約番号|確認番号|予約コード/.test(t)) return 'refs';
  if (/チェックイン|チェックアウト/.test(t)) return 'checkin';
  if (/支払|払った|いくら使|支出|残金/.test(t)) return 'paid';
  if (/やること|準備|しておく|TODO/i.test(t)) return 'todo';
  if (/明日/.test(t) && /予定|何|どこ|スケジュール/.test(t)) return 'tomorrow';
  if (/今日/.test(t) && /予定|何|どこ|スケジュール/.test(t)) return 'today';
  return null;
}

function dayAgenda(d: AnswerData, date: string, label: string): string {
  if (date < d.trip.startDate || date > d.trip.endDate) return `${label}（${fmtDateShort(date)}）は旅行期間外です。旅行は ${fmtDateShort(d.trip.startDate)}〜${fmtDateShort(d.trip.endDate)} です。`;
  const items = mergedTimeline(date, d.plans, d.flights, d.hotels);
  if (!items.length) return `${label}（${fmtDateShort(date)}）の予定はまだ登録されていません。`;
  const lines = items.map((it) => `・${it.time || '時刻未定'} ${it.title}${it.sub ? `（${it.sub}）` : ''}`);
  return `${label}（${fmtDateShort(date)}）の予定です。\n${lines.join('\n')}`;
}

export function answer(intent: Intent, d: AnswerData, now = Date.now()): string {
  const today = todayIn(d.trip.timezone, now);
  switch (intent) {
    case 'today':
      return dayAgenda(d, today, '今日');
    case 'tomorrow':
      return dayAgenda(d, addDays(today, 1), '明日');
    case 'checkin': {
      if (!d.hotels.length) return 'ホテルはまだ登録されていません。';
      return d.hotels
        .slice()
        .sort((a, b) => a.checkInDate.localeCompare(b.checkInDate))
        .map((h) => `・${h.name}: チェックイン ${fmtDateShort(h.checkInDate)} ${h.checkInTime || '時刻未登録'} / チェックアウト ${fmtDateShort(h.checkOutDate)} ${h.checkOutTime || '時刻未登録'}`)
        .join('\n');
    }
    case 'refs': {
      const lines = [
        ...d.flights.map((f) => `・航空券 ${f.flightNo || f.airline} ${fmtDateShort(f.depDate)}: ${f.bookingRef || '未登録'}`),
        ...d.hotels.map((h) => `・ホテル ${h.name}: ${h.bookingRef || '未登録'}`),
        ...d.plans.filter((p) => p.bookingRef).map((p) => `・${p.title}: ${p.bookingRef}`),
      ];
      return lines.length ? `登録されている予約番号です。\n${lines.join('\n')}` : '予約番号はまだ登録されていません。';
    }
    case 'paid': {
      const home = d.trip.homeCurrency;
      const paid = d.expenses.filter((e) => e.paid);
      const unpaid = d.expenses.filter((e) => !e.paid);
      const sum = (l: Expense[]) => l.reduce((s, e) => s + (e.amountHome || 0), 0);
      const noRate = d.expenses.filter((e) => !e.amountHome && e.amount > 0).length;
      const lines = [`支払い済み: ${fmtMoney(sum(paid), home)}（${paid.length}件）`, `未払い・予定: ${fmtMoney(sum(unpaid), home)}（${unpaid.length}件）`];
      if (d.trip.budget) lines.push(`予算: ${fmtMoney(d.trip.budget, home)}（残り ${fmtMoney(d.trip.budget - sum(paid) - sum(unpaid), home)}）`);
      const big = unpaid.sort((a, b) => b.amountHome - a.amountHome).slice(0, 3);
      if (big.length) lines.push('未払いの主なもの:', ...big.map((e) => `・${e.title} ${fmtMoney(e.amount, e.currency)}${e.date ? `（${fmtDateShort(e.date)}）` : ''}`));
      if (noRate) lines.push(`※為替レート未設定の支出が${noRate}件あり、合計に含まれていません。`);
      return lines.join('\n');
    }
    case 'needBooking': {
      const l = d.plans.filter((p) => p.type === 'restaurant' && p.needsBooking);
      if (!l.length) return '予約が必要なレストランは登録されていません。';
      return l.map((p) => `・${p.title} ${p.date ? fmtDateShort(p.date) : '日付未定'}${p.startTime ? ' ' + p.startTime : ''} — ${p.booked ? `予約済み${p.bookingRef ? `（${p.bookingRef}）` : ''}` : '未予約'}`).join('\n');
    }
    case 'unbooked': {
      const l = d.plans.filter((p) => p.needsBooking && !p.booked);
      const nights: string[] = [];
      for (let x = d.trip.startDate; x < d.trip.endDate; x = addDays(x, 1)) if (!d.hotels.some((h) => x >= h.checkInDate && x < h.checkOutDate)) nights.push(x);
      const lines = l.map((p) => `・${PLAN_LABEL[p.type].label} ${p.title}（${p.date ? fmtDateShort(p.date) : '日付未定'}）`);
      if (d.hotels.length || nights.length) if (nights.length) lines.push(`・宿泊先が未登録の夜: ${nights.map(fmtDateShort).join('、')}`);
      return lines.length ? `まだ予約していないものです。\n${lines.join('\n')}` : '未予約の場所はありません（予定の「要予約」をオンにすると管理できます）。';
    }
    case 'todo': {
      const l = d.tasks.filter((t) => !t.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
      if (!l.length) return 'やることはすべて完了しています。';
      return `残っているやること（${l.length}件）です。\n${l.map((t) => `・${t.title}${t.due ? `（${fmtDateShort(t.due)}まで${t.due < today ? '・期限切れ' : ''}）` : ''}`).join('\n')}`;
    }
  }
}

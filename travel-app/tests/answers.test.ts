import { beforeEach, describe, expect, it } from 'vitest';
import { answer, detectIntent, type AnswerData } from '../src/lib/answers';
import { blankExpense, blankFlight, blankHotel, blankTask } from '../src/lib/defaults';
import { buildOpenExport, OPEN_FORMAT } from '../src/lib/openExport';
import { createRecord } from '../src/lib/repo';
import type { Expense, Flight, Hotel, Task } from '../src/lib/types';
import { meta, plan, resetDb, trip } from './helpers';

const now = Date.UTC(2026, 11, 20, 2, 0); // 台北 12/20 10:00
function data(): AnswerData {
  const t = trip({ budget: 200000 });
  const flights: Flight[] = [{ ...blankFlight('t1', '2026-12-20', 'JPY'), ...meta('t1'), flightNo: 'JL 802', bookingRef: 'AB12CD', depTime: '09:30', fromCode: 'NRT', toCode: 'TPE' }];
  const hotels: Hotel[] = [{ ...blankHotel('t1', '2026-12-20', '2026-12-23', 'TWD'), ...meta('t1'), name: 'グランドホテル', bookingRef: 'H-77' }];
  const plans = [plan({ date: '2026-12-21', startTime: '18:00', title: '鼎泰豐', type: 'restaurant', needsBooking: true, booked: false }), plan({ date: '2026-12-21', startTime: '10:00', title: '故宮博物院', type: 'sightseeing' })];
  const expenses: Expense[] = [
    { ...blankExpense('t1', '2026-12-01', 'JPY', 'JPY'), ...meta('t1'), title: '航空券', amount: 60000, amountHome: 60000, paid: true },
    { ...blankExpense('t1', '2026-12-20', 'TWD', 'JPY'), ...meta('t1'), title: 'ホテル', amount: 9000, rate: 4.7, amountHome: 42300, paid: false, status: 'planned' },
  ];
  const tasks: Task[] = [{ ...blankTask('t1'), ...meta('t1'), title: 'オンラインチェックイン', due: '2026-12-19' }];
  return { trip: t, plans, flights, hotels, expenses, tasks };
}

describe('登録データからの即答', () => {
  it('質問文から意図を推定', () => {
    expect(detectIntent('明日の予定は？')).toBe('tomorrow');
    expect(detectIntent('チェックイン時間教えて')).toBe('checkin');
    expect(detectIntent('航空券の予約番号')).toBe('refs');
    expect(detectIntent('支払った金額は')).toBe('paid');
    expect(detectIntent('予約が必要なレストランは？')).toBe('needBooking');
    expect(detectIntent('まだ予約していない場所')).toBe('unbooked');
    expect(detectIntent('旅行までにやることは？')).toBe('todo');
    expect(detectIntent('おすすめのカフェは？')).toBeNull();
  });
  it('明日の予定は時刻順', () => {
    const a = answer('tomorrow', data(), now);
    expect(a).toContain('12/21');
    expect(a.indexOf('故宮博物院')).toBeLessThan(a.indexOf('鼎泰豐'));
  });
  it('予約番号・チェックイン・支払い・未予約・やること', () => {
    const d = data();
    expect(answer('refs', d, now)).toContain('AB12CD');
    expect(answer('refs', d, now)).toContain('H-77');
    expect(answer('checkin', d, now)).toContain('15:00');
    const paid = answer('paid', d, now);
    expect(paid).toContain('¥60,000');
    expect(paid).toContain('¥42,300');
    expect(answer('unbooked', d, now)).toContain('鼎泰豐');
    expect(answer('needBooking', d, now)).toContain('未予約');
    expect(answer('todo', d, now)).toContain('期限切れ');
  });
});

describe('連携用JSON', () => {
  beforeEach(resetDb);
  it('項目ごとに独立したデータ・UTC・出どころ付き、保管庫は含まない', async () => {
    const t = await createRecord('trips', { ...trip(), id: 't9', tripId: 't9' });
    const doc = await createRecord('docs', { tripId: t.id, type: 'ticket', title: 'eチケット', attachmentIds: [], memo: '', pinned: false, imported: { importId: 'i1', hash: 'a'.repeat(64), fileName: 'e.pdf', pages: 2, importedAt: 1, method: 'ai', summary: '', records: [] } });
    const f = await createRecord('flights', { ...blankFlight(t.id, '2026-12-20', 'JPY'), depTime: '09:30', depTz: 'Asia/Tokyo', arrTime: '12:45', arrTz: 'Asia/Taipei', flightNo: 'JL 802', src: { docId: doc.id, page: 2, importId: 'i1', confidence: 'high', unverified: ['seat'] } });
    const out = await buildOpenExport(t.id);
    expect(out.format).toBe(OPEN_FORMAT);
    expect(out.flights[0]).toMatchObject({ id: f.id, type: 'flight', flightNumber: 'JL 802', departure: { utc: '2026-12-20T00:30:00.000Z' }, source: { documentId: doc.id, page: 2, unverifiedFields: ['seat'] } });
    expect(out.documents[0].imported?.sha256).toHaveLength(64);
    expect(JSON.stringify(out)).not.toContain('vault');
  });
});

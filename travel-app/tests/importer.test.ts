import { describe, expect, it } from 'vitest';
import { blankItem, findDates, findRefs, parseText } from '../src/lib/importer/heuristic';
import { buildCandidates, itemToCandidate, markDuplicates, normAmount, normCurrency, normDate, normFlightNo, normTime, type ExistingData, type TripLike } from '../src/lib/importer/normalize';
import { ExtractionSchema, type Extraction, type ExtractedItem } from '../src/lib/importer/schema';

const trip: TripLike = { startDate: '2026-12-10', endDate: '2026-12-13', localCurrency: 'TWD', homeCurrency: 'JPY', timezone: 'Asia/Taipei' };
const empty: ExistingData = { flights: [], hotels: [], plans: [], expenses: [], tasks: [] };
const item = (kind: ExtractedItem['kind'], o: Partial<ExtractedItem>): ExtractedItem => ({ ...blankItem(kind), confidence: 'high', page: 1, ...o });
const ex = (items: ExtractedItem[], t: Partial<Extraction['trip']> = {}): Extraction => ({
  documentType: 'itinerary',
  summary: 'テスト',
  trip: { destination: '', startDate: '', endDate: '', travelers: '', budget: '', totalCost: '', paid: '', balance: '', balanceDue: '', currency: '', notes: '', ...t },
  items,
});

describe('値の正規化', () => {
  it('日付', () => {
    expect(normDate('2026/12/1')).toBe('2026-12-01');
    expect(normDate('2026年12月11日(金)')).toBe('2026-12-11');
    expect(normDate('２０２６-１２-１１')).toBe('2026-12-11');
    expect(normDate('2026-02-30')).toBe('');
    expect(normDate('12月11日')).toBe('');
  });
  it('時刻', () => {
    expect(normTime('9:05')).toBe('09:05');
    expect(normTime('2130')).toBe('21:30');
    expect(normTime('9時30分')).toBe('09:30');
    expect(normTime('25:00')).toBe('');
  });
  it('金額・通貨', () => {
    expect(normAmount('¥128,000')).toBe(128000);
    expect(normAmount('１２，５００')).toBe(12500);
    expect(normAmount('なし')).toBeNull();
    expect(normCurrency('円')).toBe('JPY');
    expect(normCurrency('NT$')).toBe('TWD');
    expect(normCurrency('usd')).toBe('USD');
    expect(normCurrency('$')).toBe('');
    expect(normCurrency('XYZ')).toBe('');
  });
  it('便名', () => {
    expect(normFlightNo('jl802')).toBe('JL 802');
    expect(normFlightNo(' BR 107 ')).toBe('BR 107');
  });
});

describe('候補への変換', () => {
  it('フライト: 空港からタイムゾーン・予約番号はそのまま', () => {
    const c = itemToCandidate(item('flight', { flightNo: 'JL802', fromCode: 'NRT', toCode: 'TPE', depDate: '2026-12-10', depTime: '09:30', arrDate: '2026-12-10', arrTime: '12:45', bookingRef: 'Ab-12O0', amount: '58000', currency: 'JPY', paymentStatus: 'paid' }), 0, trip);
    expect(c.target).toBe('flights');
    expect(c.fields.depTz).toBe('Asia/Tokyo');
    expect(c.fields.arrTz).toBe('Asia/Taipei');
    expect(c.fields.bookingRef).toBe('Ab-12O0');
    expect(c.fields.flightNo).toBe('JL 802');
    expect(c.money).toEqual({ amount: 58000, currency: 'JPY', paid: true });
    expect(c.warnings).toEqual([]);
    expect(c.selected).toBe(true);
  });
  it('フライト: 日本時間表記を現地時間に換算し要確認にする', () => {
    const c = itemToCandidate(item('flight', { flightNo: 'BR107', fromCode: 'TPE', toCode: 'NRT', depDate: '2026-12-13', depTime: '15:00', arrDate: '2026-12-13', arrTime: '19:20', timeBasis: 'jst' }), 0, trip);
    expect(c.fields.depTime).toBe('14:00');
    expect(c.fields.arrTime).toBe('19:20');
    expect(c.unverified).toContain('depTime');
    expect(c.warnings.join()).toContain('換算');
  });
  it('フライト: 到着が出発より前なら警告', () => {
    const c = itemToCandidate(item('flight', { flightNo: 'JL802', fromCode: 'NRT', toCode: 'TPE', depDate: '2026-12-10', depTime: '12:00', arrDate: '2026-12-10', arrTime: '09:00' }), 0, trip);
    expect(c.warnings.some((w) => w.includes('前'))).toBe(true);
  });
  it('ホテル: チェックアウトがチェックイン以前なら警告・期間外も警告', () => {
    const c = itemToCandidate(item('hotel', { title: 'ホテルA', checkInDate: '2026-12-20', checkOutDate: '2026-12-19' }), 0, trip);
    expect(c.target).toBe('hotels');
    expect(c.warnings.some((w) => w.includes('チェックアウト'))).toBe(true);
    expect(c.warnings.some((w) => w.includes('旅行期間'))).toBe(true);
  });
  it('レストラン: 予定（要予約・予約済み）として登録・推測しない', () => {
    const c = itemToCandidate(item('restaurant', { title: '鼎泰豐', date: '2026-12-11', startTime: '18:30', bookingRef: 'R123', partySize: '2', amount: '1500', currency: '' }), 0, trip);
    expect(c.target).toBe('plans');
    expect(c.fields.type).toBe('restaurant');
    expect(c.fields.booked).toBe(true);
    expect(c.fields.needsBooking).toBe(true);
    expect(c.fields.partySize).toBe(2);
    expect(c.money?.currency).toBe('TWD');
    expect(c.unverified).toContain('currency');
    expect(c.fields.address).toBe('');
  });
  it('読み取れない日付は空にして要確認', () => {
    const c = itemToCandidate(item('sightseeing', { title: '故宮', date: '来週あたり' }), 0, trip);
    expect(c.fields.date).toBe('');
    expect(c.unverified).toContain('date');
  });
  it('読み取り精度が低い項目は選択しない', () => {
    const c = itemToCandidate(item('sightseeing', { title: '九份', confidence: 'low' }), 0, trip);
    expect(c.selected).toBe(false);
  });
  it('支払い・やること・保険', () => {
    expect(itemToCandidate(item('payment', { title: '旅行代金', amount: '120000', currency: 'JPY', paymentStatus: 'paid' }), 0, trip).fields).toMatchObject({ amount: 120000, paid: true, status: 'confirmed' });
    expect(itemToCandidate(item('todo', { title: 'オンラインチェックイン', dueDate: '2026-12-09' }), 0, trip).fields).toMatchObject({ due: '2026-12-09' });
    expect(itemToCandidate(item('insurance', { title: '海外旅行保険' }), 0, trip).target).toBe('note');
    expect(itemToCandidate(item('insurance', { title: '海外旅行保険', amount: '3000', currency: 'JPY' }), 0, trip).fields.category).toBe('insurance');
  });
});

describe('重複・二重計上・旅行情報', () => {
  it('既存データと同じ便・同じ予約番号は重複として選択を外す', () => {
    const c = itemToCandidate(item('flight', { flightNo: 'JL 802', fromCode: 'NRT', toCode: 'TPE', depDate: '2026-12-10' }), 0, trip);
    const existing = { ...empty, flights: [{ id: 'f1', flightNo: 'JL802', depDate: '2026-12-10', bookingRef: '' }] } as unknown as ExistingData;
    const [d] = markDuplicates([c], existing);
    expect(d.duplicate?.id).toBe('f1');
    expect(d.selected).toBe(false);
    const h = itemToCandidate(item('hotel', { title: '別名ホテル', bookingRef: 'XY99', checkInDate: '2026-12-10', checkOutDate: '2026-12-12' }), 0, trip);
    const [dh] = markDuplicates([h], { ...empty, hotels: [{ id: 'h1', name: 'ホテルB', bookingRef: 'xy99', checkInDate: '2026-12-10' }] } as unknown as ExistingData);
    expect(dh.duplicate?.id).toBe('h1');
  });
  it('複数の資料に同じ便があれば2件目を重複にする', () => {
    const f = item('flight', { flightNo: 'JL802', fromCode: 'NRT', toCode: 'TPE', depDate: '2026-12-10' });
    const { candidates } = buildCandidates([ex([f]), ex([f])], trip, empty);
    expect(candidates.filter((c) => c.selected)).toHaveLength(1);
    expect(candidates[1].duplicate?.table).toBe('batch');
  });
  it('料金つきフライトと支払いが同じ資料にあれば支払いの選択を外す', () => {
    const { candidates } = buildCandidates([ex([item('flight', { flightNo: 'JL802', fromCode: 'NRT', toCode: 'TPE', depDate: '2026-12-10', amount: '50000', currency: 'JPY' }), item('payment', { title: '合計', amount: '50000', currency: 'JPY' })])], trip, empty);
    expect(candidates.find((c) => c.target === 'expenses')?.selected).toBe(false);
  });
  it('旅行期間がなければ各項目の日付から推定し、残金はやることにする', () => {
    const { candidates, info } = buildCandidates(
      [ex([item('hotel', { title: 'H', checkInDate: '2026-12-10', checkOutDate: '2026-12-13' })], { destination: '台北', balance: '30,000', currency: '円', balanceDue: '2026/11/30' })],
      trip,
      empty,
    );
    expect(info).toMatchObject({ destination: '台北', startDate: '2026-12-10', endDate: '2026-12-13', datesDerived: true, balance: 30000, currency: 'JPY', balanceDue: '2026-11-30' });
    const t = candidates.find((c) => c.target === 'tasks');
    expect(t?.fields).toMatchObject({ due: '2026-11-30' });
  });
});

describe('簡易読み取り（AIなし）', () => {
  it('日付・予約番号を拾う', () => {
    expect(findDates('出発 2026年12月10日 帰着 12月13日', 2026).map((d) => d.date)).toEqual(['2026-12-10', '2026-12-13']);
    expect(findDates('10DEC 2026', 2026)[0].date).toBe('2026-12-10');
    expect(findRefs('予約番号：ABC123X')[0].ref).toBe('ABC123X');
  });
  it('便名と空港コードからフライトを見つけ、すべて要確認にする', () => {
    const r = parseText(['ご搭乗便\nJL 802 NRT 2026/12/10 09:30 TPE 12:45\n予約番号: K7Q2LM\nホテル: グランドホテル台北\nチェックイン 2026/12/10 15:00\nチェックアウト 2026/12/13 11:00\n旅行代金 128,000円']);
    const f = r.items.find((i) => i.kind === 'flight')!;
    expect(f).toMatchObject({ flightNo: 'JL 802', fromCode: 'NRT', toCode: 'TPE', depDate: '2026-12-10', depTime: '09:30', arrTime: '12:45', bookingRef: 'K7Q2LM' });
    expect(f.uncertainFields.length).toBeGreaterThan(0);
    const h = r.items.find((i) => i.kind === 'hotel')!;
    expect(h).toMatchObject({ checkInDate: '2026-12-10', checkOutDate: '2026-12-13', checkInTime: '15:00' });
    expect(h.title).toContain('グランドホテル台北');
    expect(r.items.find((i) => i.kind === 'payment')).toMatchObject({ amount: '128000', currency: 'JPY' });
    // 読み取り結果は AI と同じ形式
    expect(ExtractionSchema.safeParse(r).success).toBe(true);
  });
});

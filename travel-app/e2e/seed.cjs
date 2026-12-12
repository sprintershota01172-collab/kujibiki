/* eslint-disable */
// 画面確認用のサンプル旅行データ（たびおりの書き出し形式）。日付は実行日を基準に生成する。
let n = 0;
const id = (p) => `${p}-${String(++n).padStart(4, '0')}-0000-4000-8000-000000000000`.slice(0, 36);
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (off) => { const d = new Date(); d.setDate(d.getDate() + off); return iso(d); };
const meta = (tripId) => ({ id: id('r'), tripId, createdAt: Date.now(), updatedAt: Date.now(), updatedBy: 'あおい', deleted: 0 });

function trip(o) {
  const tid = id('t');
  const travelers = (o.people || ['あおい']).map((name, i) => ({ id: id('p'), name, color: ['#2F6BFF', '#E8590C', '#2B8A3E', '#AE3EC9'][i] }));
  return { tid, travelers, t: { id: tid, tripId: tid, createdAt: Date.now(), updatedAt: Date.now(), updatedBy: 'あおい', deleted: 0, countryCode: '', lat: null, lng: null, homeCurrency: 'JPY', categoryBudgets: {}, cover: { kind: 'gradient', value: o.cover ?? 0 }, moveMode: 'transit', notes: '', rating: 0, review: '', travelers, ...o.trip } };
}
const plan = (tid, o) => ({ ...meta(tid), type: 'sightseeing', title: '', startTime: '', endTime: '', durationMin: null, address: '', lat: null, lng: null, mapUrl: '', bookingRef: '', cost: null, currency: 'TWD', photoIds: [], memo: '', url: '', caution: '', order: 1000, visited: false, favorite: false, needsBooking: false, booked: false, expenseId: null, ...o });
const exp = (tid, o) => ({ ...meta(tid), title: '', category: 'food', amount: 0, currency: 'JPY', rate: 1, rateSource: 'same', rateFetchedAt: null, amountHome: 0, date: day(0), status: 'confirmed', paid: true, paidBy: null, splitWith: [], receiptIds: [], memo: '', source: null, ...o });

function taipei() {
  const { tid, travelers, t } = trip({ people: ['あおい', 'ゆき'], cover: 2, trip: { name: '台北 3泊4日', destination: '台北・台湾', countryCode: 'TW', lat: 25.033, lng: 121.565, timezone: 'Asia/Taipei', startDate: day(-1), endDate: day(2), localCurrency: 'TWD', budget: 180000, categoryBudgets: { food: 30000, shopping: 20000 } } });
  const [a, b] = travelers.map((x) => x.id);
  const P = (d, o) => plan(tid, { date: day(d), ...o });
  const plans = [
    P(0, { order: 1000, type: 'restaurant', title: '鼎泰豐 信義店', startTime: '09:30', endTime: '10:30', lat: 25.0336, lng: 121.5650, address: '台北市信義区松高路', cost: 900, visited: true }),
    P(0, { order: 2000, title: '国立故宮博物院', startTime: '11:30', endTime: '14:00', lat: 25.1024, lng: 121.5485, address: '台北市士林区至善路二段221号', cost: 350, needsBooking: true, booked: true, bookingRef: 'NPM-55821' }),
    P(0, { order: 3000, type: 'shopping', title: '迪化街で乾物とお茶', startTime: '15:00', endTime: '16:30', lat: 25.0569, lng: 121.5101 }),
    P(0, { order: 4000, title: '九份老街', startTime: '17:30', endTime: '20:00', lat: 25.1092, lng: 121.8443, caution: '最終バスは21:40', memo: '阿妹茶樓でお茶' }),
    P(1, { order: 1000, type: 'train', title: '台北駅 → 新北投', startTime: '09:00', endTime: '09:40' }),
    P(1, { order: 2000, title: '北投温泉', startTime: '10:00', endTime: '12:30', lat: 25.1367, lng: 121.5067, needsBooking: true }),
    P(1, { order: 3000, type: 'restaurant', title: '士林夜市', startTime: '18:30', endTime: '21:00', lat: 25.0880, lng: 121.5241 }),
    P(-1, { order: 1000, type: 'free', title: 'ホテル周辺を散策', startTime: '17:00', endTime: '19:00', visited: true }),
    P(2, { order: 1000, type: 'shopping', title: 'お土産（パイナップルケーキ）', startTime: '10:00', endTime: '11:00' }),
  ];
  const flights = [
    { ...meta(tid), airline: 'EVA航空', flightNo: 'BR191', fromCode: 'HND', fromName: '羽田空港', depDate: day(-1), depTime: '09:00', depTz: 'Asia/Tokyo', depTerminal: '第3ターミナル', toCode: 'TSA', toName: '台北松山空港', arrDate: day(-1), arrTime: '11:40', arrTz: 'Asia/Taipei', arrTerminal: '', seat: '32A, 32B', bookingRef: 'K7Q2ZP', baggage: '23kg × 2', price: 68000, currency: 'JPY', attachmentIds: [], memo: '', expenseId: null },
    { ...meta(tid), airline: 'EVA航空', flightNo: 'BR192', fromCode: 'TSA', fromName: '台北松山空港', depDate: day(2), depTime: '12:40', depTz: 'Asia/Taipei', depTerminal: '', toCode: 'HND', toName: '羽田空港', arrDate: day(2), arrTime: '16:35', arrTz: 'Asia/Tokyo', arrTerminal: '第3ターミナル', seat: '', bookingRef: 'K7Q2ZP', baggage: '23kg × 2', price: null, currency: 'JPY', attachmentIds: [], memo: '', expenseId: null },
  ];
  const hotels = [{ ...meta(tid), name: 'シーザーパーク台北', address: '台北市中正区忠孝西路一段38号', lat: 25.0466, lng: 121.5168, checkInDate: day(-1), checkInTime: '15:00', checkOutDate: day(2), checkOutTime: '11:00', bookingRef: 'HB-2093381', roomType: 'デラックスツイン', price: 54000, currency: 'JPY', phone: '+886 2 2311 5150', url: 'https://example.com', attachmentIds: [], memo: '', expenseId: null }];
  const R = 4.76;
  const E = (o) => exp(tid, { currency: 'TWD', rate: R, rateSource: 'api', rateFetchedAt: Date.now(), amountHome: Math.round((o.amount || 0) * R), paidBy: a, ...o });
  const expenses = [
    exp(tid, { title: '航空券（2名）', category: 'flight', amount: 68000, amountHome: 68000, date: day(-20), paidBy: a }),
    exp(tid, { title: 'シーザーパーク台北 3泊', category: 'hotel', amount: 54000, amountHome: 54000, date: day(-20), paidBy: b }),
    E({ title: '鼎泰豐', amount: 900, date: day(0) }),
    E({ title: '故宮 入場券', category: 'activity', amount: 700, date: day(0), paidBy: b }),
    E({ title: 'MRT・バス', category: 'transport', amount: 420, date: day(0) }),
    E({ title: '夕食 小籠包', amount: 1280, date: day(-1), paidBy: b }),
    E({ title: '北投温泉', category: 'activity', amount: 1200, date: day(1), status: 'planned', paid: false, paidBy: null }),
    exp(tid, { title: 'eSIM 5日間', category: 'telecom', amount: 1800, amountHome: 1800, date: day(-3) }),
  ];
  const pk = (name, category, checked, assignee = null) => ({ ...meta(tid), name, category, checked, assignee, qty: 1, order: n });
  const packing = [pk('パスポート', 'passport', true, a), pk('パスポート', 'passport', true, b), pk('eチケット控え', 'ticket', true), pk('現金（台湾ドル）', 'wallet', true), pk('クレジットカード', 'card', true), pk('モバイルバッテリー', 'charger', false), pk('変換プラグ', 'charger', true), pk('折りたたみ傘', 'other', false), pk('常備薬', 'medicine', false, b), pk('着替え 3日分', 'clothes', true)];
  const tasks = [{ ...meta(tid), title: '北投温泉の個室を予約', due: day(0), done: false }, { ...meta(tid), title: 'オンラインチェックイン', due: day(-2), done: true }];
  const docs = [{ ...meta(tid), type: 'ticket', title: 'EVA航空 eチケット', attachmentIds: [], memo: '', pinned: true }, { ...meta(tid), type: 'insurance', title: '海外旅行保険 証券', attachmentIds: [], memo: '24時間サポート +81-3-0000-0000', pinned: false }];
  const journal = [{ ...meta(tid), date: day(-1), title: '到着の夜', text: '空港からMRTで中山へ。夜風が気持ちいい。', photoIds: [], placeName: '中山', favorite: true }];
  return { format: 'tabiori-trip', version: 1, exportedAt: new Date().toISOString(), trip: t, tables: { plans, flights, hotels, expenses, packing, tasks, docs, journal }, blobs: {} };
}

function honolulu() {
  const { tid, t } = trip({ cover: 5, trip: { name: 'ハワイ 夏休み', destination: 'ホノルル・アメリカ', countryCode: 'US', lat: 21.307, lng: -157.858, timezone: 'Pacific/Honolulu', startDate: day(24), endDate: day(30), localCurrency: 'USD', budget: 450000 } });
  const flights = [{ ...meta(tid), airline: 'JAL', flightNo: 'JL72', fromCode: 'HND', fromName: '羽田空港', depDate: day(24), depTime: '21:55', depTz: 'Asia/Tokyo', depTerminal: '第3ターミナル', toCode: 'HNL', toName: 'ダニエル・K・イノウエ国際空港', arrDate: day(24), arrTime: '10:05', arrTz: 'Pacific/Honolulu', arrTerminal: '', seat: '', bookingRef: '', baggage: '', price: 182000, currency: 'JPY', attachmentIds: [], memo: '', expenseId: null }];
  const expenses = [exp(tid, { title: '航空券', category: 'flight', amount: 182000, amountHome: 182000, date: day(-5), status: 'confirmed' })];
  return { format: 'tabiori-trip', version: 1, exportedAt: new Date().toISOString(), trip: t, tables: { flights, expenses, plans: [plan(tid, { date: day(25), title: 'ダイヤモンドヘッド', startTime: '07:00', endTime: '10:00', currency: 'USD', needsBooking: true })] }, blobs: {} };
}

function kyoto() {
  const { tid, t } = trip({ cover: 6, trip: { name: '京都 紅葉めぐり', destination: '京都・京都府', countryCode: 'JP', lat: 35.011, lng: 135.768, timezone: 'Asia/Tokyo', startDate: day(-40), endDate: day(-38), localCurrency: 'JPY', budget: 80000, rating: 5, review: '東福寺の紅葉が最高だった。' } });
  return { format: 'tabiori-trip', version: 1, exportedAt: new Date().toISOString(), trip: t, tables: { expenses: [exp(tid, { title: '新幹線', category: 'transport', amount: 28000, amountHome: 28000, date: day(-40) }), exp(tid, { title: '旅館', category: 'hotel', amount: 36000, amountHome: 36000, date: day(-40) })] }, blobs: {} };
}

module.exports = { bundles: () => [kyoto(), honolulu(), taipei()] };

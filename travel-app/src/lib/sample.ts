/**
 * サンプル旅行（ハワイ）。アプリの使い方を見てもらうための架空のデータ。
 * - 旅行には `_sample: 1`（端末だけの印）を付け、設定やホームからまとめて削除できる
 * - 予約番号・金額などはすべて架空（予約番号は「SAMPLE-」で始まる）
 * - 日付は追加した日を基準に「2週間後に出発する 5泊7日」として作る
 */
import { db } from './db';
import { blankDoc, blankExpense, blankFlight, blankHotel, blankPacking, blankPlan, blankTask, newTraveler } from './defaults';
import { uuid } from './ids';
import { deleteTrip, emitChange, purgeTripLocal } from './repo';
import { BUNDLE_FORMAT, writeBundle, type TripBundle } from './transfer';
import type { Meta, PackingCategory, Plan, Trip } from './types';

/** 端末ごとに「自動で入れたことがあるか」を覚える（削除したあとに勝手に戻さないため） */
const SEEDED_KEY = 'tabi-sample-seeded';
const TZ = 'Pacific/Honolulu';
const USD_JPY = 150;

function isoDay(offset: number, base = new Date()): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** ハワイのサンプル旅行のデータを作る（まだ保存しない） */
export function buildHawaiiSample(base = new Date(), startInDays = 14): TripBundle {
  const tripId = uuid();
  const now = Date.now();
  const meta = (): Meta => ({ id: uuid(), tripId, createdAt: now, updatedAt: now, updatedBy: 'サンプル', deleted: 0 });
  const day = (n: number) => isoDay(startInDays + n, base);
  const me = newTraveler('わたし', 0);
  const mate = newTraveler('あや', 1);

  const trip: Trip = {
    ...meta(),
    id: tripId,
    name: 'ハワイ 5泊7日（サンプル）',
    destination: 'ホノルル・アメリカ',
    countryCode: 'US',
    lat: 21.2793,
    lng: -157.8292,
    timezone: TZ,
    startDate: day(0),
    endDate: day(6),
    homeCurrency: 'JPY',
    localCurrency: 'USD',
    budget: 800000,
    categoryBudgets: { food: 90000, shopping: 70000, activity: 40000 },
    travelers: [me, mate],
    cover: { kind: 'gradient', value: 0 },
    moveMode: 'car',
    notes: 'これはサンプルの旅行です。設定 →「サンプル」からいつでも削除できます。',
    rating: 0,
    review: '',
  };

  let order = 0;
  const P = (d: number, o: Partial<Plan>) => ({ ...blankPlan(tripId, day(d), 'USD'), ...meta(), order: (order += 1000), ...o });
  const plans = [
    P(0, { type: 'free', title: 'ホテルに荷物を預ける', startTime: '11:30', endTime: '12:00', lat: 21.277, lng: -157.8337 }),
    P(0, { type: 'restaurant', title: 'ガーリックシュリンプでランチ', startTime: '12:30', endTime: '13:30', cost: 40 }),
    P(0, { title: 'ワイキキビーチを散歩', startTime: '15:00', endTime: '17:00', lat: 21.2766, lng: -157.8277 }),
    P(0, { type: 'restaurant', title: '到着の夜ディナー', startTime: '19:00', endTime: '20:30', needsBooking: true, booked: true, bookingRef: 'SAMPLE-R101', cost: 180, memo: '2名・窓側の席' }),
    P(1, { title: 'ダイヤモンドヘッド', startTime: '06:30', endTime: '09:30', lat: 21.262, lng: -157.806, needsBooking: true, booked: false, caution: '入園は事前予約制', cost: 10 }),
    P(1, { type: 'restaurant', title: 'パンケーキで朝食', startTime: '10:00', endTime: '11:00', cost: 45 }),
    P(1, { type: 'shopping', title: 'アラモアナセンター', startTime: '13:00', endTime: '17:00', lat: 21.2913, lng: -157.8435 }),
    P(2, { type: 'car', title: 'レンタカーを受け取る', startTime: '08:30', endTime: '09:00', needsBooking: true, booked: true, bookingRef: 'SAMPLE-C202' }),
    P(2, { title: 'ノースショア・ハレイワの町', startTime: '10:30', endTime: '12:00', lat: 21.5928, lng: -158.1034 }),
    P(2, { type: 'restaurant', title: 'シュリンプトラックでランチ', startTime: '12:00', endTime: '13:00', cost: 35 }),
    P(2, { title: 'ラニアケア・ビーチ（ウミガメ）', startTime: '14:00', endTime: '15:00', lat: 21.619, lng: -158.085, caution: 'ウミガメには近づきすぎない' }),
    P(3, { title: 'ハナウマ湾でシュノーケル', startTime: '08:00', endTime: '12:00', lat: 21.269, lng: -157.6938, needsBooking: true, booked: true, bookingRef: 'SAMPLE-H303', caution: '月・火曜は休み', cost: 50 }),
    P(3, { type: 'free', title: 'ホテルのプールでのんびり', startTime: '14:00', endTime: '17:00' }),
    P(3, { type: 'restaurant', title: 'サンセットディナー', startTime: '18:30', endTime: '20:30', needsBooking: true, cost: 220 }),
    P(4, { type: 'shopping', title: 'カカアコのウォールアート', startTime: '10:00', endTime: '12:00', lat: 21.2985, lng: -157.8606 }),
    P(4, { type: 'shopping', title: 'お土産を買う', startTime: '16:00', endTime: '17:30' }),
    P(5, { type: 'free', title: 'チェックアウト・空港へ', startTime: '10:00', endTime: '11:00' }),
  ];

  const flights = [
    { ...blankFlight(tripId, day(0), 'JPY'), ...meta(), airline: 'サンプル航空', flightNo: 'SA72', fromCode: 'HND', fromName: '羽田空港', depDate: day(0), depTime: '21:55', depTz: 'Asia/Tokyo', depTerminal: '第3ターミナル', toCode: 'HNL', toName: 'ホノルル空港', arrDate: day(0), arrTime: '10:05', arrTz: TZ, seat: '42A, 42B', bookingRef: 'SAMPLE-F1', baggage: '23kg × 2', price: 260000 },
    { ...blankFlight(tripId, day(5), 'JPY'), ...meta(), airline: 'サンプル航空', flightNo: 'SA71', fromCode: 'HNL', fromName: 'ホノルル空港', depDate: day(5), depTime: '13:00', depTz: TZ, toCode: 'HND', toName: '羽田空港', arrDate: day(6), arrTime: '17:20', arrTz: 'Asia/Tokyo', arrTerminal: '第3ターミナル', seat: '42A, 42B', bookingRef: 'SAMPLE-F1', baggage: '23kg × 2' },
  ];
  // 行き: 日本を夜に出て、日付変更線を越えて同じ日の朝にハワイに着く

  const hotels = [
    { ...blankHotel(tripId, day(0), day(5), 'JPY'), ...meta(), name: 'ワイキキのホテル（サンプル）', address: 'Kalia Road, Honolulu, HI 96815', lat: 21.277, lng: -157.8337, checkInTime: '15:00', checkOutTime: '11:00', bookingRef: 'SAMPLE-HT5', roomType: 'オーシャンビュー', price: 380000 },
  ];

  const E = (o: Partial<ReturnType<typeof blankExpense>>) => {
    const b = { ...blankExpense(tripId, day(0), 'USD', 'JPY'), ...meta(), rate: USD_JPY, rateSource: 'manual' as const, ...o };
    return { ...b, amountHome: Math.round(b.amount * b.rate) };
  };
  const expenses = [
    E({ title: '航空券（2名）', category: 'flight', amount: 260000, currency: 'JPY', rate: 1, rateSource: 'same', date: isoDay(-20, base), paidBy: me.id }),
    E({ title: 'ホテル 5泊', category: 'hotel', amount: 380000, currency: 'JPY', rate: 1, rateSource: 'same', date: isoDay(-20, base), paidBy: mate.id }),
    E({ title: 'ESTA（2名）', category: 'other', amount: 42, date: isoDay(-10, base), paidBy: me.id }),
    E({ title: 'レンタカー 1日', category: 'transport', amount: 95, date: day(2), status: 'planned', paid: false }),
    E({ title: 'ハナウマ湾 入場料', category: 'activity', amount: 50, date: day(3), status: 'planned', paid: false }),
    E({ title: '海外旅行保険', category: 'insurance', amount: 9800, currency: 'JPY', rate: 1, rateSource: 'same', date: isoDay(-5, base), paidBy: me.id }),
  ];

  const pk = (name: string, category: PackingCategory, checked = false, assignee: string | null = null) => ({ ...blankPacking(tripId), ...meta(), name, category, checked, assignee, order: (order += 1) });
  const packing = [
    pk('パスポート', 'passport', true, me.id),
    pk('パスポート', 'passport', true, mate.id),
    pk('ESTAの控え', 'ticket', true),
    pk('eチケット控え', 'ticket'),
    pk('クレジットカード', 'card', true),
    pk('現金（USドル）', 'wallet'),
    pk('モバイルバッテリー', 'charger'),
    pk('水着', 'clothes'),
    pk('日焼け止め', 'toiletries'),
    pk('サングラス', 'other'),
    pk('常備薬', 'medicine', false, mate.id),
  ];

  const tasks = [
    { ...blankTask(tripId), ...meta(), title: 'ESTAを申請する', due: isoDay(-10, base), done: true },
    { ...blankTask(tripId), ...meta(), title: 'ダイヤモンドヘッドの入園を予約', due: day(-7), done: false },
    { ...blankTask(tripId), ...meta(), title: 'サンセットディナーを予約', due: day(-3), done: false },
  ];

  const docs = [
    { ...blankDoc(tripId), ...meta(), type: 'ticket' as const, title: 'eチケット（サンプル）', pinned: true, memo: '予約番号 SAMPLE-F1' },
    { ...blankDoc(tripId), ...meta(), type: 'entry' as const, title: 'ESTA 認証（サンプル）', memo: '申請番号は架空です' },
    { ...blankDoc(tripId), ...meta(), type: 'insurance' as const, title: '海外旅行保険（サンプル）', memo: '24時間サポート（架空の番号）' },
  ];

  return {
    format: BUNDLE_FORMAT,
    version: 1,
    exportedAt: new Date(now).toISOString(),
    trip,
    tables: { plans, flights, hotels, expenses, packing, tasks, docs } as TripBundle['tables'],
    blobs: {},
  };
}

/** ハワイのサンプル旅行を追加して、旅行のIDを返す */
export async function addHawaiiSample(): Promise<string> {
  const id = await writeBundle(buildHawaiiSample(), 'copy', { _sample: 1, _dirty: 0 });
  emitChange(id);
  return id;
}

/** 端末にあるサンプル旅行（削除済みを除く） */
export async function listSampleTrips(): Promise<Trip[]> {
  return (await db.trips.toArray()).filter((t) => t._sample === 1 && t.deleted !== 1);
}

/** サンプル旅行をすべて削除する（自分で作った旅行には触れない）。削除した件数を返す */
export async function removeSamples(): Promise<number> {
  const trips = await listSampleTrips();
  for (const t of trips) {
    // 共有した場合は同期で削除を伝える。共有していなければ端末から完全に消す
    if (t._shared === 1) await deleteTrip(t.id);
    else await purgeTripLocal(t.id);
    emitChange(t.id);
  }
  markSeeded();
  return trips.length;
}

function markSeeded() {
  try {
    localStorage.setItem(SEEDED_KEY, '1');
  } catch {
    /* 保存できない環境では何もしない */
  }
}

/**
 * この端末で一度だけ、サンプル旅行を自動で入れる。
 * 削除したあとは戻さない。自動テスト（navigator.webdriver）では入れない。
 */
export async function seedSampleOnce(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.webdriver) return false;
    if (localStorage.getItem(SEEDED_KEY)) return false;
    markSeeded();
    if ((await listSampleTrips()).length) return false;
    await addHawaiiSample();
    return true;
  } catch {
    return false;
  }
}

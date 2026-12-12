/**
 * 連携用の書き出し（オープンなJSON形式 "tabi.trip/1"）。
 * 外部のAIエージェント・旅行サービス（MUSEなど）が読み込みやすいように:
 * - 画面の表示用ではなく、項目ごとに独立したデータ（id・種類・日時・金額・出どころ）として出力
 * - 日時は現地日付・時刻・タイムゾーンに加えて UTC の ISO 8601 も出力
 * - 資料から取り込んだ項目は元資料（documents[].id）とページに紐づけ
 * - パスポート等の暗号化保管庫の内容・ファイル本体は含めない
 * 形式の説明: travel-app/docs/export-format.md
 */
import { db } from './db';
import { isValidDate, isValidTime, zonedToUtc } from './dates';
import { listByTrip } from './repo';
import type { Expense, Flight, Hotel, Plan, Provenance, Task, TravelDoc, Trip } from './types';

export const OPEN_FORMAT = 'tabi.trip';
export const OPEN_VERSION = 1;

function utc(date: string, time: string, tz: string): string | null {
  if (!isValidDate(date) || !tz) return null;
  try {
    return new Date(zonedToUtc(date, isValidTime(time) ? time : '00:00', tz)).toISOString();
  } catch {
    return null;
  }
}
const money = (amount: number | null | undefined, currency: string) => (amount !== null && amount !== undefined && amount > 0 ? { amount, currency } : null);
const source = (s: Provenance | undefined) => (s ? { documentId: s.docId, page: s.page, confidence: s.confidence, unverifiedFields: s.unverified } : null);

export function flightOut(f: Flight) {
  return {
    id: f.id,
    type: 'flight' as const,
    airline: f.airline,
    flightNumber: f.flightNo,
    departure: { airport: f.fromCode, name: f.fromName, date: f.depDate, time: f.depTime, timezone: f.depTz, terminal: f.depTerminal, utc: utc(f.depDate, f.depTime, f.depTz) },
    arrival: { airport: f.toCode, name: f.toName, date: f.arrDate, time: f.arrTime, timezone: f.arrTz, terminal: f.arrTerminal, utc: utc(f.arrDate, f.arrTime, f.arrTz) },
    seat: f.seat,
    cabin: f.cabin ?? '',
    baggage: f.baggage,
    checkin: f.checkin ?? '',
    bookingRef: f.bookingRef,
    price: money(f.price, f.currency),
    notes: f.memo,
    attachmentIds: f.attachmentIds,
    source: source(f.src),
    updatedAt: new Date(f.updatedAt).toISOString(),
  };
}

export function stayOut(h: Hotel, tz: string) {
  return {
    id: h.id,
    type: 'stay' as const,
    name: h.name,
    address: h.address,
    location: h.lat !== null && h.lng !== null ? { lat: h.lat, lng: h.lng } : null,
    checkIn: { date: h.checkInDate, time: h.checkInTime, utc: utc(h.checkInDate, h.checkInTime, tz) },
    checkOut: { date: h.checkOutDate, time: h.checkOutTime, utc: utc(h.checkOutDate, h.checkOutTime, tz) },
    timezone: tz,
    guests: h.guests ?? null,
    roomType: h.roomType,
    bookingRef: h.bookingRef,
    price: money(h.price, h.currency),
    paymentStatus: h.payment || null,
    specialRequests: h.requests ?? '',
    phone: h.phone,
    url: h.url,
    notes: h.memo,
    attachmentIds: h.attachmentIds,
    source: source(h.src),
    updatedAt: new Date(h.updatedAt).toISOString(),
  };
}

export function activityOut(p: Plan, tz: string) {
  return {
    id: p.id,
    type: 'activity' as const,
    category: p.type,
    title: p.title,
    date: p.date || null,
    startTime: p.startTime || null,
    endTime: p.endTime || null,
    startUtc: p.date && p.startTime ? utc(p.date, p.startTime, tz) : null,
    durationMinutes: p.durationMin,
    timezone: tz,
    address: p.address,
    location: p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng } : null,
    openingHours: p.hours ?? '',
    partySize: p.partySize ?? null,
    reservation: { required: p.needsBooking, booked: p.booked, bookingRef: p.bookingRef },
    price: money(p.cost, p.currency),
    url: p.url,
    notes: [p.memo, p.caution].filter(Boolean).join('\n'),
    visited: p.visited,
    favorite: p.favorite,
    source: source(p.src),
    updatedAt: new Date(p.updatedAt).toISOString(),
  };
}

export function paymentOut(e: Expense) {
  return {
    id: e.id,
    type: 'payment' as const,
    title: e.title,
    category: e.category,
    amount: e.amount,
    currency: e.currency,
    amountHome: e.amountHome,
    rate: e.rate,
    date: e.date || null,
    status: e.paid ? 'paid' : e.status === 'planned' ? 'planned' : 'unpaid',
    linkedTo: e.source ? { type: e.source.kind === 'plan' ? 'activity' : e.source.kind === 'hotel' ? 'stay' : 'flight', id: e.source.id } : null,
    notes: e.memo,
    source: source(e.src),
    updatedAt: new Date(e.updatedAt).toISOString(),
  };
}

export function todoOut(t: Task) {
  return { id: t.id, type: 'todo' as const, title: t.title, due: t.due || null, done: t.done, source: source(t.src), updatedAt: new Date(t.updatedAt).toISOString() };
}

export function documentOut(d: TravelDoc, files: Map<string, { name: string; mime: string; size: number }>) {
  return {
    id: d.id,
    type: 'document' as const,
    documentType: d.type,
    title: d.title,
    files: d.attachmentIds.map((id) => ({ id, ...(files.get(id) ?? { name: '', mime: '', size: 0 }) })),
    imported: d.imported
      ? {
          fileName: d.imported.fileName,
          sha256: d.imported.hash,
          pages: d.imported.pages,
          method: d.imported.method,
          importedAt: new Date(d.imported.importedAt).toISOString(),
          summary: d.imported.summary,
          records: d.imported.records.map((r) => ({ type: ({ flights: 'flight', hotels: 'stay', plans: 'activity', expenses: 'payment', tasks: 'todo' } as Record<string, string>)[r.table] ?? r.table, id: r.id })),
        }
      : null,
    notes: d.memo,
  };
}

export function tripOut(t: Trip) {
  return {
    id: t.id,
    name: t.name,
    destination: t.destination,
    countryCode: t.countryCode,
    location: t.lat !== null && t.lng !== null ? { lat: t.lat, lng: t.lng } : null,
    timezone: t.timezone,
    startDate: t.startDate,
    endDate: t.endDate,
    travelers: t.travelers.map((x) => ({ id: x.id, name: x.name })),
    homeCurrency: t.homeCurrency,
    localCurrency: t.localCurrency,
    budget: money(t.budget, t.homeCurrency),
    notes: t.notes,
  };
}

/** 旅行1件を連携用JSONにする */
export async function buildOpenExport(tripId: string) {
  const trip = await db.trips.get(tripId);
  if (!trip) throw new Error('旅行が見つかりません');
  const [flights, hotels, plans, expenses, tasks, packing, docs, atts] = await Promise.all([
    listByTrip('flights', tripId),
    listByTrip('hotels', tripId),
    listByTrip('plans', tripId),
    listByTrip('expenses', tripId),
    listByTrip('tasks', tripId),
    listByTrip('packing', tripId),
    listByTrip('docs', tripId),
    listByTrip('attachments', tripId),
  ]);
  const files = new Map(atts.map((a) => [a.id, { name: a.name, mime: a.mime, size: a.size }]));
  return {
    format: OPEN_FORMAT,
    version: OPEN_VERSION,
    exportedAt: new Date().toISOString(),
    generator: 'タビ',
    trip: tripOut(trip),
    flights: flights.map(flightOut),
    stays: hotels.map((h) => stayOut(h, trip.timezone)),
    activities: plans.map((p) => activityOut(p, trip.timezone)),
    payments: expenses.map(paymentOut),
    todos: tasks.map(todoOut),
    packing: packing.filter((i) => i.list !== 'souvenir').map((i) => ({ id: i.id, type: 'packing' as const, name: i.name, category: i.category, quantity: i.qty, checked: i.checked })),
    souvenirs: packing.filter((i) => i.list === 'souvenir').map((i) => ({ id: i.id, type: 'souvenir' as const, name: i.name, forWhom: i.forWhom ?? '', budget: money(i.price ?? null, trip.localCurrency), bought: i.checked })),
    documents: docs.map((d) => documentOut(d, files)),
  };
}

export async function exportOpenJson(tripId: string): Promise<Blob> {
  return new Blob([JSON.stringify(await buildOpenExport(tripId), null, 2)], { type: 'application/json' });
}

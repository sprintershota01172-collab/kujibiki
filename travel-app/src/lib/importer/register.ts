/**
 * 確認済みの候補を一括登録する。
 * - 元ファイルは「書類」に原本として保存し、取り込み記録（ハッシュ・登録したレコード）を残す
 * - 各レコードに出どころ（書類・ページ・要確認の項目）を記録する
 * - 料金は予算（支出）に連動させる
 */
import { db } from '../db';
import { blankExpense, blankFlight, blankHotel, blankPlan, blankTask, blankTrip } from '../defaults';
import { addAttachment } from '../files';
import { uuid } from '../ids';
import { resolveRate, syncLinkedExpense } from '../linkedExpense';
import { actor, createRecord, listByTrip, updateRecord } from '../repo';
import { orderForInsert } from '../schedule';
import type { DocType, ID, Plan, Provenance, SyncTable, Trip } from '../types';
import { todayIn } from '../dates';
import type { Candidate, Target, TripInfo } from './normalize';

export interface ImportFile {
  file: File;
  hash: string;
  pages: number | null;
  method: 'ai' | 'text';
  summary: string;
  docType: DocType;
}

export interface RegisterResult {
  tripId: ID;
  importId: string;
  counts: Partial<Record<Target, number>>;
  docIds: ID[];
}

const DOC_TYPE_OF: Record<string, DocType> = { itinerary: 'agency', quote: 'agency', flight: 'ticket', hotel: 'hotel', insurance: 'insurance', restaurant: 'other', activity: 'ticket', receipt: 'other', other: 'other' };
export function docTypeOf(documentType: string): DocType {
  return DOC_TYPE_OF[documentType] ?? 'other';
}

/** 既存の旅行に、同じファイルの取り込み記録があるか */
export async function findImported(tripId: ID | null, hash: string): Promise<{ tripId: ID; docTitle: string; at: number } | null> {
  const docs = tripId ? await listByTrip('docs', tripId) : (await db.docs.toArray()).filter((d) => d.deleted !== 1);
  const hit = docs.find((d) => d.imported?.hash === hash);
  return hit ? { tripId: hit.tripId, docTitle: hit.title, at: hit.imported!.importedAt } : null;
}

async function createTripFromInfo(info: TripInfo, cands: Candidate[], fallbackName: string): Promise<Trip> {
  const me = await actor();
  const base = blankTrip(me);
  const id = uuid();
  const flightTo = cands.find((c) => c.target === 'flights' && c.selected)?.fields.arrTz as string | undefined;
  const foreign = cands.map((c) => c.money?.currency ?? (c.target === 'expenses' ? (c.fields.currency as string) : '')).find((cur) => cur && cur !== 'JPY');
  const today = todayIn(base.timezone);
  const notes = [info.notes, info.travelers ? `人数: ${info.travelers}人` : '', info.totalCost ? `旅行代金: ${info.currency || ''} ${info.totalCost.toLocaleString()}` : '', info.paid ? `支払い済み: ${info.paid.toLocaleString()}` : '', info.balance ? `残金: ${info.balance.toLocaleString()}${info.balanceDue ? `（期限 ${info.balanceDue}）` : ''}` : '']
    .filter(Boolean)
    .join('\n');
  return createRecord('trips', {
    ...base,
    id,
    tripId: id,
    name: (info.destination ? `${info.destination}の旅` : fallbackName.replace(/\.\w+$/, '')).slice(0, 60),
    destination: info.destination,
    timezone: flightTo && flightTo !== 'Asia/Tokyo' ? flightTo : base.timezone,
    startDate: info.startDate || today,
    endDate: info.endDate || info.startDate || today,
    localCurrency: foreign ?? 'JPY',
    budget: info.budget && (!info.currency || info.currency === 'JPY') ? info.budget : 0,
    notes,
  });
}

export async function registerAll(input: { tripId: ID | null; files: ImportFile[]; candidates: Candidate[]; info: TripInfo; applyTripInfo: boolean }): Promise<RegisterResult> {
  const importId = uuid();
  const selected = input.candidates.filter((c) => c.selected && c.target !== 'note');
  let trip: Trip | undefined = input.tripId ? await db.trips.get(input.tripId) : undefined;
  if (!trip) trip = await createTripFromInfo(input.info, selected, input.files[0]?.file.name ?? '読み込んだ旅行');
  const tripId = trip.id;

  // 1) 原本を書類として保存
  const docs: { id: ID; attId: ID; records: { table: SyncTable; id: ID }[] }[] = [];
  for (const [i, f] of input.files.entries()) {
    const att = await addAttachment(tripId, f.file);
    const notes = input.candidates.filter((c) => c.fileIndex === i && c.target === 'note' && c.selected !== false).map((c) => String(c.fields.text ?? '')).filter(Boolean);
    const doc = await createRecord('docs', {
      tripId,
      type: f.docType,
      title: (f.summary || f.file.name).slice(0, 80),
      attachmentIds: [att.id],
      memo: [`読み込んだファイル: ${f.file.name}`, ...notes].join('\n').slice(0, 4000),
      pinned: false,
      imported: { importId, hash: f.hash, fileName: f.file.name.slice(0, 120), pages: f.pages, importedAt: Date.now(), method: f.method, summary: f.summary.slice(0, 200), records: [] },
    });
    docs.push({ id: doc.id, attId: att.id, records: [] });
  }

  // 2) 各レコードを登録
  const counts: Partial<Record<Target, number>> = {};
  const plans: Plan[] = await listByTrip('plans', tripId);
  for (const c of selected) {
    const d = docs[c.fileIndex] ?? docs[0];
    const src: Provenance = { docId: d.id, page: c.page, importId, confidence: c.confidence, unverified: c.unverified };
    const f = c.fields;
    let rec: { id: ID } | null = null;
    if (c.target === 'flights') {
      const cur = c.money?.currency ?? trip.homeCurrency;
      const fl = await createRecord('flights', { ...blankFlight(tripId, String(f.depDate ?? ''), cur), ...f, price: c.money?.amount ?? null, currency: cur, attachmentIds: [d.attId], src } as never);
      if (c.money) {
        const eid = await syncLinkedExpense(trip, { kind: 'flight', id: fl.id }, null, { title: `航空券 ${fl.flightNo}`.trim(), category: 'flight', amount: c.money.amount, currency: cur, date: fl.depDate, confirmed: true });
        if (eid) {
          await updateRecord('flights', fl.id, { expenseId: eid });
          if (c.money.paid) await updateRecord('expenses', eid, { paid: true, status: 'confirmed' });
        }
      }
      rec = fl;
    } else if (c.target === 'hotels') {
      const cur = c.money?.currency ?? trip.localCurrency;
      const base = blankHotel(tripId, '', '', cur);
      const h = await createRecord('hotels', {
        ...base,
        ...f,
        checkInTime: (f.checkInTime as string) || base.checkInTime,
        checkOutTime: (f.checkOutTime as string) || base.checkOutTime,
        price: c.money?.amount ?? null,
        currency: cur,
        attachmentIds: [d.attId],
        src: { ...src, unverified: [...src.unverified, ...(!f.checkInTime ? ['checkInTime'] : []), ...(!f.checkOutTime ? ['checkOutTime'] : [])] },
      } as never);
      if (c.money) {
        const eid = await syncLinkedExpense(trip, { kind: 'hotel', id: h.id }, null, { title: `宿泊 ${h.name}`.trim(), category: 'hotel', amount: c.money.amount, currency: cur, date: h.checkInDate, confirmed: true });
        if (eid) {
          await updateRecord('hotels', h.id, { expenseId: eid });
          if (c.money.paid || f.payment === 'paid') await updateRecord('expenses', eid, { paid: true, status: 'confirmed' });
        }
      }
      rec = h;
    } else if (c.target === 'plans') {
      const date = String(f.date ?? '');
      const cur = c.money?.currency ?? trip.localCurrency;
      const p = await createRecord('plans', {
        ...blankPlan(tripId, date, cur),
        ...f,
        cost: c.money?.amount ?? null,
        currency: cur,
        order: orderForInsert(plans.filter((x) => x.date === date), String(f.startTime ?? '')),
        src,
      } as never);
      plans.push(p);
      if (c.money) {
        const eid = await syncLinkedExpense(trip, { kind: 'plan', id: p.id }, null, { title: p.title, category: p.type === 'restaurant' ? 'food' : p.type === 'train' || p.type === 'bus' || p.type === 'car' ? 'transport' : 'activity', amount: c.money.amount, currency: cur, date: p.date || trip.startDate, confirmed: p.booked });
        if (eid) {
          await updateRecord('plans', p.id, { expenseId: eid });
          if (c.money.paid) await updateRecord('expenses', eid, { paid: true, status: 'confirmed' });
        }
      }
      rec = p;
    } else if (c.target === 'expenses') {
      const cur = String(f.currency || trip.homeCurrency);
      const rate = await resolveRate(cur, trip.homeCurrency);
      const amount = Number(f.amount) || 0;
      rec = await createRecord('expenses', {
        ...blankExpense(tripId, String(f.date || trip.startDate), cur, trip.homeCurrency),
        ...f,
        date: String(f.date || trip.startDate),
        currency: cur,
        ...rate,
        amountHome: Math.round(amount * rate.rate * 100) / 100,
        src,
      } as never);
    } else if (c.target === 'tasks') {
      rec = await createRecord('tasks', { ...blankTask(tripId), ...f, src } as never);
    }
    if (rec) {
      d.records.push({ table: c.target as SyncTable, id: rec.id });
      counts[c.target] = (counts[c.target] ?? 0) + 1;
    }
  }

  // 3) 取り込み記録に登録したレコードを書き込む（書類 ⇄ 抽出データの紐づけ）
  for (const d of docs) {
    const doc = await db.docs.get(d.id);
    if (doc?.imported) await updateRecord('docs', d.id, { imported: { ...doc.imported, records: d.records } });
  }

  // 4) 旅行全体の情報（既存の旅行では空欄だけ埋める・メモは追記）
  if (input.tripId && input.applyTripInfo) {
    const t = (await db.trips.get(tripId))!;
    const patch: Partial<Trip> = {};
    if (!t.destination && input.info.destination) patch.destination = input.info.destination;
    if (!t.budget && input.info.budget && (!input.info.currency || input.info.currency === t.homeCurrency)) patch.budget = input.info.budget;
    const add = [input.info.notes, input.info.totalCost ? `旅行代金: ${input.info.currency || ''} ${input.info.totalCost.toLocaleString()}` : '', input.info.paid ? `支払い済み: ${input.info.paid.toLocaleString()}` : '', input.info.balance ? `残金: ${input.info.balance.toLocaleString()}${input.info.balanceDue ? `（期限 ${input.info.balanceDue}）` : ''}` : '']
      .filter((x) => x && !t.notes.includes(x))
      .join('\n');
    if (add) patch.notes = [t.notes, `【資料より】\n${add}`].filter(Boolean).join('\n').slice(0, 4000);
    if (Object.keys(patch).length) await updateRecord('trips', tripId, patch);
  }

  return { tripId, importId, counts, docIds: docs.map((d) => d.id) };
}

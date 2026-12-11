/** 予定・フライト・ホテルの料金を予算（支出）に連動させる */
import { getRates, rateToHome } from './currency';
import { db } from './db';
import { createRecord, removeRecord, updateRecord } from './repo';
import type { Expense, ExpenseCategory, ID, Trip } from './types';

export async function resolveRate(currency: string, home: string): Promise<Pick<Expense, 'rate' | 'rateSource' | 'rateFetchedAt'>> {
  if (currency === home) return { rate: 1, rateSource: 'same', rateFetchedAt: null };
  const r = await getRates(home).catch(() => null);
  const rate = r ? rateToHome(r.table, currency) : null;
  if (rate) return { rate, rateSource: 'api', rateFetchedAt: r!.table.fetchedAt };
  return { rate: 0, rateSource: 'manual', rateFetchedAt: null };
}

/**
 * 料金が入力されていれば支出（予定支出）を作成・更新し、IDを返す。
 * 料金が空なら連動している支出を削除して null を返す。
 */
export async function syncLinkedExpense(
  trip: Trip,
  source: { kind: 'plan' | 'flight' | 'hotel'; id: ID },
  existingId: ID | null,
  v: { title: string; category: ExpenseCategory; amount: number | null; currency: string; date: string; confirmed?: boolean },
): Promise<ID | null> {
  const existing = existingId ? await db.expenses.get(existingId) : undefined;
  if (v.amount === null || !(v.amount > 0)) {
    if (existing && existing.deleted !== 1) await removeRecord('expenses', existing.id);
    return null;
  }
  const sameMoney = existing && existing.deleted !== 1 && existing.currency === v.currency && existing.rate > 0;
  const rateInfo = sameMoney ? { rate: existing!.rate, rateSource: existing!.rateSource, rateFetchedAt: existing!.rateFetchedAt } : await resolveRate(v.currency, trip.homeCurrency);
  const fields = {
    title: v.title,
    category: v.category,
    amount: v.amount,
    currency: v.currency,
    ...rateInfo,
    amountHome: Math.round(v.amount * rateInfo.rate * 100) / 100,
    date: v.date,
    source,
  };
  if (existing && existing.deleted !== 1) {
    await updateRecord('expenses', existing.id, fields);
    return existing.id;
  }
  const e = await createRecord('expenses', {
    tripId: trip.id,
    ...fields,
    status: v.confirmed ? 'confirmed' : 'planned',
    paid: false,
    paidBy: null,
    splitWith: [],
    receiptIds: [],
    memo: '',
  });
  return e.id;
}

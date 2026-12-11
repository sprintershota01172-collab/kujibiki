import type { Expense, ExpenseCategory, ID, Traveler } from './types';

export interface BudgetSummary {
  budget: number;
  confirmed: number;
  planned: number;
  unpaid: number;
  remaining: number; // 予算 - 確定 - 予定
  byCategory: Record<string, { confirmed: number; planned: number }>;
}

export function summarize(expenses: Expense[], budget: number): BudgetSummary {
  const byCategory: Record<string, { confirmed: number; planned: number }> = {};
  let confirmed = 0;
  let planned = 0;
  let unpaid = 0;
  for (const e of expenses) {
    const v = Number.isFinite(e.amountHome) ? e.amountHome : 0;
    const c = (byCategory[e.category] ??= { confirmed: 0, planned: 0 });
    if (e.status === 'confirmed') {
      confirmed += v;
      c.confirmed += v;
    } else {
      planned += v;
      c.planned += v;
    }
    if (!e.paid) unpaid += v;
  }
  return { budget, confirmed, planned, unpaid, remaining: budget - confirmed - planned, byCategory };
}

export function categoryTotal(s: BudgetSummary, c: ExpenseCategory) {
  const v = s.byCategory[c];
  return v ? v.confirmed + v.planned : 0;
}

/** 円単位などに丸める（小数点以下の誤差を避ける） */
export function round(v: number, digits = 0) {
  const p = 10 ** digits;
  return Math.round(v * p) / p;
}

export interface Balance {
  travelerId: ID;
  paid: number;
  owed: number;
  net: number; // + なら受け取る側
}
export interface Transfer {
  from: ID;
  to: ID;
  amount: number;
}

/**
 * 割り勘精算。支払済みかつ支払者が設定された支出を対象に、
 * splitWith（空なら全員）で均等に負担を割り振る。
 */
export function settle(expenses: Expense[], travelers: Traveler[]): { balances: Balance[]; transfers: Transfer[]; excluded: number } {
  const ids = travelers.map((t) => t.id);
  const bal = new Map<ID, Balance>(ids.map((id) => [id, { travelerId: id, paid: 0, owed: 0, net: 0 }]));
  let excluded = 0;
  for (const e of expenses) {
    if (!e.paid || !e.paidBy || !bal.has(e.paidBy)) {
      if (e.paid) excluded++;
      continue;
    }
    const amount = e.amountHome;
    const among = (e.splitWith.length ? e.splitWith : ids).filter((id) => bal.has(id));
    if (among.length === 0) continue;
    bal.get(e.paidBy)!.paid += amount;
    const share = amount / among.length;
    for (const id of among) bal.get(id)!.owed += share;
  }
  const balances = [...bal.values()].map((b) => ({ ...b, paid: round(b.paid), owed: round(b.owed), net: round(b.paid - b.owed) }));

  // 最小に近い送金回数で精算（債権者・債務者を金額の大きい順に貪欲にマッチング）
  const creditors = balances.filter((b) => b.net > 0).map((b) => ({ id: b.travelerId, v: b.net })).sort((a, b) => b.v - a.v);
  const debtors = balances.filter((b) => b.net < 0).map((b) => ({ id: b.travelerId, v: -b.net })).sort((a, b) => b.v - a.v);
  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(debtors[i].v, creditors[j].v);
    if (amt >= 1) transfers.push({ from: debtors[i].id, to: creditors[j].id, amount: round(amt) });
    debtors[i].v -= amt;
    creditors[j].v -= amt;
    if (debtors[i].v < 0.5) i++;
    if (creditors[j].v < 0.5) j++;
  }
  return { balances, transfers, excluded };
}

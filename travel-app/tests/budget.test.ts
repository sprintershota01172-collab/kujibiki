import { describe, expect, it } from 'vitest';
import { settle, summarize } from '../src/lib/budget';
import { blankExpense } from '../src/lib/defaults';
import type { Expense } from '../src/lib/types';
import { meta } from './helpers';

const ex = (p: Partial<Expense>): Expense => ({ ...blankExpense('t1', '2026-12-20', 'JPY', 'JPY'), ...meta('t1'), ...p });
const people = [
  { id: 'a', name: 'A', color: '#000' },
  { id: 'b', name: 'B', color: '#000' },
  { id: 'c', name: 'C', color: '#000' },
];

describe('budget', () => {
  it('summarizes planned and confirmed amounts', () => {
    const s = summarize([ex({ amountHome: 1000, status: 'confirmed', paid: true }), ex({ amountHome: 500, status: 'planned', paid: false })], 10000);
    expect(s).toMatchObject({ confirmed: 1000, planned: 500, unpaid: 500, remaining: 8500 });
  });
  it('settles split expenses with minimal transfers', () => {
    const r = settle(
      [
        ex({ amountHome: 9000, paid: true, paidBy: 'a', splitWith: [] }),
        ex({ amountHome: 3000, paid: true, paidBy: 'b', splitWith: ['b', 'c'] }),
        ex({ amountHome: 500, paid: true, paidBy: null }),
      ],
      people,
    );
    // A: 支払9000 負担3000 → +6000 / B: 支払3000 負担3000+1500 → -1500 / C: 負担3000+1500 → -4500
    expect(r.balances.find((b) => b.travelerId === 'a')!.net).toBe(6000);
    expect(r.transfers).toEqual([
      { from: 'c', to: 'a', amount: 4500 },
      { from: 'b', to: 'a', amount: 1500 },
    ]);
    expect(r.excluded).toBe(1);
  });
});

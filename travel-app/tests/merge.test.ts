import { describe, expect, it } from 'vitest';
import { merge3 } from '../src/lib/sync/merge';

describe('3-way merge', () => {
  const base = { title: '観光', memo: '', cost: 100, deleted: 0 };
  it('takes non-overlapping changes from both sides', () => {
    const r = merge3(base, { ...base, title: '台北101' }, { ...base, memo: '予約済み' });
    expect(r.merged).toMatchObject({ title: '台北101', memo: '予約済み', cost: 100 });
    expect(r.conflicts).toEqual([]);
  });
  it('keeps local value and records the other one when both edited the same field', () => {
    const r = merge3(base, { ...base, cost: 200 }, { ...base, cost: 300 });
    expect(r.merged.cost).toBe(200);
    expect(r.conflicts).toEqual([{ field: 'cost', mine: 200, theirs: 300 }]);
  });
  it('does not delete a record the local user edited after a remote delete', () => {
    const r = merge3(base, { ...base, memo: '大事なメモ' }, { ...base, deleted: 1 });
    expect(r.merged.deleted).toBe(0);
    expect(r.deleteConflict).toBe('remote-deleted');
  });
  it('applies remote delete when local made no changes', () => {
    const r = merge3(base, { ...base }, { ...base, deleted: 1 });
    expect(r.merged.deleted).toBe(1);
    expect(r.deleteConflict).toBeNull();
  });
  it('does not apply local delete when remote edited', () => {
    const r = merge3(base, { ...base, deleted: 1 }, { ...base, title: '変更' });
    expect(r.merged.deleted).toBe(0);
    expect(r.deleteConflict).toBe('local-deleted');
  });
});

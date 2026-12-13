/** 3-wayマージ。どちらの変更も失わないよう、衝突したフィールドは記録して返す。 */

export const META_KEYS = new Set(['id', 'tripId', 'createdAt', 'updatedAt', 'updatedBy', '_dirty', '_ver', '_base', '_shared', '_role', '_lastRev', '_uploaded', '_sample']);

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => deepEqual(x, bb[i]));
  }
  const ka = Object.keys(a as object).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b as object).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export interface FieldConflict {
  field: string;
  mine: unknown;
  theirs: unknown;
}

export interface MergeResult {
  merged: Record<string, unknown>;
  conflicts: FieldConflict[];
  /** 削除と編集が衝突した */
  deleteConflict: null | 'remote-deleted' | 'local-deleted';
}

/**
 * @param base 前回同期時のサーバー側データ（なければ null）
 * @param mine ローカルの現在データ
 * @param theirs サーバーの現在データ
 * 方針: 片方だけが変えたフィールドはその変更を採用。両方が別の値に変えたフィールドは
 * ローカル（いま操作している人の最新の意図）を採用し、サーバー側の値を競合ログに残す。
 * 削除と編集が衝突したら「削除しない」（データを勝手に消さない）。
 */
export function merge3(base: Record<string, unknown> | null, mine: Record<string, unknown>, theirs: Record<string, unknown>): MergeResult {
  const b = base ?? {};
  const merged: Record<string, unknown> = { ...theirs };
  const conflicts: FieldConflict[] = [];
  const keys = new Set([...Object.keys(mine), ...Object.keys(theirs)]);
  for (const k of keys) {
    if (META_KEYS.has(k) || k === 'deleted') continue;
    const m = mine[k];
    const t = theirs[k];
    if (deepEqual(m, t)) {
      merged[k] = m;
      continue;
    }
    const mineChanged = !deepEqual(m, b[k]);
    const theirsChanged = !deepEqual(t, b[k]);
    if (mineChanged && !theirsChanged) merged[k] = m;
    else if (!mineChanged && theirsChanged) merged[k] = t;
    else if (!mineChanged && !theirsChanged) merged[k] = t;
    else {
      merged[k] = m;
      conflicts.push({ field: k, mine: m, theirs: t });
    }
  }

  const md = mine.deleted === 1;
  const td = theirs.deleted === 1;
  const bd = b.deleted === 1;
  let deleteConflict: MergeResult['deleteConflict'] = null;
  const contentChanged = (x: Record<string, unknown>) => [...keys].some((k) => !META_KEYS.has(k) && k !== 'deleted' && !deepEqual(x[k], b[k]));
  if (md === td) merged.deleted = md ? 1 : 0;
  else if (td && !bd) {
    // 相手が削除、自分は未削除: 自分が内容を編集していたら残す
    if (contentChanged(mine)) {
      merged.deleted = 0;
      deleteConflict = 'remote-deleted';
    } else merged.deleted = 1;
  } else if (md && !bd) {
    // 自分が削除、相手は未削除: 相手が編集していたら残す
    if (contentChanged(theirs)) {
      merged.deleted = 0;
      deleteConflict = 'local-deleted';
    } else merged.deleted = 1;
  } else {
    // 基準時点で削除済みだったものを片方が復元した → 復元を採用
    merged.deleted = 0;
  }
  return { merged, conflicts, deleteConflict };
}

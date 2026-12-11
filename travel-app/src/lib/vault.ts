/** 暗号化保管庫（端末内のみ・同期しない）。鍵はメモリにだけ保持し、一定時間で自動ロック */
import { createVaultHeader, decryptBytes, decryptJson, encryptBytes, encryptJson, unlockVault, type VaultHeader } from './crypto';
import { db, getKV, setKV } from './db';
import { uuid } from './ids';
import type { ID, VaultEntry } from './types';

const AUTO_LOCK_MS = 5 * 60 * 1000;
let key: CryptoKey | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const subs = new Set<() => void>();
let ver = 0;
const notify = () => {
  ver++;
  subs.forEach((f) => f());
};
export const vaultStore = {
  subscribe(f: () => void) {
    subs.add(f);
    return () => subs.delete(f);
  },
  version: () => ver,
};

export function isUnlocked() {
  return key !== null;
}
function touch() {
  clearTimeout(timer);
  timer = setTimeout(lock, AUTO_LOCK_MS);
}
export function lock() {
  key = null;
  clearTimeout(timer);
  notify();
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') lock();
  });
}

export async function hasVault(): Promise<boolean> {
  return !!(await getKV<VaultHeader | null>('vaultHeader', null));
}

export async function setupVault(pin: string): Promise<void> {
  if (await hasVault()) throw new Error('すでに設定されています');
  const { header, key: k } = await createVaultHeader(pin);
  await setKV('vaultHeader', header);
  key = k;
  touch();
  notify();
}

export async function unlock(pin: string): Promise<boolean> {
  const header = await getKV<VaultHeader | null>('vaultHeader', null);
  if (!header) return false;
  const k = await unlockVault(header, pin);
  if (!k) return false;
  key = k;
  touch();
  notify();
  return true;
}

/** PINを忘れた場合: 暗号化データをすべて削除して初期化 */
export async function resetVault(): Promise<void> {
  await db.vault.clear();
  await setKV('vaultHeader', null);
  lock();
}

function need(): CryptoKey {
  if (!key) throw new Error('ロックされています');
  touch();
  return key;
}

export type VaultFields = Record<string, string>;

export async function saveEntry(e: { id?: ID; tripId: ID | null; kind: VaultEntry['kind']; label: string; fields: VaultFields; file?: Blob | null; keepFile?: boolean }): Promise<ID> {
  const k = need();
  const { iv, ct } = await encryptJson(k, e.fields);
  const existing = e.id ? await db.vault.get(e.id) : undefined;
  let fileIv = existing?.fileIv ?? null;
  let fileCt = existing?.fileCt ?? null;
  let fileMime = existing?.fileMime ?? null;
  if (e.file) {
    const enc = await encryptBytes(k, new Uint8Array(await e.file.arrayBuffer()));
    fileIv = enc.iv;
    fileCt = new Blob([enc.ct]);
    fileMime = e.file.type;
  } else if (!e.keepFile) {
    fileIv = null;
    fileCt = null;
    fileMime = null;
  }
  const id = e.id ?? uuid();
  const now = Date.now();
  await db.vault.put({ id, tripId: e.tripId, kind: e.kind, label: e.label.slice(0, 60), iv, ct, fileIv, fileCt, fileMime, createdAt: existing?.createdAt ?? now, updatedAt: now });
  return id;
}

export async function readEntry(id: ID): Promise<{ entry: VaultEntry; fields: VaultFields }> {
  const k = need();
  const entry = await db.vault.get(id);
  if (!entry) throw new Error('見つかりません');
  return { entry, fields: await decryptJson<VaultFields>(k, entry.iv, entry.ct) };
}

export async function readFile(id: ID): Promise<Blob | null> {
  const k = need();
  const entry = await db.vault.get(id);
  if (!entry?.fileCt || !entry.fileIv) return null;
  const bytes = await decryptBytes(k, entry.fileIv, new Uint8Array(await entry.fileCt.arrayBuffer()));
  return new Blob([bytes], { type: entry.fileMime ?? 'application/octet-stream' });
}

export async function deleteEntry(id: ID) {
  await db.vault.delete(id);
}

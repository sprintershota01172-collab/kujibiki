import { beforeEach, describe, expect, it } from 'vitest';
import { createVaultHeader, decryptJson, encryptJson, unlockVault, validatePin } from '../src/lib/crypto';
import { db } from '../src/lib/db';
import { hasVault, isUnlocked, lock, readEntry, readFile, resetVault, saveEntry, setupVault, unlock } from '../src/lib/vault';
import { resetDb } from './helpers';

describe('crypto', () => {
  it('round-trips encrypted JSON and rejects wrong PINs', async () => {
    const { header, key } = await createVaultHeader('482915');
    const { iv, ct } = await encryptJson(key, { number: 'TK1234567' });
    expect(ct).not.toContain('TK1234567');
    const k2 = await unlockVault(header, '482915');
    expect(k2).not.toBeNull();
    expect(await decryptJson(k2!, iv, ct)).toEqual({ number: 'TK1234567' });
    expect(await unlockVault(header, '000000')).toBeNull();
  }, 20000);
  it('validates PIN strength', () => {
    expect(validatePin('12')).not.toBeNull();
    expect(validatePin('111111')).not.toBeNull();
    expect(validatePin('482915')).toBeNull();
  });
});

describe('vault', () => {
  beforeEach(async () => {
    await resetDb();
    lock();
  });
  it('stores passport data encrypted at rest and needs the PIN to read it', async () => {
    expect(await hasVault()).toBe(false);
    await setupVault('482915');
    const id = await saveEntry({ tripId: null, kind: 'passport', label: 'パスポート', fields: { number: 'TK1234567', name: 'TARO' }, file: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }) });
    const raw = await db.vault.get(id);
    expect(JSON.stringify(raw)).not.toContain('TK1234567');
    lock();
    expect(isUnlocked()).toBe(false);
    await expect(readEntry(id)).rejects.toThrow();
    expect(await unlock('999999')).toBe(false);
    expect(await unlock('482915')).toBe(true);
    expect((await readEntry(id)).fields.number).toBe('TK1234567');
    const f = await readFile(id);
    expect(new Uint8Array(await f!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    await resetVault();
    expect(await hasVault()).toBe(false);
    expect(await db.vault.count()).toBe(0);
  }, 30000);
});

/**
 * 重要情報の暗号化（Web Crypto API）。
 * PIN/パスフレーズから PBKDF2-SHA256 で AES-GCM 256bit 鍵を導出する。
 * 鍵はメモリ上にのみ保持し、保存しない。
 */

export const KDF_ITERATIONS = 310_000;
const VERIFY_TEXT = 'tabiori-vault-v1';

export function b64encode(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64decode(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export async function deriveKey(secret: string, salt: Uint8Array<ArrayBuffer>, iterations = KDF_ITERATIONS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptBytes(key: CryptoKey, data: Uint8Array<ArrayBuffer>): Promise<{ iv: string; ct: Uint8Array<ArrayBuffer> }> {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  return { iv: b64encode(iv), ct };
}
export async function decryptBytes(key: CryptoKey, iv: string, ct: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64decode(iv) }, key, ct));
}

export async function encryptJson(key: CryptoKey, value: unknown): Promise<{ iv: string; ct: string }> {
  const { iv, ct } = await encryptBytes(key, new TextEncoder().encode(JSON.stringify(value)));
  return { iv, ct: b64encode(ct) };
}
export async function decryptJson<T>(key: CryptoKey, iv: string, ct: string): Promise<T> {
  const bytes = await decryptBytes(key, iv, b64decode(ct));
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

export interface VaultHeader {
  salt: string;
  iterations: number;
  verifyIv: string;
  verifyCt: string;
}

export async function createVaultHeader(secret: string): Promise<{ header: VaultHeader; key: CryptoKey }> {
  const salt = randomBytes(16);
  const key = await deriveKey(secret, salt);
  const v = await encryptJson(key, VERIFY_TEXT);
  return { header: { salt: b64encode(salt), iterations: KDF_ITERATIONS, verifyIv: v.iv, verifyCt: v.ct }, key };
}

/** PINが正しければ鍵を返す。誤りなら null */
export async function unlockVault(header: VaultHeader, secret: string): Promise<CryptoKey | null> {
  const key = await deriveKey(secret, b64decode(header.salt), header.iterations);
  try {
    const v = await decryptJson<string>(key, header.verifyIv, header.verifyCt);
    return v === VERIFY_TEXT ? key : null;
  } catch {
    return null;
  }
}

export function validatePin(pin: string): string | null {
  if (pin.length < 6) return '6文字以上にしてください';
  if (/^(\d)\1+$/.test(pin)) return '同じ数字の繰り返しは使えません';
  if (['123456', '654321', '000000', '111111', '123123', 'password'].includes(pin)) return '推測されやすいPINは使えません';
  return null;
}

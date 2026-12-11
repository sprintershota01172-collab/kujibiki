import { db } from './db';
import { createRecord } from './repo';
import type { Attachment, ID } from './types';

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'application/pdf'];
export const ACCEPT_ATTR = 'image/*,application/pdf';

export class FileRejectedError extends Error {}

export function checkFile(file: File): void {
  const mime = file.type || guessMime(file.name);
  if (!ALLOWED_MIME.includes(mime)) throw new FileRejectedError(`「${file.name}」は対応していない形式です（画像・PDFのみ）`);
  if (file.size > MAX_FILE_BYTES) throw new FileRejectedError(`「${file.name}」は大きすぎます（15MBまで）`);
  if (file.size === 0) throw new FileRejectedError(`「${file.name}」は空のファイルです`);
}

function guessMime(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf' } as Record<string, string>)[ext] ?? '';
}

/** 写真は長辺2000pxのJPEGに縮小して保存容量を節約（失敗時は元ファイルのまま） */
export async function compressImage(file: Blob, maxSide = 2000, quality = 0.85): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024 && file.type === 'image/jpeg') {
      bmp.close();
      return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

/** ファイルを検証・圧縮して旅行に添付する */
export async function addAttachment(tripId: ID, file: File): Promise<Attachment> {
  checkFile(file);
  const mime = file.type || guessMime(file.name);
  const blob = mime.startsWith('image/') ? await compressImage(file) : file;
  const name = blob !== file && blob.type === 'image/jpeg' ? file.name.replace(/\.\w+$/, '') + '.jpg' : file.name;
  const att = await createRecord('attachments', { tripId, name: name.slice(0, 120), mime: blob.type || mime, size: blob.size, _uploaded: 0 });
  await db.blobs.put({ id: att.id, blob });
  return att;
}

export async function addAttachments(tripId: ID, files: FileList | File[]): Promise<{ ids: ID[]; errors: string[] }> {
  const ids: ID[] = [];
  const errors: string[] = [];
  for (const f of Array.from(files)) {
    try {
      ids.push((await addAttachment(tripId, f)).id);
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  return { ids, errors };
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}

/** ファイルをダウンロード、または iPhone では共有シートで保存 */
export async function shareOrDownload(blob: Blob, filename: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare && nav.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
    try {
      await nav.share({ files: [file], title: filename });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

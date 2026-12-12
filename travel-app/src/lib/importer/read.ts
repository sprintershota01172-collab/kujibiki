/** ファイルの読み込み: ハッシュ計算・PDFの文字取り出し・AIへの送信 */
import { callStructured, type AiSettings } from '../ai';
import { compressImage } from '../files';
import { EXTRACT_SYSTEM, ExtractionSchema, type Extraction } from './schema';
import { parseText } from './heuristic';

export const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
export const IMPORT_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.pdf';

export async function sha256Hex(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function isPdf(f: { type: string; name: string }): boolean {
  return f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
}

export function checkImportFile(f: File): string | null {
  const okType = isPdf(f) || /^image\/(jpeg|png|webp|heic|heif)$/.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);
  if (!okType) return `「${f.name}」は読み込めない形式です（PDF・画像のみ）`;
  if (f.size === 0) return `「${f.name}」は空のファイルです`;
  if (f.size > MAX_IMPORT_BYTES) return `「${f.name}」は大きすぎます（15MBまで）`;
  return null;
}

/** PDFのページごとの文字（文字情報のない画像PDFは空文字） */
export async function pdfText(blob: Blob): Promise<{ pages: string[]; numPages: number }> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const base = import.meta.env.BASE_URL ?? '/';
  const task = pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    cMapUrl: `${base}pdfjs/cmaps/`,
    cMapPacked: true,
    useSystemFonts: false,
    disableFontFace: true,
  });
  const doc = await task.promise;
  const pages: string[] = [];
  const n = Math.min(doc.numPages, 100);
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    let line = '';
    const lines: string[] = [];
    for (const it of tc.items as { str?: string; hasEOL?: boolean }[]) {
      if (typeof it.str !== 'string') continue;
      line += it.str;
      if (it.hasEOL) {
        lines.push(line);
        line = '';
      } else line += ' ';
    }
    if (line.trim()) lines.push(line);
    pages.push(lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'));
  }
  const numPages = doc.numPages;
  await task.destroy();
  return { pages, numPages };
}

function b64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** AIで読み取る（PDFはそのまま、画像は縮小したJPEGで送る） */
export async function extractWithAi(settings: AiSettings, file: Blob, name: string, hint: string, signal?: AbortSignal): Promise<Extraction> {
  let block: unknown;
  if (isPdf({ type: file.type, name })) {
    block = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64(await file.arrayBuffer()) }, title: name.slice(0, 100) };
  } else {
    // HEIC など API が受け付けない形式・大きな画像は JPEG（長辺2000px）にする
    let img: Blob = await compressImage(file, 2000, 0.88);
    if (!/^image\/(jpeg|png|webp|gif)$/.test(img.type)) img = await compressImage(new Blob([await file.arrayBuffer()], { type: 'image/jpeg' }), 2000, 0.88);
    if (!/^image\/(jpeg|png|webp|gif)$/.test(img.type)) throw new Error('この画像形式は読み込めません。JPEGかPNGで保存してからお試しください');
    block = { type: 'image', source: { type: 'base64', media_type: img.type, data: b64(await img.arrayBuffer()) } };
  }
  return callStructured(
    settings,
    {
      system: EXTRACT_SYSTEM,
      effort: 'high',
      timeoutMs: 240_000,
      messages: [
        {
          role: 'user',
          content: [block, { type: 'text', text: `この資料から旅行情報を読み取ってください。ファイル名: ${name.slice(0, 100)}${hint ? `\n参考（登録先の旅行）: ${hint}` : ''}` }],
        },
      ],
      schema: ExtractionSchema,
    },
    signal,
  );
}

/** AIなしの簡易読み取り（PDFの文字情報のみ） */
export async function extractWithText(file: Blob, name: string): Promise<{ ex: Extraction; numPages: number | null }> {
  if (!isPdf({ type: file.type, name })) {
    return { ex: { ...parseText([]), summary: '画像の読み取りにはAIの設定が必要です。原本は書類として保存されます' }, numPages: 1 };
  }
  const { pages, numPages } = await pdfText(file);
  if (!pages.some((p) => p.trim())) {
    return { ex: { ...parseText([]), summary: 'このPDFには文字情報がありません（画像のPDF）。読み取りにはAIの設定が必要です' }, numPages };
  }
  return { ex: parseText(pages), numPages };
}

export async function pdfPageCount(file: Blob): Promise<number | null> {
  try {
    return (await pdfText(file)).numPages;
  } catch {
    return null;
  }
}
